use super::{indexed_video_mime, open_approved_video, validate_file_path};
use nexus_core::clean_path;
use serde::{Deserialize, Serialize};
use std::{
    env, fs, io,
    io::{BufRead, BufReader},
    path::{Component, Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant},
};
use tauri::{Emitter, EventTarget, Manager};

static EXPORTING: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum ClipFormat {
    Mp4,
    Gif,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ClipOptions {
    max_edge: u32,
    quality: u8,
    fps: u8,
    speed: f64,
    repeat: bool,
    audio: bool,
}

impl ClipOptions {
    fn defaults(format: ClipFormat) -> Self {
        Self {
            max_edge: if matches!(format, ClipFormat::Gif) {
                960
            } else {
                0
            },
            quality: 1,
            fps: 15,
            speed: 1.0,
            repeat: true,
            audio: true,
        }
    }

    fn validate(self, format: ClipFormat) -> Result<(), String> {
        let valid_edge = match format {
            ClipFormat::Gif => matches!(self.max_edge, 0 | 480 | 720 | 960 | 1280),
            ClipFormat::Mp4 => matches!(self.max_edge, 0 | 1280 | 1920 | 2560 | 3840),
        };
        if !valid_edge
            || self.quality > 2
            || !matches!(self.fps, 10 | 15 | 24 | 30)
            || ![0.5, 1.0, 2.0].contains(&self.speed)
        {
            return Err("导出参数无效，请重新选择".into());
        }
        Ok(())
    }

    fn scale(self) -> String {
        let edge = self.max_edge;
        if edge == 0 {
            return String::new();
        }
        format!("scale=w='min({edge},iw)':h='min({edge},ih)':force_original_aspect_ratio=decrease:flags=lanczos,")
    }
}

impl ClipFormat {
    fn extension(self) -> &'static str {
        match self {
            Self::Mp4 => "mp4",
            Self::Gif => "gif",
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::Mp4 => "MP4 视频",
            Self::Gif => "GIF 动图",
        }
    }
}

struct ClipRange {
    start: Duration,
    length: Duration,
}

impl ClipRange {
    fn new(start: f64, end: f64) -> Result<Self, String> {
        fn timestamp(seconds: f64) -> Option<Duration> {
            let micros = (seconds * 1_000_000.0).round();
            (seconds >= 0.0 && micros < i64::MAX as f64)
                .then(|| Duration::from_micros(micros as u64))
        }
        let (Some(start), Some(end)) = (timestamp(start), timestamp(end)) else {
            return Err("片段的起止时间无效".into());
        };
        let length = end
            .checked_sub(start)
            .filter(|value| !value.is_zero())
            .ok_or("片段的结束时间必须晚于起始时间")?;
        Ok(Self { start, length })
    }
}

fn approved_source_path(app: &tauri::AppHandle, path: PathBuf) -> Result<PathBuf, String> {
    validate_file_path(&path)?;
    let mime = indexed_video_mime(&path).ok_or("请选择受支持的视频文件")?;
    let scope = app.asset_protocol_scope();
    if !scope.is_allowed(&path) {
        return Err("请先在内置播放器中打开视频".into());
    }
    let canonical =
        fs::canonicalize(&path).map_err(|error| format!("无法读取视频文件：{error}"))?;
    validate_file_path(&canonical)?;
    if !scope.is_allowed(&canonical) {
        return Err("视频原件路径已变化，请重新打开预览".into());
    }
    Ok(open_approved_video(canonical, mime)?.path)
}

fn default_directory(parent: &Path) -> PathBuf {
    let clips = parent.join("片段");
    if fs::create_dir(&clips).is_ok() || clips.is_dir() {
        clips
    } else {
        parent.to_owned()
    }
}

fn default_filename(directory: &Path, stem: &str, format: ClipFormat) -> String {
    let extension = format.extension();
    for number in 1..=999 {
        let name = if number == 1 {
            format!("{stem}_片段.{extension}")
        } else {
            format!("{stem}_片段-{number}.{extension}")
        };
        if fs::symlink_metadata(directory.join(&name)).is_err() {
            return name;
        }
    }
    format!("{stem}_片段-{}.{extension}", uuid::Uuid::new_v4())
}

#[tauri::command]
pub(crate) async fn pick_video_clip_destination(
    window: tauri::WebviewWindow,
    source_path: PathBuf,
    format: ClipFormat,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let source = approved_source_path(window.app_handle(), source_path)?;
        let parent = source.parent().ok_or("无法读取视频所在文件夹")?;
        let stem = source
            .file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or("视频");
        let directory = default_directory(parent);
        let filename = default_filename(&directory, stem, format);
        let title = format!("导出{}片段", format.label());
        let path = rfd::FileDialog::new()
            .set_parent(&window)
            .set_title(&title)
            .set_directory(clean_path(&directory))
            .set_file_name(&filename)
            .add_filter(format.label(), &[format.extension()])
            .save_file();
        path.map(|path| checked_destination(path, format).map(|path| clean_path(&path)))
            .transpose()
    })
    .await
    .map_err(|error| format!("无法选择片段保存位置：{error}"))?
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportProgress<'a> {
    job_id: &'a str,
    stage: &'static str,
    completed_seconds: f64,
    total_seconds: f64,
    fraction: f64,
}

fn validate_job_id(job_id: Option<&str>) -> Result<(), String> {
    if job_id.is_some_and(|id| {
        id.is_empty()
            || id.len() > 80
            || !id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    }) {
        return Err("导出任务编号无效".into());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn export_video_clip(
    window: tauri::WebviewWindow,
    source_path: PathBuf,
    destination_path: PathBuf,
    start_seconds: f64,
    end_seconds: f64,
    format: ClipFormat,
    options: Option<ClipOptions>,
    job_id: Option<String>,
) -> Result<String, String> {
    validate_job_id(job_id.as_deref())?;
    let range = ClipRange::new(start_seconds, end_seconds)?;
    let destination = checked_destination(destination_path, format)?;
    let permit = EXPORTING
        .try_acquire()
        .map_err(|_| "已有视频片段正在导出")?;
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        let app = window.app_handle();
        let source = approved_source_path(app, source_path)?;
        let ffmpeg = find_ffmpeg(app.path().resource_dir().ok().as_deref())
            .ok_or("导出片段需要 FFmpeg。请安装支持 H.264、AAC 和 GIF 的 FFmpeg 并加入系统 PATH 后重启 Nexus。")?;
        let target = EventTarget::webview_window(window.label());
        export(&ffmpeg, &source, &destination, &range, format, options.unwrap_or_else(|| ClipOptions::defaults(format)), |stage, seconds, fraction| {
            if let Some(job_id) = job_id.as_deref() {
                let _ = window.emit_to(target.clone(), "video-clip-export-progress", ExportProgress {
                    job_id,
                    stage,
                    completed_seconds: seconds,
                    total_seconds: range.length.as_secs_f64(),
                    fraction,
                });
            }
        })?;
        Ok(clean_path(&destination))
    })
    .await
    .map_err(|error| format!("无法导出视频片段：{error}"))?
}

fn checked_destination(mut path: PathBuf, format: ClipFormat) -> Result<PathBuf, String> {
    validate_file_path(&path)?;
    if path
        .components()
        .any(|component| component == Component::ParentDir)
    {
        return Err("请选择有效的片段保存位置".into());
    }
    let extension = format.extension();
    match path.extension().and_then(|value| value.to_str()) {
        Some(value) if value.eq_ignore_ascii_case(extension) => {}
        None if path.file_name().is_some() => {
            path.set_extension(extension);
        }
        _ => return Err(format!("请使用 .{extension} 文件名")),
    }
    Ok(path)
}

fn find_ffmpeg(resources: Option<&Path>) -> Option<PathBuf> {
    const EXECUTABLE: &str = if cfg!(windows) {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    };
    let configured = env::var_os("NEXUS_FFMPEG_PATH").map(PathBuf::from);
    let bundled = resources.map(|root| root.join("ffmpeg").join(EXECUTABLE));
    let search_path = env::var_os("PATH").unwrap_or_default();
    let path_entries = env::split_paths(&search_path).map(|directory| directory.join(EXECUTABLE));
    #[cfg(windows)]
    let installed = [
        env::var_os("LOCALAPPDATA")
            .map(|root| PathBuf::from(root).join("Microsoft/WinGet/Links/ffmpeg.exe")),
        env::var_os("ProgramFiles(x86)")
            .map(|root| PathBuf::from(root).join("FormatFactory/ffmpeg.exe")),
    ]
    .into_iter()
    .flatten();
    #[cfg(not(windows))]
    let installed = std::iter::empty();
    configured
        .into_iter()
        .chain(bundled)
        .chain(path_entries)
        .chain(installed)
        .find(|path| path.is_absolute() && path.is_file())
}

fn export(
    ffmpeg: &Path,
    source: &Path,
    destination: &Path,
    range: &ClipRange,
    format: ClipFormat,
    options: ClipOptions,
    progress: impl Fn(&'static str, f64, f64),
) -> Result<(), String> {
    options.validate(format)?;
    match fs::symlink_metadata(destination) {
        Ok(_) => return Err("目标文件已存在，请选择其他名称".into()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => return Err(format!("无法检查保存位置：{error}")),
    }
    let directory = destination.parent().ok_or("请选择片段保存位置")?;
    let staged = tempfile::Builder::new()
        .prefix(".nexus-clip-")
        .suffix(&format!(".{}", format.extension()))
        .tempfile_in(directory)
        .map_err(|error| format!("无法在所选文件夹创建片段：{error}"))?
        .into_temp_path();

    let mut command = ffmpeg_command(ffmpeg, source, range);
    let palette;
    let total = range.length.as_secs_f64();
    let encode_start = match format {
        ClipFormat::Mp4 => 0.0,
        ClipFormat::Gif => 0.45,
    };
    match format {
        ClipFormat::Mp4 => {
            command.args(["-t", &timestamp(range.length)]);
            command.args([
                "-map",
                "0:V:0",
                "-vf",
                &format!("{}pad=ceil(iw/2)*2:ceil(ih/2)*2", options.scale()),
            ]);
            if options.audio {
                command.args(["-map", "0:a?", "-c:a", "aac", "-b:a", "192k"]);
            } else {
                command.arg("-an");
            }
            command.args(["-movflags", "+faststart"]);
            command.args(h264_options(ffmpeg, options.quality)?);
        }
        ClipFormat::Gif => {
            let speed = options.speed;
            let duration = format!("{:.6}", total / speed);
            let frames = format!(
                "[0:V:0]setpts=(PTS-STARTPTS)/{speed},fps={}:round=up,{}setsar=1",
                options.fps,
                options.scale()
            );
            let (colors, dither) = [("128", "bayer"), ("256", "sierra2_4a"), ("256", "sierra3")]
                [options.quality as usize];
            // Generate the clip palette first. A single graph would queue every video frame
            // until the palette generator reaches the end of a potentially long clip.
            palette = tempfile::Builder::new()
                .prefix(".nexus-palette-")
                .suffix(".rgba")
                .tempfile_in(directory)
                .map_err(|error| format!("无法创建 GIF 调色板：{error}"))?
                .into_temp_path();
            let mut palette_command = ffmpeg_command(ffmpeg, source, range);
            palette_command.args([
                "-loglevel",
                "info",
                "-filter_complex",
                &format!("{frames},showinfo=checksum=0,palettegen=max_colors={colors}[palette]"),
                "-map",
                "[palette]",
                "-frames:v",
                "1",
                "-c:v",
                "rawvideo",
                "-pix_fmt",
                "rgba",
                "-f",
                "rawvideo",
            ]);
            palette_command.arg(&palette);
            progress("palette", 0.0, 0.0);
            run_ffmpeg(palette_command, &palette, true, |seconds| {
                let seconds = seconds * speed;
                progress(
                    "palette",
                    seconds.min(total),
                    0.45 * (seconds / total).clamp(0.0, 1.0),
                );
            })?;
            command
                .args([
                    "-protocol_whitelist",
                    "file",
                    "-f",
                    "rawvideo",
                    "-pixel_format",
                    "rgba",
                    "-video_size",
                    "16x16",
                    "-framerate",
                    "1",
                    "-i",
                ])
                .arg(&palette);
            command.args([
                "-t",
                &duration,
                "-filter_complex",
                &format!("{frames}[frames];[frames][1:v:0]paletteuse=dither={dither}[gif]"),
                "-map",
                "[gif]",
                "-an",
                "-loop",
                if options.repeat { "0" } else { "-1" },
            ]);
        }
    }
    command.arg(&staged);
    progress("encoding", 0.0, encode_start);
    run_ffmpeg(command, &staged, false, |seconds| {
        let seconds = match format {
            ClipFormat::Gif => seconds * options.speed,
            ClipFormat::Mp4 => seconds,
        };
        let fraction = encode_start + (0.98 - encode_start) * (seconds / total).clamp(0.0, 1.0);
        progress("encoding", seconds.min(total), fraction);
    })?;
    progress("saving", total, 0.99);
    save_clip(staged, destination)?;
    progress("saving", total, 1.0);
    Ok(())
}

fn timestamp(duration: Duration) -> String {
    format!("{}.{:06}", duration.as_secs(), duration.subsec_micros())
}

fn ffmpeg_process(ffmpeg: &Path) -> Command {
    let mut command = Command::new(ffmpeg);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    command
}

fn h264_options(ffmpeg: &Path, quality: u8) -> Result<Vec<&'static str>, String> {
    let encoders = ffmpeg_process(ffmpeg)
        .args(["-hide_banner", "-encoders"])
        .output()
        .map_err(|error| format!("无法启动 FFmpeg：{error}"))?;
    let encoders = String::from_utf8_lossy(&encoders.stdout);
    let has = |name| {
        encoders
            .lines()
            .any(|line| line.starts_with(" V") && line.split_whitespace().nth(1) == Some(name))
    };
    if has("libx264") {
        return Ok(vec![
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-crf",
            ["27", "23", "17"][quality as usize],
        ]);
    }
    if cfg!(windows) && has("h264_mf") {
        return Ok(vec![
            "-c:v",
            "h264_mf",
            "-pix_fmt",
            "nv12",
            "-rate_control",
            "quality",
            "-quality",
            ["55", "80", "95"][quality as usize],
        ]);
    }
    Err("FFmpeg 没有可用的 H.264 编码器，请检查视频导出组件".into())
}

fn ffmpeg_command(ffmpeg: &Path, source: &Path, range: &ClipRange) -> Command {
    let mut command = ffmpeg_process(ffmpeg);
    command
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            "-y",
            "-abort_on",
            "empty_output",
            "-progress",
            "pipe:2",
            "-stats_period",
            "0.25",
        ])
        .args([
            "-ss",
            &timestamp(range.start),
            "-t",
            &timestamp(range.length),
        ])
        .args(["-protocol_whitelist", "file"])
        .args([
            "-format_whitelist",
            "mov,matroska,webm,avi,asf,flv,mpeg,mpegts,mpegvideo",
        ])
        .arg("-i")
        .arg(source);
    command
}

fn progress_seconds(line: &str, palette: bool) -> Option<f64> {
    if palette {
        if !line.starts_with("[Parsed_showinfo_") {
            return None;
        }
        let seconds = line
            .split_once("pts_time:")?
            .1
            .split_whitespace()
            .next()?
            .parse::<f64>()
            .ok()?;
        return seconds.is_finite().then_some(seconds.max(0.0));
    }
    let micros: i64 = line.strip_prefix("out_time_us=")?.trim().parse().ok()?;
    Some(micros.max(0) as f64 / 1_000_000.0)
}

fn run_ffmpeg(
    mut command: Command,
    output: &Path,
    palette: bool,
    progress: impl Fn(f64),
) -> Result<(), String> {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("无法启动 FFmpeg：{error}"))?;
    let stderr = child.stderr.take().expect("configured ffmpeg stderr pipe");
    let mut last = 0.0;
    let mut latest = 0.0;
    let mut emitted_at = Instant::now();
    let mut details = String::new();
    let mut reader = BufReader::new(stderr);
    let mut buffer = Vec::new();
    while reader
        .read_until(b'\n', &mut buffer)
        .is_ok_and(|length| length > 0)
    {
        let line = String::from_utf8_lossy(&buffer);
        if let Some(seconds) = progress_seconds(&line, palette) {
            latest = seconds.max(latest);
            if latest > last && emitted_at.elapsed() >= Duration::from_millis(150) {
                last = latest;
                progress(last);
                emitted_at = Instant::now();
            }
        } else if !line.trim().is_empty()
            && !line.starts_with("[Parsed_showinfo_")
            && !line.contains('=')
        {
            details = line.trim().chars().take(400).collect();
        }
        buffer.clear();
    }
    if latest > last {
        progress(latest);
    }
    let status = child
        .wait()
        .map_err(|error| format!("无法等待 FFmpeg 完成：{error}"))?;
    if !status.success() || !fs::metadata(output).is_ok_and(|metadata| metadata.len() > 0) {
        return Err(if details.is_empty() {
            "未能导出视频片段，请检查视频和选定范围".into()
        } else {
            format!("未能导出视频片段：{}", details)
        });
    }
    Ok(())
}

fn save_clip(staged: tempfile::TempPath, destination: &Path) -> Result<(), String> {
    staged.persist_noclobber(destination).map_err(|failure| {
        if failure.error.kind() == io::ErrorKind::AlreadyExists {
            "目标文件已存在，请选择其他名称".into()
        } else {
            format!("无法保存视频片段：{}", failure.error)
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn range_keeps_subframe_precision_and_rejects_invalid_timestamps() {
        let range = ClipRange::new(0.733_333, 2.166_667).unwrap();
        assert_eq!(timestamp(range.start), "0.733333");
        assert_eq!(timestamp(range.length), "1.433334");
        for (start, end) in [
            (0.0, 0.0),
            (2.0, 1.0),
            (-1.0, 1.0),
            (f64::NAN, 1.0),
            (0.0, f64::INFINITY),
        ] {
            assert!(ClipRange::new(start, end).is_err());
        }
    }

    #[test]
    fn save_defaults_to_the_clip_folder_and_enforces_format_extension() {
        let fixture = tempfile::tempdir().unwrap();
        let clips = fixture.path().join("片段");
        assert_eq!(default_directory(fixture.path()), clips);
        assert!(clips.is_dir());
        fs::write(clips.join("movie_片段.mp4"), b"original").unwrap();
        assert_eq!(
            default_filename(&clips, "movie", ClipFormat::Mp4),
            "movie_片段-2.mp4"
        );
        fs::remove_file(clips.join("movie_片段.mp4")).unwrap();
        assert_eq!(default_directory(fixture.path()), clips);
        fs::remove_dir(&clips).unwrap();
        fs::write(&clips, b"other file").unwrap();
        assert_eq!(default_directory(fixture.path()), fixture.path());
        assert_eq!(
            checked_destination(fixture.path().join("file.GIF"), ClipFormat::Gif).unwrap(),
            fixture.path().join("file.GIF")
        );
        assert_eq!(
            checked_destination(fixture.path().join("file"), ClipFormat::Mp4).unwrap(),
            fixture.path().join("file.mp4")
        );
        assert!(checked_destination(fixture.path().join("file.gif"), ClipFormat::Mp4).is_err());
        assert!(checked_destination(PathBuf::from("relative.mp4"), ClipFormat::Mp4).is_err());
    }

    #[test]
    fn refuses_overwrite_and_cleans_temporary_files_on_encoder_failure() {
        let fixture = tempfile::tempdir().unwrap();
        let existing = fixture.path().join("existing.mp4");
        let unavailable_ffmpeg = fixture.path().join("not-installed-ffmpeg");
        let source = fixture.path().join("source.mp4");
        let range = ClipRange::new(1.0, 2.0).unwrap();
        fs::write(&existing, b"original").unwrap();
        assert!(export(
            &unavailable_ffmpeg,
            &source,
            &existing,
            &range,
            ClipFormat::Mp4,
            ClipOptions::defaults(ClipFormat::Mp4),
            |_, _, _| {},
        )
        .unwrap_err()
        .contains("已存在"));
        assert_eq!(fs::read(&existing).unwrap(), b"original");
        let gif = fixture.path().join("failed.gif");
        assert!(export(
            &unavailable_ffmpeg,
            &source,
            &gif,
            &range,
            ClipFormat::Gif,
            ClipOptions::defaults(ClipFormat::Gif),
            |_, _, _| {}
        )
        .is_err());
        assert_eq!(fs::read_dir(fixture.path()).unwrap().count(), 1);
    }

    #[test]
    fn validates_export_settings() {
        let mut gif = ClipOptions::defaults(ClipFormat::Gif);
        assert!(gif.validate(ClipFormat::Gif).is_ok());
        assert!(gif.validate(ClipFormat::Mp4).is_err());
        gif.speed = 0.0;
        assert!(gif.validate(ClipFormat::Gif).is_err());
        let mut mp4 = ClipOptions::defaults(ClipFormat::Mp4);
        mp4.quality = 3;
        assert!(mp4.validate(ClipFormat::Mp4).is_err());
    }

    #[test]
    #[ignore = "requires NEXUS_CLIP_FIXTURE (4K video with audio), FFmpeg and FFprobe"]
    fn verifies_custom_clip_settings() {
        let ffmpeg = find_ffmpeg(None).unwrap();
        let source = PathBuf::from(env::var_os("NEXUS_CLIP_FIXTURE").unwrap());
        let fixture = tempfile::tempdir().unwrap();
        let range = ClipRange::new(20.0, 22.0).unwrap();
        let probe = |path: &Path| {
            let result = Command::new("ffprobe")
                .args([
                    "-v",
                    "error",
                    "-count_frames",
                    "-show_entries",
                    "stream=codec_name,width,height,nb_read_frames,duration",
                    "-of",
                    "json",
                ])
                .arg(path)
                .output()
                .unwrap();
            assert!(result.status.success());
            serde_json::from_slice::<serde_json::Value>(&result.stdout).unwrap()["streams"].clone()
        };
        for (quality, speed, fps, repeat, edge) in
            [(0, 0.5, 10, false, 480), (2, 2.0, 24, true, 720)]
        {
            let gif = fixture.path().join(format!("clip{quality}.gif"));
            let mp4 = gif.with_extension("mp4");
            let options = ClipOptions {
                quality,
                speed,
                fps,
                repeat,
                max_edge: edge,
                audio: repeat,
            };
            export(
                &ffmpeg,
                &source,
                &gif,
                &range,
                ClipFormat::Gif,
                options,
                |_, _, _| {},
            )
            .unwrap();
            let streams = probe(&gif);
            assert_eq!(streams[0]["width"], edge);
            let frames = streams[0]["nb_read_frames"]
                .as_str()
                .unwrap()
                .parse::<f64>()
                .unwrap();
            assert!(
                (frames - 2.0 * f64::from(fps) / speed).abs() <= 1.0,
                "{streams}"
            );
            assert_eq!(
                fs::read(&gif)
                    .unwrap()
                    .windows(11)
                    .any(|s| s == b"NETSCAPE2.0"),
                repeat
            );
            export(
                &ffmpeg,
                &source,
                &mp4,
                &range,
                ClipFormat::Mp4,
                ClipOptions {
                    max_edge: 1280,
                    ..options
                },
                |_, _, _| {},
            )
            .unwrap();
            let streams = probe(&mp4);
            assert_eq!(streams[0]["width"], 1280);
            assert_eq!(streams[0]["height"], 720);
            assert_eq!(streams[0]["codec_name"], "h264");
            assert_eq!(
                streams.as_array().unwrap().len(),
                if options.audio { 2 } else { 1 }
            );
        }
    }

    #[test]
    #[ignore = "requires a compatible installed FFmpeg"]
    fn encodes_both_formats_from_a_real_video() {
        let ffmpeg = find_ffmpeg(None).expect("install FFmpeg or set NEXUS_FFMPEG_PATH");
        let fixture = tempfile::tempdir().unwrap();
        let source = fixture.path().join("原视频.mp4");
        let mp4 = fixture.path().join("导出视频.mp4");
        let gif = fixture.path().join("导出动图.gif");
        let mut make_video = Command::new(&ffmpeg);
        make_video.args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=1024x576:rate=30:duration=4",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=720:sample_rate=48000:duration=4",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
        ]);
        make_video.arg(&source);
        run_ffmpeg(make_video, &source, false, |_| {}).unwrap();
        let range = ClipRange::new(0.733_333, 2.166_667).unwrap();
        let observed = std::cell::RefCell::new(Vec::new());
        let progress =
            |stage, seconds, fraction| observed.borrow_mut().push((stage, seconds, fraction));
        export(
            &ffmpeg,
            &source,
            &mp4,
            &range,
            ClipFormat::Mp4,
            ClipOptions::defaults(ClipFormat::Mp4),
            progress,
        )
        .unwrap();
        assert_eq!(observed.borrow().first().unwrap().0, "encoding");
        assert!(observed
            .borrow()
            .iter()
            .any(|&(stage, seconds, fraction)| stage == "encoding"
                && seconds > 0.0
                && fraction > 0.0));
        assert_eq!(observed.borrow().last().unwrap().2, 1.0);
        observed.borrow_mut().clear();
        export(
            &ffmpeg,
            &source,
            &gif,
            &range,
            ClipFormat::Gif,
            ClipOptions::defaults(ClipFormat::Gif),
            progress,
        )
        .unwrap();
        assert_eq!(observed.borrow().first().unwrap().0, "palette");
        assert!(observed
            .borrow()
            .iter()
            .any(|&(stage, seconds, fraction)| stage == "palette"
                && seconds > 0.0
                && fraction > 0.0));
        assert!(observed
            .borrow()
            .windows(2)
            .all(|pair| pair[0].2 <= pair[1].2));
        assert_eq!(observed.borrow().last().unwrap().2, 1.0);
        assert_eq!(&fs::read(mp4).unwrap()[4..8], b"ftyp");
        let gif_bytes = fs::read(gif).unwrap();
        assert_eq!(&gif_bytes[..6], b"GIF89a");
        assert_eq!(u16::from_le_bytes([gif_bytes[6], gif_bytes[7]]), 960);
        assert_eq!(u16::from_le_bytes([gif_bytes[8], gif_bytes[9]]), 540);
        assert_eq!(fs::read_dir(fixture.path()).unwrap().count(), 3);
    }
}

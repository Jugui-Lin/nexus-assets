use super::{ordinary_frame, validate_file_path, Frame};
use image::{Rgba, RgbaImage};
use std::{
    fs, io,
    path::{Component, Path, PathBuf},
};

#[cfg(windows)]
mod windows_encoder;
#[cfg(windows)]
use windows_encoder::Encoder;

const MAX_EDGE: u32 = 3840;
const MIN_ENCODER_EDGE: u32 = 16;

pub(super) fn export(
    frames: &[Frame],
    destination: PathBuf,
    fps: u32,
    progress: impl Fn(usize),
) -> Result<PathBuf, String> {
    let destination = mp4_destination(destination)?;
    reject_existing(&destination)?;
    let parent = destination.parent().ok_or("请选择视频保存位置")?;
    let staged = tempfile::Builder::new()
        .prefix(".nexus-sequence-")
        .suffix(".mp4")
        .tempfile_in(parent)
        .map_err(|error| format!("无法在所选文件夹创建视频：{error}"))?
        .into_temp_path();

    progress(0);
    let (first, rest) = frames.split_first().ok_or("序列没有可导出的帧")?;
    let first_image = load_frame(first)?;
    let even_edge = |edge: u32| edge.next_multiple_of(2).max(MIN_ENCODER_EDGE);
    let (width, height) = (
        even_edge(first_image.width()),
        even_edge(first_image.height()),
    );
    let mut encoder = Encoder::new(&staged, width, height, fps)?;
    for (index, frame) in std::iter::once(Ok(first_image))
        .chain(rest.iter().map(load_frame))
        .enumerate()
    {
        let image = on_canvas(frame?, width, height);
        encoder.write(&image, index)?;
        let completed = index + 1;
        if completed == frames.len() || completed % 4 == 0 {
            progress(completed);
        }
    }
    encoder.finish()?;
    staged.persist_noclobber(&destination).map_err(|failure| {
        if failure.error.kind() == io::ErrorKind::AlreadyExists {
            "目标文件已存在，请选择其他名称".to_string()
        } else {
            format!("无法保存 MP4：{}", failure.error)
        }
    })?;
    Ok(destination)
}

fn mp4_destination(mut path: PathBuf) -> Result<PathBuf, String> {
    validate_file_path(&path)?;
    if path.components().any(|part| part == Component::ParentDir) {
        return Err("请选择有效的 MP4 保存位置".into());
    }
    match path.extension().and_then(|value| value.to_str()) {
        Some(ext) if ext.eq_ignore_ascii_case("mp4") => {}
        None if path.file_name().is_some() => {
            path.set_extension("mp4");
        }
        _ => return Err("请使用 .mp4 文件名".into()),
    }
    Ok(path)
}

fn reject_existing(path: &Path) -> Result<(), String> {
    match fs::symlink_metadata(path) {
        Ok(_) => Err("目标文件已存在，请选择其他名称".into()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("无法检查保存位置：{error}")),
    }
}

fn load_frame(frame: &Frame) -> Result<RgbaImage, String> {
    let path = Path::new(&frame.path);
    let metadata = fs::symlink_metadata(path)
        .map_err(|error| format!("无法读取第 {} 帧：{error}", frame.number))?;
    if !ordinary_frame(&metadata) {
        return Err(format!("第 {} 帧已不可用", frame.number));
    }
    nexus_core::decode_render_frame_pixels(path, MAX_EDGE, metadata.len())
        .map_err(|error| format!("无法解码第 {} 帧：{error}", frame.number))
}

fn on_canvas(mut image: RgbaImage, width: u32, height: u32) -> RgbaImage {
    if image.width() > width || image.height() > height {
        image = image::DynamicImage::ImageRgba8(image)
            .thumbnail(width, height)
            .into_rgba8();
    }
    for pixel in image.pixels_mut().filter(|pixel| pixel[3] != 255) {
        let alpha = u16::from(pixel[3]);
        for channel in &mut pixel.0[..3] {
            *channel = ((u16::from(*channel) * alpha + 127) / 255) as u8;
        }
        pixel[3] = 255;
    }
    if image.dimensions() == (width, height) {
        image
    } else {
        let mut canvas = RgbaImage::from_pixel(width, height, Rgba([0, 0, 0, 255]));
        let x = i64::from((width - image.width()) / 2);
        let y = i64::from((height - image.height()) / 2);
        image::imageops::replace(&mut canvas, &image, x, y);
        canvas
    }
}

#[cfg(not(windows))]
struct Encoder {
    child: Option<std::process::Child>,
}

#[cfg(not(windows))]
impl Encoder {
    fn new(path: &Path, width: u32, height: u32, fps: u32) -> Result<Self, String> {
        use std::process::{Command, Stdio};
        let dimensions = format!("{width}x{height}");
        let fps = fps.to_string();
        let child = Command::new("ffmpeg")
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "rawvideo",
                "-pixel_format",
                "rgba",
                "-video_size",
                &dimensions,
                "-framerate",
                &fps,
                "-i",
                "pipe:0",
                "-an",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
            ])
            .arg(path)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .map_err(|error| {
                if error.kind() == io::ErrorKind::NotFound {
                    "此系统需要安装 FFmpeg 才能导出 MP4".into()
                } else {
                    format!("无法启动 FFmpeg：{error}")
                }
            })?;
        Ok(Self { child: Some(child) })
    }

    fn write(&mut self, image: &RgbaImage, _: usize) -> Result<(), String> {
        use std::io::Write;
        self.child
            .as_mut()
            .unwrap()
            .stdin
            .as_mut()
            .unwrap()
            .write_all(image.as_raw())
            .map_err(|error| format!("无法写入 MP4 编码器：{error}"))
    }

    fn finish(mut self) -> Result<(), String> {
        let mut child = self.child.take().unwrap();
        let status = child
            .wait()
            .map_err(|error| format!("无法完成 MP4 导出：{error}"))?;
        if !status.success() {
            return Err(format!("FFmpeg 导出失败：{status}"));
        }
        Ok(())
    }
}

#[cfg(not(windows))]
impl Drop for Encoder {
    fn drop(&mut self) {
        if let Some(child) = &mut self.child {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::cell::RefCell;

    fn fixture(root: &Path) -> Vec<Frame> {
        (0..5)
            .map(|number| {
                let path = root.join(format!("测试镜头_{number:04}.png"));
                image::ImageBuffer::<image::Rgba<u16>, _>::from_pixel(
                    321,
                    179,
                    image::Rgba([number as u16 * 10_000, 16_000, 50_000, u16::MAX]),
                )
                .save(&path)
                .unwrap();
                Frame {
                    number,
                    path: nexus_core::clean_path(&path),
                }
            })
            .collect()
    }

    #[test]
    fn exports_h264_at_both_presets_and_rejects_existing_destinations() {
        let dir = tempfile::tempdir().unwrap();
        let frames = fixture(dir.path());
        for fps in [25, 30] {
            let destination = dir.path().join(format!("导出 {fps}.mp4"));
            let progress = RefCell::new(Vec::new());
            assert_eq!(
                export(&frames, destination.clone(), fps, |done| progress
                    .borrow_mut()
                    .push(done))
                .unwrap(),
                destination
            );
            assert_eq!(progress.into_inner(), [0, 4, 5]);
            let bytes = fs::read(&destination).unwrap();
            assert_eq!(&bytes[4..8], b"ftyp");
            assert!(bytes.windows(4).any(|value| value == b"avc1"));
            let sample_count = bytes.windows(4).position(|value| value == b"stsz").unwrap() + 12;
            assert_eq!(
                u32::from_be_bytes(bytes[sample_count..sample_count + 4].try_into().unwrap()),
                5
            );
            let header = bytes.windows(4).position(|value| value == b"mdhd").unwrap() + 4;
            let scale_offset = header + if bytes[header] == 0 { 12 } else { 20 };
            let scale =
                u32::from_be_bytes(bytes[scale_offset..scale_offset + 4].try_into().unwrap());
            let duration = if bytes[header] == 0 {
                u64::from(u32::from_be_bytes(
                    bytes[scale_offset + 4..scale_offset + 8]
                        .try_into()
                        .unwrap(),
                ))
            } else {
                u64::from_be_bytes(
                    bytes[scale_offset + 4..scale_offset + 12]
                        .try_into()
                        .unwrap(),
                )
            };
            assert!((5.0 / f64::from(fps) - duration as f64 / f64::from(scale)).abs() < 0.001);

            assert!(export(&frames, destination.clone(), fps, |_| {})
                .unwrap_err()
                .contains("已存在"));
            assert_eq!(fs::read(&destination).unwrap(), bytes);
        }
    }

    #[test]
    fn decode_failure_leaves_no_output_or_temporary_file() {
        let dir = tempfile::tempdir().unwrap();
        let frames = fixture(dir.path());
        fs::write(&frames[1].path, b"damaged frame").unwrap();
        let destination = dir.path().join("result.mp4");
        assert!(export(&frames, destination.clone(), 25, |_| {})
            .unwrap_err()
            .contains("第 1 帧"));
        assert!(!destination.exists());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), frames.len());
    }
}

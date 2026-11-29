use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Choice {
    KeepBoth,
    Replace,
    Skip,
}

#[derive(Deserialize)]
pub(crate) struct PasteDecision {
    index: usize,
    choice: Choice,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PastePreview {
    sequence: u32,
    effect: &'static str,
    signature: Option<String>,
    total: usize,
    conflicts: Vec<PasteConflict>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PasteConflict {
    index: usize,
    source: String,
    name: String,
    blocking_path: Option<String>,
    blocking_size: Option<u64>,
    blocking_directory: bool,
    blocking_modified: Option<u64>,
    source_size: u64,
    source_modified: Option<u64>,
    can_replace: bool,
    suggested_name: String,
    kind: &'static str,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PasteOutcome {
    copied: usize,
    replaced: usize,
    skipped: usize,
    errors: Vec<String>,
    failure_items: Vec<PasteFailure>,
    warnings: Vec<String>,
}

#[derive(Serialize)]
struct PasteFailure {
    path: String,
    error: String,
}

#[tauri::command]
pub(crate) async fn local_explorer_preview_paste(path: String) -> Result<PastePreview, String> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || {
        let (paths, moved, sequence) = crate::local_explorer_clipboard::read_files()?;
        let total = paths.len();
        let (signature, conflicts) = windows_paste::inspect(&path, paths, moved)?
            .map_or_else(|| (None, Vec::new()), |plan| (Some(plan.signature), plan.conflicts));
        Ok(PastePreview {
            sequence,
            effect: if moved { "move" } else { "copy" },
            signature,
            total,
            conflicts,
        })
    })
    .await
    .map_err(|error| error.to_string())?;
    #[cfg(not(windows))]
    {
        let _ = path;
        Err("当前平台暂不支持粘贴预览".into())
    }
}

#[tauri::command]
pub(crate) async fn local_explorer_resolve_paste(
    window: tauri::WebviewWindow,
    path: String,
    sequence: u32,
    signature: String,
    decisions: Vec<PasteDecision>,
    transfer_id: Option<String>,
) -> Result<PasteOutcome, String> {
    #[cfg(windows)]
    {
        let permit = crate::local_explorer_drop::FILE_OPERATION
            .try_acquire()
            .map_err(|_| "请等当前文件操作完成")?;
        tauri::async_runtime::spawn_blocking(move || {
            let _permit = permit;
            let (paths, moved, actual_sequence) = crate::local_explorer_clipboard::read_files()?;
            if sequence != actual_sequence {
                return Err("剪贴板内容已变化，请重新粘贴".into());
            }
            let plan = windows_paste::inspect(&path, paths, moved)?
                .ok_or("粘贴项目已变化，请重新检查重名")?;
            if signature != plan.signature {
                return Err("源文件或目标目录已变化，请重新检查重名".into());
            }
            let outcome = windows_paste::commit(plan, decisions, |completed, total| {
                use tauri::Emitter;
                if let Some(transfer_id) = transfer_id.as_ref().filter(|id| id.len() <= 64) {
                    let _ = window.emit_to(
                        window.label(),
                        "nexus-file-transfer-progress",
                        serde_json::json!({"transferId":transfer_id,"completed":completed,"total":total}),
                    );
                }
            })?;
            if outcome.copied > 0 {
                crate::local_explorer_drop::mark_file_undo_unavailable("上一次粘贴可能包含文件替换，无法通过文件操作撤销");
            }
            Ok(outcome)
        })
        .await
        .map_err(|error| error.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = (window, path, sequence, signature, decisions, transfer_id);
        Err("当前平台暂不支持处理粘贴重名".into())
    }
}

#[cfg(windows)]
mod windows_paste {
    use super::{Choice, PasteConflict, PasteDecision, PasteFailure, PasteOutcome};
    use crate::indexed_file_move::windows_move::{lock_directory, move_open_file};
    use crate::local_explorer::validate_file_path;
    use crate::workspace_folder_move::{link_or_reparse, rename_no_replace};
    use same_file::Handle;
    use serde::Serialize;
    use sha2::{Digest, Sha256};
    use std::{
        collections::{HashMap, HashSet},
        ffi::OsStr,
        fs::{self, File, Metadata},
        io::ErrorKind,
        os::windows::{
            ffi::OsStrExt,
            fs::{MetadataExt, OpenOptionsExt},
            io::AsRawHandle,
        },
        path::{Path, PathBuf},
        time::{SystemTime, UNIX_EPOCH},
    };
    use windows::{
        core::PCWSTR,
        Win32::{
            Foundation::HANDLE,
            Storage::FileSystem::{
                CopyFileW, FileCaseSensitiveInfo, FileDispositionInfo, FileIdInfo,
                GetFileInformationByHandle, GetFileInformationByHandleEx, SetFileAttributesW,
                SetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, DELETE,
                FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_NORMAL, FILE_ATTRIBUTE_OFFLINE,
                FILE_ATTRIBUTE_READONLY, FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS,
                FILE_ATTRIBUTE_RECALL_ON_OPEN, FILE_ATTRIBUTE_SYSTEM, FILE_CASE_SENSITIVE_INFO,
                FILE_DISPOSITION_INFO, FILE_FLAG_OPEN_REPARSE_POINT,
                FILE_ID_INFO, FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_READ,
                FILE_SHARE_WRITE,
            },
        },
    };

    const MAX_FILES: usize = 128;
    const MAX_SUFFIX: usize = 250;

    struct Item {
        path: PathBuf,
        name: String,
        size: u64,
        modified: Option<std::time::SystemTime>,
    }

    #[derive(Clone, Copy, PartialEq, Eq, Serialize)]
    enum FileId {
        Extended(u64, [u8; 16]),
        Standard(u32, u64),
    }

    #[derive(Clone, Copy, PartialEq, Eq, Serialize)]
    struct Stamp {
        id: FileId,
        len: u64,
        written: u64,
        created: u64,
        attributes: u32,
    }

    #[derive(Serialize)]
    struct Replacement {
        source: Stamp,
        old: Stamp,
    }

    pub(super) struct Plan {
        destination: PathBuf,
        identity: Handle,
        entries: Vec<Item>,
        replacements: Vec<Option<Replacement>>,
        pub(super) signature: String,
        pub(super) conflicts: Vec<PasteConflict>,
    }

    fn kind(name: &str) -> &'static str {
        let extension = Path::new(name)
            .extension()
            .and_then(OsStr::to_str)
            .unwrap_or("")
            .to_ascii_lowercase();
        match extension.as_str() {
            "jpg" | "jpeg" | "png" | "webp" | "gif" | "bmp" | "tif" | "tiff" | "exr" | "hdr"
            | "psd" => "image",
            "mp4" | "mov" | "mkv" | "avi" | "m4v" | "webm" | "mxf" => "video",
            "wav" | "mp3" | "aiff" | "flac" | "aac" | "ogg" | "m4a" => "audio",
            "c4d" | "hip" | "hiplc" | "hipnc" | "blend" | "prproj" | "aep" | "max" | "ma"
            | "mb" => "project",
            _ => "other",
        }
    }

    fn ordinary(metadata: &Metadata) -> bool {
        !link_or_reparse(metadata)
            && metadata.file_attributes()
                & (FILE_ATTRIBUTE_SYSTEM.0
                    | FILE_ATTRIBUTE_OFFLINE.0
                    | FILE_ATTRIBUTE_RECALL_ON_OPEN.0
                    | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS.0)
                == 0
    }

    fn file_id(file: &File) -> Option<FileId> {
        let handle = HANDLE(file.as_raw_handle());
        let mut info = FILE_ID_INFO::default();
        if unsafe {
            GetFileInformationByHandleEx(
                handle,
                FileIdInfo,
                (&raw mut info).cast(),
                size_of::<FILE_ID_INFO>() as u32,
            )
        }
        .is_ok()
            && info.FileId.Identifier != [0; 16]
        {
            return Some(FileId::Extended(
                info.VolumeSerialNumber,
                info.FileId.Identifier,
            ));
        }
        let mut fallback = BY_HANDLE_FILE_INFORMATION::default();
        unsafe { GetFileInformationByHandle(handle, &mut fallback) }.ok()?;
        let index = (u64::from(fallback.nFileIndexHigh) << 32) | u64::from(fallback.nFileIndexLow);
        (index != 0).then_some(FileId::Standard(fallback.dwVolumeSerialNumber, index))
    }

    fn stamp(file: &File) -> Option<Stamp> {
        let meta = file.metadata().ok()?;
        if !meta.is_file() || !ordinary(&meta) {
            return None;
        }
        Some(Stamp {
            id: file_id(file)?,
            len: meta.len(),
            written: meta.last_write_time(),
            created: meta.creation_time(),
            attributes: meta.file_attributes(),
        })
    }

    fn read_stamp(path: &Path) -> Option<Stamp> {
        let file = File::options()
            .access_mode(FILE_READ_ATTRIBUTES.0)
            .share_mode((FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE).0)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0)
            .open(path)
            .ok()?;
        stamp(&file)
    }

    fn time_for_display(value: Option<SystemTime>) -> Option<u64> {
        value?
            .duration_since(UNIX_EPOCH)
            .ok()?
            .as_millis()
            .try_into()
            .ok()
    }

    fn exists(path: &Path) -> Result<Option<Metadata>, String> {
        match fs::symlink_metadata(path) {
            Ok(metadata) => Ok(Some(metadata)),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
            Err(error) => Err(format!("无法核对「{}」：{error}", path.display())),
        }
    }

    fn case_sensitive(directory: &File) -> bool {
        let mut info = FILE_CASE_SENSITIVE_INFO::default();
        unsafe {
            GetFileInformationByHandleEx(
                HANDLE(directory.as_raw_handle()),
                FileCaseSensitiveInfo,
                (&raw mut info).cast(),
                size_of::<FILE_CASE_SENSITIVE_INFO>() as u32,
            )
        }
        .is_ok()
            && info.Flags & 1 != 0
    }

    fn alternate(
        destination: &Path,
        name: &str,
        reserved: &mut HashSet<String>,
        key: &impl Fn(&str) -> String,
    ) -> Result<Option<String>, String> {
        let path = Path::new(name);
        let stem = path.file_stem().and_then(OsStr::to_str).unwrap_or(name);
        let extension = path
            .extension()
            .and_then(OsStr::to_str)
            .map_or(String::new(), |ext| format!(".{ext}"));
        for number in 2..=MAX_SUFFIX {
            let suffix = format!(" ({number}){extension}");
            let maximum = 255usize.saturating_sub(suffix.encode_utf16().count());
            if maximum == 0 {
                return Ok(None);
            }
            let mut length = 0;
            let base: String = stem
                .chars()
                .take_while(|value| {
                    length += value.len_utf16();
                    length <= maximum
                })
                .collect();
            let candidate = format!("{base}{suffix}");
            let canonical = key(&candidate);
            if !reserved.contains(&canonical) && exists(&destination.join(&candidate))?.is_none() {
                reserved.insert(canonical);
                return Ok(Some(candidate));
            }
        }
        Ok(None)
    }

    pub(super) fn inspect(
        path: &str,
        paths: Vec<String>,
        moved: bool,
    ) -> Result<Option<Plan>, String> {
        if moved || paths.is_empty() || paths.len() > MAX_FILES {
            return Ok(None);
        }
        let destination = PathBuf::from(path);
        validate_file_path(&destination)?;
        let metadata = fs::symlink_metadata(&destination)
            .map_err(|error| format!("无法读取目标文件夹：{error}"))?;
        if !metadata.is_dir() || !ordinary(&metadata) {
            return Ok(None);
        }
        let identity = Handle::from_path(&destination)
            .map_err(|error| format!("无法核对目标文件夹：{error}"))?;
        let destination = fs::canonicalize(destination)
            .map_err(|error| format!("无法读取目标文件夹：{error}"))?;
        let case_sensitive = case_sensitive(identity.as_file());
        let key = |name: &str| {
            if case_sensitive {
                name.to_owned()
            } else {
                name.to_lowercase()
            }
        };
        let mut entries = Vec::with_capacity(paths.len());
        let mut seen = HashSet::new();
        for path in paths {
            let path = PathBuf::from(path);
            validate_file_path(&path)?;
            let metadata = fs::symlink_metadata(&path)
                .map_err(|error| format!("无法读取源文件「{}」：{error}", path.display()))?;
            if !metadata.is_file() || !ordinary(&metadata) {
                return Ok(None);
            }
            let Some(name) = path.file_name().and_then(OsStr::to_str) else {
                return Ok(None);
            };
            if name.ends_with(['.', ' ']) {
                return Ok(None);
            }
            if seen.insert(path.clone()) {
                entries.push(Item {
                    name: name.to_owned(),
                    path,
                    size: metadata.len(),
                    modified: metadata.modified().ok(),
                });
            }
        }
        let mut conflicts = Vec::new();
        let mut used = HashSet::new();
        let mut reserved = entries.iter().map(|entry| key(&entry.name)).collect();
        let mut facts = Vec::with_capacity(entries.len());
        let directory_id = file_id(identity.as_file());
        let mut replacements = Vec::with_capacity(entries.len());
        for (index, item) in entries.iter().enumerate() {
            let target = destination.join(&item.name);
            let existing = exists(&target)?;
            let duplicate = !used.insert(key(&item.name));
            let modified = existing.as_ref().and_then(|meta| meta.modified().ok());
            facts.push((&item.path, item.size, item.modified, modified));
            let replacement = if directory_id.is_some()
                && !duplicate
                && existing
                    .as_ref()
                    .is_some_and(|meta| meta.is_file() && ordinary(meta))
            {
                read_stamp(&item.path)
                    .and_then(|source| {
                        let old = read_stamp(&target)?;
                        (source.id != old.id && old.attributes & FILE_ATTRIBUTE_READONLY.0 == 0)
                            .then_some(Replacement { source, old })
                    })
            } else {
                None
            };
            if existing.is_some() || duplicate {
                let Some(suggested_name) =
                    alternate(&destination, &item.name, &mut reserved, &key)?
                else {
                    return Ok(None);
                };
                conflicts.push(PasteConflict {
                    index,
                    source: item.path.to_string_lossy().into_owned(),
                    name: item.name.clone(),
                    blocking_path: existing
                        .as_ref()
                        .map(|_| target.to_string_lossy().into_owned()),
                    blocking_size: existing
                        .as_ref()
                        .filter(|meta| meta.is_file())
                        .map(Metadata::len),
                    blocking_directory: existing.as_ref().is_some_and(Metadata::is_dir),
                    blocking_modified: time_for_display(modified),
                    source_size: item.size,
                    source_modified: time_for_display(item.modified),
                    can_replace: replacement.is_some(),
                    suggested_name,
                    kind: kind(&item.name),
                });
            }
            replacements.push(replacement);
        }
        if conflicts.is_empty() {
            return Ok(None);
        }
        let state = serde_json::to_vec(&(
            path,
            &destination,
            case_sensitive,
            directory_id,
            facts,
            &conflicts,
            &replacements,
        ))
        .map_err(|_| "无法计算粘贴状态")?;
        let signature = Sha256::digest(state)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        Ok(Some(Plan {
            destination,
            identity,
            entries,
            replacements,
            signature,
            conflicts,
        }))
    }

    fn wide(path: &Path) -> Vec<u16> {
        path.as_os_str().encode_wide().chain([0]).collect()
    }

    fn replace_file(
        target: &Path,
        staging: &Path,
        expected: Stamp,
    ) -> Result<Option<String>, String> {
        let old = File::options()
            .access_mode((FILE_READ_ATTRIBUTES | DELETE).0)
            .share_mode(FILE_SHARE_READ.0)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0)
            .open(target)
            .map_err(|error| format!("无法锁定原目标文件（{error}）"))?;
        if stamp(&old) != Some(expected) {
            return Err("目标文件已变化，请重新确认替换".into());
        }
        let old = Handle::from_file(old).map_err(|error| error.to_string())?;
        let parent = target.parent().ok_or("找不到目标文件夹")?;
        let backup = tempfile::Builder::new()
            .prefix(".nexus-replace-")
            .tempdir_in(parent)
            .map_err(|error| format!("无法准备替换备份（{error}）"))?
            .keep();
        let saved = backup.join(target.file_name().ok_or("缺少目标文件名")?);
        // Keep the original outside the disposable copy staging directory until publication succeeds.
        if let Err(error) = move_open_file(&old, &saved) {
            let _ = fs::remove_dir(&backup);
            return Err(format!("无法保护原目标文件（{error}）"));
        }
        if let Err(error) = rename_no_replace(staging, target) {
            return match move_open_file(&old, target) {
                Ok(()) => {
                    let _ = fs::remove_dir(&backup);
                    Err(format!("无法写入替换文件，已恢复原目标文件（{error}）"))
                }
                Err(_) => Err(format!(
                    "无法写入替换文件（{error}），原文件已保留在「{}」",
                    nexus_core::clean_path(&saved)
                )),
            };
        }
        let disposition = FILE_DISPOSITION_INFO { DeleteFile: true };
        let discarded = unsafe {
            SetFileInformationByHandle(
                HANDLE(old.as_file().as_raw_handle()),
                FileDispositionInfo,
                (&raw const disposition).cast(),
                size_of::<FILE_DISPOSITION_INFO>() as u32,
            )
        };
        drop(old);
        if discarded.is_ok() {
            let _ = fs::remove_dir(&backup);
            Ok(None)
        } else {
            Ok(Some(format!(
                "已完成替换，原文件仍保留在「{}」",
                nexus_core::clean_path(&saved)
            )))
        }
    }

    fn copy_file(
        plan: &Plan,
        item: &Item,
        target: &Path,
        staging: &Path,
        replacement: Option<&Replacement>,
    ) -> Result<Option<String>, String> {
        let metadata =
            fs::symlink_metadata(&item.path).map_err(|error| format!("源文件不可用（{error}）"))?;
        if !metadata.is_file()
            || !ordinary(&metadata)
            || metadata.len() != item.size
            || metadata.modified().ok() != item.modified
        {
            return Err("源文件已变化，请重新粘贴".into());
        }
        let source = wide(&item.path);
        let stage = wide(staging);
        let result = (|| {
            let source_guard = replacement
                .map(|replacement| {
                    let file = File::options()
                        .access_mode(FILE_READ_ATTRIBUTES.0)
                        .share_mode(FILE_SHARE_READ.0)
                        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0)
                        .open(&item.path)
                        .map_err(|error| format!("无法锁定源文件（{error}）"))?;
                    if stamp(&file) != Some(replacement.source) {
                        return Err("源文件已变化，请重新粘贴".into());
                    }
                    Ok::<_, String>(file)
                })
                .transpose()?;
            unsafe { CopyFileW(PCWSTR(source.as_ptr()), PCWSTR(stage.as_ptr()), true) }
                .map_err(|error| format!("无法复制（{error}）"))?;
            if let Some(replacement) = replacement {
                let directory = lock_directory(&plan.destination)?;
                if directory != plan.identity {
                    return Err("目标文件夹已变化".into());
                }
                let outcome = replace_file(target, staging, replacement.old);
                drop(source_guard);
                drop(directory);
                outcome
            } else {
                if !Handle::from_path(&plan.destination).is_ok_and(|current| current == plan.identity) {
                    return Err("目标文件夹已变化".into());
                }
                rename_no_replace(staging, target)
                    .map_err(|error| format!("未能以所选名称保存（{error}）"))?;
                Ok(None)
            }
        })();
        if result.is_err() && staging.is_file() {
            let _ = unsafe { SetFileAttributesW(PCWSTR(stage.as_ptr()), FILE_ATTRIBUTE_NORMAL) };
            let _ = fs::remove_file(staging);
        }
        result
    }

    pub(super) fn commit(
        plan: Plan,
        decisions: Vec<PasteDecision>,
        mut progress: impl FnMut(usize, usize),
    ) -> Result<PasteOutcome, String> {
        if plan.conflicts.is_empty() || decisions.len() != plan.conflicts.len() {
            return Err("请确认每个重名项目的处理方式".into());
        }
        let decisions: HashMap<_, _> = decisions
            .into_iter()
            .map(|decision| (decision.index, decision.choice))
            .collect();
        if plan
            .conflicts
            .iter()
            .any(|entry| !decisions.contains_key(&entry.index))
        {
            return Err("重名处理范围已变化，请重新粘贴".into());
        }
        if decisions.iter().any(|(&index, choice)| {
            matches!(choice, Choice::Replace)
                && plan.replacements.get(index).is_none_or(Option::is_none)
        }) {
            return Err("所选同名项无法安全替换，请重新确认处理方式".into());
        }
        let conflicts: HashMap<_, _> = plan
            .conflicts
            .iter()
            .map(|entry| (entry.index, entry))
            .collect();
        if !Handle::from_path(&plan.destination).is_ok_and(|current| current == plan.identity) {
            return Err("目标文件夹已变化，请重新粘贴".into());
        }
        if plan.entries.len() == decisions.len()
            && decisions
                .values()
                .all(|choice| matches!(choice, Choice::Skip))
        {
            progress(plan.entries.len(), plan.entries.len());
            return Ok(PasteOutcome {
                skipped: decisions.len(),
                ..Default::default()
            });
        }
        let staging = tempfile::Builder::new()
            .prefix(".nexus-paste-")
            .tempdir_in(&plan.destination)
            .map_err(|error| format!("无法在目标文件夹中准备粘贴（{error}）"))?;
        let staging_name = wide(staging.path());
        let _ = unsafe { SetFileAttributesW(PCWSTR(staging_name.as_ptr()), FILE_ATTRIBUTE_HIDDEN) };
        let mut outcome = PasteOutcome::default();
        let total = plan.entries.len();
        for (index, item) in plan.entries.iter().enumerate() {
            let mut replacement = None;
            let name = match decisions.get(&index) {
                Some(Choice::Skip) => {
                    outcome.skipped += 1;
                    progress(index + 1, total);
                    continue;
                }
                Some(Choice::KeepBoth) => &conflicts[&index].suggested_name,
                Some(Choice::Replace) => {
                    replacement = plan.replacements[index].as_ref();
                    &item.name
                }
                None => &item.name,
            };
            let target = plan.destination.join(name);
            match copy_file(
                &plan,
                item,
                &target,
                &staging.path().join(index.to_string()),
                replacement,
            ) {
                Ok(warning) => {
                    outcome.copied += 1;
                    outcome.replaced += usize::from(replacement.is_some());
                    outcome.warnings.extend(warning);
                }
                Err(error) => {
                    outcome.errors.push(format!("{name}：{error}"));
                    outcome.failure_items.push(PasteFailure {
                        path: nexus_core::clean_path(&target),
                        error,
                    });
                }
            }
            progress(index + 1, total);
        }
        Ok(outcome)
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn text(path: &Path) -> String {
            path.to_string_lossy().into_owned()
        }

        #[test]
        fn conflict_free_paste_uses_the_regular_shell_path() {
            let scratch = tempfile::tempdir().unwrap();
            let source = scratch.path().join("source.txt");
            let target = scratch.path().join("target");
            fs::write(&source, "fixture").unwrap();
            fs::create_dir(&target).unwrap();
            assert!(inspect(&text(&target), vec![text(&source)], false)
                .unwrap()
                .is_none());
        }

        #[test]
        fn chooses_names_before_copy_and_skips_existing_without_replacement() {
            let temp = tempfile::tempdir().unwrap();
            let source = temp.path().join("input");
            let other = temp.path().join("other");
            let target = temp.path().join("target");
            for path in [&source, &other, &target] {
                fs::create_dir(path).unwrap();
            }
            fs::write(target.join("镜头.exr"), b"keep").unwrap();
            fs::write(source.join("镜头.exr"), b"new").unwrap();
            fs::write(source.join("fresh.wav"), b"one").unwrap();
            fs::write(other.join("fresh.wav"), b"two").unwrap();
            let paths = vec![
                text(&source.join("镜头.exr")),
                text(&source.join("fresh.wav")),
                text(&other.join("fresh.wav")),
            ];
            let plan = inspect(&text(&target), paths.clone(), false)
                .unwrap()
                .unwrap();
            assert_eq!(plan.conflicts.len(), 2);
            assert_eq!(plan.conflicts[0].suggested_name, "镜头 (2).exr");
            assert_eq!(plan.conflicts[1].kind, "audio");
            assert!(plan.conflicts[1].blocking_path.is_none());
            let outcome = commit(
                plan,
                vec![
                    PasteDecision {
                        index: 0,
                        choice: Choice::KeepBoth,
                    },
                    PasteDecision {
                        index: 2,
                        choice: Choice::Skip,
                    },
                ],
                |_, _| {},
            )
            .unwrap();
            assert_eq!(
                (outcome.copied, outcome.skipped, outcome.errors.len()),
                (2, 1, 0)
            );
            assert_eq!(fs::read(target.join("镜头.exr")).unwrap(), b"keep");
            assert_eq!(fs::read(target.join("镜头 (2).exr")).unwrap(), b"new");
            assert_eq!(fs::read(target.join("fresh.wav")).unwrap(), b"one");
            assert_eq!(fs::read(other.join("fresh.wav")).unwrap(), b"two");
            assert!(inspect(&text(&target), paths, true).unwrap().is_none());
        }

        #[test]
        fn racing_destination_is_never_replaced() {
            let temp = tempfile::tempdir().unwrap();
            let source = temp.path().join("input");
            let target = temp.path().join("target");
            fs::create_dir(&source).unwrap();
            fs::create_dir(&target).unwrap();
            fs::write(source.join("same.jpg"), b"source").unwrap();
            fs::write(target.join("same.jpg"), b"original").unwrap();
            let paths = vec![text(&source.join("same.jpg"))];
            let plan = inspect(&text(&target), paths.clone(), false)
                .unwrap()
                .unwrap();
            let signature = plan.signature.clone();
            fs::write(target.join("same (2).jpg"), b"external").unwrap();
            assert_ne!(
                inspect(&text(&target), paths, false)
                    .unwrap()
                    .unwrap()
                    .signature,
                signature
            );
            let outcome = commit(
                plan,
                vec![PasteDecision {
                    index: 0,
                    choice: Choice::KeepBoth,
                }],
                |_, _| {},
            )
            .unwrap();
            assert_eq!((outcome.copied, outcome.errors.len()), (0, 1));
            assert_eq!(fs::read(target.join("same (2).jpg")).unwrap(), b"external");
        }

        #[test]
        fn replaces_only_the_confirmed_file_and_reports_real_progress() {
            let temp = tempfile::tempdir().unwrap();
            let source = temp.path().join("source");
            let other = temp.path().join("other");
            let target = temp.path().join("target");
            for folder in [&source, &other, &target] {
                fs::create_dir(folder).unwrap();
            }
            fs::write(source.join("scene.txt"), b"new scene").unwrap();
            fs::write(other.join("scene.txt"), b"other scene").unwrap();
            fs::write(target.join("scene.txt"), b"old scene").unwrap();
            let plan = inspect(
                &text(&target),
                vec![
                    text(&source.join("scene.txt")),
                    text(&other.join("scene.txt")),
                ],
                false,
            )
            .unwrap()
            .unwrap();
            assert!(plan.conflicts[0].can_replace);
            assert!(plan.conflicts[0].source_modified.is_some());
            assert!(plan.conflicts[0].blocking_modified.is_some());
            assert!(!plan.conflicts[1].can_replace);

            let mut progress = Vec::new();
            let outcome = commit(
                plan,
                vec![
                    PasteDecision {
                        index: 0,
                        choice: Choice::Replace,
                    },
                    PasteDecision {
                        index: 1,
                        choice: Choice::Skip,
                    },
                ],
                |completed, total| progress.push((completed, total)),
            )
            .unwrap();
            assert_eq!(
                (outcome.copied, outcome.replaced, outcome.skipped),
                (1, 1, 1),
                "{:?}",
                outcome.errors
            );
            assert_eq!(progress, [(1, 2), (2, 2)]);
            assert_eq!(fs::read(target.join("scene.txt")).unwrap(), b"new scene");
            assert_eq!(fs::read(source.join("scene.txt")).unwrap(), b"new scene");
            assert_eq!(fs::read_dir(&target).unwrap().count(), 1);
        }

        #[test]
        fn preserves_newer_target_and_recovers_the_original_when_publication_fails() {
            let temp = tempfile::tempdir().unwrap();
            let directory = temp.path().canonicalize().unwrap();
            let target = directory.join("same.txt");
            fs::write(&target, b"first").unwrap();
            let expected = read_stamp(&target).unwrap();
            fs::write(&target, b"changed by someone else").unwrap();
            let stage = directory.join("staged.txt");
            fs::write(&stage, b"replacement").unwrap();
            assert!(replace_file(&target, &stage, expected).is_err());
            assert_eq!(fs::read(&target).unwrap(), b"changed by someone else");

            let expected = read_stamp(&target).unwrap();
            let error =
                replace_file(&target, &directory.join("unavailable"), expected).unwrap_err();
            assert!(error.contains("已恢复原目标文件"), "{error}");
            assert_eq!(fs::read(&target).unwrap(), b"changed by someone else");
            assert_eq!(fs::read_dir(directory).unwrap().count(), 2);
        }

        #[test]
        fn does_not_offer_replacement_for_the_same_file_or_a_directory() {
            let temp = tempfile::tempdir().unwrap();
            let directory = temp.path();
            let file = directory.join("same.txt");
            fs::write(&file, b"original").unwrap();
            let input = directory.join("input");
            fs::create_dir(&input).unwrap();
            fs::write(input.join("folder.txt"), b"file").unwrap();
            fs::create_dir(directory.join("folder.txt")).unwrap();
            let plan = inspect(
                &text(directory),
                vec![text(&file), text(&input.join("folder.txt"))],
                false,
            )
            .unwrap()
            .unwrap();
            assert!(plan.conflicts.iter().all(|conflict| !conflict.can_replace));
        }
    }
}

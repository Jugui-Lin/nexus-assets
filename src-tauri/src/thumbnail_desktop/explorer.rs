use crate::{
    asset_cover, folder_browser, local_explorer::validate_file_path, mesh_preview,
    thumbnail_cache_limit::folder_cache_directory, workspace_data::workspace_data_directory,
    AppState,
};
use base64::Engine;
use nexus_core::{asset_thumbnail, clean_path, kind, thumbnail_cache, Asset};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::VecDeque,
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

const CACHE_DIR: &str = "explorer-thumbnail-cache";
const THUMBNAIL_TIMEOUT: Duration = Duration::from_secs(6);
const MESH_THUMBNAIL_TIMEOUT: Duration = Duration::from_secs(12);
const FOLDER_SCAN_LIMIT: usize = 128;
const FOLDER_PREVIEW_ATTEMPTS: usize = 6;
const FOLDER_DESCENDANT_DEPTH: u8 = 2;
const FOLDER_DESCENDANT_DIRECTORY_LIMIT: usize = 12;
const FOLDER_DESCENDANT_ENTRY_LIMIT: usize = 256;
const FOLDER_CHILD_SCAN_LIMIT: usize = 48;
static EXPLORER_THUMBNAILS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);

pub(super) async fn read(
    state: AppState,
    path: String,
    size: u32,
    persist: bool,
    cache_folder: Option<String>,
) -> Result<Option<String>, String> {
    if path.len() > 32_768 {
        return Ok(None);
    }
    let path = PathBuf::from(path);
    validate_file_path(&path)?;
    if file_kind(&path).is_none() && !shell_thumbnail_candidate(&path) {
        return Ok(None);
    }
    folder_browser::read_with_slots(&EXPLORER_THUMBNAILS, THUMBNAIL_TIMEOUT, move |cancelled| {
        let path =
            fs::canonicalize(path).map_err(|error| format!("无法读取缩略图来源：{error}"))?;
        read_file_image(
            &state,
            &path,
            size,
            persist,
            cache_folder.as_deref(),
            cancelled,
        )
        .map(|image| image.map(data_url))
    })
    .await
}

fn mesh_asset(path: &Path) -> Result<Option<Asset>, String> {
    let Some((ext, kind)) =
        file_kind(path).filter(|(ext, _)| mesh_preview::source_byte_limit(ext, true).is_some())
    else {
        return Ok(None);
    };
    let canonical = fs::canonicalize(path).map_err(|error| error.to_string())?;
    validate_file_path(&canonical)?;
    if !canonical.is_file()
        || canonical
            .extension()
            .and_then(|value| value.to_str())
            .is_none_or(|value| !value.eq_ignore_ascii_case(&ext))
    {
        return Ok(None);
    }
    // The regular thumbnail call already tries covers and native thumbnails first.
    Ok(Some(explorer_asset(
        clean_path(&canonical),
        &canonical,
        ext,
        kind,
        None,
    )))
}

pub(super) async fn read_mesh(
    root: PathBuf,
    path: String,
    size: u32,
    persist: bool,
    cache_folder: Option<String>,
) -> Result<Option<Value>, String> {
    if path.len() > 32_768 {
        return Ok(None);
    }
    let path = PathBuf::from(path);
    validate_file_path(&path)?;
    let permit = tokio::time::timeout(THUMBNAIL_TIMEOUT, mesh_preview::slot())
        .await
        .map_err(|_| "其他模型正在生成缩略图")??;
    folder_browser::read_with_slots(
        &EXPLORER_THUMBNAILS,
        MESH_THUMBNAIL_TIMEOUT,
        move |cancelled| {
            let _permit = permit;
            let Some(asset) = mesh_asset(&path)? else {
                return Ok(None);
            };
            let (directory, legacy) =
                explorer_cache_directories(&root, false, cache_folder.as_deref())?;
            for directory in [&directory, &legacy].into_iter().flatten() {
                if let Ok(Some(image)) = thumbnail_cache::read(&asset, directory, size) {
                    return Ok(Some(json!({"url":data_url(image),"ext":asset.ext})));
                }
            }
            let status = thumbnail_cache::inspect(&asset, &root.join(CACHE_DIR), size)?;
            let Some(key) = status.key else {
                return Ok(None);
            };
            if cancelled.load(Ordering::Acquire) {
                return Ok(None);
            }
            let mut payload = match mesh_preview::read(Path::new(&asset.path), &asset.ext, true)? {
                mesh_preview::Preview::Obj(text) => json!({"text":text,"ext":asset.ext}),
                mesh_preview::Preview::Binary(bytes) => json!({
                    "base64":base64::engine::general_purpose::STANDARD.encode(bytes),"ext":asset.ext
                }),
            };
            if persist {
                payload["cacheKey"] = json!(key);
            }
            Ok(Some(payload))
        },
    )
    .await
}

pub(super) async fn store_mesh(
    root: PathBuf,
    path: String,
    size: u32,
    cache_key: String,
    data_url: String,
    encoded_start: usize,
    cache_folder: Option<String>,
) -> Result<(), String> {
    if path.len() > 32_768 {
        return Err("模型路径超过长度限制".into());
    }
    let path = PathBuf::from(path);
    validate_file_path(&path)?;
    folder_browser::read_with_slots(&EXPLORER_THUMBNAILS, THUMBNAIL_TIMEOUT, move |cancelled| {
        let asset = mesh_asset(&path)?.ok_or("无法保存此文件的模型缩略图")?;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(&data_url[encoded_start..])
            .map_err(|_| "缩略图数据无效")?;
        if cancelled.load(Ordering::Acquire) {
            return Ok(());
        }
        let (directory, _) = explorer_cache_directories(&root, true, cache_folder.as_deref())?;
        let directory = directory.ok_or("无法创建文件浏览缩略图缓存")?;
        thumbnail_cache::store_mesh(&asset, &directory, size, &cache_key, &bytes)?;
        Ok(())
    })
    .await
}

pub(super) async fn read_folder(
    state: AppState,
    path: String,
    size: u32,
    persist: bool,
    cache_folder: Option<String>,
) -> Result<Option<String>, String> {
    if path.len() > 32_768 {
        return Ok(None);
    }
    let path = PathBuf::from(path);
    validate_file_path(&path)?;
    folder_browser::read_with_slots(&EXPLORER_THUMBNAILS, THUMBNAIL_TIMEOUT, move |cancelled| {
        let Ok(folder) = fs::canonicalize(path) else {
            return Ok(None);
        };
        validate_file_path(&folder)?;
        Ok(folder_image(
            &state,
            &folder,
            size,
            persist,
            cache_folder.as_deref(),
            cancelled,
        )
        .map(data_url))
    })
    .await
}

pub(super) async fn read_render_frame(
    state: AppState,
    path: String,
    size: u32,
    persist: bool,
    cache_folder: Option<String>,
) -> Result<Option<String>, String> {
    let path = PathBuf::from(path);
    validate_file_path(&path)?;
    if !crate::render_sequences::is_numbered_render_frame(&path) {
        return Ok(None);
    }
    let Some((ext, "texture")) = file_kind(&path) else {
        return Ok(None);
    };
    folder_browser::read_with_slots(&EXPLORER_THUMBNAILS, THUMBNAIL_TIMEOUT, move |cancelled| {
        let metadata = fs::symlink_metadata(&path).map_err(|error| error.to_string())?;
        if !metadata.is_file()
            || crate::workspace_folder_move::link_or_reparse(&metadata)
            || cancelled.load(Ordering::Acquire)
        {
            return Ok(None);
        }
        let actual = fs::canonicalize(path).map_err(|error| error.to_string())?;
        // The sequence always uses the source frame. Asset-library cover overrides
        // and shell icon fallbacks can show something different from the render.
        let asset = unindexed_asset(clean_path(&actual), &actual, ext, "texture");
        let (directory, legacy) =
            explorer_cache_directories(&state.root, persist, cache_folder.as_deref())?;
        read_local_image(
            &asset,
            directory.as_deref(),
            legacy.as_deref(),
            size,
            persist,
        )
        .map(|image| image.map(data_url))
    })
    .await
}

fn read_file_image(
    state: &AppState,
    path: &Path,
    size: u32,
    persist: bool,
    cache_folder: Option<&str>,
    cancelled: &AtomicBool,
) -> Result<Option<(String, Vec<u8>)>, String> {
    validate_file_path(path)?;
    if cancelled.load(Ordering::Acquire) || !path.is_file() {
        return Ok(None);
    }
    let Some((ext, kind)) = file_kind(path) else {
        #[cfg(windows)]
        if shell_thumbnail_candidate(path) {
            return Ok(shell_thumbnail(path, size, cancelled));
        }
        return Ok(None);
    };
    let canonical = clean_path(path);
    let mut library = indexed_asset(state, &canonical);
    if let Some((asset, directory)) = &mut library {
        if nexus_core::is_houdini_scene_extension(&asset.ext) {
            asset.thumbnail = asset_thumbnail(Path::new(&asset.path));
        }
        asset_cover::apply_cover(asset, directory);
        if let Some(image) = read_library_cache(asset, directory, size) {
            return Ok(Some(image));
        }
    }
    let asset = library
        .map(|(asset, _)| asset)
        .unwrap_or_else(|| unindexed_asset(canonical, path, ext, kind));
    thumbnail(&asset, &state.root, size, persist, cache_folder, cancelled)
}

fn folder_image(
    state: &AppState,
    folder: &Path,
    size: u32,
    persist: bool,
    cache_folder: Option<&str>,
    cancelled: &AtomicBool,
) -> Option<(String, Vec<u8>)> {
    let cover = |candidates: Vec<(u8, PathBuf)>| {
        candidates
            .into_iter()
            .take(FOLDER_PREVIEW_ATTEMPTS)
            .take_while(|_| !cancelled.load(Ordering::Acquire))
            .find_map(|(_, candidate)| {
                let path = plain_canonical_path(&candidate, false)?;
                read_file_image(state, &path, size, persist, cache_folder, cancelled)
                    .ok()
                    .flatten()
            })
    };
    let scan = scan_folder(folder, FOLDER_SCAN_LIMIT, true, cancelled);
    cover(scan.files).or_else(|| cover(descendant_candidates(scan.folders, cancelled)))
}

fn plain_canonical_path(path: &Path, directory: bool) -> Option<PathBuf> {
    let metadata = fs::symlink_metadata(path).ok()?;
    if crate::workspace_folder_move::link_or_reparse(&metadata)
        || if directory {
            !metadata.is_dir()
        } else {
            !metadata.is_file()
        }
    {
        return None;
    }
    let canonical = fs::canonicalize(path).ok()?;
    // A directory on the path could have been replaced with a link since enumeration.
    (canonical == path).then_some(canonical)
}

#[derive(Default)]
struct FolderScan {
    visited: usize,
    files: Vec<(u8, PathBuf)>,
    folders: Vec<PathBuf>,
}

fn named_cover(path: &Path) -> bool {
    path.file_stem()
        .and_then(|stem| stem.to_str())
        .is_some_and(|stem| {
            matches!(
                stem.to_ascii_lowercase().as_str(),
                "cover" | "folder" | "preview" | "thumbnail" | "封面" | "预览" | "缩略图"
            )
        })
}

fn scan_folder(
    folder: &Path,
    limit: usize,
    collect_folders: bool,
    cancelled: &AtomicBool,
) -> FolderScan {
    let mut scan = FolderScan::default();
    if cancelled.load(Ordering::Acquire) {
        return scan;
    }
    let Ok(entries) = fs::read_dir(folder) else {
        return scan;
    };
    for entry in entries.take(limit) {
        if cancelled.load(Ordering::Acquire) {
            break;
        }
        scan.visited += 1;
        let Ok(entry) = entry else { continue };
        // Windows DirEntry metadata is cached. Elsewhere only stat recognized formats/directories.
        let path = entry.path();
        let category = file_kind(&path).map(|(_, category)| category);
        if category.is_none() && !collect_folders {
            continue;
        }
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if crate::workspace_folder_move::link_or_reparse(&metadata) {
            continue;
        }
        #[cfg(windows)]
        if !crate::local_explorer::visible_windows_entry(&metadata, false) {
            continue;
        }
        if metadata.is_dir() && collect_folders {
            scan.folders.push(path);
        } else if metadata.is_file() {
            let rank = match category {
                Some("texture") => u8::from(!named_cover(&path)),
                Some("video") => 2,
                Some("scene" | "model") => 3,
                Some(_) => 4,
                None => continue,
            };
            scan.files.push((rank, path));
        }
    }
    scan.files.sort_unstable();
    scan.folders.sort_unstable();
    scan
}

fn descendant_candidates(folders: Vec<PathBuf>, cancelled: &AtomicBool) -> Vec<(u8, PathBuf)> {
    let mut pending: VecDeque<_> = folders
        .into_iter()
        .take(FOLDER_DESCENDANT_DIRECTORY_LIMIT)
        .map(|folder| (1, folder))
        .collect();
    let mut remaining = FOLDER_DESCENDANT_ENTRY_LIMIT;
    let mut candidates = Vec::new();
    for _ in 0..FOLDER_DESCENDANT_DIRECTORY_LIMIT {
        if remaining == 0 || cancelled.load(Ordering::Acquire) {
            break;
        }
        let Some((depth, folder)) = pending.pop_front() else {
            break;
        };
        let Some(folder) = plain_canonical_path(&folder, true) else {
            continue;
        };
        let scan = scan_folder(
            &folder,
            remaining.min(FOLDER_CHILD_SCAN_LIMIT),
            depth < FOLDER_DESCENDANT_DEPTH,
            cancelled,
        );
        remaining -= scan.visited;
        pending.extend(scan.folders.into_iter().map(|child| (depth + 1, child)));
        candidates.extend(
            scan.files
                .into_iter()
                .map(|(rank, path)| (rank, depth, path)),
        );
    }
    candidates.sort_unstable();
    candidates
        .into_iter()
        .map(|(rank, _, path)| (rank, path))
        .collect()
}

fn file_kind(path: &Path) -> Option<(String, &'static str)> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    // Passive previews use the asset formats and never invoke a script or executable.
    let category = kind(&ext).filter(|category| *category != "script")?;
    Some((ext, category))
}

fn shell_thumbnail_candidate(path: &Path) -> bool {
    cfg!(windows)
        && path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| {
                let ext = ext.to_ascii_lowercase();
                kind(&ext) != Some("script")
                    && !matches!(
                        ext.as_str(),
                        "bat"
                            | "cmd"
                            | "com"
                            | "cpl"
                            | "dll"
                            | "exe"
                            | "hta"
                            | "js"
                            | "jse"
                            | "lnk"
                            | "msc"
                            | "msi"
                            | "msp"
                            | "ps1"
                            | "scr"
                            | "url"
                            | "vbe"
                            | "vbs"
                            | "wsf"
                    )
            })
}

#[cfg(windows)]
fn shell_thumbnail(path: &Path, size: u32, cancelled: &AtomicBool) -> Option<(String, Vec<u8>)> {
    if cancelled.load(Ordering::Acquire) {
        return None;
    }
    // The Explorer read already owns a bounded worker slot. Calling the
    // asset-library batch entry point here would reject concurrent files.
    let bytes = crate::asset_video::system_file_thumbnail_bytes(path, size).ok()?;
    (!cancelled.load(Ordering::Acquire)).then_some(("image/webp".into(), bytes))
}

fn indexed_asset(state: &AppState, canonical: &str) -> Option<(Asset, PathBuf)> {
    // Avoid holding or waiting for the catalog lock during any disk reads.
    let catalog = state.db.try_lock().ok()?;
    let data = catalog
        .conn
        .query_row(
            "SELECT data FROM assets WHERE path=?1",
            [canonical],
            |row| row.get::<_, String>(0),
        )
        .ok()?;
    let asset: Asset = serde_json::from_str(&data).ok()?;
    (!asset.demo && asset.path == canonical).then(|| (asset, catalog.dir.clone()))
}

fn read_library_cache(asset: &Asset, directory: &Path, size: u32) -> Option<(String, Vec<u8>)> {
    let cache = workspace_data_directory(directory, &["thumbnail-cache"], false).ok()??;
    let matching = thumbnail_cache::read_with_video_fallback(asset, &cache, size)
        .ok()
        .flatten()
        .map(|image| (image.mime, image.bytes));
    // Model previews are rendered by the asset view and have no native
    // raster generator. Reuse its standard resolution at smaller zooms.
    matching.or_else(|| {
        if size < 256 && thumbnail_cache::mesh_source_limit(&asset.ext).is_some() {
            thumbnail_cache::read(asset, &cache, 256).ok().flatten()
        } else {
            None
        }
    })
}

fn unindexed_asset(canonical: String, path: &Path, ext: String, kind: &str) -> Asset {
    let thumbnail = (kind != "texture").then(|| asset_thumbnail(path)).flatten();
    explorer_asset(canonical, path, ext, kind, thumbnail)
}

fn explorer_asset(
    canonical: String,
    path: &Path,
    ext: String,
    kind: &str,
    thumbnail: Option<String>,
) -> Asset {
    let digest: String = Sha256::digest(canonical.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    Asset {
        id: format!("explorer-{digest}"),
        name: path
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        path: canonical,
        ext,
        kind: kind.into(),
        size: 0,
        modified: serde_json::Value::Null,
        added: serde_json::Value::Null,
        library_id: String::new(),
        tags: Vec::new(),
        favorite: false,
        favorite_at: None,
        notes: String::new(),
        rating: 0,
        workflow: Default::default(),
        thumbnail,
        demo: false,
        subtitle: None,
        color: None,
        vertices: None,
        faces: None,
    }
}

fn thumbnail(
    asset: &Asset,
    root: &Path,
    size: u32,
    persist: bool,
    cache_folder: Option<&str>,
    cancelled: &AtomicBool,
) -> Result<Option<(String, Vec<u8>)>, String> {
    if cancelled.load(Ordering::Acquire) {
        return Ok(None);
    }
    let (directory, legacy) = explorer_cache_directories(root, persist, cache_folder)?;
    let image = read_local_image(
        asset,
        directory.as_deref(),
        legacy.as_deref(),
        size,
        persist,
    );
    #[cfg(windows)]
    if !matches!(&image, Ok(Some(_))) {
        let path = Path::new(&asset.path);
        if let Some(image) = shell_thumbnail(path, size, cancelled) {
            if let Some(directory) = directory.as_deref().filter(|_| persist) {
                if let Ok(Some(key)) = thumbnail_cache::video_key(asset, size) {
                    let _ = thumbnail_cache::store_video(asset, directory, size, &key, &image.1);
                }
            }
            return Ok(Some(image));
        }
    }
    image
}

fn explorer_cache_directories(
    root: &Path,
    persist: bool,
    cache_folder: Option<&str>,
) -> Result<(Option<PathBuf>, Option<PathBuf>), String> {
    // An Explorer cache is local even when its source or catalog is on a share.
    let legacy = || {
        workspace_data_directory(root, &[CACHE_DIR], false)
            .ok()
            .flatten()
    };
    if let Some(folder) = cache_folder {
        let directory = folder_cache_directory(root, folder, persist);
        return Ok((
            if persist {
                directory?
            } else {
                directory.ok().flatten()
            },
            legacy(),
        ));
    }
    if persist {
        Ok((workspace_data_directory(root, &[CACHE_DIR], true)?, None))
    } else {
        Ok((legacy(), None))
    }
}

fn read_local_image(
    asset: &Asset,
    directory: Option<&Path>,
    legacy: Option<&Path>,
    size: u32,
    persist: bool,
) -> Result<Option<(String, Vec<u8>)>, String> {
    if asset.kind == "video" || legacy.is_some() {
        for folder in [directory, legacy].into_iter().flatten() {
            let cached = if asset.kind == "video" {
                thumbnail_cache::read_with_video_fallback(asset, folder, size)
                    .map(|image| image.map(|image| (image.mime, image.bytes)))
            } else {
                thumbnail_cache::read(asset, folder, size)
            };
            if let Ok(Some(image)) = cached {
                return Ok(Some(image));
            }
        }
    }
    if persist {
        thumbnail_cache::read_or_generate(
            asset,
            directory.ok_or("无法创建文件浏览缩略图缓存")?,
            size,
        )
    } else {
        thumbnail_cache::read_or_generate_transient(asset, directory, size)
    }
}

pub(super) fn data_url((mime, bytes): (String, Vec<u8>)) -> String {
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    format!("data:{mime};base64,{encoded}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    #[test]
    fn folder_cover_prefers_named_image_and_reuses_the_file_preview() {
        let data = tempfile::tempdir().unwrap();
        let source = tempfile::tempdir().unwrap();
        let folder = fs::canonicalize(source.path()).unwrap();
        let nested = folder.join("Nested").join("Renders");
        fs::create_dir_all(&nested).unwrap();
        image::RgbImage::from_pixel(320, 160, image::Rgb([0, 0, 200]))
            .save(nested.join("preview.png"))
            .unwrap();
        let regular = folder.join("00.png");
        image::RgbImage::from_pixel(320, 160, image::Rgb([100, 0, 0]))
            .save(&regular)
            .unwrap();
        let cover = folder.join("封面.png");
        image::RgbImage::from_pixel(320, 160, image::Rgb([0, 100, 0]))
            .save(&cover)
            .unwrap();
        fs::write(folder.join("cover.png"), b"unreadable image").unwrap();
        fs::write(folder.join("cover.py"), b"unused script").unwrap();
        let state = AppState {
            db: Arc::new(Mutex::new(nexus_core::Catalog::open(data.path()).unwrap())),
            root: data.path().to_owned(),
            workspace_io: Arc::new(Mutex::new(())),
            placement: Default::default(),
            sessions: Default::default(),
            token: String::new(),
            port: 0,
        };
        let cancelled = AtomicBool::new(false);
        let candidates = scan_folder(&folder, FOLDER_SCAN_LIMIT, true, &cancelled).files;
        assert_eq!(candidates.len(), 3);
        assert!(candidates
            .iter()
            .all(|(_, path)| path.parent() == Some(folder.as_path())
                && path.extension().is_some_and(|ext| ext == "png")));
        let cover = fs::canonicalize(cover).unwrap();
        let transient = folder_image(&state, &folder, 128, false, None, &cancelled).unwrap();
        assert!(!data.path().join(CACHE_DIR).exists());
        let thumbnail = folder_image(&state, &folder, 128, true, None, &cancelled).unwrap();
        assert_eq!(transient, thumbnail);
        let file_thumbnail = read_file_image(&state, &cover, 128, true, None, &cancelled)
            .unwrap()
            .unwrap();
        assert_eq!(thumbnail, file_thumbnail);
        assert_eq!(image::load_from_memory(&thumbnail.1).unwrap().width(), 128);
        assert_eq!(
            fs::read_dir(data.path().join(CACHE_DIR)).unwrap().count(),
            1
        );
        fs::remove_file(cover).unwrap();
        let regular = fs::canonicalize(regular).unwrap();
        let fallback = read_file_image(&state, &regular, 128, true, None, &cancelled)
            .unwrap()
            .unwrap();
        assert_eq!(
            folder_image(&state, &folder, 128, true, None, &cancelled),
            Some(fallback)
        );
        fs::remove_file(regular).unwrap();
        let nested_cover = fs::canonicalize(nested.join("preview.png")).unwrap();
        let nested_thumbnail = read_file_image(&state, &nested_cover, 128, true, None, &cancelled)
            .unwrap()
            .unwrap();
        assert_eq!(
            folder_image(&state, &folder, 128, true, None, &cancelled),
            Some(nested_thumbnail)
        );
        fs::remove_file(nested_cover).unwrap();
        assert!(folder_image(&state, &folder, 128, true, None, &cancelled).is_none());
    }

    #[test]
    fn folder_preview_bounds_enumeration_and_honors_cancellation() {
        let folder = tempfile::tempdir().unwrap();
        for index in 0..FOLDER_SCAN_LIMIT + 10 {
            fs::File::create(folder.path().join(format!("{index}.png"))).unwrap();
        }
        let cancelled = AtomicBool::new(false);
        assert_eq!(
            scan_folder(folder.path(), FOLDER_SCAN_LIMIT, true, &cancelled)
                .files
                .len(),
            FOLDER_SCAN_LIMIT
        );
        cancelled.store(true, Ordering::Release);
        assert!(
            scan_folder(folder.path(), FOLDER_SCAN_LIMIT, true, &cancelled)
                .files
                .is_empty()
        );
    }

    #[test]
    fn file_preview_uses_local_cache_and_distinct_private_keys() {
        let data = tempfile::tempdir().unwrap();
        let source = tempfile::tempdir().unwrap();
        let path = source.path().join("示例.png");
        image::RgbImage::new(320, 160).save(&path).unwrap();
        let source_path = clean_path(&fs::canonicalize(&path).unwrap());
        let (ext, kind) = file_kind(&path).unwrap();
        let asset = unindexed_asset(source_path.clone(), &path, ext.clone(), kind);
        assert_eq!(
            asset.id,
            unindexed_asset(source_path, &path, ext.clone(), kind).id
        );
        let other = data.path().join(path.file_name().unwrap());
        assert_ne!(
            asset.id,
            unindexed_asset(clean_path(&other), &other, ext, kind).id
        );
        let cancelled = AtomicBool::new(false);
        let transient = thumbnail(&asset, data.path(), 128, false, None, &cancelled)
            .unwrap()
            .unwrap();
        assert!(!data.path().join(CACHE_DIR).exists());
        let image = thumbnail(&asset, data.path(), 128, true, None, &cancelled)
            .unwrap()
            .unwrap();
        assert_eq!(transient, image);
        assert_eq!(image.0, "image/png");
        assert_eq!(image::load_from_memory(&image.1).unwrap().width(), 128);
        assert_eq!(fs::read_dir(source.path()).unwrap().count(), 1);
        assert_eq!(
            fs::read_dir(data.path().join(CACHE_DIR)).unwrap().count(),
            1
        );
        assert_eq!(
            thumbnail(&asset, data.path(), 128, false, None, &cancelled).unwrap(),
            Some(image)
        );
    }
}

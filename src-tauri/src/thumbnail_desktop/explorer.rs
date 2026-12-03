use crate::{
    asset_cover, folder_browser,
    local_explorer::validate_file_path,
    mesh_preview,
    team_desktop::{
        cache_health::{
            explorer_thumbnail_namespace, CacheReadKind, CacheReadReporter, CacheReadSource,
            INDEXED_THUMBNAILS, LOCAL_EXPLORER_THUMBNAILS as CACHE_DIR, SHARED_THUMBNAILS,
        },
        Desktop, ExplorerSharedCacheScope,
    },
    thumbnail_cache_limit::folder_cache_directory,
    workspace_data::workspace_data_directory,
    AppState,
};
use base64::Engine;
use nexus_core::{asset_thumbnail, clean_path, kind, thumbnail_cache, Asset};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::VecDeque,
    fs,
    io::Cursor,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, UNIX_EPOCH},
};
use tauri::Manager;

const THUMBNAIL_TIMEOUT: Duration = Duration::from_secs(6);
const MESH_THUMBNAIL_TIMEOUT: Duration = Duration::from_secs(12);
const FOLDER_SCAN_LIMIT: usize = 128;
const FOLDER_PREVIEW_ATTEMPTS: usize = 6;
const FOLDER_DESCENDANT_DEPTH: u8 = 2;
const FOLDER_DESCENDANT_DIRECTORY_LIMIT: usize = 12;
const FOLDER_DESCENDANT_ENTRY_LIMIT: usize = 256;
const FOLDER_CHILD_SCAN_LIMIT: usize = 48;
const MAX_SHARED_IMAGE_EDGE: u32 = 1024;
static EXPLORER_THUMBNAILS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);

struct SharedExplorerThumbnail {
    scope: ExplorerSharedCacheScope,
    record: Asset,
}

impl SharedExplorerThumbnail {
    fn new(scope: ExplorerSharedCacheScope, asset: &Asset) -> Option<Self> {
        let record = Self::record(&scope, asset)?;
        Some(Self { scope, record })
    }

    fn record(scope: &ExplorerSharedCacheScope, asset: &Asset) -> Option<Asset> {
        // A personal cover or a color override describes a different preview.
        if asset.kind == "cover"
            || asset.color.is_some() && thumbnail_cache::mesh_source_limit(&asset.ext).is_some()
        {
            return None;
        }
        let path = Path::new(&asset.path);
        let stamp = |path: &Path| {
            let metadata = fs::symlink_metadata(path).ok()?;
            if !metadata.is_file() || crate::folder_deletion::is_link(&metadata) {
                return None;
            }
            let modified = metadata.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
            Some((metadata.len(), u64::try_from(modified.as_millis()).ok()?))
        };
        let (bytes, modified) = stamp(path)?;
        let sidecar = if let Some(image) = asset
            .thumbnail
            .as_ref()
            .filter(|_| asset.kind != "texture" || asset.ext == "ies")
            .filter(|image| Path::new(image) != path)
        {
            let image = Path::new(image);
            if image.parent() != path.parent() {
                return None;
            }
            Some((image.file_name()?.to_str()?.to_lowercase(), stamp(image)?))
        } else {
            None
        };
        let mut record = asset.clone();
        record.id = hash_key(&json!([scope.unc_path, sidecar]).to_string());
        record.path.clone_from(&scope.unc_path);
        record.size = bytes;
        record.modified = json!(modified);
        Some(record)
    }

    fn directory(&self, create: bool) -> Option<PathBuf> {
        let namespace = explorer_thumbnail_namespace(&self.scope.team_id);
        workspace_data_directory(
            &self.scope.root,
            &[
                ".nexus",
                SHARED_THUMBNAILS,
                &namespace,
                INDEXED_THUMBNAILS,
            ],
            create,
        )
        .ok()?
    }

    fn read(&self, size: u32) -> Option<(String, Vec<u8>)> {
        thumbnail_cache::read_indexed(&self.record, &self.directory(false)?, size)
            .ok()?
            .filter(|image| valid_shared_image(MAX_SHARED_IMAGE_EDGE, image))
    }

    fn publish(&self, asset: &Asset, size: u32, image: &(String, Vec<u8>)) {
        if !valid_shared_image(MAX_SHARED_IMAGE_EDGE, image) {
            return;
        }
        let Some(current) = Self::record(&self.scope, asset) else {
            return;
        };
        if current.id != self.record.id
            || current.size != self.record.size
            || current.modified != self.record.modified
        {
            return;
        }
        if let Some(directory) = self.directory(true) {
            let _ = thumbnail_cache::store_indexed_if_missing(
                &self.record,
                &directory,
                size,
                &image.0,
                &image.1,
            );
        }
    }
}

fn valid_shared_image(size: u32, image: &(String, Vec<u8>)) -> bool {
    let Ok(format) = image::guess_format(&image.1) else {
        return false;
    };
    format.to_mime_type() == image.0
        && matches!(format, image::ImageFormat::Png | image::ImageFormat::WebP)
        && image::ImageReader::with_format(Cursor::new(&image.1), format)
            .into_dimensions()
            .is_ok_and(|(width, height)| width > 0 && height > 0 && width.max(height) <= size)
}

fn matching_shared_scope(
    desktop: &Desktop,
    requested: &Path,
    resolved: &Path,
) -> Option<ExplorerSharedCacheScope> {
    let requested_scope = desktop.explorer_shared_cache_scope(requested)?;
    if crate::folder_deletion::is_link(&fs::symlink_metadata(requested).ok()?) {
        return None;
    }
    let resolved = desktop.explorer_shared_cache_scope(resolved)?;
    (requested_scope.unc_path == resolved.unc_path
        && requested_scope.root == resolved.root
        && requested_scope.team_id == resolved.team_id
        && requested_scope.connection_generation == resolved.connection_generation)
        .then_some(resolved)
}

fn hash_key(value: &str) -> String {
    Sha256::digest(value.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

pub(super) async fn read(
    app: tauri::AppHandle,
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
        let resolved =
            fs::canonicalize(&path).map_err(|error| format!("无法读取缩略图来源：{error}"))?;
        let shared = matching_shared_scope(&app.state::<Desktop>(), &path, &resolved);
        read_file_image(
            &state,
            &resolved,
            size,
            persist,
            cache_folder.as_deref(),
            cancelled,
            shared,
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
    app: tauri::AppHandle,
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
            let scope = matching_shared_scope(&app.state::<Desktop>(), &path, Path::new(&asset.path));
            let reporter = scope.as_ref().and_then(|scope| scope.cache_reads.clone());
            let shared = scope.and_then(|scope| SharedExplorerThumbnail::new(scope, &asset));
            if let Some(image) = shared.as_ref().and_then(|cache| cache.read(size)) {
                record_cache_read(reporter.as_ref(), CacheReadSource::Shared, cancelled);
                return Ok(Some(json!({"url":data_url(image),"ext":asset.ext})));
            }
            let (directory, legacy) =
                explorer_cache_directories(&root, false, cache_folder.as_deref())?;
            for directory in [&directory, &legacy].into_iter().flatten() {
                if let Ok(Some(image)) = thumbnail_cache::read(&asset, directory, size) {
                    record_cache_read(reporter.as_ref(), CacheReadSource::Local, cancelled);
                    if let Some(cache) = shared
                        .as_ref()
                        .filter(|_| !cancelled.load(Ordering::Acquire))
                    {
                        cache.publish(&asset, size, &image);
                    }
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
            if persist || shared.is_some() {
                payload["cacheKey"] = json!(key);
            }
            Ok(Some(payload))
        },
    )
    .await
}

fn video_asset(path: &Path) -> Option<Asset> {
    let (ext, kind) = file_kind(path).filter(|(_, kind)| *kind == "video")?;
    Some(explorer_asset(clean_path(path), path, ext, kind, None))
}

pub(super) fn video_cache_key(
    desktop: &Desktop,
    requested: &Path,
    resolved: &Path,
    size: u32,
    persist: bool,
) -> Option<String> {
    if !persist && matching_shared_scope(desktop, requested, resolved).is_none() {
        return None;
    }
    thumbnail_cache::video_key(&video_asset(resolved)?, size).ok()?
}

pub(super) struct RenderedFrame {
    pub path: String,
    pub size: u32,
    pub key: String,
    pub data_url: String,
    pub persist: bool,
    pub cache_folder: Option<String>,
    pub video: bool,
}

pub(super) async fn store_rendered(
    app: tauri::AppHandle,
    root: PathBuf,
    frame: RenderedFrame,
) -> Result<(), String> {
    let RenderedFrame {
        path,
        size,
        key,
        data_url,
        persist,
        cache_folder,
        video,
    } = frame;
    if path.len() > 32_768 {
        return Err("素材路径超过长度限制".into());
    }
    let path = PathBuf::from(path);
    validate_file_path(&path)?;
    folder_browser::read_with_slots(&EXPLORER_THUMBNAILS, THUMBNAIL_TIMEOUT, move |cancelled| {
        let asset = if video {
            let resolved = fs::canonicalize(&path).map_err(|error| error.to_string())?;
            validate_file_path(&resolved)?;
            video_asset(&resolved)
        } else {
            mesh_asset(&path)?
        }
        .ok_or("无法保存此文件的缩略图")?;
        let shared = matching_shared_scope(&app.state::<Desktop>(), &path, Path::new(&asset.path))
            .and_then(|scope| SharedExplorerThumbnail::new(scope, &asset));
        if !persist && shared.is_none() || cancelled.load(Ordering::Acquire) {
            return Ok(());
        }
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(&data_url[super::WEBP_PREFIX.len()..])
            .map_err(|_| "缩略图数据无效")?;
        let actual_key = if video {
            thumbnail_cache::video_key(&asset, size)?
        } else {
            thumbnail_cache::inspect(&asset, &root.join(CACHE_DIR), size)?.key
        };
        if actual_key.as_deref() != Some(key.as_str()) {
            return Err("素材已更新，请重新生成缩略图".into());
        }
        let local = if persist {
            (|| {
                let (directory, _) =
                    explorer_cache_directories(&root, true, cache_folder.as_deref())?;
                let directory = directory.ok_or("无法创建文件浏览缩略图缓存")?;
                if video {
                    thumbnail_cache::store_video(&asset, &directory, size, &key, &bytes)?;
                } else {
                    thumbnail_cache::store_mesh(&asset, &directory, size, &key, &bytes)?;
                }
                Ok::<_, String>(())
            })()
        } else {
            Ok(())
        };
        if let Some(shared) = shared.filter(|_| !cancelled.load(Ordering::Acquire)) {
            let image = ("image/webp".into(), bytes);
            if valid_shared_image(size, &image) {
                let mut reader = image::ImageReader::with_format(
                    Cursor::new(&image.1),
                    image::ImageFormat::WebP,
                );
                let mut limits = image::Limits::default();
                limits.max_image_width = Some(size);
                limits.max_image_height = Some(size);
                limits.max_alloc = Some(8 * 1024 * 1024);
                reader.limits(limits);
                if reader.decode().is_ok() {
                    shared.publish(&asset, size, &image);
                }
            }
        }
        local
    })
    .await
}

pub(super) async fn read_folder(
    app: tauri::AppHandle,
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
        let Ok(folder) = fs::canonicalize(&path) else {
            return Ok(None);
        };
        validate_file_path(&folder)?;
        let desktop = app.state::<Desktop>();
        let shared = matching_shared_scope(&desktop, &path, &folder)
            .is_some()
            .then_some(&*desktop);
        Ok(folder_image(
            &state,
            &folder,
            size,
            persist,
            cache_folder.as_deref(),
            cancelled,
            shared,
        )
        .map(data_url))
    })
    .await
}

pub(super) async fn read_render_frame(
    app: tauri::AppHandle,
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
        let actual = fs::canonicalize(&path).map_err(|error| error.to_string())?;
        // The sequence always uses the source frame. Asset-library cover overrides
        // and shell icon fallbacks can show something different from the render.
        let asset = unindexed_asset(clean_path(&actual), &actual, ext, "texture");
        let scope = matching_shared_scope(&app.state::<Desktop>(), &path, &actual);
        shared_image(&asset, scope, size, cancelled, |reporter| {
            let (directory, legacy) =
                explorer_cache_directories(&state.root, persist, cache_folder.as_deref())?;
            read_local_image(
                &asset,
                directory.as_deref(),
                legacy.as_deref(),
                size,
                persist,
                || record_cache_read(reporter, CacheReadSource::Local, cancelled),
            )
        })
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
    scope: Option<ExplorerSharedCacheScope>,
) -> Result<Option<(String, Vec<u8>)>, String> {
    validate_file_path(path)?;
    if cancelled.load(Ordering::Acquire) || !path.is_file() {
        return Ok(None);
    }
    let Some((ext, kind)) = file_kind(path) else {
        #[cfg(windows)]
        if shell_thumbnail_candidate(path) {
            let ext = path
                .extension()
                .unwrap_or_default()
                .to_string_lossy()
                .to_ascii_lowercase();
            let asset = explorer_asset(clean_path(path), path, ext, "shell", None);
            return shared_image(&asset, scope, size, cancelled, |_| {
                Ok(shell_thumbnail(path, size, cancelled))
            });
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
    }
    let unindexed;
    let asset = if let Some((asset, _)) = &library {
        asset
    } else {
        unindexed = unindexed_asset(canonical, path, ext, kind);
        &unindexed
    };
    shared_image(asset, scope, size, cancelled, |reporter| {
        if let Some(image) = library
            .as_ref()
            .and_then(|(_, directory)| read_library_cache(asset, directory, size))
        {
            return Ok(Some(image));
        }
        thumbnail(asset, &state.root, size, persist, cache_folder, cancelled, reporter)
    })
}

fn shared_image(
    asset: &Asset,
    scope: Option<ExplorerSharedCacheScope>,
    size: u32,
    cancelled: &AtomicBool,
    read_local: impl FnOnce(Option<&CacheReadReporter>) -> Result<Option<(String, Vec<u8>)>, String>,
) -> Result<Option<(String, Vec<u8>)>, String> {
    let reporter = scope.as_ref().and_then(|scope| scope.cache_reads.clone());
    let shared = scope.and_then(|scope| SharedExplorerThumbnail::new(scope, asset));
    if let Some(image) = shared.as_ref().and_then(|cache| cache.read(size)) {
        record_cache_read(reporter.as_ref(), CacheReadSource::Shared, cancelled);
        return Ok(Some(image));
    }
    let image = read_local(reporter.as_ref())?;
    if let (Some(cache), Some(image)) = (shared, image.as_ref()) {
        if !cancelled.load(Ordering::Acquire) {
            cache.publish(asset, size, image);
        }
    }
    Ok(image)
}

fn record_cache_read(reporter: Option<&CacheReadReporter>, source: CacheReadSource, cancelled: &AtomicBool) {
    if let Some(reporter) = reporter.filter(|_| !cancelled.load(Ordering::Acquire)) {
        reporter.record(CacheReadKind::ExplorerThumbnail, source);
    }
}

fn folder_image(
    state: &AppState,
    folder: &Path,
    size: u32,
    persist: bool,
    cache_folder: Option<&str>,
    cancelled: &AtomicBool,
    desktop: Option<&Desktop>,
) -> Option<(String, Vec<u8>)> {
    let cover = |candidates: Vec<(u8, PathBuf)>| {
        candidates
            .into_iter()
            .take(FOLDER_PREVIEW_ATTEMPTS)
            .take_while(|_| !cancelled.load(Ordering::Acquire))
            .find_map(|(_, candidate)| {
                let path = plain_canonical_path(&candidate, false)?;
                let shared =
                    desktop.and_then(|desktop| matching_shared_scope(desktop, &candidate, &path));
                read_file_image(state, &path, size, persist, cache_folder, cancelled, shared)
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
    reporter: Option<&CacheReadReporter>,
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
        || record_cache_read(reporter, CacheReadSource::Local, cancelled),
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
    on_cache_hit: impl FnOnce(),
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
                on_cache_hit();
                return Ok(Some(image));
            }
        }
    }
    if persist {
        thumbnail_cache::read_or_generate_preferring_observed(
            asset,
            directory.ok_or("无法创建文件浏览缩略图缓存")?,
            size,
            || None,
            on_cache_hit,
        )
    } else {
        thumbnail_cache::read_or_generate_transient_observed(asset, directory, size, on_cache_hit)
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
    fn explorer_promotes_existing_thumbnails_and_reuses_them_through_another_mount() {
        let scratch = tempfile::tempdir().unwrap();
        let local = scratch.path().join("local-cache");
        let shared = scratch.path().join("team-cache");
        let originals = scratch.path().join("originals");
        let other_mount = scratch.path().join("other-mount");
        for directory in [&local, &shared, &originals, &other_mount] {
            fs::create_dir(directory).unwrap();
        }
        let path = originals.join("Texture.png");
        let alias = other_mount.join("texture.png");
        image::RgbImage::new(320, 160).save(&path).unwrap();
        fs::hard_link(&path, &alias).unwrap();
        let asset = |path: &Path| unindexed_asset(clean_path(path), path, "png".into(), "texture");
        let scope = |team: &str| ExplorerSharedCacheScope {
            root: shared.clone(),
            team_id: team.into(),
            connection_generation: 0,
            cache_reads: None,
            unc_path: r"\\nas.invalid\materials\texture.png".into(),
            excluded: Vec::new(),
        };
        let cancelled = AtomicBool::new(false);
        let source = asset(&path);
        let expected = thumbnail(&source, &local, 128, true, None, &cancelled, None).unwrap();
        assert!(expected.is_some());
        assert!(!shared.join(".nexus").exists());
        assert_eq!(
            shared_image(&source, Some(scope("team")), 128, &cancelled, |reporter| {
                thumbnail(&source, &local, 128, false, None, &cancelled, reporter)
            })
            .unwrap(),
            expected
        );
        let viewer = asset(&alias);
        assert_ne!(viewer.id, source.id);
        assert_eq!(
            shared_image(&viewer, Some(scope("team")), 128, &cancelled, |_| {
                panic!("shared preview should bypass local decoding")
            })
            .unwrap(),
            expected
        );
        assert_eq!(
            shared_image(
                &viewer,
                Some(scope("another-team")),
                128,
                &cancelled,
                |_| Ok(None)
            )
            .unwrap(),
            None
        );

        let mut personal_cover = viewer.clone();
        personal_cover.kind = "cover".into();
        personal_cover.thumbnail = Some(clean_path(&alias));
        assert!(SharedExplorerThumbnail::new(scope("team"), &personal_cover).is_none());
        fs::write(alias, b"updated source").unwrap();
        assert!(SharedExplorerThumbnail::new(scope("team"), &viewer)
            .unwrap()
            .read(128)
            .is_none());
    }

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
        let transient = folder_image(&state, &folder, 128, false, None, &cancelled, None).unwrap();
        assert!(!data.path().join(CACHE_DIR).exists());
        let thumbnail = folder_image(&state, &folder, 128, true, None, &cancelled, None).unwrap();
        assert_eq!(transient, thumbnail);
        let file_thumbnail = read_file_image(&state, &cover, 128, true, None, &cancelled, None)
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
        let fallback = read_file_image(&state, &regular, 128, true, None, &cancelled, None)
            .unwrap()
            .unwrap();
        assert_eq!(
            folder_image(&state, &folder, 128, true, None, &cancelled, None),
            Some(fallback)
        );
        fs::remove_file(regular).unwrap();
        let nested_cover = fs::canonicalize(nested.join("preview.png")).unwrap();
        let nested_thumbnail =
            read_file_image(&state, &nested_cover, 128, true, None, &cancelled, None)
                .unwrap()
                .unwrap();
        assert_eq!(
            folder_image(&state, &folder, 128, true, None, &cancelled, None),
            Some(nested_thumbnail)
        );
        fs::remove_file(nested_cover).unwrap();
        assert!(folder_image(&state, &folder, 128, true, None, &cancelled, None).is_none());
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
        let transient = thumbnail(&asset, data.path(), 128, false, None, &cancelled, None)
            .unwrap()
            .unwrap();
        assert!(!data.path().join(CACHE_DIR).exists());
        let image = thumbnail(&asset, data.path(), 128, true, None, &cancelled, None)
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
            thumbnail(&asset, data.path(), 128, false, None, &cancelled, None).unwrap(),
            Some(image)
        );
    }
}

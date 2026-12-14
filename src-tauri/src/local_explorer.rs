use crate::{
    folder_browser, launch_folder_location, reveal_path,
    team_desktop::cache_health::{CacheReadKind, CacheReadReporter, CacheReadSource},
};
use serde::{Deserialize, Serialize};
use std::{
    borrow::Cow,
    collections::{HashMap, HashSet, VecDeque},
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, LazyLock, Mutex,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::Manager;
use url::Url;

mod index_rebuild;
mod material_cache;
#[cfg(windows)]
mod open_with;
mod places;

#[tauri::command]
pub(crate) async fn local_explorer_places(app: tauri::AppHandle) -> Result<places::Places, String> {
    places::list(&app)
}

#[tauri::command]
pub(crate) async fn local_explorer_drive_details(
    path: String,
) -> Result<places::DriveDetails, String> {
    places::drive_details(path).await
}

const PAGE_SIZE: usize = 250;
const TREE_COMPLETION_LIMIT: usize = 12;
pub(super) const MAX_ENTRIES: usize = 20_000;
const READ_TIMEOUT: Duration = Duration::from_secs(8);
const MATERIAL_READ_TIMEOUT: Duration = Duration::from_secs(78);
const MATERIAL_SCAN_BUDGET: Duration = Duration::from_secs(70);
const MATERIAL_REBUILD_TIMEOUT: Duration = Duration::from_secs(300);
const MATERIAL_REBUILD_SCAN_BUDGET: Duration = Duration::from_secs(270);
const MATERIAL_INDEX_CATALOG_TIMEOUT: Duration = Duration::from_secs(12);
const MATERIAL_DIRECTORY_LIMIT: usize = 8192;
const MATERIAL_DIRECTORY_DEPTH: usize = 32;
const MATERIAL_MAX_ENTRIES: usize = 100_000;
const MATERIAL_SCAN_ENTRY_LIMIT: usize = MATERIAL_MAX_ENTRIES * 2;
const DIRECTORY_TTL: Duration = Duration::from_secs(5);
const MATERIAL_DIRECTORY_TTL: Duration = Duration::from_secs(120);
const MAX_CACHED_DIRECTORIES: usize = 8;
const MAX_CACHED_ENTRIES: usize = 120_000;
static DIRECTORIES: LazyLock<DirectoryCache> = LazyLock::new(DirectoryCache::default);
static MATERIAL_READ_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
static MATERIAL_REBUILD_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
static MATERIAL_INDEX_CATALOG_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
static SHARED_LISTING_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(4);
const SHARED_LISTING_TIMEOUT: Duration = Duration::from_secs(4);
const TREE_READ_TIMEOUT: Duration = Duration::from_secs(5);
static TREE_READ_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);

enum Address {
    Path(PathBuf),
    #[cfg(windows)]
    Host(String),
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum MaterialIndexScope {
    Local,
    Team,
}

impl MaterialIndexScope {
    fn missing_folder(self) -> &'static str {
        match self {
            Self::Local => "请选择已开启缓存的文件夹",
            Self::Team => "请选择团队可共享的 NAS 文件夹",
        }
    }
}

pub(crate) fn shell_folder_address(value: &str) -> Option<String> {
    // The shell command appends a dot segment so a drive root's backslash
    // cannot escape the closing command-line quote.
    let value = value.strip_suffix(r"\.").unwrap_or(value);
    match parse_address(value).ok()? {
        Address::Path(path) => path.into_os_string().into_string().ok(),
        #[cfg(windows)]
        Address::Host(host) => Some(host),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LocalFileListing {
    directory: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    directory_stamp: Option<String>,
    parent: Option<String>,
    selected_path: Option<String>,
    entries: Vec<LocalFile>,
    #[serde(skip_serializing_if = "Option::is_none")]
    matched_entries: Option<Vec<LocalFile>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    material_format_counts: Option<HashMap<String, usize>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    material_file_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    material_has_subfolders: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    material_name_collisions: Option<MaterialNameCollisions>,
    #[serde(skip_serializing_if = "Option::is_none")]
    material_from_disk: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    material_from_shared_cache: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    material_from_team_index: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    material_cache_incomplete: Option<bool>,
    total: usize,
    offset: usize,
    previous_offset: Option<usize>,
    next_offset: Option<usize>,
    truncated: bool,
}

#[derive(Serialize)]
struct MaterialNameCollisions {
    files: Vec<usize>,
    sequences: Vec<usize>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalFile {
    name: String,
    path: String,
    is_directory: bool,
    size: Option<u64>,
    modified: Option<u64>,
    created: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    team_asset_id: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LocalFileSelection {
    entries: Vec<SelectionEntry>,
    total: usize,
    truncated: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SelectionEntry {
    name: String,
    path: String,
    is_directory: bool,
    size: Option<u64>,
}

#[derive(Clone, Copy, Default, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ListingOrder {
    #[serde(default)]
    sort_by: SortBy,
    #[serde(default)]
    descending: bool,
    date_groups: Option<[u64; 4]>,
}

#[derive(Clone, Copy, Default, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum SortBy {
    #[default]
    Name,
    Date,
    Created,
    Type,
    Size,
}

#[derive(Clone, Copy, Default)]
struct ListingPage<'a> {
    offset: Option<usize>,
    order: ListingOrder,
    query: Option<&'a str>,
    project_filter: Option<&'a ProjectFileFilter>,
    formats: Option<&'a [String]>,
    material_filter: Option<&'a ActiveMaterialFilter>,
    material_facets: bool,
    remembered_path: Option<&'a str>,
    locate_paths: Option<&'a [String]>,
    include_located: bool,
    show_hidden: bool,
    material_depth: MaterialDepth,
    material_from_disk: bool,
    material_from_shared_cache: bool,
    material_from_team_index: bool,
    material_cache_only: bool,
    material_cache_write: Option<&'a material_cache::WriteTicket>,
}

#[derive(Clone, Copy, Default, Eq, Hash, PartialEq)]
enum MaterialDepth {
    #[default]
    Current,
    Through(u8),
    All,
}

impl MaterialDepth {
    fn from_ipc(include_subfolders: Option<bool>, depth: Option<u8>) -> Result<Self, String> {
        if !include_subfolders.unwrap_or_default() {
            return Ok(Self::Current);
        }
        match depth {
            None => Ok(Self::All),
            Some(levels @ 1..=3) => Ok(Self::Through(levels)),
            Some(_) => Err("子文件夹层级必须为 1 至 3".into()),
        }
    }

    fn recursive(self) -> bool {
        self != Self::Current
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MaterialDirectoryFilter {
    paths: Option<Vec<String>>,
    exclude_paths: Option<Vec<String>>,
    #[serde(default)]
    recent_only: bool,
    #[serde(default)]
    files_only: bool,
    kind: Option<String>,
    include_formats: Option<Vec<String>>,
    exclude_formats: Option<Vec<String>>,
}

struct ActiveMaterialFilter {
    paths: Option<HashSet<String>>,
    exclude_paths: Option<HashSet<String>>,
    modified_since: Option<u64>,
    files_only: bool,
    kind: Option<String>,
    include_formats: Vec<String>,
    exclude_formats: Vec<String>,
}

impl MaterialDirectoryFilter {
    fn activate(self) -> Result<ActiveMaterialFilter, String> {
        if [self.paths.as_ref(), self.exclude_paths.as_ref()]
            .into_iter()
            .flatten()
            .any(|paths| paths.len() > MAX_ENTRIES)
        {
            return Err("素材筛选文件数量超过限制".into());
        }
        let path_keys = |paths: Vec<String>| {
            paths
                .iter()
                .filter(|path| path.len() <= 32_768)
                .filter_map(|path| locate_path_input(path))
                .collect()
        };
        if self.kind.as_deref().is_some_and(|kind| {
            !matches!(
                kind,
                "model"
                    | "scene"
                    | "material"
                    | "texture"
                    | "video"
                    | "audio"
                    | "bim"
                    | "cad"
                    | "script"
                    | "other"
            )
        }) {
            return Err("素材类型无效".into());
        }
        Ok(ActiveMaterialFilter {
            paths: self.paths.map(path_keys),
            exclude_paths: self.exclude_paths.map(path_keys),
            modified_since: self.recent_only.then(|| {
                epoch_millis(SystemTime::now())
                    .unwrap_or_default()
                    .saturating_sub(7 * 24 * 60 * 60 * 1000)
            }),
            files_only: self.files_only,
            kind: self.kind,
            include_formats: normalized_formats(self.include_formats)?.unwrap_or_default(),
            exclude_formats: normalized_formats(self.exclude_formats)?.unwrap_or_default(),
        })
    }
}

impl ActiveMaterialFilter {
    fn matches(&self, entry: &LocalFile, physical: bool) -> bool {
        self.matches_path_and_date(entry, physical)
            && (entry.is_directory
                || (self.kind.is_none()
                    && self.include_formats.is_empty()
                    && self.exclude_formats.is_empty())
                || self.matches_format(&material_extension(entry)))
    }

    fn matches_format(&self, extension: &str) -> bool {
        self.kind
            .as_deref()
            .is_none_or(|kind| material_kind(extension) == kind)
            && (self.include_formats.is_empty()
                || self
                    .include_formats
                    .iter()
                    .any(|format| format == extension))
            && !self
                .exclude_formats
                .iter()
                .any(|format| format == extension)
    }

    fn matches_path_and_date(&self, entry: &LocalFile, _physical: bool) -> bool {
        if entry.is_directory {
            return !self.files_only;
        }
        self.paths
            .as_ref()
            .is_none_or(|paths| paths.contains(&locate_path_key(Path::new(&entry.path))))
            && self
                .exclude_paths
                .as_ref()
                .is_none_or(|paths| !paths.contains(&locate_path_key(Path::new(&entry.path))))
            && self.modified_since.is_none_or(|start| {
                let modified = entry.modified.or_else(|| {
                    #[cfg(not(windows))]
                    if _physical {
                        return fs::symlink_metadata(&entry.path)
                            .ok()?
                            .modified()
                            .ok()
                            .and_then(epoch_millis);
                    }
                    None
                });
                modified.is_some_and(|time| time >= start)
            })
    }
}

fn material_extension(entry: &LocalFile) -> String {
    Path::new(&entry.name)
        .extension()
        .and_then(|value| value.to_str())
        .filter(|value| value.len() <= 16 && value.bytes().all(|unit| unit.is_ascii_alphanumeric()))
        .unwrap_or_default()
        .to_ascii_lowercase()
}

fn material_kind(extension: &str) -> &'static str {
    match extension {
        "skp" | "usdz" => "model",
        "aep" | "nk" => "scene",
        "avif" | "heic" | "heif" | "jxl" => "texture",
        "mxf" => "video",
        "aif" | "ogg" => "audio",
        _ => nexus_core::kind(extension).unwrap_or("other"),
    }
}

#[derive(serde::Deserialize)]
pub(crate) struct ProjectFileFilter {
    #[serde(default)]
    name: String,
    #[serde(default)]
    extensions: Vec<String>,
}

impl ProjectFileFilter {
    fn validated(mut self) -> Result<Option<Self>, String> {
        self.name = self.name.trim().to_lowercase();
        if self.name.chars().count() > 96
            || self.name.chars().any(char::is_control)
            || self.extensions.len() > 12
        {
            return Err("项目筛选内容超过限制".into());
        }
        for value in &mut self.extensions {
            *value = value.trim().trim_start_matches('.').to_ascii_lowercase();
            if value.is_empty()
                || value.len() > 16
                || !value.bytes().all(|unit| unit.is_ascii_alphanumeric())
            {
                return Err("文件扩展名格式无效".into());
            }
        }
        Ok((!self.name.is_empty() || !self.extensions.is_empty()).then_some(self))
    }

    fn matches(&self, file: &LocalFile) -> bool {
        file.is_directory
            || ((self.name.is_empty() || matches_query(file, &self.name))
                && (self.extensions.is_empty() || matches_formats(file, &self.extensions)))
    }
}

fn matches_formats(file: &LocalFile, formats: &[String]) -> bool {
    file.is_directory
        || Path::new(&file.name)
            .extension()
            .and_then(|value| value.to_str())
            .is_some_and(|extension| {
                formats
                    .iter()
                    .any(|allowed| extension.eq_ignore_ascii_case(allowed))
            })
}

fn normalized_formats(formats: Option<Vec<String>>) -> Result<Option<Vec<String>>, String> {
    let Some(mut formats) = formats else {
        return Ok(None);
    };
    if formats.len() > 96 {
        return Err("格式筛选数量超过限制".into());
    }
    for value in &mut formats {
        *value = value.trim().trim_start_matches('.').to_ascii_lowercase();
        if value.is_empty()
            || value.len() > 16
            || !value.bytes().all(|unit| unit.is_ascii_alphanumeric())
        {
            return Err("文件扩展名格式无效".into());
        }
    }
    formats.sort_unstable();
    formats.dedup();
    Ok(Some(formats))
}

impl LocalFile {
    fn folder(name: String, path: String) -> Self {
        Self {
            name,
            path,
            is_directory: true,
            size: None,
            modified: None,
            created: None,
            team_asset_id: None,
        }
    }

    fn set_details(&mut self, metadata: fs::Metadata) {
        self.size = (!self.is_directory && metadata.is_file()).then(|| metadata.len());
        self.modified = metadata.modified().ok().and_then(epoch_millis);
        self.created = metadata.created().ok().and_then(epoch_millis);
    }
}

fn epoch_millis(time: SystemTime) -> Option<u64> {
    u64::try_from(time.duration_since(UNIX_EPOCH).ok()?.as_millis()).ok()
}

pub(crate) fn directory_stamp(time: SystemTime) -> Option<String> {
    // Keep the full filesystem precision across the JavaScript boundary.
    Some(time.duration_since(UNIX_EPOCH).ok()?.as_nanos().to_string())
}

#[cfg(windows)]
pub(crate) fn visible_windows_entry(metadata: &fs::Metadata, show_hidden: bool) -> bool {
    use std::os::windows::fs::MetadataExt;
    use windows::Win32::Storage::FileSystem::{FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_SYSTEM};

    let attributes = metadata.file_attributes();
    attributes & FILE_ATTRIBUTE_SYSTEM.0 == 0
        && (show_hidden || attributes & FILE_ATTRIBUTE_HIDDEN.0 == 0)
}

struct DirectorySnapshot {
    entries: Vec<LocalFile>,
    material_depth: MaterialDepth,
    truncated: bool,
    modified: Option<SystemTime>,
    created: Instant,
}

impl DirectorySnapshot {
    fn is_fresh(&self, scope: DirectoryScope) -> bool {
        let ttl = if scope.material_depth.recursive() && !self.truncated {
            MATERIAL_DIRECTORY_TTL
        } else {
            DIRECTORY_TTL
        };
        self.created.elapsed() < ttl
    }
}

#[derive(Clone, Eq, Hash, PartialEq)]
struct DirectoryKey {
    path: PathBuf,
    scope: DirectoryScope,
}

#[derive(Clone, Copy, Default, Eq, Hash, PartialEq)]
struct DirectoryScope {
    show_hidden: bool,
    material_depth: MaterialDepth,
}

impl DirectoryScope {
    fn immediate(show_hidden: bool) -> Self {
        Self {
            show_hidden,
            material_depth: MaterialDepth::Current,
        }
    }
}

#[derive(Default)]
struct DirectoryCacheState {
    directories: VecDeque<(DirectoryKey, Arc<DirectorySnapshot>)>,
    scanning: HashMap<DirectoryKey, u64>,
    revision: u64,
}

#[derive(Default)]
struct DirectoryCache(Mutex<DirectoryCacheState>);

impl DirectoryCache {
    fn get(&self, path: &Path, scope: DirectoryScope) -> Option<Arc<DirectorySnapshot>> {
        let mut state = self.0.lock().ok()?;
        state
            .directories
            .retain(|(key, snapshot)| snapshot.is_fresh(key.scope));
        let index = state
            .directories
            .iter()
            .position(|(key, _)| key.path == path && key.scope == scope)
            .or_else(|| {
                if !matches!(scope.material_depth, MaterialDepth::Through(_)) {
                    return None;
                }
                let full_scope = DirectoryScope {
                    material_depth: MaterialDepth::All,
                    ..scope
                };
                state.directories.iter().position(|(key, snapshot)| {
                    key.path == path && key.scope == full_scope && !snapshot.truncated
                })
            })?;
        let stored = state.directories.remove(index)?;
        let snapshot = Arc::clone(&stored.1);
        state.directories.push_back(stored);
        Some(snapshot)
    }

    fn invalidate(&self, path: &Path) {
        let path = PathBuf::from(locate_path_key(path));
        if let Ok(mut state) = self.0.lock() {
            let unchanged = |key: &DirectoryKey| {
                let cached = PathBuf::from(locate_path_key(&key.path));
                cached != path
                    && (!key.scope.material_depth.recursive()
                        || !(path.starts_with(&cached) || cached.starts_with(&path)))
            };
            state.directories.retain(|(key, _)| unchanged(key));
            state.scanning.retain(|key, _| unchanged(key));
        }
    }

    fn begin(&self, path: &Path, scope: DirectoryScope) -> DirectoryScan<'_> {
        let key = DirectoryKey {
            path: path.to_owned(),
            scope,
        };
        let revision = self.0.lock().ok().map(|mut state| {
            state.revision += 1;
            let revision = state.revision;
            state.scanning.insert(key.clone(), revision);
            revision
        });
        DirectoryScan {
            cache: self,
            key,
            revision,
        }
    }
}

struct DirectoryScan<'a> {
    cache: &'a DirectoryCache,
    key: DirectoryKey,
    revision: Option<u64>,
}

impl DirectoryScan<'_> {
    fn store(&self, snapshot: Arc<DirectorySnapshot>, cancelled: &AtomicBool) {
        let Ok(mut state) = self.cache.0.lock() else {
            return;
        };
        if self.revision.is_none()
            || state.scanning.get(&self.key).copied() != self.revision
            || cancelled.load(Ordering::Acquire)
        {
            return;
        }
        state
            .directories
            .retain(|(key, cached)| *key != self.key && cached.is_fresh(key.scope));
        let mut entries = snapshot.entries.len()
            + state
                .directories
                .iter()
                .map(|(_, cached)| cached.entries.len())
                .sum::<usize>();
        while state.directories.len() >= MAX_CACHED_DIRECTORIES || entries > MAX_CACHED_ENTRIES {
            let Some((_, evicted)) = state.directories.pop_front() else {
                break;
            };
            entries -= evicted.entries.len();
        }
        state.directories.push_back((self.key.clone(), snapshot));
    }
}

impl Drop for DirectoryScan<'_> {
    fn drop(&mut self) {
        if let Ok(mut state) = self.cache.0.lock() {
            if state.scanning.get(&self.key).copied() == self.revision {
                state.scanning.remove(&self.key);
            }
        }
    }
}

#[tauri::command]
pub(crate) async fn list_local_files(
    app: tauri::AppHandle,
    address: Option<String>,
    offset: Option<usize>,
    refresh: Option<bool>,
    order: Option<ListingOrder>,
    query: Option<String>,
    project_filter: Option<ProjectFileFilter>,
    formats: Option<Vec<String>>,
    material_filter: Option<MaterialDirectoryFilter>,
    material_facets: Option<bool>,
    material_subfolders: Option<bool>,
    material_subfolder_depth: Option<u8>,
    material_cache_folder: Option<String>,
    material_prefer_live: Option<bool>,
    material_cache_only: Option<bool>,
    live_listing: Option<bool>,
    material_index_scope: Option<MaterialIndexScope>,
    team_id: Option<String>,
    remembered_path: Option<String>,
    show_hidden: Option<bool>,
    locate_paths: Option<Vec<String>>,
    include_located: Option<bool>,
) -> Result<LocalFileListing, String> {
    let order = order.unwrap_or_default();
    let query = normalized_query(query);
    let formats = normalized_formats(formats)?;
    let material_filter = material_filter
        .map(MaterialDirectoryFilter::activate)
        .transpose()?;
    let material_facets = material_facets.unwrap_or_default();
    let material_depth = MaterialDepth::from_ipc(material_subfolders, material_subfolder_depth)?;
    let material_subfolders = material_depth.recursive();
    let cache_only = material_cache_only.unwrap_or_default();
    let refresh = refresh.unwrap_or_default() && !cache_only;
    let material_prefer_live = material_prefer_live.unwrap_or_default();
    let rebuild_material_index = refresh && material_prefer_live && material_subfolders;
    if material_index_scope.is_some() && !rebuild_material_index {
        return Err("请选择要更新的文件夹索引".into());
    }
    let cache_missing = if material_subfolders {
        "没有可用的子文件夹索引缓存"
    } else {
        "没有可用的文件夹索引缓存"
    };
    let project_filter = project_filter
        .map(ProjectFileFilter::validated)
        .transpose()?
        .flatten();
    let remembered_path = remembered_path.filter(|path| path.len() <= 32_768);
    let locate_paths = locate_paths.map(validated_locate_paths).transpose()?;
    let include_located = include_located.unwrap_or(false) && material_facets;
    let show_hidden = cfg!(windows) && show_hidden.unwrap_or_default();
    let Some(address) = address.filter(|value| !value.trim().is_empty()) else {
        if cache_only {
            return Err(cache_missing.into());
        }
        if rebuild_material_index {
            return Err(material_index_scope
                .unwrap_or(MaterialIndexScope::Local)
                .missing_folder()
                .into());
        }
        let drives = folder_browser::root_listing(&app)?;
        return finish_listing(
            None,
            None,
            None,
            drives
                .folders
                .into_iter()
                .map(|folder| LocalFile::folder(folder.name, folder.path))
                .collect(),
            false,
            &AtomicBool::new(false),
            ListingPage {
                offset,
                order,
                query: query.as_deref(),
                locate_paths: locate_paths.as_deref(),
                show_hidden,
                ..ListingPage::default()
            },
        );
    };
    let address = parse_address(&address)?;
    let scope = DirectoryScope {
        show_hidden,
        material_depth,
    };
    if rebuild_material_index {
        return rebuild_selected_material_index(
            &app,
            address,
            material_cache_folder,
            show_hidden,
            material_index_scope,
            team_id,
        )
        .await;
    }
    let allow_team_index = cache_only || (material_subfolders && !material_prefer_live);
    // Forced refreshes also update an explicitly configured local index.
    let lookup = if live_listing.unwrap_or_default() && !cache_only && !refresh {
        FolderListing::Live(None)
    } else {
        lookup_folder_listing(
            &app,
            &address,
            material_cache_folder,
            scope,
            refresh,
            cache_only,
            cache_only || material_subfolders || (cfg!(windows) && offset.is_some()),
            locate_paths.as_deref().unwrap_or_default(),
            allow_team_index,
        )
        .await
    };
    let cache_write = match lookup {
        FolderListing::Cached(snapshot, source) => {
            let Address::Path(path) = &address else {
                return Err("缓存文件夹路径无效".into());
            };
            let page = ListingPage {
                offset,
                order,
                query: query.as_deref(),
                project_filter: project_filter.as_ref(),
                formats: formats.as_deref(),
                material_filter: material_filter.as_ref(),
                material_facets,
                remembered_path: remembered_path.as_deref(),
                locate_paths: locate_paths.as_deref(),
                include_located,
                show_hidden,
                material_depth,
                material_from_disk: source == SnapshotSource::Disk,
                material_from_shared_cache: source == SnapshotSource::Shared,
                material_from_team_index: source == SnapshotSource::TeamIndex,
                material_cache_only: cache_only,
                material_cache_write: None,
            };
            let cancelled = AtomicBool::new(false);
            let mut listing = if matches!(
                source,
                SnapshotSource::Disk | SnapshotSource::Shared | SnapshotSource::TeamIndex
            ) {
                material_snapshot_page(path, &snapshot, &cancelled, page)?
            } else {
                directory_page(path, &snapshot, None, &cancelled, page)?
            };
            if source == SnapshotSource::IncompleteDiskWrite {
                listing.material_cache_incomplete = Some(true);
            }
            return Ok(listing);
        }
        FolderListing::Live(_) if cache_only => return Err(cache_missing.into()),
        FolderListing::Live(target) => target.and_then(material_cache::WriteTarget::begin),
    };
    if refresh {
        if let Address::Path(path) = &address {
            DIRECTORIES.invalidate(path);
        }
    }
    let locate_live =
        material_subfolders && locate_paths.as_ref().is_some_and(|paths| !paths.is_empty());
    read_file_listing(
        material_subfolders
            || cache_write
                .as_ref()
                .is_some_and(|ticket| ticket.depth().recursive()),
        move |cancelled| {
            let page = ListingPage {
                offset,
                order,
                query: query.as_deref(),
                project_filter: project_filter.as_ref(),
                formats: formats.as_deref(),
                material_filter: material_filter.as_ref(),
                material_facets,
                remembered_path: remembered_path.as_deref(),
                locate_paths: locate_paths.as_deref(),
                include_located,
                show_hidden,
                material_depth,
                material_cache_write: cache_write.as_ref(),
                ..ListingPage::default()
            };
            match address {
                Address::Path(path) => {
                    list_path(&path, refresh || locate_live, &DIRECTORIES, cancelled, page)
                }
                #[cfg(windows)]
                Address::Host(host) => list_shares(&host, cancelled, page),
            }
        },
    )
    .await
}

async fn rebuild_selected_material_index(
    app: &tauri::AppHandle,
    address: Address,
    configured: Option<String>,
    show_hidden: bool,
    index_scope: Option<MaterialIndexScope>,
    team_id: Option<String>,
) -> Result<LocalFileListing, String> {
    let scope = DirectoryScope {
        show_hidden,
        material_depth: MaterialDepth::All,
    };
    let team_only = matches!(index_scope, Some(MaterialIndexScope::Team));
    let missing_folder = index_scope
        .unwrap_or(MaterialIndexScope::Local)
        .missing_folder();
    let local = if team_only {
        None
    } else {
        let material_cache::Lookup::Write(local) =
            lookup_material_cache(app, &address, configured, scope, true, true).await
        else {
            return Err(missing_folder.into());
        };
        Some(local)
    };
    let Address::Path(path) = address else {
        return Err(missing_folder.into());
    };
    let shared = if index_scope.is_none() {
        lookup_shared_listing(app, &path, scope, true)
            .await
            .0
            .map(|cache| cache.target(MaterialDepth::All, true))
    } else {
        None
    };

    let app = app.clone();
    folder_browser::read_with_slots(
        &MATERIAL_REBUILD_SLOTS,
        MATERIAL_REBUILD_TIMEOUT,
        move |cancelled| {
            if team_only {
                return rebuild_team_material_index(
                    &app,
                    &path,
                    show_hidden,
                    team_id.as_deref(),
                    cancelled,
                    None,
                );
            }
            let target =
                material_cache::WriteTarget::combine(local, shared).ok_or("文件列表缓存不可用")?;
            let ticket = target.begin().ok_or("文件列表缓存不可用")?;
            let listing =
                rebuild_material_index(&path, show_hidden, &ticket, cancelled, || Ok(()))?;
            DIRECTORIES.invalidate(&path);
            Ok(listing)
        },
    )
    .await
}

#[tauri::command]
pub(crate) async fn start_team_folder_index_rebuild(
    app: tauri::AppHandle,
    address: String,
    team_id: String,
    show_hidden: Option<bool>,
) -> Result<index_rebuild::Progress, String> {
    let Address::Path(path) = parse_address(&address)? else {
        return Err(MaterialIndexScope::Team.missing_folder().into());
    };
    if uuid::Uuid::parse_str(&team_id).is_err() {
        return Err("团队工作空间已切换，请重新更新索引".into());
    }
    let show_hidden = cfg!(windows) && show_hidden.unwrap_or_default();
    index_rebuild::start(
        &MATERIAL_REBUILD_SLOTS,
        MATERIAL_REBUILD_TIMEOUT,
        move |job| {
            rebuild_team_material_index(
                &app,
                &path,
                show_hidden,
                Some(&team_id),
                job.cancelled(),
                Some(job),
            )
            .map(|_| ())
        },
    )
}

#[tauri::command]
pub(crate) fn team_folder_index_rebuild_status(
    id: String,
) -> Result<index_rebuild::Progress, String> {
    index_rebuild::status(&id)
}

#[tauri::command]
pub(crate) fn cancel_team_folder_index_rebuild(
    id: String,
) -> Result<index_rebuild::Progress, String> {
    index_rebuild::cancel(&id)
}

#[tauri::command]
pub(crate) async fn local_explorer_list_shared_indexes(
    app: tauri::AppHandle,
    team_id: String,
) -> Result<material_cache::SharedIndexCatalog, String> {
    folder_browser::read_with_slots(
        &MATERIAL_INDEX_CATALOG_SLOTS,
        MATERIAL_INDEX_CATALOG_TIMEOUT,
        move |cancelled| {
            let desktop = app
                .try_state::<crate::team_desktop::Desktop>()
                .ok_or("请选择团队工作空间")?;
            let (root, current_team, generation) = desktop
                .explorer_shared_index_root()
                .ok_or("请选择团队共享缓存位置，并确认已信任该位置")?;
            if current_team != team_id {
                return Err("团队工作空间已切换，请重新读取索引列表".into());
            }
            let catalog =
                material_cache::list_shared_indexes(&root, &team_id, cancelled, |path| {
                    let scope = desktop.explorer_shared_cache_scope(Path::new(path))?;
                    (scope.team_id == team_id
                        && scope.root == root
                        && scope.connection_generation == generation)
                        .then_some(scope)
                })?;
            if desktop.explorer_shared_index_root() != Some((root, current_team, generation)) {
                return Err("团队共享缓存设置已更改，请重新读取索引列表".into());
            }
            Ok(catalog)
        },
    )
    .await
}

fn rebuild_team_material_index(
    app: &tauri::AppHandle,
    path: &Path,
    show_hidden: bool,
    team_id: Option<&str>,
    cancelled: &AtomicBool,
    progress: Option<&index_rebuild::Rebuild>,
) -> Result<LocalFileListing, String> {
    check_cancelled(cancelled)?;
    let desktop = app
        .try_state::<crate::team_desktop::Desktop>()
        .ok_or("请选择团队工作空间")?;
    let selected = desktop
        .explorer_shared_cache_scope(path)
        .ok_or("请选择团队可共享的 NAS 文件夹，并确认已信任团队共享缓存位置")?;
    if team_id.is_some_and(|team_id| team_id != selected.team_id) {
        return Err("团队工作空间已切换，请重新更新索引".into());
    }
    let ticket = material_cache::SharedCache::new(selected.clone(), show_hidden)
        .target(MaterialDepth::All, true)
        .begin()
        .ok_or("文件列表缓存不可用")?;
    check_cancelled(cancelled)?;
    ticket.verify_shared_source(path)?;
    let listing = rebuild_material_index_with_scan(
        path,
        show_hidden,
        &ticket,
        cancelled,
        progress,
        &selected.excluded,
        || {
            let changed = "团队共享缓存设置已更改，请重新更新索引";
            desktop
                .with_explorer_shared_cache_scope(path, |current| {
                    if current.team_id != selected.team_id
                        || current.connection_generation != selected.connection_generation
                        || current.root != selected.root
                        || current.unc_path != selected.unc_path
                        || current.excluded != selected.excluded
                    {
                        return Err(changed.into());
                    }
                    match progress {
                        Some(progress) => progress.publish(),
                        None => check_cancelled(cancelled),
                    }
                })
                .ok_or(changed)?
        },
    )?;
    DIRECTORIES.invalidate(path);
    Ok(listing)
}

fn rebuild_material_index(
    path: &Path,
    show_hidden: bool,
    ticket: &material_cache::WriteTicket,
    cancelled: &AtomicBool,
    validate_scope: impl FnOnce() -> Result<(), String>,
) -> Result<LocalFileListing, String> {
    rebuild_material_index_with_scan(path, show_hidden, ticket, cancelled, None, &[], || {
        validate_scope()?;
        check_cancelled(cancelled)
    })
}

fn rebuild_material_index_with_scan(
    path: &Path,
    show_hidden: bool,
    ticket: &material_cache::WriteTicket,
    cancelled: &AtomicBool,
    progress: Option<&index_rebuild::Rebuild>,
    excluded: &[String],
    before_publish: impl FnOnce() -> Result<(), String>,
) -> Result<LocalFileListing, String> {
    check_cancelled(cancelled)?;
    let metadata = fs::metadata(path).map_err(location_error)?;
    if !metadata.is_dir() {
        return Err("请选择文件夹".into());
    }
    let snapshot = scan_directory(
        path,
        metadata.modified().ok(),
        DirectoryScope {
            show_hidden,
            material_depth: MaterialDepth::All,
        },
        ScanMode::Rebuild { progress, excluded },
        ticket.uses_shared(),
        cancelled,
    )?;
    if snapshot.truncated {
        return Err("文件夹读取不完整，无法更新索引".into());
    }
    if let Some(progress) = progress {
        progress.prepare()?;
    }
    let listing = material_snapshot_page(
        path,
        &snapshot,
        cancelled,
        ListingPage {
            show_hidden,
            material_facets: true,
            material_depth: MaterialDepth::All,
            material_from_disk: ticket.has_local(),
            material_from_shared_cache: ticket.uses_shared() && !ticket.has_local(),
            ..ListingPage::default()
        },
    )?;
    ticket.save_rebuild(path, &snapshot, cancelled, before_publish)?;
    Ok(listing)
}

enum FolderListing {
    Cached(Arc<DirectorySnapshot>, SnapshotSource),
    Live(Option<material_cache::WriteTarget>),
}

#[derive(PartialEq)]
enum SnapshotSource {
    Disk,
    Shared,
    Memory,
    IncompleteDiskWrite,
    TeamIndex,
}

async fn lookup_folder_listing(
    app: &tauri::AppHandle,
    address: &Address,
    configured: Option<String>,
    scope: DirectoryScope,
    refresh: bool,
    cache_only: bool,
    allow_memory: bool,
    locate_paths: &[String],
    allow_team_index: bool,
) -> FolderListing {
    let Address::Path(path) = address else {
        return FolderListing::Live(None);
    };
    let (local, shared) = tokio::join!(
        lookup_material_cache(app, address, configured, scope, refresh, !cache_only),
        lookup_shared_listing(app, path, scope, refresh),
    );
    let (shared_cache, shared_snapshot, reporter) = shared;
    let contains_located = |snapshot: &DirectorySnapshot| {
        locate_paths.is_empty()
            || listing_has_located_paths(
                &material_snapshot_entries(path, snapshot, scope.material_depth),
                locate_paths,
            )
    };
    let (local_snapshot, local_target) = match local {
        material_cache::Lookup::Hit(snapshot) => (Some(snapshot), None),
        material_cache::Lookup::Write(target) => (None, Some(target)),
        material_cache::Lookup::Unavailable => (None, None),
    };
    if let Some(snapshot) = shared_snapshot.filter(contains_located) {
        let snapshot = Arc::new(snapshot);
        if let Some(reporter) = &reporter {
            reporter.record(CacheReadKind::FolderListing, CacheReadSource::Shared);
        }
        if snapshot.material_depth == MaterialDepth::All {
            if let Some(target) = local_target {
                let _ = save_cached_listing(target, path, Arc::clone(&snapshot)).await;
            }
        } else if let (Some(local), Some(shared)) = (local_snapshot, shared_cache) {
            let target = shared.target(local.material_depth, false);
            let _ = save_cached_listing(target, path, Arc::new(local)).await;
        }
        return FolderListing::Cached(snapshot, SnapshotSource::Shared);
    }
    if let Some(snapshot) = local_snapshot {
        let snapshot = Arc::new(snapshot);
        if let Some(reporter) = &reporter {
            reporter.record(CacheReadKind::FolderListing, CacheReadSource::Local);
        }
        if let Some(shared) = shared_cache {
            let target = shared.target(snapshot.material_depth, false);
            let _ = save_cached_listing(target, path, Arc::clone(&snapshot)).await;
        }
        return FolderListing::Cached(snapshot, SnapshotSource::Disk);
    }
    if refresh {
        return FolderListing::Live(local_target);
    }
    if allow_memory || shared_cache.is_some() {
        let memory_scope = if local_target.is_some() {
            DirectoryScope {
                material_depth: MaterialDepth::All,
                ..scope
            }
        } else {
            scope
        };
        if let Some(snapshot) = DIRECTORIES.get(path, memory_scope).filter(|snapshot| {
            (!snapshot.truncated || (!cache_only && !scope.material_depth.recursive()))
                && contains_located(snapshot)
        }) {
            let local_write = local_target.is_some();
            let target = material_cache::WriteTarget::combine(
                local_target,
                shared_cache.map(|cache| cache.target(snapshot.material_depth, false)),
            );
            let saved = if let Some(target) = target.filter(|_| !snapshot.truncated) {
                save_cached_listing(target, path, Arc::clone(&snapshot)).await
            } else {
                false
            };
            let source = if local_write && !saved {
                SnapshotSource::IncompleteDiskWrite
            } else {
                SnapshotSource::Memory
            };
            return FolderListing::Cached(snapshot, source);
        }
    }
    // The old team index only contains indexed material. Return it for browsing
    // without claiming a full physical snapshot or opening a cache write.
    if allow_team_index && !scope.show_hidden {
        if let Some(snapshot) = cached_team_folder_listing(app, path)
            .await
            .filter(contains_located)
        {
            return FolderListing::Cached(Arc::new(snapshot), SnapshotSource::TeamIndex);
        }
    }
    let depth = if local_target.is_some() {
        MaterialDepth::All
    } else {
        scope.material_depth
    };
    FolderListing::Live(material_cache::WriteTarget::combine(
        local_target,
        shared_cache.map(|cache| cache.target(depth, false)),
    ))
}

async fn lookup_shared_listing(
    app: &tauri::AppHandle,
    path: &Path,
    scope: DirectoryScope,
    refresh: bool,
) -> (
    Option<material_cache::SharedCache>,
    Option<DirectorySnapshot>,
    Option<CacheReadReporter>,
) {
    if !cfg!(windows) {
        return (None, None, None);
    }
    let app = app.clone();
    let path = path.to_owned();
    let prepare = move |path: &Path| {
        app.try_state::<crate::team_desktop::Desktop>()
            .and_then(|desktop| desktop.explorer_shared_cache_scope(path))
            .map(|scope_data| material_cache::SharedCache::new(scope_data, scope.show_hidden))
    };
    if refresh {
        let cache = tauri::async_runtime::spawn_blocking(move || prepare(&path))
            .await
            .ok()
            .flatten();
        let reporter = cache
            .as_ref()
            .and_then(material_cache::SharedCache::read_reporter);
        return (cache, None, reporter);
    }
    let prepared = Arc::new(Mutex::new(None));
    let worker = Arc::clone(&prepared);
    let (cache, snapshot) =
        folder_browser::read_with_slots(&SHARED_LISTING_SLOTS, SHARED_LISTING_TIMEOUT, move |_| {
            let cache = prepare(&path);
            // Keep the confirmed scope available if reading the SMB snapshot times out.
            if let Ok(mut reporter) = worker.lock() {
                *reporter = cache
                    .as_ref()
                    .and_then(material_cache::SharedCache::read_reporter);
            }
            let snapshot = cache
                .as_ref()
                .and_then(|cache| cache.read(&path, scope.material_depth));
            Ok((cache, snapshot))
        })
        .await
        .unwrap_or((None, None));
    let reporter = prepared
        .lock()
        .ok()
        .and_then(|mut reporter| reporter.take());
    (cache, snapshot, reporter)
}

async fn save_cached_listing(
    target: material_cache::WriteTarget,
    path: &Path,
    snapshot: Arc<DirectorySnapshot>,
) -> bool {
    let path = path.to_owned();
    folder_browser::read_with_slots(
        &SHARED_LISTING_SLOTS,
        SHARED_LISTING_TIMEOUT,
        move |cancelled| {
            let ticket = target.begin().ok_or("文件列表缓存不可用")?;
            ticket.save(&path, &snapshot, cancelled)
        },
    )
    .await
    .is_ok()
}

async fn cached_team_folder_listing(
    app: &tauri::AppHandle,
    path: &Path,
) -> Option<DirectorySnapshot> {
    let app = app.clone();
    let path = path.to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let desktop = app.try_state::<crate::team_desktop::Desktop>()?;
        let seed = desktop.cached_folder_listing_seed(&path)?;
        Some(team_folder_snapshot(seed))
    })
    .await
    .ok()?
}

fn team_folder_snapshot(seed: crate::team_desktop::CachedFolderListingSeed) -> DirectorySnapshot {
    let mut entries = Vec::with_capacity(seed.folders.len() + seed.files.len());
    entries.extend(seed.folders.into_iter().filter_map(|path| {
        Some(LocalFile::folder(
            path.file_name()?.to_str()?.to_owned(),
            path.to_str()?.to_owned(),
        ))
    }));
    entries.extend(seed.files.into_iter().filter_map(|file| {
        Some(LocalFile {
            name: file.name,
            path: file.path.into_os_string().into_string().ok()?,
            is_directory: false,
            size: Some(file.size),
            modified: Some(file.modified),
            created: None,
            team_asset_id: Some(file.team_asset_id),
        })
    }));
    sort_entries(&mut entries);
    DirectorySnapshot {
        entries,
        material_depth: MaterialDepth::All,
        truncated: false,
        modified: None,
        created: Instant::now(),
    }
}

fn listing_has_located_paths(entries: &[LocalFile], paths: &[String]) -> bool {
    paths.is_empty()
        || locate_rows(paths, entries.iter().enumerate(), &AtomicBool::new(false))
            .is_ok_and(|matched| matched.len() == paths.iter().collect::<HashSet<_>>().len())
}

async fn lookup_material_cache(
    app: &tauri::AppHandle,
    address: &Address,
    configured: Option<String>,
    scope: DirectoryScope,
    refresh: bool,
    allow_write: bool,
) -> material_cache::Lookup {
    let Some(configured) = configured else {
        return material_cache::Lookup::Unavailable;
    };
    let Address::Path(path) = address else {
        return material_cache::Lookup::Unavailable;
    };
    let Ok(root) = app.path().app_data_dir() else {
        return material_cache::Lookup::Unavailable;
    };
    let path = path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        material_cache::prepare(
            root,
            &configured,
            &path,
            scope.show_hidden,
            refresh,
            allow_write
                && !matches!(scope.material_depth, MaterialDepth::Through(_))
                && (refresh || scope.material_depth.recursive()),
        )
    })
    .await
    .unwrap_or(material_cache::Lookup::Unavailable)
}

pub(crate) fn material_cache_usage(root: &Path, folder: &str, clear: bool) -> Result<u64, String> {
    let result = material_cache::usage(root, folder, clear);
    if clear {
        if let Ok(Address::Path(path)) = parse_address(folder) {
            DIRECTORIES.invalidate(&path);
            if let Some(network) = crate::team_network_paths::folder_unc(&path) {
                DIRECTORIES.invalidate(Path::new(&network.text()));
            }
        }
    }
    result
}

async fn read_file_listing<T: Send + 'static>(
    material_subfolders: bool,
    read: impl FnOnce(&AtomicBool) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    if material_subfolders {
        folder_browser::read_with_slots(&MATERIAL_READ_SLOTS, MATERIAL_READ_TIMEOUT, read).await
    } else {
        folder_browser::read_location(READ_TIMEOUT, read).await
    }
}

#[cfg(windows)]
pub(crate) fn invalidate_local_file_parent(path: &Path) {
    if let Some(parent) = path.parent() {
        DIRECTORIES.invalidate(parent);
    }
}

fn normalized_query(query: Option<String>) -> Option<String> {
    query
        .map(|value| value.trim().to_lowercase())
        .filter(|value| !value.is_empty())
}

fn matches_query(entry: &LocalFile, query: &str) -> bool {
    entry.name.to_lowercase().contains(query)
}

#[tauri::command]
pub(crate) async fn local_explorer_tree_children(
    path: String,
    show_hidden: Option<bool>,
    active_child: Option<String>,
    prefix: Option<String>,
    refresh: Option<bool>,
) -> Result<Vec<folder_browser::FolderEntry>, String> {
    let address = parse_address(&path)?;
    if prefix.as_ref().is_some_and(|value| {
        value.chars().count() > 255
            || value.contains(['\\', '/'])
            || value.chars().any(char::is_control)
    }) {
        return Err("请输入有效的文件夹名称".into());
    }
    let prefix = prefix.map(|value| value.to_lowercase());
    let active_child = active_child.and_then(|path| match parse_address(&path).ok()? {
        Address::Path(path) => Some(path),
        #[cfg(windows)]
        Address::Host(_) => None,
    });
    let show_hidden = cfg!(windows) && show_hidden.unwrap_or_default();
    folder_browser::read_with_slots(&TREE_READ_SLOTS, TREE_READ_TIMEOUT, move |cancelled| {
        match address {
            Address::Path(path) => read_tree_children(
                &path,
                show_hidden,
                refresh.unwrap_or_default(),
                active_child.as_deref(),
                prefix.as_deref(),
                &DIRECTORIES,
                cancelled,
            ),
            #[cfg(windows)]
            Address::Host(host) => {
                let (mut shares, _) = read_shares(&host, cancelled)?;
                sort_entries(&mut shares);
                Ok(tree_entries(
                    &shares,
                    active_child.as_deref(),
                    prefix.as_deref(),
                    || None,
                ))
            }
        }
    })
    .await
}

fn read_tree_children(
    directory: &Path,
    show_hidden: bool,
    refresh: bool,
    active_child: Option<&Path>,
    prefix: Option<&str>,
    cache: &DirectoryCache,
    cancelled: &AtomicBool,
) -> Result<Vec<folder_browser::FolderEntry>, String> {
    let metadata = fs::metadata(directory).map_err(location_error)?;
    if !metadata.is_dir() {
        return Err("请选择文件夹".into());
    }
    let snapshot = directory_snapshot(
        directory,
        metadata.modified().ok(),
        refresh,
        DirectoryScope::immediate(show_hidden),
        cache,
        false,
        cancelled,
    )?;
    check_cancelled(cancelled)?;
    Ok(tree_entries(
        &snapshot.entries,
        active_child,
        prefix,
        || {
            if !snapshot.truncated || cancelled.load(Ordering::Acquire) {
                return None;
            }
            direct_tree_child(directory, active_child?, show_hidden)
        },
    ))
}

fn tree_entries(
    entries: &[LocalFile],
    active_child: Option<&Path>,
    prefix: Option<&str>,
    include_beyond_snapshot: impl FnOnce() -> Option<folder_browser::FolderEntry>,
) -> Vec<folder_browser::FolderEntry> {
    let folder_from_entry = |entry: &LocalFile| folder_browser::FolderEntry {
        name: entry.name.clone(),
        path: entry.path.clone(),
    };
    let directories = || entries.iter().filter(|entry| entry.is_directory);
    if let Some(prefix) = prefix {
        return directories()
            .filter(|entry| entry.name.to_lowercase().starts_with(prefix))
            .take(TREE_COMPLETION_LIMIT)
            .map(folder_from_entry)
            .collect();
    }
    let mut folders: Vec<_> = directories()
        .take(PAGE_SIZE)
        .map(folder_from_entry)
        .collect();
    let Some(active_child) = active_child else {
        return folders;
    };
    let active_path = nexus_core::clean_path(active_child);
    let matches_active = |path: &str| {
        same_entry(
            nexus_core::clean_path(Path::new(path)).trim_end_matches(['\\', '/']),
            active_path.trim_end_matches(['\\', '/']),
        )
    };
    if folders.iter().any(|folder| matches_active(&folder.path)) {
        return folders;
    }
    let selected = directories()
        .skip(PAGE_SIZE)
        .find(|entry| matches_active(&entry.path))
        .map(folder_from_entry)
        .or_else(include_beyond_snapshot);
    if let Some(selected) = selected {
        if folders.len() == PAGE_SIZE {
            folders.pop();
        }
        folders.push(selected);
        folders.sort_by_cached_key(|folder| (folder.name.to_lowercase(), folder.name.clone()));
    }
    folders
}

fn direct_tree_child(
    directory: &Path,
    active_child: &Path,
    _show_hidden: bool,
) -> Option<folder_browser::FolderEntry> {
    let parent = nexus_core::clean_path(active_child.parent()?);
    let directory_name = nexus_core::clean_path(directory);
    if !same_entry(
        parent.trim_end_matches(['\\', '/']),
        directory_name.trim_end_matches(['\\', '/']),
    ) {
        return None;
    }
    let name = active_child.file_name()?.to_str()?;
    let candidate = directory.join(name);
    validate_file_path(&candidate).ok()?;
    let metadata = fs::symlink_metadata(&candidate).ok()?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_DIRECTORY;
        if !visible_windows_entry(&metadata, _show_hidden)
            || metadata.file_attributes() & FILE_ATTRIBUTE_DIRECTORY.0 == 0
        {
            return None;
        }
    }
    #[cfg(not(windows))]
    if !metadata.is_dir() && !(metadata.is_symlink() && candidate.is_dir()) {
        return None;
    }
    Some(folder_browser::FolderEntry {
        name: name.to_owned(),
        path: candidate.to_str()?.to_owned(),
    })
}

#[tauri::command]
pub(crate) async fn local_explorer_selection(
    app: tauri::AppHandle,
    address: String,
    query: Option<String>,
    project_filter: Option<ProjectFileFilter>,
    formats: Option<Vec<String>>,
    material_filter: Option<MaterialDirectoryFilter>,
    material_subfolders: Option<bool>,
    material_subfolder_depth: Option<u8>,
    material_cache_folder: Option<String>,
    material_from_team_index: Option<bool>,
    material_from_shared_cache: Option<bool>,
    live_listing: Option<bool>,
    show_hidden: Option<bool>,
) -> Result<LocalFileSelection, String> {
    let address = parse_address(&address)?;
    let query = normalized_query(query);
    let formats = normalized_formats(formats)?;
    let material_filter = material_filter
        .map(MaterialDirectoryFilter::activate)
        .transpose()?;
    let project_filter = project_filter
        .map(ProjectFileFilter::validated)
        .transpose()?
        .flatten();
    let scope = DirectoryScope {
        show_hidden: cfg!(windows) && show_hidden.unwrap_or_default(),
        material_depth: MaterialDepth::from_ipc(material_subfolders, material_subfolder_depth)?,
    };
    let recursive = scope.material_depth.recursive();
    let lookup = if live_listing.unwrap_or_default() {
        FolderListing::Live(None)
    } else if material_from_shared_cache.unwrap_or(false) {
        let Address::Path(path) = &address else {
            return Err("团队文件夹路径无效".into());
        };
        let snapshot = lookup_shared_listing(&app, path, scope, false)
            .await
            .1
            .ok_or("团队共享列表缓存已不可用，请刷新后重新选择")?;
        FolderListing::Cached(Arc::new(snapshot), SnapshotSource::Shared)
    } else if material_from_team_index.unwrap_or(false) {
        let Address::Path(path) = &address else {
            return Err("团队文件夹路径无效".into());
        };
        let snapshot = cached_team_folder_listing(&app, path)
            .await
            .ok_or("团队索引已不可用，请刷新后重新选择")?;
        FolderListing::Cached(Arc::new(snapshot), SnapshotSource::TeamIndex)
    } else {
        lookup_folder_listing(
            &app,
            &address,
            material_cache_folder,
            scope,
            false,
            false,
            recursive,
            &[],
            recursive,
        )
        .await
    };
    let cache_write = match lookup {
        FolderListing::Cached(snapshot, source) => {
            let Address::Path(path) = &address else {
                return Err("缓存文件夹路径无效".into());
            };
            let physical = matches!(
                source,
                SnapshotSource::Memory | SnapshotSource::IncompleteDiskWrite
            );
            let entries = material_snapshot_entries(path, &snapshot, scope.material_depth);
            return collect_selection(
                &entries,
                snapshot.truncated,
                query.as_deref(),
                project_filter.as_ref(),
                formats.as_deref(),
                material_filter.as_ref(),
                physical,
                &AtomicBool::new(false),
            );
        }
        FolderListing::Live(target) => target.and_then(material_cache::WriteTarget::begin),
    };
    read_file_listing(recursive, move |cancelled| match address {
        Address::Path(path) => {
            let metadata = fs::metadata(&path).map_err(location_error)?;
            if !metadata.is_dir() {
                return Err("请选择文件夹".into());
            }
            let snapshot = directory_snapshot(
                &path,
                metadata.modified().ok(),
                cache_write.is_some(),
                DirectoryScope {
                    material_depth: cache_write
                        .as_ref()
                        .map_or(scope.material_depth, material_cache::WriteTicket::depth),
                    ..scope
                },
                &DIRECTORIES,
                cache_write
                    .as_ref()
                    .is_some_and(material_cache::WriteTicket::uses_shared),
                cancelled,
            )?;
            let selection = collect_selection(
                &material_snapshot_entries(&path, &snapshot, scope.material_depth),
                snapshot.truncated,
                query.as_deref(),
                project_filter.as_ref(),
                formats.as_deref(),
                material_filter.as_ref(),
                true,
                cancelled,
            )?;
            if let Some(ticket) = cache_write {
                let _ = ticket.save_browse(&path, &snapshot, cancelled);
            }
            Ok(selection)
        }
        #[cfg(windows)]
        Address::Host(host) => {
            let (entries, truncated) = read_shares(&host, cancelled)?;
            collect_selection(
                &entries,
                truncated,
                query.as_deref(),
                None,
                None,
                None,
                false,
                cancelled,
            )
        }
    })
    .await
}

fn collect_selection(
    entries: &[LocalFile],
    truncated: bool,
    query: Option<&str>,
    project_filter: Option<&ProjectFileFilter>,
    formats: Option<&[String]>,
    material_filter: Option<&ActiveMaterialFilter>,
    physical: bool,
    cancelled: &AtomicBool,
) -> Result<LocalFileSelection, String> {
    let mut selected = Vec::new();
    for entry in entries {
        check_cancelled(cancelled)?;
        if query.is_some_and(|query| !matches_query(entry, query))
            || project_filter.is_some_and(|filter| !filter.matches(entry))
            || formats.is_some_and(|formats| !matches_formats(entry, formats))
            || material_filter.is_some_and(|filter| !filter.matches(entry, physical))
        {
            continue;
        }
        let size = if cfg!(not(windows)) && physical && !entry.is_directory {
            fs::symlink_metadata(&entry.path)
                .ok()
                .filter(fs::Metadata::is_file)
                .map(|metadata| metadata.len())
        } else {
            entry.size
        };
        selected.push(SelectionEntry {
            name: entry.name.clone(),
            path: entry.path.clone(),
            is_directory: entry.is_directory,
            size,
        });
    }
    Ok(LocalFileSelection {
        total: selected.len(),
        entries: selected,
        truncated,
    })
}

#[tauri::command]
pub(crate) async fn open_local_file(path: String) -> Result<(), String> {
    let Address::Path(path) = parse_address(&path)? else {
        return Err("请在文件列表中选择要打开的文件".into());
    };
    folder_browser::read_location(READ_TIMEOUT, move |cancelled| {
        let target = resolve_local_file(&path)?;
        check_cancelled(cancelled)?;
        if launches_program(&target) {
            return reveal_path(&nexus_core::clean_path(&path));
        }
        open_in_default_app(&target)
    })
    .await
}

#[tauri::command]
pub(crate) async fn open_local_file_with(
    window: tauri::Window,
    path: String,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        let Address::Path(path) = parse_address(&path)? else {
            return Err("请在文件列表中选择要打开的文件".into());
        };
        let target = folder_browser::read_location(READ_TIMEOUT, move |cancelled| {
            let target = resolve_local_file(&path)?;
            check_cancelled(cancelled)?;
            Ok(target)
        })
        .await?;

        let (send, receive) = tokio::sync::oneshot::channel();
        let source = window.clone();
        window
            .run_on_main_thread(move || {
                let result = source
                    .hwnd()
                    .map_err(|error| error.to_string())
                    .and_then(|hwnd| open_with::show(hwnd, &target));
                let _ = send.send(result);
            })
            .map_err(|error| error.to_string())?;
        receive.await.map_err(|error| error.to_string())?
    }

    #[cfg(not(windows))]
    {
        let _ = (window, path);
        Err("打开方式目前仅支持 Windows".into())
    }
}

fn resolve_local_file(path: &Path) -> Result<PathBuf, String> {
    let target = fs::canonicalize(path).map_err(location_error)?;
    validate_file_path(&target)?;
    if !target.is_file() {
        return Err("请在文件列表中选择要打开的文件".into());
    }
    Ok(target)
}

#[tauri::command]
pub(crate) async fn reveal_local_file(path: String) -> Result<(), String> {
    let address = parse_address(&path)?;
    folder_browser::read_location(READ_TIMEOUT, move |cancelled| match address {
        #[cfg(windows)]
        Address::Host(host) => launch_folder_location(Path::new(&host)),
        Address::Path(path) => {
            let metadata = fs::metadata(&path).map_err(location_error)?;
            check_cancelled(cancelled)?;
            if metadata.is_dir() {
                launch_folder_location(&path)
            } else if metadata.is_file() {
                reveal_path(path.to_str().ok_or("文件路径无效")?)
            } else {
                Err("请选择普通文件或文件夹".into())
            }
        }
    })
    .await
}

fn parse_address(address: &str) -> Result<Address, String> {
    let address = address.trim();
    let address = address
        .strip_prefix('"')
        .and_then(|text| text.strip_suffix('"'))
        .unwrap_or(address);
    if address.is_empty() || address.len() > 32_768 || address.chars().any(char::is_control) {
        return Err("请输入完整的文件夹路径、文件路径或共享地址".into());
    }

    let path = if let Some((scheme, _)) = address.split_once("://") {
        if !["file", "smb"]
            .iter()
            .any(|value| scheme.eq_ignore_ascii_case(value))
        {
            return Err("请输入磁盘路径、共享路径、file:// 或 smb:// 地址".into());
        }
        let url = Url::parse(address).map_err(|_| "文件链接格式有误")?;
        if !url.username().is_empty()
            || url.password().is_some()
            || url.port().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err("文件链接需使用系统的共享访问权限及完整路径".into());
        }
        let url = if url.scheme() == "smb" {
            #[cfg(not(windows))]
            return Err("请先在系统中挂载 SMB 共享，再输入其本机路径".into());
            #[cfg(windows)]
            {
                let host = url.host_str().ok_or("请输入 SMB 服务器地址")?;
                let host = valid_host(host).ok_or("请输入有效的 SMB 服务器地址")?;
                if url.path().trim_matches('/').is_empty() {
                    return Ok(Address::Host(format!(r"\\{host}")));
                }
                Url::parse(&format!("file://{host}{}", url.path()))
                    .map_err(|_| "共享文件链接格式有误")?
            }
        } else {
            url
        };
        #[cfg(windows)]
        if url.path().trim_matches('/').is_empty() {
            if let Some(host) = url.host_str().and_then(valid_host) {
                return Ok(Address::Host(format!(r"\\{host}")));
            }
        }
        url.to_file_path().map_err(|_| "请输入完整的文件链接")?
    } else {
        #[cfg(windows)]
        {
            let mut path = address.replace('/', "\\");
            if path.len() == 2 && path.as_bytes()[0].is_ascii_alphabetic() && path.ends_with(':') {
                path.push('\\');
            }
            if let Some(host) = path
                .strip_prefix(r"\\")
                .and_then(|address| valid_host(address.trim_end_matches('\\')))
            {
                return Ok(Address::Host(format!(r"\\{host}")));
            }
            PathBuf::from(path)
        }
        #[cfg(not(windows))]
        PathBuf::from(address)
    };
    validate_file_path(&path)?;
    Ok(Address::Path(path))
}

#[cfg(windows)]
fn valid_host(host: &str) -> Option<&str> {
    (!host.is_empty()
        && host.len() <= 253
        && host.bytes().any(|c| c.is_ascii_alphanumeric())
        && host
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b'_')))
    .then_some(host)
}

pub(super) fn validate_file_path(path: &Path) -> Result<(), String> {
    folder_browser::validate_directory(path)
        .map_err(|_| "请输入磁盘或共享位置的完整路径".to_owned())?;
    if path.to_string_lossy().chars().any(char::is_control) {
        return Err("路径含有无效字符".into());
    }
    #[cfg(windows)]
    for component in path.components() {
        use std::path::{Component, Prefix};
        match component {
            Component::Prefix(prefix) => {
                if let Prefix::UNC(host, share) | Prefix::VerbatimUNC(host, share) = prefix.kind() {
                    let share = share.to_str().ok_or("共享名称无效")?;
                    if host.to_str().and_then(valid_host).is_none()
                        || invalid_windows_name(share)
                        || ["IPC$", "PIPE", "MAILSLOT"]
                            .iter()
                            .any(|name| share.eq_ignore_ascii_case(name))
                    {
                        return Err("请输入磁盘共享文件夹地址".into());
                    }
                }
            }
            Component::Normal(name) if name.to_str().is_none_or(invalid_windows_name) => {
                return Err("路径包含系统设备名或无效字符".into());
            }
            _ => {}
        }
    }
    Ok(())
}

#[cfg(windows)]
fn invalid_windows_name(name: &str) -> bool {
    if name.contains(['<', '>', ':', '"', '|', '?', '*', '/', '\\']) {
        return true;
    }
    let stem = name
        .split('.')
        .next()
        .unwrap_or(name)
        .trim_end()
        .to_ascii_uppercase();
    matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || ["COM", "LPT"].iter().any(|prefix| {
        stem.strip_prefix(prefix).is_some_and(|suffix| {
            matches!(
                suffix,
                "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
    })
}

fn check_cancelled(cancelled: &AtomicBool) -> Result<(), String> {
    if cancelled.load(Ordering::Acquire) {
        return Err("已结束目录读取".into());
    }
    Ok(())
}

fn location_error(error: std::io::Error) -> String {
    match error.kind() {
        std::io::ErrorKind::NotFound => "找不到此位置。请检查路径或共享服务器是否在线。".into(),
        std::io::ErrorKind::PermissionDenied => "没有访问此位置的权限。".into(),
        _ => format!("无法访问此位置：{error}"),
    }
}

fn parent_location(path: &Path) -> Option<String> {
    if let Some(parent) = path.parent().filter(|parent| parent.is_absolute()) {
        return parent.to_str().map(str::to_owned);
    }
    #[cfg(windows)]
    if let Some(std::path::Component::Prefix(prefix)) = path.components().next() {
        use std::path::Prefix;
        if let Prefix::UNC(host, _) | Prefix::VerbatimUNC(host, _) = prefix.kind() {
            return host.to_str().map(|host| format!(r"\\{host}"));
        }
    }
    None
}

fn same_entry(path: &str, selected: &str) -> bool {
    path == selected || (cfg!(windows) && path.to_lowercase() == selected.to_lowercase())
}

fn locate_path_key(path: &Path) -> String {
    #[cfg(windows)]
    return nexus_core::clean_path(path)
        .replace('/', "\\")
        .to_lowercase();
    #[cfg(not(windows))]
    path.to_string_lossy().into_owned()
}

fn locate_path_input(value: &str) -> Option<String> {
    let path = match parse_address(value).ok()? {
        Address::Path(path) => path,
        #[cfg(windows)]
        Address::Host(_) => return None,
    };
    if path.file_name().is_none()
        || path
            .components()
            .any(|part| part == std::path::Component::ParentDir)
    {
        return None;
    }
    Some(locate_path_key(&path))
}

fn validated_locate_paths(paths: Vec<String>) -> Result<Vec<String>, String> {
    if paths.len() > PAGE_SIZE {
        return Err(format!("一次最多定位 {PAGE_SIZE} 个原件"));
    }
    Ok(paths
        .iter()
        .filter_map(|path| locate_path_input(path))
        .collect())
}

fn list_path(
    path: &Path,
    refresh: bool,
    cache: &DirectoryCache,
    cancelled: &AtomicBool,
    page: ListingPage<'_>,
) -> Result<LocalFileListing, String> {
    let metadata = fs::metadata(path).map_err(location_error)?;
    let (directory, modified, selected) = if metadata.is_dir() {
        (path, metadata.modified().ok(), None)
    } else if metadata.is_file() {
        if page.locate_paths.is_some() {
            return Err("定位多个原件时需要提供所在文件夹".into());
        }
        let parent = path.parent().ok_or("找不到文件所在的文件夹")?;
        let modified = fs::metadata(parent)
            .map_err(location_error)?
            .modified()
            .ok();
        (parent, modified, Some((path, metadata)))
    } else {
        return Err("请选择普通文件或文件夹".into());
    };

    let cache_write = page.material_cache_write.filter(|_| selected.is_none());
    let snapshot = directory_snapshot(
        directory,
        modified,
        refresh || cache_write.is_some(),
        DirectoryScope {
            show_hidden: page.show_hidden,
            material_depth: cache_write
                .map_or(page.material_depth, material_cache::WriteTicket::depth),
        },
        cache,
        cache_write.is_some_and(material_cache::WriteTicket::uses_shared),
        cancelled,
    )?;
    if let Some(ticket) = cache_write {
        if snapshot.truncated {
            if let Some(saved) = ticket.previous(directory) {
                let mut listing = material_snapshot_page(
                    directory,
                    &saved,
                    cancelled,
                    ListingPage {
                        material_from_disk: true,
                        ..page
                    },
                )?;
                listing.material_cache_incomplete = Some(true);
                return Ok(listing);
            }
        }
        let mut listing = material_snapshot_page(directory, &snapshot, cancelled, page)?;
        if ticket.save_browse(directory, &snapshot, cancelled).is_err() && ticket.has_local() {
            listing.material_cache_incomplete = Some(true);
        }
        return Ok(listing);
    }
    directory_page(directory, &snapshot, selected, cancelled, page)
}

fn material_snapshot_entries<'a>(
    folder: &Path,
    snapshot: &'a DirectorySnapshot,
    depth: MaterialDepth,
) -> std::borrow::Cow<'a, [LocalFile]> {
    if depth == snapshot.material_depth {
        return std::borrow::Cow::Borrowed(&snapshot.entries);
    }
    let components = match depth {
        MaterialDepth::Current => 1,
        MaterialDepth::Through(levels) => usize::from(levels) + 1,
        MaterialDepth::All => return std::borrow::Cow::Borrowed(&snapshot.entries),
    };
    std::borrow::Cow::Owned(
        snapshot
            .entries
            .iter()
            .filter(|entry| {
                let path = Path::new(&entry.path);
                if entry.is_directory || components == 1 {
                    // The folder cards represent immediate children at every depth.
                    path.parent() == Some(folder)
                } else {
                    path.strip_prefix(folder).is_ok_and(|relative| {
                        relative.components().take(components + 1).count() <= components
                    })
                }
            })
            .cloned()
            .collect(),
    )
}

fn material_snapshot_page(
    folder: &Path,
    snapshot: &DirectorySnapshot,
    cancelled: &AtomicBool,
    page: ListingPage<'_>,
) -> Result<LocalFileListing, String> {
    let entries = material_snapshot_entries(folder, snapshot, page.material_depth);
    let mut listing = page_listing(
        folder.to_str().map(str::to_owned),
        parent_location(folder),
        None,
        &entries,
        snapshot.truncated,
        cancelled,
        page,
    )?;
    listing.directory_stamp = snapshot.modified.and_then(directory_stamp);
    Ok(listing)
}

fn directory_snapshot(
    directory: &Path,
    modified: Option<SystemTime>,
    refresh: bool,
    scope: DirectoryScope,
    cache: &DirectoryCache,
    skip_workspace_data: bool,
    cancelled: &AtomicBool,
) -> Result<Arc<DirectorySnapshot>, String> {
    if refresh {
        cache.invalidate(directory);
    } else if let Some(snapshot) = cache.get(directory, scope) {
        if snapshot.modified == modified {
            return Ok(snapshot);
        }
        cache.invalidate(directory);
    }

    let scan = cache.begin(directory, scope);
    let snapshot = Arc::new(scan_directory(
        directory,
        modified,
        scope,
        ScanMode::Browse,
        skip_workspace_data,
        cancelled,
    )?);
    scan.store(snapshot.clone(), cancelled);
    Ok(snapshot)
}

#[derive(Clone, Copy)]
enum ScanMode<'a> {
    Browse,
    Rebuild {
        progress: Option<&'a index_rebuild::Rebuild>,
        excluded: &'a [String],
    },
}

fn scan_directory(
    directory: &Path,
    modified: Option<SystemTime>,
    scope: DirectoryScope,
    mode: ScanMode<'_>,
    skip_workspace_data: bool,
    cancelled: &AtomicBool,
) -> Result<DirectorySnapshot, String> {
    #[cfg(windows)]
    use std::os::windows::fs::MetadataExt;
    #[cfg(windows)]
    use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_DIRECTORY;

    let mut entries = Vec::new();
    let mut truncated = false;
    let mut pending = VecDeque::from([(directory.to_owned(), 0)]);
    let start = Instant::now();
    let (budget, progress, excluded) = match mode {
        ScanMode::Browse => (MATERIAL_SCAN_BUDGET, None, &[][..]),
        ScanMode::Rebuild { progress, excluded } => {
            (MATERIAL_REBUILD_SCAN_BUDGET, progress, excluded)
        }
    };
    let rebuilding = matches!(mode, ScanMode::Rebuild { .. });
    let mut visited = 0;
    let mut directories = 1;
    let recurse = scope.material_depth.recursive()
        && fs::symlink_metadata(directory)
            .is_ok_and(|root| !crate::workspace_folder_move::link_or_reparse(&root));
    if scope.material_depth.recursive() && !recurse {
        truncated = true;
    }
    let entry_limit = if recurse {
        MATERIAL_MAX_ENTRIES
    } else {
        MAX_ENTRIES
    };
    'directories: while let Some((current, depth)) = pending.pop_front() {
        check_cancelled(cancelled)?;
        if recurse && start.elapsed() >= budget {
            truncated = true;
            break;
        }
        // Recheck a queued folder in case it changed since its parent was read.
        if depth > 0
            && !fs::symlink_metadata(&current).is_ok_and(|metadata| {
                metadata.is_dir() && !crate::workspace_folder_move::link_or_reparse(&metadata)
            })
        {
            truncated = true;
            continue;
        }
        check_cancelled(cancelled)?;
        let children = match fs::read_dir(&current) {
            Ok(children) => children,
            Err(error) if depth == 0 => return Err(location_error(error)),
            Err(_) => {
                truncated = true;
                continue;
            }
        };
        if let Some(progress) = progress {
            progress.scanned_folder();
        }
        for entry in children {
            check_cancelled(cancelled)?;
            if recurse {
                if visited >= MATERIAL_SCAN_ENTRY_LIMIT || start.elapsed() >= budget {
                    truncated = true;
                    break 'directories;
                }
                visited += 1;
            }
            let entry = match entry {
                Ok(entry) => entry,
                Err(error) if depth == 0 => return Err(location_error(error)),
                Err(_) => {
                    truncated = true;
                    continue;
                }
            };
            // Windows enumeration already supplied the metadata and reparse attributes.
            #[cfg(windows)]
            let Ok(metadata) = entry.metadata() else {
                truncated |= skip_workspace_data || rebuilding;
                continue;
            };
            #[cfg(windows)]
            if !visible_windows_entry(&metadata, scope.show_hidden) {
                continue;
            }
            let candidate = entry.path();
            let Some(path) = candidate.to_str() else {
                continue;
            };
            let Some(name) = candidate.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            if skip_workspace_data && name.eq_ignore_ascii_case(".nexus") {
                continue;
            }
            if !excluded.is_empty()
                && candidate
                    .strip_prefix(directory)
                    .ok()
                    .and_then(Path::to_str)
                    .is_some_and(|relative| material_cache::is_excluded(relative, excluded))
            {
                continue;
            }
            #[cfg(windows)]
            let (is_directory, can_descend) = {
                let directory = metadata.file_attributes() & FILE_ATTRIBUTE_DIRECTORY.0 != 0;
                (
                    directory,
                    directory && !crate::workspace_folder_move::link_or_reparse(&metadata),
                )
            };
            #[cfg(not(windows))]
            let Ok(kind) = entry.file_type() else {
                truncated |= skip_workspace_data || rebuilding;
                continue;
            };
            #[cfg(not(windows))]
            let (is_directory, can_descend) = (
                kind.is_dir() || (kind.is_symlink() && candidate.is_dir()),
                kind.is_dir(),
            );
            if recurse
                && can_descend
                && !matches!(scope.material_depth, MaterialDepth::Through(levels) if depth >= usize::from(levels))
            {
                if directories >= MATERIAL_DIRECTORY_LIMIT || depth >= MATERIAL_DIRECTORY_DEPTH {
                    truncated = true;
                } else {
                    pending.push_back((candidate.clone(), depth + 1));
                    directories += 1;
                }
            }
            if depth > 0 && is_directory {
                continue;
            }
            if entries.len() >= entry_limit {
                truncated = true;
                break 'directories;
            }
            let mut file = LocalFile {
                name: name.into(),
                path: path.into(),
                is_directory,
                size: None,
                modified: None,
                created: None,
                team_asset_id: None,
            };
            #[cfg(windows)]
            file.set_details(metadata);
            // A saved recursive view must show details even with its source offline.
            #[cfg(not(windows))]
            if scope.material_depth.recursive() {
                if let Ok(metadata) = entry.metadata() {
                    file.set_details(metadata);
                } else {
                    truncated |= skip_workspace_data || rebuilding;
                }
            }
            entries.push(file);
            if !is_directory {
                if let Some(progress) = progress {
                    progress.scanned_file();
                }
            }
        }
    }
    sort_entries(&mut entries);
    check_cancelled(cancelled)?;
    Ok(DirectorySnapshot {
        entries,
        material_depth: scope.material_depth,
        truncated,
        modified,
        created: Instant::now(),
    })
}

fn directory_page(
    directory: &Path,
    snapshot: &DirectorySnapshot,
    selected: Option<(&Path, fs::Metadata)>,
    cancelled: &AtomicBool,
    page: ListingPage<'_>,
) -> Result<LocalFileListing, String> {
    let parent = parent_location(directory);
    let entries = material_snapshot_entries(directory, snapshot, page.material_depth);
    let directory = directory.to_str().map(str::to_owned);
    let mut selected_path = None;
    if let Some((path, metadata)) = selected {
        selected_path = path.to_str();
        if let Some(selected) = selected_path.filter(|selected| {
            !entries
                .iter()
                .any(|entry| same_entry(&entry.path, selected))
        }) {
            // A direct file path remains selectable beyond the directory limit.
            // Keep that additional row local to this request.
            let mut entry = LocalFile {
                name: path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .ok_or("文件名无效")?
                    .into(),
                path: selected.into(),
                is_directory: false,
                size: None,
                modified: None,
                created: None,
                team_asset_id: None,
            };
            entry.set_details(metadata);
            let mut entries = entries.into_owned();
            entries.push(entry);
            return finish_listing(
                directory,
                parent,
                selected_path,
                entries,
                snapshot.truncated,
                cancelled,
                page,
            );
        }
    }
    let mut listing = page_listing(
        directory,
        parent,
        selected_path,
        &entries,
        snapshot.truncated,
        cancelled,
        page,
    )?;
    listing.directory_stamp = snapshot.modified.and_then(directory_stamp);
    Ok(listing)
}

fn sort_entries(entries: &mut [LocalFile]) {
    entries.sort_by_cached_key(|entry| {
        (
            !entry.is_directory,
            entry.name.to_lowercase(),
            entry.name.clone(),
        )
    });
}

fn finish_listing(
    directory: Option<String>,
    parent: Option<String>,
    selected_path: Option<&str>,
    mut entries: Vec<LocalFile>,
    truncated: bool,
    cancelled: &AtomicBool,
    page: ListingPage<'_>,
) -> Result<LocalFileListing, String> {
    sort_entries(&mut entries);
    page_listing(
        directory,
        parent,
        selected_path,
        &entries,
        truncated,
        cancelled,
        page,
    )
}

fn locate_rows<'a>(
    paths: &[String],
    rows: impl Iterator<Item = (usize, &'a LocalFile)>,
    cancelled: &AtomicBool,
) -> Result<Vec<usize>, String> {
    let mut matches: HashMap<&str, (usize, usize)> =
        paths.iter().map(|path| (path.as_str(), (0, 0))).collect();
    if matches.is_empty() {
        return Ok(Vec::new());
    }
    for (index, row) in rows {
        check_cancelled(cancelled)?;
        if row.is_directory {
            continue;
        }
        let key = locate_path_key(Path::new(&row.path));
        if let Some((count, match_index)) = matches.get_mut(key.as_str()) {
            *count += 1;
            *match_index = index;
        }
    }
    // Remove duplicates from the request and ignore ambiguous matches.
    Ok(paths
        .iter()
        .filter_map(|path| match matches.remove(path.as_str()) {
            Some((1, index)) => Some(index),
            _ => None,
        })
        .collect())
}

fn material_name_key(name: &str) -> Cow<'_, str> {
    if cfg!(windows) {
        Cow::Owned(name.to_lowercase())
    } else {
        Cow::Borrowed(name)
    }
}

fn material_sequence_key(name: &str) -> Option<(Cow<'_, str>, String, usize)> {
    let (prefix, extension, padding, _) = crate::render_sequences::sequence_name(Path::new(name))?;
    Some((material_name_key(prefix), extension, padding))
}

#[derive(Default)]
struct MaterialSequenceMatches<'a> {
    first_frames: HashMap<String, &'a str>,
    first_sequence_parent: Option<String>,
    duplicate: bool,
}

impl<'a> MaterialSequenceMatches<'a> {
    fn add(&mut self, path: &'a str) {
        if self.duplicate {
            return;
        }
        let Some(parent) = Path::new(path).parent().map(locate_path_key) else {
            return;
        };
        if self.first_sequence_parent.as_deref() == Some(parent.as_str()) {
            return;
        }
        let first = self.first_frames.entry(parent.clone()).or_insert(path);
        if !same_entry(first, path) {
            self.first_frames.remove(&parent);
            if self.first_sequence_parent.is_some() {
                self.duplicate = true;
                self.first_frames.clear();
            } else {
                self.first_sequence_parent = Some(parent);
            }
        }
    }
}

fn material_name_collisions<'a>(
    listed: &'a [LocalFile],
    entries: impl Iterator<Item = &'a LocalFile>,
    offset: usize,
    cancelled: &AtomicBool,
) -> Result<MaterialNameCollisions, String> {
    // Only count names that can be drawn on this page. The normal listing
    // already has the complete filtered in-memory set, so no I/O is needed.
    let listed_files = || listed.iter().filter(|entry| !entry.is_directory);
    let mut files: HashMap<_, (&str, bool)> = listed_files()
        .map(|entry| (material_name_key(&entry.name), (entry.path.as_str(), false)))
        .collect();
    let mut sequences: HashMap<_, MaterialSequenceMatches<'a>> = listed_files()
        .filter_map(|entry| material_sequence_key(&entry.name))
        .map(|key| (key, MaterialSequenceMatches::default()))
        .collect();
    let count_names = !files.is_empty();
    for entry in entries.filter(|entry| count_names && !entry.is_directory) {
        check_cancelled(cancelled)?;
        if let Some((first, duplicate)) = files.get_mut(&material_name_key(&entry.name)) {
            *duplicate = *duplicate || !same_entry(first, &entry.path);
        }
        if !sequences.is_empty() {
            if let Some(matches) =
                material_sequence_key(&entry.name).and_then(|key| sequences.get_mut(&key))
            {
                matches.add(&entry.path);
            }
        }
    }
    let mut collisions = MaterialNameCollisions {
        files: Vec::new(),
        sequences: Vec::new(),
    };
    for (index, entry) in listed
        .iter()
        .enumerate()
        .filter(|(_, entry)| !entry.is_directory)
    {
        if files
            .get(&material_name_key(&entry.name))
            .is_some_and(|(_, duplicate)| *duplicate)
        {
            collisions.files.push(offset + index);
        }
        if material_sequence_key(&entry.name)
            .and_then(|key| sequences.get(&key))
            .is_some_and(|matches| matches.duplicate)
        {
            collisions.sequences.push(offset + index);
        }
    }
    Ok(collisions)
}

fn page_listing(
    directory: Option<String>,
    parent: Option<String>,
    selected_path: Option<&str>,
    entries: &[LocalFile],
    truncated: bool,
    cancelled: &AtomicBool,
    page: ListingPage<'_>,
) -> Result<LocalFileListing, String> {
    let ListingPage {
        offset,
        order,
        query,
        project_filter,
        formats,
        material_filter,
        material_facets,
        material_depth,
        remembered_path,
        locate_paths,
        include_located,
        material_from_disk,
        material_from_shared_cache,
        material_from_team_index,
        material_cache_only,
        ..
    } = page;
    let physical = !material_from_disk
        && !material_from_shared_cache
        && !material_from_team_index
        && !material_cache_only;
    let material_has_subfolders =
        (material_facets && !material_depth.recursive() && directory.is_some())
            .then(|| entries.iter().any(|entry| entry.is_directory));
    let material_format_counts = if material_facets {
        let mut counts = HashMap::new();
        for entry in entries {
            check_cancelled(cancelled)?;
            if !entry.is_directory
                && query.is_none_or(|query| matches_query(entry, query))
                && project_filter.is_none_or(|filter| filter.matches(entry))
                && material_filter
                    .is_none_or(|filter| filter.matches_path_and_date(entry, physical))
            {
                *counts.entry(material_extension(entry)).or_default() += 1;
            }
        }
        Some(counts)
    } else {
        None
    };
    let sort = order != ListingOrder::default();
    let mut indices = (sort
        || query.is_some()
        || project_filter.is_some()
        || formats.is_some()
        || material_filter.is_some())
    .then(|| (0..entries.len()).collect::<Vec<_>>());
    if let Some(indices) = indices.as_mut() {
        let revealed = include_located.then(|| {
            locate_paths
                .unwrap_or_default()
                .iter()
                .map(String::as_str)
                .collect::<HashSet<_>>()
        });
        indices.retain(|&index| {
            let entry = &entries[index];
            (!entry.is_directory
                && revealed.as_ref().is_some_and(|paths| {
                    paths.contains(locate_path_key(Path::new(&entry.path)).as_str())
                }))
                || (query.is_none_or(|query| matches_query(entry, query))
                    && (project_filter.is_none_or(|filter| filter.matches(entry))
                        && formats.is_none_or(|formats| matches_formats(entry, formats))
                        && material_filter.is_none_or(|filter| filter.matches(entry, physical))
                        || selected_path.is_some_and(|path| same_entry(&entry.path, path))))
        });
    }
    if let Some(ordered) = indices.as_mut().filter(|_| sort) {
        ordered.sort_by_cached_key(|&index| {
            let entry = &entries[index];
            let group = order
                .date_groups
                .map_or(0, |bounds| date_group(entry.modified, bounds));
            let date = match order.sort_by {
                SortBy::Date => entry.modified,
                SortBy::Created => entry.created,
                _ => None,
            };
            let size = match order.sort_by {
                SortBy::Size => entry.size,
                _ => None,
            };
            let extension = if matches!(order.sort_by, SortBy::Type) && !entry.is_directory {
                Path::new(&entry.name)
                    .extension()
                    .and_then(|value| value.to_str())
                    .unwrap_or("")
                    .to_lowercase()
            } else {
                String::new()
            };
            let key = (date, size, extension);
            let (ascending, descending) = if order.descending {
                (None, Some(std::cmp::Reverse(key)))
            } else {
                (Some(key), None)
            };
            let reverse_name = (order.descending && order.sort_by == SortBy::Name)
                .then_some(std::cmp::Reverse(index));
            (
                group,
                !entry.is_directory,
                ascending,
                descending,
                reverse_name,
            )
        });
    }
    let entry_at =
        |index: usize| &entries[indices.as_ref().map_or(index, |indices| indices[index])];
    let total = indices.as_ref().map_or(entries.len(), Vec::len);
    let material_file_count = material_facets.then(|| {
        (0..total)
            .filter(|&index| !entry_at(index).is_directory)
            .count()
    });
    let located = locate_paths
        .map(|paths| {
            locate_rows(
                paths,
                (0..total).map(|index| (index, entry_at(index))),
                cancelled,
            )
        })
        .transpose()?;
    let selected = if let Some(located) = &located {
        remembered_path
            .and_then(locate_path_input)
            .and_then(|key| {
                located
                    .iter()
                    .copied()
                    .find(|&index| locate_path_key(Path::new(&entry_at(index).path)) == key)
            })
            .or_else(|| located.first().copied())
    } else {
        selected_path.or(remembered_path).and_then(|selected| {
            (0..total).position(|index| same_entry(&entry_at(index).path, selected))
        })
    };
    let selected_path = selected.map(|index| entry_at(index).path.clone());
    let offset = offset
        .unwrap_or_else(|| selected.unwrap_or(0))
        .min(total.saturating_sub(1))
        / PAGE_SIZE
        * PAGE_SIZE;
    let mut listed = Vec::new();
    for index in offset..total.min(offset + PAGE_SIZE) {
        check_cancelled(cancelled)?;
        let mut entry = entry_at(index).clone();
        if cfg!(not(windows)) && directory.is_some() && physical {
            if let Ok(metadata) = fs::symlink_metadata(&entry.path) {
                entry.set_details(metadata);
            }
        }
        listed.push(entry);
    }
    let matched_entries = located.map(|indices| {
        indices
            .into_iter()
            .map(|index| entry_at(index).clone())
            .collect()
    });
    let material_name_collisions = (material_facets && material_depth.recursive())
        .then(|| material_name_collisions(&listed, (0..total).map(entry_at), offset, cancelled))
        .transpose()?;
    Ok(LocalFileListing {
        directory,
        directory_stamp: None,
        parent,
        selected_path,
        entries: listed,
        matched_entries,
        material_format_counts,
        material_file_count,
        material_has_subfolders,
        material_name_collisions,
        material_from_disk: material_from_disk.then_some(true),
        material_from_shared_cache: material_from_shared_cache.then_some(true),
        material_from_team_index: material_from_team_index.then_some(true),
        material_cache_incomplete: None,
        total,
        offset,
        previous_offset: offset.checked_sub(PAGE_SIZE),
        next_offset: (offset + PAGE_SIZE < total).then_some(offset + PAGE_SIZE),
        truncated,
    })
}

fn date_group(date: Option<u64>, boundaries: [u64; 4]) -> usize {
    date.map_or(5, |date| {
        boundaries.iter().take_while(|&&start| date < start).count()
    })
}

#[cfg(windows)]
fn list_shares(
    host: &str,
    cancelled: &AtomicBool,
    page: ListingPage<'_>,
) -> Result<LocalFileListing, String> {
    let (entries, truncated) = read_shares(host, cancelled)?;
    finish_listing(
        Some(host.into()),
        None,
        None,
        entries,
        truncated,
        cancelled,
        ListingPage {
            material_filter: None,
            ..page
        },
    )
}

#[cfg(windows)]
fn read_shares(host: &str, cancelled: &AtomicBool) -> Result<(Vec<LocalFile>, bool), String> {
    use windows::{
        core::PCWSTR,
        Win32::{
            Foundation::ERROR_MORE_DATA,
            NetworkManagement::NetManagement::NetApiBufferFree,
            Storage::FileSystem::{NetShareEnum, SHARE_INFO_1, STYPE_DISKTREE, STYPE_MASK},
        },
    };

    struct ShareBuffer(*mut u8);
    impl Drop for ShareBuffer {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // NetShareEnum owns this allocation until it is freed here.
                unsafe { NetApiBufferFree(Some(self.0.cast())) };
            }
        }
    }

    let network_name: Vec<u16> = host.encode_utf16().chain([0]).collect();
    let mut entries = Vec::new();
    let mut resume = 0;
    let mut truncated = false;
    loop {
        check_cancelled(cancelled)?;
        let mut buffer = ShareBuffer(std::ptr::null_mut());
        let (mut count, mut total) = (0, 0);
        // Level 1 provides the name and type of shares for this exact host.
        let status = unsafe {
            NetShareEnum(
                PCWSTR(network_name.as_ptr()),
                1,
                &mut buffer.0,
                64 * 1024,
                &mut count,
                &mut total,
                Some(&mut resume),
            )
        };
        if status != 0 && status != ERROR_MORE_DATA.0 {
            return Err(format!(
                "无法列出该服务器的共享文件夹（{status}）。可以直接输入完整的共享路径。"
            ));
        }
        if count > 0 {
            if buffer.0.is_null() {
                return Err("服务器未返回有效的共享清单".into());
            }
            // The successful level-1 call supplies count SHARE_INFO_1 records.
            let shares = unsafe {
                std::slice::from_raw_parts(buffer.0.cast::<SHARE_INFO_1>(), count as usize)
            };
            for share in shares {
                if share.shi1_type.0 & STYPE_MASK.0 != STYPE_DISKTREE.0
                    || share.shi1_netname.is_null()
                {
                    continue;
                }
                let Ok(name) = (unsafe { share.shi1_netname.to_string() }) else {
                    continue;
                };
                if !name.ends_with('$') && !invalid_windows_name(&name) {
                    if entries.len() >= MAX_ENTRIES {
                        truncated = true;
                        break;
                    }
                    entries.push(LocalFile::folder(name.clone(), format!(r"{host}\{name}")));
                }
            }
        }
        if status == 0 || truncated || count == 0 {
            truncated |= status == ERROR_MORE_DATA.0;
            break;
        }
    }
    Ok((entries, truncated))
}

fn launches_program(path: &Path) -> bool {
    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    nexus_core::kind(&extension) == Some("script")
        || matches!(
            extension.as_str(),
            "exe"
                | "com"
                | "bat"
                | "cmd"
                | "ps1"
                | "psm1"
                | "vbs"
                | "vbe"
                | "js"
                | "jse"
                | "wsf"
                | "wsh"
                | "scr"
                | "cpl"
                | "msi"
                | "msix"
                | "msp"
                | "mst"
                | "msc"
                | "hta"
                | "lnk"
                | "url"
                | "pif"
                | "reg"
                | "dll"
                | "sys"
                | "sh"
                | "desktop"
                | "appimage"
                | "command"
                | "app"
                | "application"
                | "search-ms"
                | "gadget"
                | "jar"
                | "pyw"
        )
}

#[cfg(windows)]
fn open_in_default_app(path: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::{
        core::{w, PCWSTR},
        Win32::{
            System::Com::{
                CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
            },
            UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
        },
    };
    let path = PathBuf::from(nexus_core::clean_path(path));
    let path: Vec<_> = path.as_os_str().encode_wide().chain([0]).collect();
    // ShellExecute receives a filesystem path, with no command-line parameters.
    let result = unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE)
            .ok()
            .map_err(|error| format!("无法启动默认应用：{error}"))?;
        let result = ShellExecuteW(
            None,
            w!("open"),
            PCWSTR(path.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
        CoUninitialize();
        result.0 as isize
    };
    if result <= 32 {
        return Err("无法通过系统默认应用打开此文件".into());
    }
    Ok(())
}

#[cfg(not(windows))]
fn open_in_default_app(path: &Path) -> Result<(), String> {
    let program = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    std::process::Command::new(program)
        .arg(path)
        .spawn()
        .map_err(|error| format!("无法通过系统默认应用打开此文件：{error}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recursive_material_collisions_reach_matches_on_distant_pages() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path();
        let row = |folder: &str, name: &str, is_directory| LocalFile {
            name: name.into(),
            path: root.join(folder).join(name).to_string_lossy().into_owned(),
            is_directory,
            size: None,
            modified: None,
            created: None,
            team_asset_id: None,
        };
        let mut entries = vec![
            row("", "A", true),
            row("A", "材质.fbx", false),
            row("A", "render0001.exr", false),
            row("A", "render0002.exr", false),
            row("A", "isolated01.exr", false),
            row("A", "isolated02.exr", false),
            row("A", "only.txt", false),
            row("A", "only.txt", false),
        ];
        for index in entries.len()..PAGE_SIZE * 2 + 3 {
            entries.push(row("A", &format!("item-{index}.fbx"), false));
        }
        let distant = entries.len();
        entries.extend([
            row("B", "材质.fbx", false),
            row("B", "render0003.exr", false),
            row("B", "render0004.exr", false),
            row("C", "isolated03.exr", false),
        ]);
        let cancelled = AtomicBool::new(false);
        let read = |offset| {
            page_listing(
                Some(root.to_string_lossy().into_owned()),
                None,
                None,
                &entries,
                false,
                &cancelled,
                ListingPage {
                    offset: Some(offset),
                    material_facets: true,
                    material_depth: MaterialDepth::All,
                    material_from_disk: true,
                    ..ListingPage::default()
                },
            )
            .unwrap()
        };
        let first = read(0).material_name_collisions.unwrap();
        assert_eq!(first.files, [1]);
        assert_eq!(first.sequences, [2, 3]);
        let last = read(distant).material_name_collisions.unwrap();
        assert_eq!(last.files, [distant]);
        assert_eq!(last.sequences, [distant + 1, distant + 2]);
    }

    #[test]
    fn current_material_scope_reports_children_before_files_only_filter() {
        let root = tempfile::tempdir().unwrap();
        fs::create_dir(root.path().join("child")).unwrap();
        fs::write(root.path().join("photo.jpg"), "").unwrap();
        let filter = MaterialDirectoryFilter {
            files_only: true,
            paths: None,
            exclude_paths: None,
            recent_only: false,
            kind: None,
            include_formats: None,
            exclude_formats: None,
        }
        .activate()
        .unwrap();
        let page = ListingPage {
            material_facets: true,
            material_filter: Some(&filter),
            ..ListingPage::default()
        };
        let cache = DirectoryCache::default();
        let cancelled = AtomicBool::new(false);
        let listing = list_path(root.path(), true, &cache, &cancelled, page).unwrap();
        assert_eq!(listing.material_has_subfolders, Some(true));
        assert_eq!(listing.entries.len(), 1);
        assert!(listing.material_name_collisions.is_none());
    }

    #[test]
    fn resolves_regular_files_before_selecting_an_open_action() {
        let directory = tempfile::tempdir().unwrap();
        let document = directory.path().join("素材 文档.txt");
        fs::write(&document, "document").unwrap();
        assert_eq!(
            resolve_local_file(&document).unwrap(),
            fs::canonicalize(&document).unwrap()
        );
        for name in ["program.EXE", "shortcut.LNK", "script.CmD"] {
            let program = directory.path().join(name);
            fs::write(&program, "").unwrap();
            assert!(
                launches_program(&resolve_local_file(&program).unwrap()),
                "{name}"
            );
        }
        assert!(resolve_local_file(directory.path()).is_err());
        assert!(resolve_local_file(&directory.path().join("missing.txt")).is_err());
    }

    fn page_at(offset: usize) -> ListingPage<'static> {
        ListingPage {
            offset: Some(offset),
            ..ListingPage::default()
        }
    }

    fn path_at(address: &str) -> PathBuf {
        match parse_address(address).unwrap() {
            Address::Path(path) => path,
            #[cfg(windows)]
            Address::Host(_) => panic!("expected a file path"),
        }
    }

    #[test]
    fn resolves_files_and_sorts_direct_children() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path();
        fs::create_dir_all(root.join("资料").join("不递归")).unwrap();
        fs::write(root.join("a 文件.txt"), b"first").unwrap();
        fs::write(root.join("B 文件.txt"), b"second").unwrap();
        let path = root.join("B 文件.txt");
        let url = Url::from_file_path(&path).unwrap();
        assert_eq!(path_at(url.as_str()), path);

        let listing = list_path(
            &path,
            false,
            &DirectoryCache::default(),
            &AtomicBool::new(false),
            ListingPage::default(),
        )
        .unwrap();
        assert_eq!(listing.selected_path.as_deref(), path.to_str());
        assert_eq!(listing.directory.as_deref(), root.to_str());
        assert_eq!(
            listing
                .entries
                .iter()
                .map(|entry| (entry.name.as_str(), entry.is_directory, entry.size))
                .collect::<Vec<_>>(),
            [
                ("资料", true, None),
                ("a 文件.txt", false, Some(5)),
                ("B 文件.txt", false, Some(6))
            ]
        );
        assert!(listing.entries[2].modified.is_some());
    }

    #[test]
    fn material_formats_filter_before_pagination_and_keep_folders() {
        let folder = LocalFile::folder("models".into(), "models".into());
        let file = |extension: &str, index| {
            let name = format!("model_{index:05}.{extension}");
            LocalFile {
                path: name.clone(),
                name,
                is_directory: false,
                size: None,
                modified: None,
                created: None,
                team_asset_id: None,
            }
        };
        let mut rows = vec![folder];
        rows.extend((0..PAGE_SIZE * 2).map(|index| file("txt", index)));
        rows.extend((0..PAGE_SIZE).map(|index| file("FBX", index)));
        let formats = normalized_formats(Some(vec![".fbx".into()]))
            .unwrap()
            .unwrap();
        let cancelled = AtomicBool::new(false);
        let list = |formats: &[String], offset| {
            finish_listing(
                None,
                None,
                None,
                rows.clone(),
                false,
                &cancelled,
                ListingPage {
                    formats: Some(formats),
                    offset: Some(offset),
                    ..ListingPage::default()
                },
            )
            .unwrap()
        };
        let first = list(&formats, 0);
        assert_eq!(first.total, PAGE_SIZE + 1);
        assert_eq!(first.next_offset, Some(PAGE_SIZE));
        assert!(first.entries[0].is_directory);
        assert!(first.entries[1..]
            .iter()
            .all(|entry| entry.name.ends_with(".FBX")));
        assert_eq!(list(&formats, PAGE_SIZE).entries.len(), 1);
        assert_eq!(list(&[], 0).total, 1);
        let selection = collect_selection(
            &rows,
            false,
            None,
            None,
            Some(&formats),
            None,
            false,
            &cancelled,
        )
        .unwrap();
        assert_eq!(selection.total, first.total);
    }

    #[test]
    fn material_organizer_filters_beyond_first_page_and_combines_with_formats() {
        let root = std::env::temp_dir().join("nexus-material-filters");
        let dir = root.join("subfolder");
        let mut rows = vec![LocalFile::folder(
            "subfolder".into(),
            dir.to_string_lossy().into_owned(),
        )];
        let file = |name: String, modified| LocalFile {
            path: root.join(&name).to_string_lossy().into_owned(),
            name,
            is_directory: false,
            size: None,
            modified: Some(modified),
            created: None,
            team_asset_id: None,
        };
        let now = epoch_millis(SystemTime::now()).unwrap();
        rows.extend((0..PAGE_SIZE).map(|index| file(format!("other-{index}.fbx"), now)));
        rows.extend([
            file("one.fbx".into(), now),
            file("old.fbx".into(), 1),
            file("image.png".into(), now),
        ]);
        let paths = rows[rows.len() - 3..]
            .iter()
            .map(|entry| entry.path.clone())
            .collect();
        let filter = MaterialDirectoryFilter {
            paths: Some(paths),
            exclude_paths: None,
            recent_only: true,
            files_only: false,
            kind: None,
            include_formats: None,
            exclude_formats: None,
        }
        .activate()
        .unwrap();
        let formats = ["fbx".into()];
        let cancelled = AtomicBool::new(false);
        let page = ListingPage {
            formats: Some(&formats),
            material_filter: Some(&filter),
            ..ListingPage::default()
        };
        let listing = page_listing(None, None, None, &rows, false, &cancelled, page).unwrap();
        let selection = collect_selection(
            &rows,
            false,
            None,
            None,
            Some(&formats),
            Some(&filter),
            false,
            &cancelled,
        )
        .unwrap();
        let names = |listing: &LocalFileListing| {
            listing
                .entries
                .iter()
                .map(|entry| entry.name.clone())
                .collect::<Vec<_>>()
        };
        assert_eq!(names(&listing), ["subfolder", "one.fbx"]);
        assert_eq!(
            selection
                .entries
                .into_iter()
                .map(|entry| entry.name)
                .collect::<Vec<_>>(),
            names(&listing)
        );
        let only_files = ActiveMaterialFilter {
            files_only: true,
            ..filter
        };
        let listing = page_listing(
            None,
            None,
            None,
            &rows,
            false,
            &cancelled,
            ListingPage {
                formats: Some(&formats),
                material_filter: Some(&only_files),
                ..ListingPage::default()
            },
        )
        .unwrap();
        assert_eq!(names(&listing), ["one.fbx"]);
    }

    #[test]
    fn expanding_a_branch_rechecks_children_even_with_unchanged_directory_time() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let cache = DirectoryCache::default();
        let cancelled = AtomicBool::new(false);
        let read = |refresh| {
            read_tree_children(root, false, refresh, None, None, &cache, &cancelled).unwrap()
        };
        assert!(read(false).is_empty());
        let child = root.join("片段");
        fs::create_dir(&child).unwrap();
        // Simulate an SMB server returning the cached timestamp after a new child appears.
        let scope = DirectoryScope::immediate(false);
        cache.begin(root, scope).store(
            Arc::new(DirectorySnapshot {
                entries: Vec::new(),
                material_depth: scope.material_depth,
                truncated: false,
                modified: fs::metadata(root).unwrap().modified().ok(),
                created: Instant::now(),
            }),
            &cancelled,
        );
        assert!(read(false).is_empty());
        assert_eq!(read(true)[0].name, "片段");
        fs::rename(&child, root.join("新目录")).unwrap();
        assert_eq!(read(true)[0].name, "新目录");
        fs::remove_dir(root.join("新目录")).unwrap();
        assert!(read(true).is_empty());
    }

    #[test]
    fn completes_folder_prefixes_after_the_sidebar_limit() {
        let mut entries: Vec<_> = (0..PAGE_SIZE)
            .map(|index| LocalFile::folder(format!("Archive {index:03}"), String::new()))
            .collect();
        let mut file = LocalFile::folder("Render file.txt".into(), String::new());
        file.is_directory = false;
        entries.push(file);
        entries.extend((0..20).map(|index| {
            LocalFile::folder(format!("Render {index:02}"), format!("Render {index:02}"))
        }));

        let matches = tree_entries(&entries, None, Some("render"), || None);
        assert_eq!(matches.len(), TREE_COMPLETION_LIMIT);
        assert_eq!(matches.first().unwrap().name, "Render 00");
        assert_eq!(matches.last().unwrap().name, "Render 11");
    }

    #[test]
    fn file_selection_chooses_the_page_containing_the_file() {
        let listing = finish_listing(
            None,
            None,
            Some("asset-275"),
            (0..300)
                .map(|n| LocalFile::folder(format!("asset-{n:03}"), format!("asset-{n:03}")))
                .collect(),
            false,
            &AtomicBool::new(false),
            ListingPage::default(),
        )
        .unwrap();
        assert_eq!(listing.offset, 250);
        assert_eq!(listing.previous_offset, Some(0));
        assert_eq!(listing.selected_path.as_deref(), Some("asset-275"));
        assert_eq!(listing.entries.len(), 50);
        assert_eq!(listing.next_offset, None);
    }

    #[test]
    fn multi_locate_verifies_filtered_siblings_across_pages() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path();
        let early = root.join("Shot_000.EXR");
        let recent = root.join(format!("Shot_{:03}.EXR", PAGE_SIZE + 2));
        let wrong_type = root.join("Shot_notes.txt");
        let wrong_query = root.join("Shot-other.exr");
        let directory = root.join("Shot_folder.EXR");
        let outside = directory.join("Shot_000.EXR");
        let missing = root.join("Shot_missing.EXR");
        for index in 0..PAGE_SIZE + 3 {
            fs::write(root.join(format!("Shot_{index:03}.EXR")), b"asset").unwrap();
        }
        fs::create_dir(&directory).unwrap();
        for path in [&wrong_type, &wrong_query, &outside] {
            fs::write(path, b"asset").unwrap();
        }
        let paths = validated_locate_paths(
            [
                &wrong_type,
                &recent,
                &early,
                &early,
                &wrong_query,
                &outside,
                &missing,
                &directory,
            ]
            .map(|path| path.to_str().unwrap().to_owned())
            .to_vec(),
        )
        .unwrap();
        let filter = ProjectFileFilter {
            name: "shot".into(),
            extensions: vec!["exr".into()],
        };
        let page = ListingPage {
            order: ListingOrder {
                descending: true,
                ..ListingOrder::default()
            },
            query: Some("shot_"),
            project_filter: Some(&filter),
            remembered_path: early.to_str(),
            locate_paths: Some(&paths),
            ..ListingPage::default()
        };
        let cache = DirectoryCache::default();
        let cancelled = AtomicBool::new(false);
        let result = list_path(root, false, &cache, &cancelled, page).unwrap();
        let matches = result
            .matched_entries
            .as_deref()
            .unwrap()
            .iter()
            .map(|entry| entry.path.as_str())
            .collect::<Vec<_>>();
        assert_eq!(matches, [recent.to_str().unwrap(), early.to_str().unwrap()]);
        assert_eq!(result.total, PAGE_SIZE + 4);
        assert_eq!(result.offset, PAGE_SIZE);
        assert_eq!(result.selected_path.as_deref(), early.to_str());
        assert!(result
            .entries
            .iter()
            .all(|entry| Some(entry.path.as_str()) != recent.to_str()));

        let revealed = list_path(
            root,
            false,
            &cache,
            &cancelled,
            ListingPage {
                include_located: true,
                remembered_path: wrong_type.to_str(),
                ..page
            },
        )
        .unwrap();
        assert_eq!(revealed.selected_path.as_deref(), wrong_type.to_str());
        assert_eq!(revealed.total, result.total + 2);
        let revealed_paths = revealed
            .matched_entries
            .unwrap()
            .iter()
            .map(|entry| entry.path.clone())
            .collect::<Vec<_>>();
        assert_eq!(
            revealed_paths,
            [&wrong_type, &recent, &early, &wrong_query]
                .map(|path| path.to_str().unwrap().to_owned())
        );

        let snapshot = cache.get(root, DirectoryScope::default()).unwrap();
        let fallback = list_path(
            root,
            false,
            &cache,
            &cancelled,
            ListingPage {
                remembered_path: wrong_type.to_str(),
                ..page
            },
        )
        .unwrap();
        assert!(Arc::ptr_eq(
            &snapshot,
            &cache.get(root, DirectoryScope::default()).unwrap()
        ));
        assert_eq!(fallback.offset, 0);
        assert_eq!(fallback.selected_path.as_deref(), recent.to_str());

        let direct = list_path(
            &wrong_type,
            false,
            &cache,
            &cancelled,
            ListingPage {
                locate_paths: None,
                ..page
            },
        )
        .unwrap();
        assert_eq!(direct.selected_path.as_deref(), wrong_type.to_str());
        assert!(direct.matched_entries.is_none());
        assert!(serde_json::to_value(direct)
            .unwrap()
            .get("matchedEntries")
            .is_none());
        assert!(list_path(&wrong_type, false, &cache, &cancelled, page).is_err());
    }

    #[test]
    fn multi_locate_bounds_requests_and_distinguishes_no_match() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path();
        let real = root.join("Shot_001.EXR");
        fs::write(&real, b"asset").unwrap();
        let absolute = real.to_str().unwrap();
        assert!(validated_locate_paths(vec![absolute.into(); PAGE_SIZE + 1]).is_err());
        let paths = validated_locate_paths(vec!["Shot_001.EXR".into(), "\0".into()]).unwrap();
        assert!(paths.is_empty());

        let result = list_path(
            root,
            false,
            &DirectoryCache::default(),
            &AtomicBool::new(false),
            ListingPage {
                locate_paths: Some(&paths),
                remembered_path: Some(absolute),
                ..ListingPage::default()
            },
        )
        .unwrap();
        assert!(result.matched_entries.as_deref().unwrap().is_empty());
        assert!(result.selected_path.is_none());
        assert_eq!(result.total, 1);
        assert_eq!(
            serde_json::to_value(result).unwrap()["matchedEntries"],
            serde_json::json!([])
        );
    }

    #[test]
    fn selection_collects_matches_beyond_the_first_page() {
        let rows = (0..PAGE_SIZE + 3)
            .map(|index| LocalFile {
                name: if index < PAGE_SIZE {
                    format!("sample-{index}.txt")
                } else {
                    format!("素材-{index}.png")
                },
                path: format!("entry-{index}"),
                is_directory: false,
                size: Some(512),
                modified: None,
                created: None,
                team_asset_id: None,
            })
            .collect::<Vec<_>>();
        let selected = collect_selection(
            &rows,
            false,
            Some("素材"),
            None,
            None,
            None,
            false,
            &AtomicBool::new(false),
        )
        .unwrap();
        assert_eq!(selected.total, 3);
        assert_eq!(
            selected
                .entries
                .iter()
                .filter_map(|entry| entry.size)
                .sum::<u64>(),
            1_536
        );
        assert_eq!(selected.entries[0].path, format!("entry-{PAGE_SIZE}"));
    }

    #[test]
    fn date_group_and_sort_apply_before_pagination() {
        let rows = (0..260)
            .map(|index| LocalFile {
                name: format!("{index:03}.png"),
                path: format!("{index:03}"),
                is_directory: false,
                size: Some(index),
                modified: Some(if index > 4 { 100 } else { 1 }),
                created: None,
                team_asset_id: None,
            })
            .collect();
        let order = ListingOrder {
            sort_by: SortBy::Size,
            descending: true,
            date_groups: Some([50, 30, 20, 10]),
        };
        let cancelled = AtomicBool::new(false);
        let page = ListingPage {
            order,
            ..ListingPage::default()
        };
        let listing =
            finish_listing(None, None, Some("004"), rows, false, &cancelled, page).unwrap();
        assert_eq!(listing.offset, 250);
        assert_eq!(listing.entries[0].name, "009.png");
        assert_eq!(listing.entries[5].name, "004.png");
        assert_eq!(listing.selected_path.as_deref(), Some("004"));
    }

    #[test]
    fn team_folder_page_and_selection_use_indexed_paths_and_metadata_offline() {
        use crate::team_desktop::{CachedFolderListingFile, CachedFolderListingSeed};

        let fixture = tempfile::tempdir().unwrap();
        let offline = fixture.path().join("offline");
        let child = offline.join("child");
        let original = child.join("texture.hdr");
        let deeper = child.join("deep/deep.obj");
        let snapshot = team_folder_snapshot(CachedFolderListingSeed {
            folders: vec![child],
            files: vec![
                CachedFolderListingFile {
                    path: original.clone(),
                    name: "texture.hdr".into(),
                    size: 4321,
                    modified: 9876,
                    team_asset_id: "team:asset".into(),
                },
                CachedFolderListingFile {
                    path: deeper.clone(),
                    name: "deep.obj".into(),
                    size: 5,
                    modified: 6,
                    team_asset_id: "team:deep".into(),
                },
            ],
        });
        let paths = validated_locate_paths(vec![original.to_string_lossy().into_owned()]).unwrap();
        assert!(listing_has_located_paths(&snapshot.entries, &paths));
        let missing = offline.join("new.hdr");
        assert!(!listing_has_located_paths(
            &snapshot.entries,
            &validated_locate_paths(vec![missing.to_string_lossy().into_owned()]).unwrap()
        ));

        let cancelled = AtomicBool::new(false);
        let listing = directory_page(
            &offline,
            &snapshot,
            None,
            &cancelled,
            ListingPage {
                material_facets: true,
                material_depth: MaterialDepth::All,
                material_from_team_index: true,
                locate_paths: Some(&paths),
                ..ListingPage::default()
            },
        )
        .unwrap();
        let response = serde_json::to_value(listing).unwrap();
        assert_eq!(response["materialFromTeamIndex"], true);
        assert!(response.get("materialFromDisk").is_none());
        assert_eq!(response["materialFormatCounts"]["hdr"], 1);
        assert_eq!(response["matchedEntries"][0]["teamAssetId"], "team:asset");
        assert_eq!(response["matchedEntries"][0]["modified"], 9876);

        let shallow = material_snapshot_page(
            &offline,
            &snapshot,
            &cancelled,
            ListingPage {
                material_from_team_index: true,
                material_cache_only: true,
                ..ListingPage::default()
            },
        )
        .unwrap();
        assert_eq!(shallow.material_from_team_index, Some(true));
        assert_eq!(shallow.total, 1);
        assert_eq!(shallow.entries[0].name, "child");
        let first_level = material_snapshot_page(
            &offline,
            &snapshot,
            &cancelled,
            ListingPage {
                material_depth: MaterialDepth::Through(1),
                material_from_team_index: true,
                material_facets: true,
                ..page_at(0)
            },
        )
        .unwrap();
        assert_eq!(first_level.total, 2);
        assert_eq!(first_level.material_file_count, Some(1));
        assert_eq!(
            first_level.entries[1].team_asset_id.as_deref(),
            Some("team:asset")
        );
        let first_level_entries =
            material_snapshot_entries(&offline, &snapshot, MaterialDepth::Through(1));
        let deeper_locate =
            validated_locate_paths(vec![deeper.to_string_lossy().into_owned()]).unwrap();
        assert!(!listing_has_located_paths(
            &first_level_entries,
            &deeper_locate
        ));

        let selection = collect_selection(
            &first_level_entries,
            snapshot.truncated,
            Some("texture"),
            None,
            None,
            None,
            false,
            &cancelled,
        )
        .unwrap();
        assert_eq!(selection.entries.last().unwrap().size, Some(4321));
    }

    #[test]
    fn searches_all_directory_entries_before_pagination() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path();
        for index in 0..300 {
            fs::write(root.join(format!("asset-{index:03}.txt")), b"").unwrap();
        }
        fs::write(root.join("Z_最终 Render.PNG"), b"").unwrap();
        let cache = DirectoryCache::default();
        let cancelled = AtomicBool::new(false);
        let browse = list_path(root, false, &cache, &cancelled, page_at(0)).unwrap();
        assert_eq!(browse.total, 301);
        assert!(browse
            .entries
            .iter()
            .all(|entry| !entry.name.contains("Render")));
        let previous = cache.get(root, DirectoryScope::default()).unwrap();

        let page = ListingPage {
            query: Some("最终 render.png"),
            ..ListingPage::default()
        };
        let result = list_path(root, false, &cache, &cancelled, page).unwrap();
        assert_eq!(result.total, 1);
        assert_eq!(result.entries[0].name, "Z_最终 Render.PNG");
        assert_eq!(result.next_offset, None);
        assert!(Arc::ptr_eq(
            &previous,
            &cache.get(root, DirectoryScope::default()).unwrap()
        ));
    }

    #[cfg(windows)]
    #[test]
    fn filters_windows_hidden_and_system_entries_before_paging_and_selection() {
        use std::os::windows::ffi::OsStrExt;
        use windows::{
            core::PCWSTR,
            Win32::Storage::FileSystem::{
                SetFileAttributesW, FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_SYSTEM,
            },
        };

        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path();
        fs::create_dir(root.join("Recovery")).unwrap();
        let hidden = root.join("隐藏文件夹");
        fs::create_dir(&hidden).unwrap();
        fs::write(hidden.join("可访问.txt"), b"data").unwrap();
        let system = root.join("System Volume Information");
        fs::create_dir(&system).unwrap();
        let protected = root.join("desktop.ini");
        fs::write(&protected, b"data").unwrap();
        for (path, attributes) in [
            (&hidden, FILE_ATTRIBUTE_HIDDEN),
            (&system, FILE_ATTRIBUTE_SYSTEM),
            (&protected, FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM),
        ] {
            let path = path
                .as_os_str()
                .encode_wide()
                .chain([0])
                .collect::<Vec<_>>();
            unsafe { SetFileAttributesW(PCWSTR(path.as_ptr()), attributes) }.unwrap();
        }

        let cache = DirectoryCache::default();
        let cancelled = AtomicBool::new(false);
        let ordinary = list_path(root, false, &cache, &cancelled, page_at(0)).unwrap();
        assert_eq!(ordinary.total, 1);
        assert_eq!(ordinary.entries[0].name, "Recovery");

        let enabled = ListingPage {
            show_hidden: true,
            ..page_at(0)
        };
        let with_hidden = list_path(root, false, &cache, &cancelled, enabled).unwrap();
        assert_eq!(with_hidden.total, 2);
        assert_eq!(with_hidden.entries[1].name, "隐藏文件夹");

        let locate_paths =
            validated_locate_paths(vec![protected.to_str().unwrap().into()]).unwrap();
        let located = list_path(
            root,
            false,
            &cache,
            &cancelled,
            ListingPage {
                locate_paths: Some(&locate_paths),
                remembered_path: protected.to_str(),
                ..enabled
            },
        )
        .unwrap();
        assert!(located.matched_entries.as_deref().unwrap().is_empty());
        assert!(located.selected_path.is_none());
        for (show_hidden, total) in [(false, 1), (true, 2)] {
            let snapshot = cache
                .get(root, DirectoryScope::immediate(show_hidden))
                .unwrap();
            let select = collect_selection(
                &snapshot.entries,
                false,
                None,
                None,
                None,
                None,
                true,
                &cancelled,
            )
            .unwrap();
            assert_eq!(select.total, total);
            let search = ListingPage {
                query: Some("隐藏"),
                show_hidden,
                ..page_at(0)
            };
            let matched = list_path(root, false, &cache, &cancelled, search).unwrap();
            assert_eq!(matched.total, usize::from(show_hidden));
        }
        let explicit = list_path(&hidden, false, &cache, &cancelled, page_at(0)).unwrap();
        assert_eq!(explicit.entries[0].name, "可访问.txt");
    }

    #[test]
    fn filters_project_entries_before_paging_and_remembers_only_visible_rows() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path();
        fs::create_dir(root.join("Subfolder")).unwrap();
        for index in 0..PAGE_SIZE + 3 {
            fs::write(root.join(format!("Shot_{index:03}.EXR")), b"").unwrap();
        }
        let excluded = root.join("Shot_notes.txt");
        fs::write(&excluded, b"").unwrap();
        fs::write(root.join("Other.c4d"), b"").unwrap();
        let remembered = root.join(format!("Shot_{:03}.EXR", PAGE_SIZE));
        let filter = ProjectFileFilter {
            name: "shot".into(),
            extensions: vec![".EXR".into(), "C4D".into()],
        }
        .validated()
        .unwrap()
        .unwrap();
        let page = ListingPage {
            project_filter: Some(&filter),
            remembered_path: remembered.to_str(),
            ..ListingPage::default()
        };
        let cache = DirectoryCache::default();
        let cancelled = AtomicBool::new(false);
        let result = list_path(root, false, &cache, &cancelled, page).unwrap();
        assert_eq!(result.total, PAGE_SIZE + 4);
        assert_eq!(result.offset, PAGE_SIZE);
        assert_eq!(result.selected_path.as_deref(), remembered.to_str());
        let snapshot = cache.get(root, DirectoryScope::default()).unwrap();
        let selected = collect_selection(
            &snapshot.entries,
            false,
            None,
            Some(&filter),
            None,
            None,
            true,
            &cancelled,
        )
        .unwrap();
        assert_eq!(selected.total, result.total);
        let removed = list_path(
            root,
            false,
            &cache,
            &cancelled,
            ListingPage {
                remembered_path: excluded.to_str(),
                ..page
            },
        )
        .unwrap();
        assert_eq!(removed.offset, 0);
        assert_eq!(removed.selected_path, None);
        let direct = list_path(&excluded, false, &cache, &cancelled, page).unwrap();
        assert_eq!(direct.selected_path.as_deref(), excluded.to_str());
        assert_eq!(direct.total, result.total + 1);
    }

    #[test]
    fn shares_directory_snapshot_across_requests_and_refreshes_on_demand() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path();
        for index in 0..300 {
            fs::write(root.join(format!("asset-{index:03}.txt")), b"").unwrap();
        }
        let cache = DirectoryCache::default();
        let cancelled = AtomicBool::new(false);
        list_path(root, false, &cache, &cancelled, page_at(0)).unwrap();
        let first = cache.get(root, DirectoryScope::default()).unwrap();
        let second = list_path(root, false, &cache, &cancelled, page_at(250)).unwrap();
        assert_eq!(second.entries.len(), 50);
        assert!(second.directory_stamp.is_some());
        assert_eq!(
            second.directory_stamp,
            first.modified.and_then(directory_stamp)
        );
        assert!(Arc::ptr_eq(
            &first,
            &cache.get(root, DirectoryScope::default()).unwrap()
        ));

        let selected = root.join("asset-275.txt");
        let direct =
            list_path(&selected, false, &cache, &cancelled, ListingPage::default()).unwrap();
        assert_eq!(direct.offset, 250);
        assert_eq!(direct.selected_path.as_deref(), selected.to_str());

        let older_scan = cache.begin(root, DirectoryScope::default());
        fs::write(root.join("new.txt"), b"after first scan").unwrap();
        let refreshed = list_path(root, true, &cache, &cancelled, page_at(250)).unwrap();
        assert_eq!(refreshed.total, 301);
        assert_eq!(refreshed.entries.last().unwrap().name, "new.txt");
        older_scan.store(first.clone(), &cancelled);
        let recent = cache.get(root, DirectoryScope::default()).unwrap();
        assert!(!Arc::ptr_eq(&first, &recent));
        assert_eq!(recent.entries.len(), 301);
    }

    #[test]
    fn material_subfolders_share_facet_and_selection_scope_without_showing_nested_folder_cards() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path();
        fs::create_dir_all(root.join("child/grandchild")).unwrap();
        fs::write(root.join("root.png"), b"").unwrap();
        fs::write(root.join("child/child.jpg"), b"").unwrap();
        let deep = root.join("child").join("grandchild").join("deep.obj");
        fs::write(&deep, b"").unwrap();
        let external = tempfile::tempdir().unwrap();
        fs::write(external.path().join("linked.png"), b"").unwrap();
        #[cfg(windows)]
        let _link = std::os::windows::fs::symlink_dir(external.path(), root.join("external"));
        #[cfg(unix)]
        let _link = std::os::unix::fs::symlink(external.path(), root.join("external"));
        let cache = DirectoryCache::default();
        let cancelled = AtomicBool::new(false);
        let immediate = list_path(root, false, &cache, &cancelled, page_at(0)).unwrap();
        let formats = ["obj".to_owned()];
        let recursive_page = ListingPage {
            material_facets: true,
            material_depth: MaterialDepth::All,
            formats: Some(&formats),
            ..page_at(0)
        };
        let recursive = list_path(root, false, &cache, &cancelled, recursive_page).unwrap();
        assert!(!recursive.truncated);
        assert!(recursive
            .entries
            .iter()
            .any(|entry| entry.path == deep.to_str().unwrap()));
        assert!(!recursive
            .entries
            .iter()
            .any(|entry| entry.name == "grandchild"));
        assert!(!immediate
            .entries
            .iter()
            .any(|entry| entry.name == "deep.obj"));
        assert_eq!(immediate.material_file_count, None);
        assert_eq!(recursive.material_file_count, Some(1));
        assert_eq!(
            recursive.material_format_counts.unwrap(),
            HashMap::from([("png".into(), 1), ("jpg".into(), 1), ("obj".into(), 1),])
        );
        let scope = DirectoryScope {
            show_hidden: false,
            material_depth: MaterialDepth::All,
        };
        let snapshot = cache.get(root, scope).unwrap();
        let selected = collect_selection(
            &snapshot.entries,
            false,
            Some("deep"),
            None,
            None,
            None,
            true,
            &cancelled,
        )
        .unwrap();
        assert_eq!(selected.total, 1);
        assert_eq!(selected.entries[0].path, deep.to_str().unwrap());
        assert!(!Arc::ptr_eq(
            &snapshot,
            &cache.get(root, DirectoryScope::default()).unwrap()
        ));

        fs::write(root.join("child/added.hdr"), b"").unwrap();
        list_path(&root.join("child"), true, &cache, &cancelled, page_at(0)).unwrap();
        assert!(cache.get(root, scope).is_none());
        let refreshed = list_path(
            root,
            false,
            &cache,
            &cancelled,
            ListingPage {
                formats: None,
                ..recursive_page
            },
        )
        .unwrap();
        assert_eq!(refreshed.material_file_count, Some(4));
    }

    #[test]
    fn material_depth_bounds_live_scans_and_reuses_complete_recursive_snapshots() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path();
        let mut folder = root.to_owned();
        for level in 0..=4 {
            if level > 0 {
                folder.push(format!("level-{level}"));
                fs::create_dir(&folder).unwrap();
            }
            fs::write(folder.join(format!("asset-{level}.png")), b"").unwrap();
        }
        let cache = DirectoryCache::default();
        let cancelled = AtomicBool::new(false);
        assert!(matches!(
            MaterialDepth::from_ipc(None, Some(1)).unwrap(),
            MaterialDepth::Current
        ));
        assert!(matches!(
            MaterialDepth::from_ipc(Some(true), None).unwrap(),
            MaterialDepth::All
        ));
        assert!(MaterialDepth::from_ipc(Some(true), Some(4)).is_err());

        let scoped = |depth| ListingPage {
            material_depth: depth,
            material_facets: true,
            ..page_at(0)
        };
        for (depth, files) in [
            (MaterialDepth::Current, 1),
            (MaterialDepth::Through(1), 2),
            (MaterialDepth::Through(2), 3),
            (MaterialDepth::Through(3), 4),
            (MaterialDepth::All, 5),
        ] {
            let page = list_path(root, false, &cache, &cancelled, scoped(depth)).unwrap();
            assert_eq!(page.material_file_count, Some(files));
            assert_eq!(page.total, files + 1);
            assert_eq!(page.entries[0].name, "level-1");
            assert!(!page.truncated);
            assert_eq!(
                page.material_format_counts.unwrap().get("png"),
                Some(&files)
            );
            let scope = DirectoryScope {
                material_depth: depth,
                ..DirectoryScope::default()
            };
            let snapshot = cache.get(root, scope).unwrap();
            // Bounded reads must not even collect the deeper files into the live snapshot.
            assert_eq!(snapshot.entries.len(), files + 1);
        }

        let reusable = DirectoryCache::default();
        list_path(
            root,
            false,
            &reusable,
            &cancelled,
            scoped(MaterialDepth::All),
        )
        .unwrap();
        let all = reusable
            .get(
                root,
                DirectoryScope {
                    material_depth: MaterialDepth::All,
                    ..DirectoryScope::default()
                },
            )
            .unwrap();
        let depth = MaterialDepth::Through(2);
        let shallow = list_path(root, false, &reusable, &cancelled, scoped(depth)).unwrap();
        assert_eq!(shallow.material_file_count, Some(3));
        let reused = reusable
            .get(
                root,
                DirectoryScope {
                    material_depth: depth,
                    ..DirectoryScope::default()
                },
            )
            .unwrap();
        assert!(Arc::ptr_eq(&reused, &all));
        let entries = material_snapshot_entries(root, &reused, depth);
        let selected = collect_selection(
            &entries,
            false,
            Some("asset-"),
            None,
            None,
            None,
            true,
            &cancelled,
        )
        .unwrap();
        assert_eq!(selected.total, 3);
        assert!(selected
            .entries
            .iter()
            .all(|entry| !matches!(entry.name.as_str(), "asset-3.png" | "asset-4.png")));
    }

    #[test]
    fn complete_recursive_snapshot_outlives_partial_and_shallow_snapshots() {
        let created = Instant::now() - DIRECTORY_TTL - Duration::from_secs(1);
        let scope = DirectoryScope {
            show_hidden: false,
            material_depth: MaterialDepth::All,
        };
        let mut snapshot = DirectorySnapshot {
            entries: Vec::new(),
            material_depth: MaterialDepth::All,
            truncated: false,
            modified: None,
            created,
        };
        assert!(!snapshot.is_fresh(DirectoryScope::default()));
        assert!(snapshot.is_fresh(scope));
        snapshot.truncated = true;
        assert!(!snapshot.is_fresh(scope));
    }

    #[test]
    #[ignore = "creates 10,000 files for a repeatable local performance measurement"]
    fn benchmark_directory_revisit_and_pages() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path();
        for index in 0..10_000 {
            fs::write(root.join(format!("asset-{index:05}.txt")), b"").unwrap();
        }
        let cache = DirectoryCache::default();
        let cancelled = AtomicBool::new(false);
        list_path(root, true, &cache, &cancelled, page_at(0)).unwrap();
        let mut rescans = Vec::new();
        let mut revisits = Vec::new();
        let mut cached_pages = Vec::new();
        for run in 0..30 {
            let page = page_at(run * PAGE_SIZE);
            let start = Instant::now();
            let fresh = list_path(root, true, &cache, &cancelled, page).unwrap();
            rescans.push(start.elapsed());

            let start = Instant::now();
            let revisit = list_path(root, false, &cache, &cancelled, page).unwrap();
            revisits.push(start.elapsed());

            let start = Instant::now();
            let snapshot = cache.get(root, DirectoryScope::default()).unwrap();
            let paged = directory_page(root, &snapshot, None, &cancelled, page).unwrap();
            cached_pages.push(start.elapsed());
            assert_eq!(fresh.entries[0].name, revisit.entries[0].name);
            assert_eq!(fresh.entries[0].name, paged.entries[0].name);
        }
        for (label, mut samples) in [
            ("rescan", rescans),
            ("revisit", revisits),
            ("cached page", cached_pages),
        ] {
            samples.sort_unstable();
            let ms = |duration: Duration| duration.as_secs_f64() * 1000.0;
            println!(
                "{label}: median {:.3} ms, p95 {:.3} ms",
                ms(samples[samples.len() / 2]),
                ms(samples[(samples.len() * 95).div_ceil(100) - 1])
            );
        }
    }

    #[test]
    fn rejects_non_file_addresses_and_marks_executable_types() {
        for address in [
            "relative/folder",
            "https://example.org",
            "file:///tmp/%00name",
            "file:///foo#bar",
        ] {
            assert!(parse_address(address).is_err(), "{address}");
        }
        for filename in ["app.EXE", "script.ps1", "share.url", "plugin.py"] {
            assert!(launches_program(Path::new(filename)));
        }
        assert!(!launches_program(Path::new("motion.c4d")));
    }

    #[cfg(windows)]
    #[test]
    fn windows_drive_and_network_addresses_round_trip() {
        for (address, expected) in [
            ("D:", r"D:\"),
            (r#""D:\设计 1\项目.c4d""#, r"D:\设计 1\项目.c4d"),
            ("file:///D:/Design%20files", r"D:\Design files"),
            (
                "smb://nas/share/Design%20files",
                r"\\nas\share\Design files",
            ),
            (
                "file://nas/share/Design%20files",
                r"\\nas\share\Design files",
            ),
        ] {
            assert_eq!(path_at(address), PathBuf::from(expected));
        }
        for address in [r"\\NAS", "smb://NAS", "file://NAS/"] {
            assert!(matches!(parse_address(address), Ok(Address::Host(_))));
        }
        assert_eq!(
            parent_location(Path::new(r"\\NAS\share")).as_deref(),
            Some(r"\\NAS")
        );
        for address in [
            r"C:relative",
            r"\\.\C:\",
            r"C:\aux.txt",
            r"\\nas\IPC$\any",
            "smb://user:password@nas/share",
        ] {
            assert!(parse_address(address).is_err(), "{address}");
        }
    }
}

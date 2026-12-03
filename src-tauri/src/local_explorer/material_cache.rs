use super::{
    locate_path_key, parse_address, Address, DirectorySnapshot, LocalFile, MaterialDepth,
    MATERIAL_MAX_ENTRIES,
};
use crate::team_desktop::{
    cache_health::{
        folder_listing_namespace as shared_namespace, CacheReadReporter,
        FOLDER_LISTINGS as DIRECTORY,
    },
    ExplorerSharedCacheScope,
};
use crate::workspace_data::workspace_data_directory;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    cmp::Reverse,
    collections::{HashMap, VecDeque},
    fs::{self, File},
    io::{ErrorKind, Read, Seek, Write},
    path::{Component, Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, LazyLock, Mutex,
    },
    time::{Instant, SystemTime, UNIX_EPOCH},
};

const FORMAT_VERSION: u8 = 1;
const MAX_BYTES: u64 = 64 * 1024 * 1024;
const MAX_CATALOG_FOLDERS: usize = 4096;
const MAX_CATALOG_FOLDER_ENTRIES: usize = 64;
const MAX_CATALOG_HEADER_BYTES: u64 = 16 * 1024;
const MAX_CATALOG_LEGACY_BYTES: u64 = 256 * 1024 * 1024;
const MAX_CATALOG_LEGACY_SUMMARIES: usize = MAX_CATALOG_FOLDERS * 2;

#[derive(Clone, Eq, Hash, PartialEq)]
struct Key {
    root: PathBuf,
    folder: String,
    show_hidden: bool,
}

#[derive(Default)]
struct PendingWrites {
    revision: u64,
    current: HashMap<Key, u64>,
}

static PENDING: LazyLock<Mutex<PendingWrites>> = LazyLock::new(Default::default);

#[derive(Serialize, Deserialize)]
struct SavedListing {
    #[serde(flatten)]
    header: ListingHeader,
    entries: Vec<LocalFile>,
}

#[derive(Serialize, Deserialize)]
struct ListingHeader {
    version: u8,
    folder: String,
    show_hidden: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    team: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    depth: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    summary: Option<ListingSummary>,
}

#[derive(Serialize, Deserialize)]
struct ListingSummary {
    file_count: usize,
    exclusions: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SharedIndex {
    path: String,
    updated_at: u64,
    file_count: usize,
    show_hidden: bool,
    depth: u8,
}

#[derive(Serialize)]
pub(crate) struct SharedIndexCatalog {
    indexes: Vec<SharedIndex>,
    complete: bool,
}

#[derive(PartialEq)]
struct LegacySummaryKey {
    bytes: u64,
    modified: SystemTime,
    created: Option<SystemTime>,
    exclusions: String,
}

#[derive(Default)]
struct LegacySummaries {
    entries: HashMap<PathBuf, (LegacySummaryKey, Option<usize>)>,
    order: VecDeque<PathBuf>,
}

static LEGACY_SUMMARIES: LazyLock<Mutex<LegacySummaries>> = LazyLock::new(Default::default);

pub(super) enum Lookup {
    Hit(DirectorySnapshot),
    Write(WriteTarget),
    Unavailable,
}

pub(super) struct WriteTicket {
    local: Option<LocalWriteTicket>,
    shared: Option<SharedWriteTarget>,
}

struct LocalWriteTicket {
    key: Key,
    revision: u64,
}

pub(super) struct WriteTarget {
    local: Option<Key>,
    shared: Option<SharedWriteTarget>,
}

#[derive(Clone)]
pub(super) struct SharedCache {
    scope: ExplorerSharedCacheScope,
    key: Key,
}

#[derive(Clone)]
struct SharedWriteTarget {
    cache: SharedCache,
    depth: MaterialDepth,
    replace: bool,
}

fn folder_key(path: &Path) -> String {
    let normalized = path.components().collect::<PathBuf>();
    locate_path_key(&normalized)
}

fn validated_folder(raw: &str) -> Option<PathBuf> {
    match parse_address(raw).ok()? {
        Address::Path(path) => Some(path),
        #[cfg(windows)]
        Address::Host(_) => None,
    }
}

fn same_folder(configured: &Path, address: &Path) -> bool {
    if folder_key(configured) == folder_key(address) {
        return true;
    }
    // Compare aliases using Windows' local mapping table. Direct UNC hits above
    // never consult the NAS or require a mounted drive.
    if cfg!(windows) {
        let mapped =
            |path| crate::team_network_paths::folder_unc(path).map(|unc| unc.text().to_lowercase());
        return mapped(configured).is_some_and(|left| mapped(address).as_ref() == Some(&left));
    }
    false
}

fn digest(value: &str) -> String {
    Sha256::digest(value.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn storage_directory(
    key: &Key,
    team: Option<&str>,
    create: bool,
) -> Result<Option<PathBuf>, String> {
    let folder = digest(&key.folder);
    if let Some(team) = team {
        let namespace = shared_namespace(team);
        return workspace_data_directory(
            &key.root,
            &[".nexus", DIRECTORY, &namespace, &folder],
            create,
        );
    }
    workspace_data_directory(&key.root, &[DIRECTORY, &folder], create)
}

fn filename(show_hidden: bool) -> &'static str {
    if show_hidden {
        "hidden-v1.json"
    } else {
        "visible-v1.json"
    }
}

fn shared_filename(show_hidden: bool, depth: MaterialDepth) -> String {
    let visibility = if show_hidden { "hidden" } else { "visible" };
    match depth {
        MaterialDepth::Current => format!("{visibility}-current-v1.json"),
        MaterialDepth::Through(levels) => format!("{visibility}-depth-{levels}-v1.json"),
        MaterialDepth::All => filename(show_hidden).to_owned(),
    }
}

fn shared_depth(depth: MaterialDepth) -> u8 {
    match depth {
        MaterialDepth::Current => 0,
        MaterialDepth::Through(levels) => levels,
        MaterialDepth::All => u8::MAX,
    }
}

fn shared_variant(name: &str) -> Option<(bool, MaterialDepth)> {
    let (visibility, name) = name.split_once('-')?;
    let show_hidden = match visibility {
        "hidden" => true,
        "visible" => false,
        _ => return None,
    };
    let depth = match name {
        "v1.json" => MaterialDepth::All,
        "current-v1.json" => MaterialDepth::Current,
        name => {
            let levels = name.strip_prefix("depth-")?.strip_suffix("-v1.json")?;
            let value: u8 = levels.parse().ok()?;
            if value == 0 || value == u8::MAX || levels != value.to_string() {
                return None;
            }
            MaterialDepth::Through(value)
        }
    };
    Some((show_hidden, depth))
}

fn exclusions_key(excluded: &[String]) -> String {
    digest(&excluded.join("\n"))
}

fn describe_error(error: std::io::Error) -> String {
    format!("无法访问文件列表缓存：{error}")
}

fn file_size(path: &Path) -> Result<Option<u64>, String> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(describe_error(error)),
    };
    if !metadata.is_file() || crate::workspace_folder_move::link_or_reparse(&metadata) {
        return Err("文件列表缓存位置无效".into());
    }
    Ok(Some(metadata.len()))
}

fn valid_relative(path: &Path, entry: &LocalFile) -> bool {
    let mut components = path.components();
    matches!(components.next(), Some(Component::Normal(_)))
        && (if entry.is_directory {
            components.next().is_none()
        } else {
            components.all(|component| matches!(component, Component::Normal(_)))
        })
        && path.file_name().and_then(|name| name.to_str()) == Some(entry.name.as_str())
}

fn read_listing(key: &Key, folder: &Path) -> Option<DirectorySnapshot> {
    let directory = storage_directory(key, None, false).ok()??;
    read_snapshot(
        &directory.join(filename(key.show_hidden)),
        key,
        folder,
        None,
        MaterialDepth::All,
        &[],
    )
}

fn read_snapshot(
    path: &Path,
    key: &Key,
    folder: &Path,
    team: Option<&str>,
    depth: MaterialDepth,
    excluded: &[String],
) -> Option<DirectorySnapshot> {
    let size = file_size(&path).ok()??;
    let mut saved = read_saved_listing(File::open(path).ok()?, size).ok()??;
    if !saved
        .header
        .matches(&key.folder, key.show_hidden, team, depth)
        || saved.entries.len() > MATERIAL_MAX_ENTRIES
    {
        return None;
    }
    if team.is_some() {
        saved
            .entries
            .retain(|entry| !is_excluded(&entry.path, excluded));
    }
    for entry in &mut saved.entries {
        let shared_path;
        let relative = if team.is_some() {
            if entry.team_asset_id.is_some() {
                return None;
            }
            shared_path = nexus_core::team::relative_path(&entry.path)?;
            &shared_path
        } else {
            Path::new(&entry.path)
        };
        if !valid_relative(relative, entry) || !within_depth(relative, depth) {
            return None;
        }
        let path = folder.join(relative);
        super::validate_file_path(&path).ok()?;
        entry.path = path.into_os_string().into_string().ok()?;
    }
    Some(DirectorySnapshot {
        entries: saved.entries,
        material_depth: depth,
        truncated: false,
        modified: None,
        created: Instant::now(),
    })
}

fn read_saved_listing(file: impl Read, size: u64) -> std::io::Result<Option<SavedListing>> {
    if size > MAX_BYTES {
        return Ok(None);
    }
    let mut bytes = Vec::with_capacity(size as usize);
    file.take(MAX_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Ok(None);
    }
    Ok(serde_json::from_slice(&bytes).ok())
}

impl ListingHeader {
    fn matches(
        &self,
        folder: &str,
        show_hidden: bool,
        team: Option<&str>,
        depth: MaterialDepth,
    ) -> bool {
        self.version == FORMAT_VERSION
            && self.folder == folder
            && self.show_hidden == show_hidden
            && self.team.as_deref() == team
            && self.depth == team.map(|_| shared_depth(depth))
    }
}

pub(super) fn list_shared_indexes(
    root: &Path,
    team: &str,
    cancelled: &AtomicBool,
    mut resolve_scope: impl FnMut(&str) -> Option<ExplorerSharedCacheScope>,
) -> Result<SharedIndexCatalog, String> {
    let namespace = shared_namespace(team);
    let mut catalog = SharedIndexCatalog {
        indexes: Vec::new(),
        complete: true,
    };
    let Some(directory) =
        workspace_data_directory(root, &[".nexus", DIRECTORY, &namespace], false)?
    else {
        return Ok(catalog);
    };
    let mut legacy_bytes = MAX_CATALOG_LEGACY_BYTES;
    for (index, folder) in fs::read_dir(directory).map_err(describe_error)?.enumerate() {
        super::check_cancelled(cancelled)?;
        if index == MAX_CATALOG_FOLDERS {
            catalog.complete = false;
            break;
        }
        let Ok(folder) = folder else {
            catalog.complete = false;
            continue;
        };
        let name = folder.file_name();
        let Some(folder_digest) = name.to_str().filter(|name| {
            name.len() == 64
                && name
                    .bytes()
                    .all(|ch| ch.is_ascii_hexdigit() && !ch.is_ascii_uppercase())
        }) else {
            continue;
        };
        let Ok(metadata) = folder.metadata() else {
            catalog.complete = false;
            continue;
        };
        if !metadata.is_dir() || crate::workspace_folder_move::link_or_reparse(&metadata) {
            continue;
        }
        let Ok(files) = fs::read_dir(folder.path()) else {
            catalog.complete = false;
            continue;
        };
        let mut variants = Vec::new();
        for (index, file) in files.enumerate() {
            super::check_cancelled(cancelled)?;
            if index == MAX_CATALOG_FOLDER_ENTRIES {
                catalog.complete = false;
                break;
            }
            let Ok(file) = file else {
                catalog.complete = false;
                continue;
            };
            if let Some((show_hidden, depth)) = file.file_name().to_str().and_then(shared_variant) {
                variants.push((show_hidden, depth, file.path()));
            }
        }
        variants
            .sort_unstable_by_key(|(hidden, depth, _)| (*hidden, Reverse(shared_depth(*depth))));
        let mut previous_visibility = None;
        for (show_hidden, depth, path) in variants {
            super::check_cancelled(cancelled)?;
            if previous_visibility == Some(show_hidden) {
                continue;
            }
            let scope = |path: &str| {
                resolve_scope(path).filter(|scope| {
                    scope.root == root && scope.team_id == team && scope.unc_path == path
                })
            };
            match read_catalog_index(
                &path,
                folder_digest,
                team,
                (show_hidden, depth),
                scope,
                &mut legacy_bytes,
            ) {
                Ok(Some(index)) => {
                    previous_visibility = Some(show_hidden);
                    catalog.indexes.push(index);
                }
                Ok(None) => (),
                Err(()) => catalog.complete = false,
            }
        }
    }
    super::check_cancelled(cancelled)?;
    catalog.indexes.sort_unstable_by(|left, right| {
        (&left.path, left.show_hidden).cmp(&(&right.path, right.show_hidden))
    });
    Ok(catalog)
}

fn read_catalog_index(
    path: &Path,
    folder_digest: &str,
    team: &str,
    (show_hidden, depth): (bool, MaterialDepth),
    resolve_scope: impl FnOnce(&str) -> Option<ExplorerSharedCacheScope>,
    legacy_bytes: &mut u64,
) -> Result<Option<SharedIndex>, ()> {
    let metadata = fs::symlink_metadata(path).map_err(|_| ())?;
    if !metadata.is_file() || crate::workspace_folder_move::link_or_reparse(&metadata) {
        return Ok(None);
    }
    let mut file = File::open(path).map_err(|_| ())?;
    let metadata = file.metadata().map_err(|_| ())?;
    let size = metadata.len();
    if size == 0 || size > MAX_BYTES {
        return Ok(None);
    }
    let Some(header) = read_catalog_header(&mut file).map_err(|_| ())? else {
        return Ok(None);
    };
    let normalized = nexus_core::team::normalize_unc_directory(&header.folder);
    if normalized.as_deref() != Some(&header.folder)
        || digest(&header.folder) != folder_digest
        || !header.matches(&header.folder, show_hidden, Some(team), depth)
    {
        return Ok(None);
    }
    let Some(scope) = resolve_scope(&header.folder) else {
        return Ok(None);
    };
    let modified = metadata.modified().ok();
    let exclusions = exclusions_key(&scope.excluded);
    let file_count = match &header.summary {
        Some(summary)
            if summary.exclusions == exclusions && summary.file_count <= MATERIAL_MAX_ENTRIES =>
        {
            Some(summary.file_count)
        }
        _ => {
            let stamp = modified.map(|modified| LegacySummaryKey {
                bytes: size,
                modified,
                created: metadata.created().ok(),
                exclusions,
            });
            let cached = stamp.as_ref().and_then(|stamp| {
                let summaries = LEGACY_SUMMARIES.lock().ok()?;
                let (previous, count) = summaries.entries.get(path)?;
                (previous == stamp).then_some(*count)
            });
            if let Some(cached) = cached {
                cached
            } else {
                *legacy_bytes = legacy_bytes.checked_sub(size).ok_or(())?;
                file.rewind().map_err(|_| ())?;
                let saved = read_saved_listing(file, size).map_err(|_| ())?;
                let count = saved
                    .as_ref()
                    .and_then(|saved| legacy_file_count(saved, &scope, show_hidden, depth));
                if let Some(stamp) = stamp {
                    if let Ok(mut summaries) = LEGACY_SUMMARIES.lock() {
                        if !summaries.entries.contains_key(path) {
                            if summaries.entries.len() == MAX_CATALOG_LEGACY_SUMMARIES {
                                if let Some(oldest) = summaries.order.pop_front() {
                                    summaries.entries.remove(&oldest);
                                }
                            }
                            summaries.order.push_back(path.to_owned());
                        }
                        summaries.entries.insert(path.to_owned(), (stamp, count));
                    }
                }
                count
            }
        }
    };
    let updated_at = modified
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .and_then(|duration| u64::try_from(duration.as_millis()).ok())
        .unwrap_or_default();
    Ok(file_count.map(|file_count| SharedIndex {
        path: header.folder,
        updated_at,
        file_count,
        show_hidden,
        depth: shared_depth(depth),
    }))
}

fn read_catalog_header(file: &mut File) -> std::io::Result<Option<ListingHeader>> {
    // The header directly precedes the entries array in both v1 layouts.
    const ENTRIES: &[u8] = b",\"entries\":";
    let mut reader = file.take(MAX_CATALOG_HEADER_BYTES);
    let mut prefix = Vec::new();
    let mut block = [0; 1024];
    loop {
        let length = reader.read(&mut block)?;
        if length == 0 {
            return Ok(None);
        }
        prefix.extend_from_slice(&block[..length]);
        if let Some(end) = prefix
            .windows(ENTRIES.len())
            .position(|bytes| bytes == ENTRIES)
        {
            match prefix.get(end + ENTRIES.len()) {
                Some(b'[') => {
                    prefix.truncate(end);
                    prefix.push(b'}');
                    return Ok(serde_json::from_slice(&prefix).ok());
                }
                Some(_) => return Ok(None),
                None => (),
            }
        }
    }
}

fn legacy_file_count(
    saved: &SavedListing,
    scope: &ExplorerSharedCacheScope,
    show_hidden: bool,
    depth: MaterialDepth,
) -> Option<usize> {
    if !saved
        .header
        .matches(&scope.unc_path, show_hidden, Some(&scope.team_id), depth)
        || saved.entries.len() > MATERIAL_MAX_ENTRIES
    {
        return None;
    }
    let mut count = 0;
    for entry in &saved.entries {
        if is_excluded(&entry.path, &scope.excluded) {
            continue;
        }
        let relative = nexus_core::team::relative_path(&entry.path)?;
        if entry.team_asset_id.is_some()
            || !valid_relative(&relative, entry)
            || !within_depth(&relative, depth)
        {
            return None;
        }
        count += usize::from(!entry.is_directory);
    }
    Some(count)
}

pub(super) fn prepare(
    root: PathBuf,
    configured: &str,
    address: &Path,
    show_hidden: bool,
    refresh: bool,
    can_write: bool,
) -> Lookup {
    let Some(folder) = validated_folder(configured).filter(|path| same_folder(path, address))
    else {
        return Lookup::Unavailable;
    };
    let key = Key {
        root,
        folder: folder_key(&folder),
        show_hidden,
    };
    if !refresh {
        if let Some(snapshot) = read_listing(&key, address) {
            return Lookup::Hit(snapshot);
        }
    }
    if !can_write {
        return Lookup::Unavailable;
    }
    Lookup::Write(WriteTarget {
        local: Some(key),
        shared: None,
    })
}

impl WriteTarget {
    pub(super) fn combine(local: Option<Self>, shared: Option<Self>) -> Option<Self> {
        match (local, shared) {
            (Some(mut local), Some(shared)) => {
                local.shared = shared.shared;
                Some(local)
            }
            (local, shared) => local.or(shared),
        }
    }

    pub(super) fn begin(self) -> Option<WriteTicket> {
        let local = match self.local {
            Some(key) => {
                let mut pending = PENDING.lock().ok()?;
                pending.revision = pending.revision.wrapping_add(1);
                let revision = pending.revision;
                pending.current.insert(key.clone(), revision);
                Some(LocalWriteTicket { key, revision })
            }
            None => None,
        };
        Some(WriteTicket {
            local,
            shared: self.shared,
        })
    }
}

fn within_depth(relative: &Path, depth: MaterialDepth) -> bool {
    let components = match depth {
        MaterialDepth::Current => 1,
        MaterialDepth::Through(levels) => usize::from(levels) + 1,
        MaterialDepth::All => return true,
    };
    relative.components().take(components + 1).count() <= components
}

pub(super) fn is_excluded(relative: &str, excluded: &[String]) -> bool {
    let path = relative.replace('\\', "/").to_lowercase();
    path.split('/').any(|part| part == ".nexus")
        || excluded.iter().any(|rule| {
            path == *rule
                || path
                    .strip_prefix(rule)
                    .is_some_and(|tail| tail.starts_with('/'))
        })
}

impl SharedCache {
    pub(super) fn read_reporter(&self) -> Option<CacheReadReporter> {
        self.scope.cache_reads.clone()
    }

    pub(super) fn new(scope: ExplorerSharedCacheScope, show_hidden: bool) -> Self {
        let key = Key {
            root: scope.root.clone(),
            folder: scope.unc_path.clone(),
            show_hidden,
        };
        Self { scope, key }
    }

    pub(super) fn read(&self, folder: &Path, depth: MaterialDepth) -> Option<DirectorySnapshot> {
        let team = &self.scope.team_id;
        let directory = storage_directory(&self.key, Some(team), false).ok()??;
        let read = |depth| {
            read_snapshot(
                &directory.join(shared_filename(self.key.show_hidden, depth)),
                &self.key,
                folder,
                Some(team),
                depth,
                &self.scope.excluded,
            )
        };
        read(MaterialDepth::All)
            .or_else(|| (depth != MaterialDepth::All).then(|| read(depth)).flatten())
    }

    pub(super) fn target(self, depth: MaterialDepth, replace: bool) -> WriteTarget {
        WriteTarget {
            local: None,
            shared: Some(SharedWriteTarget {
                cache: self,
                depth,
                replace,
            }),
        }
    }
}

struct LimitedWriter<'a> {
    file: File,
    written: u64,
    cancelled: &'a AtomicBool,
}

impl Write for LimitedWriter<'_> {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        super::check_cancelled(self.cancelled).map_err(std::io::Error::other)?;
        if self.written.saturating_add(bytes.len() as u64) > MAX_BYTES {
            return Err(std::io::Error::other("文件列表缓存超出大小上限"));
        }
        let length = self.file.write(bytes)?;
        self.written += length as u64;
        Ok(length)
    }

    fn flush(&mut self) -> std::io::Result<()> {
        self.file.flush()
    }
}

impl WriteTicket {
    pub(super) fn depth(&self) -> MaterialDepth {
        self.shared
            .as_ref()
            .map_or(MaterialDepth::All, |shared| shared.depth)
    }

    pub(super) fn has_local(&self) -> bool {
        self.local.is_some()
    }

    pub(super) fn uses_shared(&self) -> bool {
        self.shared.is_some()
    }

    pub(super) fn verify_shared_source(&self, folder: &Path) -> Result<(), String> {
        if let Some(shared) = &self.shared {
            shared.verify_source(folder)?;
        }
        Ok(())
    }

    pub(super) fn previous(&self, folder: &Path) -> Option<DirectorySnapshot> {
        read_listing(&self.local.as_ref()?.key, folder)
    }

    pub(super) fn save(
        &self,
        folder: &Path,
        snapshot: &DirectorySnapshot,
        cancelled: &AtomicBool,
    ) -> Result<(), String> {
        self.save_rebuild(folder, snapshot, cancelled, || Ok(()))
    }

    pub(super) fn save_rebuild(
        &self,
        folder: &Path,
        snapshot: &DirectorySnapshot,
        cancelled: &AtomicBool,
        before_publish: impl FnOnce() -> Result<(), String>,
    ) -> Result<(), String> {
        if snapshot.material_depth != self.depth() || snapshot.truncated {
            return Err("文件列表未完整读取".into());
        }
        super::check_cancelled(cancelled)?;
        if let Some(local) = &self.local {
            local.save(folder, snapshot, cancelled)?;
        }
        if let Some(shared) = &self.shared {
            let published = shared.save_with_hook(folder, snapshot, cancelled, before_publish);
            if shared.replace {
                return published.map_err(|error| {
                    if self.local.is_some() {
                        format!("本机索引已更新，团队索引写入失败。{error}")
                    } else {
                        error
                    }
                });
            }
            if self.local.is_none() {
                return published;
            }
        }
        Ok(())
    }

    pub(super) fn save_browse(
        &self,
        folder: &Path,
        snapshot: &Arc<DirectorySnapshot>,
        cancelled: &AtomicBool,
    ) -> Result<(), String> {
        if snapshot.material_depth != self.depth() || snapshot.truncated {
            return Err("文件列表未完整读取".into());
        }
        super::check_cancelled(cancelled)?;
        if let Some(local) = &self.local {
            local.save(folder, snapshot, cancelled)?;
        }
        if let Some(shared) = &self.shared {
            shared.publish_browse(folder.to_owned(), Arc::clone(snapshot));
        }
        Ok(())
    }
}

fn stage_snapshot(
    key: &Key,
    team: Option<&str>,
    excluded: &[String],
    folder: &Path,
    snapshot: &DirectorySnapshot,
    cancelled: &AtomicBool,
) -> Result<(PathBuf, tempfile::NamedTempFile), String> {
    let mut entries = Vec::with_capacity(snapshot.entries.len());
    for entry in &snapshot.entries {
        super::check_cancelled(cancelled)?;
        let relative = Path::new(&entry.path)
            .strip_prefix(folder)
            .map_err(|_| "文件列表条目超出缓存文件夹")?;
        if !valid_relative(relative, entry) || !within_depth(relative, snapshot.material_depth) {
            return Err("文件列表条目无效".into());
        }
        let relative = relative.to_str().ok_or("文件列表条目无效")?;
        if team.is_some() && is_excluded(relative, excluded) {
            continue;
        }
        let mut entry = entry.clone();
        entry.path = relative.to_owned();
        if team.is_some() {
            entry.path = entry.path.replace('\\', "/");
            nexus_core::team::relative_path(&entry.path).ok_or("共享文件列表条目无效")?;
            entry.team_asset_id = None;
        }
        entries.push(entry);
    }
    let saved = SavedListing {
        header: ListingHeader {
            version: FORMAT_VERSION,
            folder: key.folder.clone(),
            show_hidden: key.show_hidden,
            team: team.map(str::to_owned),
            depth: team.map(|_| shared_depth(snapshot.material_depth)),
            summary: team.map(|_| ListingSummary {
                file_count: entries.iter().filter(|entry| !entry.is_directory).count(),
                exclusions: exclusions_key(excluded),
            }),
        },
        entries,
    };
    super::check_cancelled(cancelled)?;
    let directory = storage_directory(key, team, true)?.ok_or("无法创建文件列表缓存目录")?;
    let temp = tempfile::NamedTempFile::new_in(&directory).map_err(describe_error)?;
    let writer = LimitedWriter {
        file: temp.reopen().map_err(describe_error)?,
        written: 0,
        cancelled,
    };
    let mut writer = std::io::BufWriter::new(writer);
    serde_json::to_writer(&mut writer, &saved).map_err(|error| error.to_string())?;
    writer.flush().map_err(describe_error)?;
    drop(writer);
    super::check_cancelled(cancelled)?;
    temp.as_file().sync_all().map_err(describe_error)?;
    Ok((directory, temp))
}

impl LocalWriteTicket {
    fn save(
        &self,
        folder: &Path,
        snapshot: &DirectorySnapshot,
        cancelled: &AtomicBool,
    ) -> Result<(), String> {
        let (directory, temp) = stage_snapshot(&self.key, None, &[], folder, snapshot, cancelled)?;
        let pending = PENDING.lock().map_err(|_| "文件列表缓存不可用")?;
        if pending.current.get(&self.key) != Some(&self.revision)
            || cancelled.load(Ordering::Acquire)
        {
            return Err("文件列表缓存已更新或清理".into());
        }
        let destination = directory.join(filename(self.key.show_hidden));
        file_size(&destination)?;
        super::check_cancelled(cancelled)?;
        temp.persist(destination)
            .map_err(|error| describe_error(error.error))?;
        Ok(())
    }
}

impl SharedWriteTarget {
    fn verify_source(&self, folder: &Path) -> Result<(), String> {
        // Production targets are resolved from SMB. Unit tests use local
        // directories to emulate the writer's and reader's view of that share.
        #[cfg(test)]
        if crate::team_network_paths::folder_unc(folder).is_none() {
            return Ok(());
        }
        let actual = fs::canonicalize(folder).map_err(describe_error)?;
        crate::team_network_paths::folder_unc(&actual)
            .filter(|actual| actual.text().to_lowercase() == self.cache.scope.unc_path)
            .map(|_| ())
            .ok_or_else(|| "源目录解析到了团队共享位置之外".into())
    }

    fn publish_browse(&self, folder: PathBuf, snapshot: Arc<DirectorySnapshot>) {
        let Ok(slot) = super::SHARED_LISTING_SLOTS.try_acquire() else {
            return;
        };
        let this = self.clone();
        let cancelled = Arc::new(AtomicBool::new(false));
        let worker_cancelled = Arc::clone(&cancelled);
        let (complete, publication) = std::sync::mpsc::channel();
        let worker = std::thread::Builder::new()
            .name("nexus-shared-listing".into())
            .spawn(move || {
                let _slot = slot;
                if this.verify_source(&folder).is_ok() {
                    let _ = this.save_with_hook(&folder, &snapshot, &worker_cancelled, || Ok(()));
                }
                let _ = complete.send(());
            });
        if worker.is_ok()
            && publication
                .recv_timeout(super::SHARED_LISTING_TIMEOUT)
                .is_err()
        {
            cancelled.store(true, Ordering::Release);
        }
    }

    fn save_with_hook(
        &self,
        folder: &Path,
        snapshot: &DirectorySnapshot,
        cancelled: &AtomicBool,
        before_publish: impl FnOnce() -> Result<(), String>,
    ) -> Result<(), String> {
        let key = &self.cache.key;
        let scope = &self.cache.scope;
        let (directory, temp) = stage_snapshot(
            key,
            Some(&scope.team_id),
            &scope.excluded,
            folder,
            snapshot,
            cancelled,
        )?;
        super::check_cancelled(cancelled)?;
        if self.replace {
            self.verify_source(folder)?;
        }
        super::check_cancelled(cancelled)?;
        let destination = directory.join(shared_filename(key.show_hidden, self.depth));
        file_size(&destination)?;
        super::check_cancelled(cancelled)?;
        before_publish()?;
        if self.replace {
            temp.persist(destination)
                .map_err(|error| describe_error(error.error))?;
        } else {
            match temp.persist_noclobber(destination) {
                Ok(_) => (),
                Err(error) if error.error.kind() == ErrorKind::AlreadyExists => (),
                Err(error) => return Err(describe_error(error.error)),
            }
        }
        Ok(())
    }
}

impl Drop for LocalWriteTicket {
    fn drop(&mut self) {
        if let Ok(mut pending) = PENDING.lock() {
            if pending.current.get(&self.key) == Some(&self.revision) {
                pending.current.remove(&self.key);
            }
        }
    }
}

pub(super) fn usage(root: &Path, raw: &str, clear: bool) -> Result<u64, String> {
    let folder = validated_folder(raw).ok_or("缓存文件夹路径无效")?;
    let key = Key {
        root: root.to_owned(),
        folder: folder_key(&folder),
        show_hidden: false,
    };
    let mut pending = PENDING.lock().map_err(|_| "文件列表缓存不可用")?;
    if clear {
        pending
            .current
            .retain(|active, _| active.root != root || active.folder != key.folder);
    }
    let Some(directory) = storage_directory(&key, None, false)? else {
        return Ok(0);
    };
    let mut used = 0;
    for show_hidden in [false, true] {
        let path = directory.join(filename(show_hidden));
        if let Some(size) = file_size(&path)? {
            if clear {
                fs::remove_file(path).map_err(describe_error)?;
            } else {
                used += size;
            }
        }
    }
    Ok(used)
}

#[cfg(test)]
mod tests {
    use super::super::{
        list_path, material_snapshot_page, rebuild_material_index, DirectoryCache, ListingPage,
        MATERIAL_DIRECTORY_DEPTH,
    };
    use super::*;

    fn write_ticket(root: &Path, folder: &Path, show_hidden: bool) -> WriteTicket {
        let Lookup::Write(target) = prepare(
            root.to_owned(),
            folder.to_str().unwrap(),
            folder,
            show_hidden,
            true,
            true,
        ) else {
            panic!("expected a live cache refresh")
        };
        target.begin().expect("expected a cache write ticket")
    }

    fn disk_snapshot(root: &Path, folder: &Path, show_hidden: bool) -> DirectorySnapshot {
        let Lookup::Hit(snapshot) = prepare(
            root.to_owned(),
            folder.to_str().unwrap(),
            folder,
            show_hidden,
            false,
            false,
        ) else {
            panic!("expected saved file listing")
        };
        snapshot
    }

    fn team_cache(root: &Path, team: &str, scope: &str, show_hidden: bool) -> SharedCache {
        SharedCache::new(
            ExplorerSharedCacheScope {
                root: root.to_owned(),
                team_id: team.into(),
                connection_generation: 0,
                cache_reads: None,
                unc_path: scope.into(),
                excluded: vec!["private".into()],
            },
            show_hidden,
        )
    }

    fn fixture_listing(folder: &Path, files: &[&str], depth: MaterialDepth) -> DirectorySnapshot {
        DirectorySnapshot {
            entries: files
                .iter()
                .map(|relative| {
                    let path = folder.join(relative);
                    LocalFile {
                        name: path.file_name().unwrap().to_str().unwrap().into(),
                        path: path.to_str().unwrap().into(),
                        is_directory: false,
                        size: Some(1),
                        modified: None,
                        created: None,
                        team_asset_id: None,
                    }
                })
                .collect(),
            material_depth: depth,
            truncated: false,
            modified: None,
            created: Instant::now(),
        }
    }

    #[test]
    fn catalog_lists_only_authorized_team_folders_and_prefers_deepest_snapshot() {
        let fixture = tempfile::tempdir().unwrap();
        let source = fixture.path().join("offline-source");
        let recorded = r"\\nas\work\folder";
        let unapproved = r"\\nas\work\unapproved";
        let cancelled = AtomicBool::new(false);
        let save = |team, folder, hidden, files: &[&str], depth| {
            team_cache(fixture.path(), team, folder, hidden)
                .target(depth, false)
                .begin()
                .unwrap()
                .save(&source, &fixture_listing(&source, files, depth), &cancelled)
                .unwrap();
        };
        save(
            "team-a",
            recorded,
            false,
            &["root.hdr"],
            MaterialDepth::Current,
        );
        save(
            "team-a",
            recorded,
            false,
            &["root.hdr", "nested/other.hdr", "private/hidden.hdr"],
            MaterialDepth::All,
        );
        save(
            "team-a",
            recorded,
            true,
            &["extra.hdr"],
            MaterialDepth::Through(2),
        );
        save(
            "team-a",
            unapproved,
            false,
            &["root.hdr"],
            MaterialDepth::All,
        );
        save(
            "team-b",
            r"\\nas\work\other",
            false,
            &["root.hdr"],
            MaterialDepth::All,
        );

        let catalog = list_shared_indexes(fixture.path(), "team-a", &cancelled, |path| {
            assert_ne!(path, r"\\nas\work\other");
            (path == recorded).then(|| team_cache(fixture.path(), "team-a", path, false).scope)
        })
        .unwrap();
        assert!(catalog.complete);
        assert_eq!(catalog.indexes.len(), 2);
        let visible = &catalog.indexes[0];
        assert_eq!(visible.path, recorded);
        assert!(visible.updated_at > 0);
        assert!(!visible.show_hidden);
        assert_eq!((visible.depth, visible.file_count), (u8::MAX, 2));
        assert!(catalog.indexes[1].show_hidden);
        assert_eq!(
            (catalog.indexes[1].depth, catalog.indexes[1].file_count),
            (2, 1)
        );

        let cache = team_cache(fixture.path(), "team-a", recorded, false);
        let path = storage_directory(&cache.key, Some("team-a"), false)
            .unwrap()
            .unwrap()
            .join("visible-v1.json");
        assert!(read_catalog_index(
            &path,
            &digest(recorded),
            "team-a",
            (false, MaterialDepth::All),
            |_| Some(cache.scope),
            &mut 0,
        )
        .unwrap()
        .is_some());
        assert!(!source.exists());
    }

    #[test]
    fn legacy_catalog_reuses_counts_until_the_snapshot_or_exclusions_change() {
        let fixture = tempfile::tempdir().unwrap();
        let recorded = r"\\nas\work\legacy";
        let cache = team_cache(fixture.path(), "team-a", recorded, false);
        let folder_digest = digest(recorded);
        let path = storage_directory(&cache.key, Some("team-a"), true)
            .unwrap()
            .unwrap()
            .join("visible-v1.json");
        let write = |files: &[&str]| {
            let depth = MaterialDepth::All;
            let saved = SavedListing {
                header: ListingHeader {
                    version: FORMAT_VERSION,
                    folder: recorded.into(),
                    show_hidden: false,
                    team: Some("team-a".into()),
                    depth: Some(shared_depth(depth)),
                    summary: None,
                },
                entries: fixture_listing(Path::new(""), files, depth).entries,
            };
            serde_json::to_writer(File::create(&path).unwrap(), &saved).unwrap();
        };
        let read = |excluded: &[&str], mut budget| {
            let mut scope = cache.scope.clone();
            scope.excluded = excluded.iter().map(|value| (*value).into()).collect();
            read_catalog_index(
                &path,
                &folder_digest,
                "team-a",
                (false, MaterialDepth::All),
                |_| Some(scope),
                &mut budget,
            )
            .map(|index| index.unwrap().file_count)
        };
        write(&["root.hdr", "private/hidden.hdr"]);
        assert_eq!(read(&["private"], MAX_BYTES), Ok(1));
        assert_eq!(read(&["private"], 0), Ok(1));
        assert_eq!(read(&[], 0), Err(()));
        assert_eq!(read(&[], MAX_BYTES), Ok(2));
        write(&["root.hdr", "private/hidden.hdr", "new.hdr"]);
        assert_eq!(read(&[], 0), Err(()));
        assert_eq!(read(&[], MAX_BYTES), Ok(3));
    }

    #[test]
    fn failed_publish_guard_preserves_the_snapshot_and_catalog_count() {
        let fixture = tempfile::tempdir().unwrap();
        let source = fixture.path().join("offline-source");
        let recorded = r"\\nas\work\guard";
        let cache = team_cache(fixture.path(), "team-a", recorded, false);
        let cancelled = AtomicBool::new(false);
        let ticket = cache
            .clone()
            .target(MaterialDepth::All, true)
            .begin()
            .unwrap();
        ticket
            .save(
                &source,
                &fixture_listing(&source, &["old.hdr"], MaterialDepth::All),
                &cancelled,
            )
            .unwrap();
        let replacement = fixture_listing(&source, &["new.hdr", "other.hdr"], MaterialDepth::All);
        let read_count = || {
            list_shared_indexes(fixture.path(), "team-a", &cancelled, |_| {
                Some(cache.scope.clone())
            })
            .unwrap()
            .indexes[0]
                .file_count
        };
        assert_eq!(
            ticket.save_rebuild(&source, &replacement, &cancelled, || {
                assert_eq!(read_count(), 1);
                Err("guard rejected".into())
            }),
            Err("guard rejected".into())
        );
        assert_eq!(read_count(), 1);
        assert_eq!(
            cache.read(&source, MaterialDepth::All).unwrap().entries[0].name,
            "old.hdr"
        );

        ticket
            .save_rebuild(&source, &replacement, &cancelled, || Ok(()))
            .unwrap();
        assert_eq!(read_count(), 2);
    }

    #[test]
    fn flat_browse_publishes_a_portable_snapshot_without_descending() {
        let fixture = tempfile::tempdir().unwrap();
        let cache_root = fixture.path();
        let writer = cache_root.join("writer-mapping");
        let reader = cache_root.join("reader-mapping");
        fs::create_dir_all(writer.join("Nested")).unwrap();
        fs::create_dir(writer.join("Private")).unwrap();
        fs::write(writer.join("root.hdr"), b"root").unwrap();
        fs::write(writer.join("Nested/deep.hdr"), b"nested").unwrap();
        let scope = r"\\nas\work\parent";
        let cache = || team_cache(cache_root, "team-a", scope, false);
        let ticket = cache()
            .target(MaterialDepth::Current, false)
            .begin()
            .unwrap();
        let cancelled = AtomicBool::new(false);
        let listing = list_path(
            &writer,
            false,
            &DirectoryCache::default(),
            &cancelled,
            ListingPage {
                material_cache_write: Some(&ticket),
                ..ListingPage::default()
            },
        )
        .unwrap();
        assert_eq!(listing.entries.len(), 3);
        assert!(cache().read(&reader, MaterialDepth::All).is_none());
        assert!(cache().read(&reader, MaterialDepth::Through(1)).is_none());
        let snapshot = cache().read(&reader, MaterialDepth::Current).unwrap();
        assert_eq!(snapshot.entries.len(), 2);
        assert!(snapshot
            .entries
            .iter()
            .all(|row| Path::new(&row.path).starts_with(&reader)));
        assert!(!snapshot.entries.iter().any(|row| row.name == "Private"));
        assert!(team_cache(cache_root, "team-b", scope, false)
            .read(&reader, MaterialDepth::Current)
            .is_none());
        assert!(team_cache(cache_root, "team-a", scope, true)
            .read(&reader, MaterialDepth::Current)
            .is_none());
    }

    #[test]
    fn a_shared_rebuild_replaces_complete_rows_without_a_late_promotion_overwriting_them() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("network-mapping");
        let cache = || team_cache(root.path(), "team-a", r"\\nas\work\parent", false);
        let cancelled = AtomicBool::new(false);
        let snapshot = |name: &str, depth, truncated| DirectorySnapshot {
            entries: vec![LocalFile::folder(
                name.into(),
                folder.join(name).to_str().unwrap().into(),
            )],
            material_depth: depth,
            truncated,
            modified: None,
            created: Instant::now(),
        };
        let save = |name: &str, depth, replace, truncated| {
            cache().target(depth, replace).begin().unwrap().save(
                &folder,
                &snapshot(name, depth, truncated),
                &cancelled,
            )
        };
        save("shallow", MaterialDepth::Current, false, false).unwrap();
        save("promoted", MaterialDepth::All, false, false).unwrap();
        save("new", MaterialDepth::All, true, false).unwrap();
        save("old", MaterialDepth::All, false, false).unwrap();
        assert!(save("incomplete", MaterialDepth::All, true, true).is_err());
        for depth in [
            MaterialDepth::Current,
            MaterialDepth::Through(2),
            MaterialDepth::All,
        ] {
            assert_eq!(cache().read(&folder, depth).unwrap().entries[0].name, "new");
        }
    }

    #[test]
    fn a_local_snapshot_can_be_promoted_to_shared_storage_with_its_source_offline() {
        let fixture = tempfile::tempdir().unwrap();
        let local = fixture.path().join("data");
        let source = fixture.path().join("source");
        let reader = fixture.path().join("reader");
        fs::create_dir(&local).unwrap();
        fs::create_dir_all(source.join("nested")).unwrap();
        fs::write(source.join("nested/file.hdr"), b"material").unwrap();
        let cancelled = AtomicBool::new(false);
        let ticket = write_ticket(&local, &source, false);
        rebuild_material_index(&source, false, &ticket, &cancelled, || Ok(())).unwrap();
        fs::rename(&source, fixture.path().join("offline")).unwrap();

        let local_snapshot = disk_snapshot(&local, &source, false);
        let cache = || team_cache(fixture.path(), "team-a", r"\\nas\work\parent", false);
        cache()
            .target(MaterialDepth::All, false)
            .begin()
            .unwrap()
            .save(&source, &local_snapshot, &cancelled)
            .unwrap();
        let shared = cache().read(&reader, MaterialDepth::All).unwrap();
        assert!(shared
            .entries
            .iter()
            .any(|row| Path::new(&row.path) == reader.join("nested/file.hdr")));
    }

    #[test]
    fn a_team_only_rebuild_updates_only_the_selected_shared_snapshot() {
        let fixture = tempfile::tempdir().unwrap();
        let local = fixture.path().join("data");
        let source = fixture.path().join("source");
        fs::create_dir(&local).unwrap();
        fs::create_dir_all(source.join("nested")).unwrap();
        fs::write(source.join("old.hdr"), b"old").unwrap();
        let cancelled = AtomicBool::new(false);
        let local_ticket = write_ticket(&local, &source, false);
        let local_listing =
            rebuild_material_index(&source, false, &local_ticket, &cancelled, || Ok(())).unwrap();
        assert_eq!(local_listing.material_from_disk, Some(true));

        let cache = |scope| team_cache(fixture.path(), "team-a", scope, false);
        let selected = cache(r"\\nas\work\source");
        let sibling = cache(r"\\nas\work\sibling");
        assert!(selected.read(&source, MaterialDepth::All).is_none());
        fs::write(source.join("nested/new.hdr"), b"new").unwrap();
        let rebuild = |validate_scope: fn() -> Result<(), String>| {
            let ticket = selected
                .clone()
                .target(MaterialDepth::All, true)
                .begin()
                .unwrap();
            rebuild_material_index(&source, false, &ticket, &cancelled, validate_scope)
        };
        assert_eq!(
            rebuild(|| Err("团队工作空间已切换".into()))
                .err()
                .as_deref(),
            Some("团队工作空间已切换")
        );
        assert!(selected.read(&source, MaterialDepth::All).is_none());

        let listing = rebuild(|| Ok(())).unwrap();
        assert_eq!(listing.material_from_shared_cache, Some(true));
        assert_eq!(listing.material_from_disk, None);
        assert_eq!(listing.material_file_count, Some(2));
        let saved = selected.read(&source, MaterialDepth::All).unwrap();
        assert!(saved.entries.iter().any(|entry| entry.name == "new.hdr"));
        assert!(sibling.read(&source, MaterialDepth::All).is_none());
        let personal = disk_snapshot(&local, &source, false);
        assert!(!personal.entries.iter().any(|entry| entry.name == "new.hdr"));
    }

    #[test]
    fn shallow_refresh_persists_recursive_listing_for_offline_reopen() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path().join("data");
        let share = fixture.path().join("share");
        fs::create_dir(&root).unwrap();
        fs::create_dir_all(share.join("child/grandchild")).unwrap();
        fs::write(share.join("root.hdr"), b"root").unwrap();
        fs::write(share.join("child/grandchild/nested.hdr"), b"nested").unwrap();
        let cancelled = AtomicBool::new(false);
        let ticket = write_ticket(&root, &share, false);
        let initial = list_path(
            &share,
            true,
            &DirectoryCache::default(),
            &cancelled,
            ListingPage {
                material_cache_write: Some(&ticket),
                material_facets: true,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(initial.material_file_count, Some(1));
        assert_eq!(initial.material_cache_incomplete, None);
        assert!(usage(&root, share.to_str().unwrap(), false).unwrap() > 0);

        fs::rename(&share, fixture.path().join("offline-share")).unwrap();
        let snapshot = disk_snapshot(&root, &share, false);
        let page = ListingPage {
            material_from_disk: true,
            material_facets: true,
            ..Default::default()
        };
        let shallow = material_snapshot_page(&share, &snapshot, &cancelled, page).unwrap();
        assert_eq!(shallow.entries.len(), 2);
        assert_eq!(shallow.material_file_count, Some(1));
        assert_eq!(shallow.material_from_disk, Some(true));
        let first_level = material_snapshot_page(
            &share,
            &snapshot,
            &cancelled,
            ListingPage {
                material_depth: MaterialDepth::Through(1),
                ..page
            },
        )
        .unwrap();
        assert_eq!(first_level.material_file_count, Some(1));
        let second_level = material_snapshot_page(
            &share,
            &snapshot,
            &cancelled,
            ListingPage {
                material_depth: MaterialDepth::Through(2),
                ..page
            },
        )
        .unwrap();
        assert_eq!(second_level.material_file_count, Some(2));
        let nested = material_snapshot_page(
            &share,
            &snapshot,
            &cancelled,
            ListingPage {
                material_depth: MaterialDepth::All,
                query: Some("nested"),
                ..page
            },
        )
        .unwrap();
        assert_eq!(nested.material_file_count, Some(1));
        assert_eq!(
            nested.entries[0].path,
            share
                .join("child")
                .join("grandchild")
                .join("nested.hdr")
                .to_str()
                .unwrap()
        );
        assert!(matches!(
            prepare(root, share.to_str().unwrap(), &share, true, false, false),
            Lookup::Unavailable
        ));
    }

    #[test]
    fn explicit_rebuild_publishes_new_files_and_preserves_index_on_partial_read() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path().join("data");
        let share = fixture.path().join("share");
        fs::create_dir(&root).unwrap();
        fs::create_dir_all(share.join("child")).unwrap();
        fs::write(share.join("old.hdr"), b"old").unwrap();
        let cancelled = AtomicBool::new(false);
        let rebuild = || {
            rebuild_material_index(
                &share,
                false,
                &write_ticket(&root, &share, false),
                &cancelled,
                || Ok(()),
            )
        };
        assert_eq!(rebuild().unwrap().material_file_count, Some(1));

        fs::write(share.join("child/new.hdr"), b"new").unwrap();
        assert_eq!(rebuild().unwrap().material_file_count, Some(2));
        let mut deep = share.clone();
        for _ in 0..=MATERIAL_DIRECTORY_DEPTH {
            deep.push("d");
        }
        fs::create_dir_all(&deep).unwrap();
        fs::remove_file(share.join("old.hdr")).unwrap();
        assert!(rebuild().is_err());

        fs::rename(&share, fixture.path().join("offline-share")).unwrap();
        assert!(rebuild().is_err());
        let snapshot = disk_snapshot(&root, &share, false);
        assert!(snapshot.entries.iter().any(|entry| entry.name == "old.hdr"));
        assert!(snapshot.entries.iter().any(|entry| entry.name == "new.hdr"));
    }

    #[test]
    fn larger_recursive_snapshots_reopen_offline() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path().join("data");
        let share = fixture.path().join("offline");
        fs::create_dir(&root).unwrap();
        let count = super::super::MAX_ENTRIES + 1;
        let snapshot = DirectorySnapshot {
            entries: (0..count)
                .map(|index| {
                    let name = format!("texture-{index:05}.hdr");
                    LocalFile {
                        path: share.join("child").join(&name).to_str().unwrap().into(),
                        name,
                        is_directory: false,
                        size: Some(100),
                        modified: Some(1000),
                        created: None,
                        team_asset_id: None,
                    }
                })
                .collect(),
            material_depth: MaterialDepth::All,
            truncated: false,
            modified: None,
            created: Instant::now(),
        };
        let active = write_ticket(&root, &share, false);
        let pending = prepare(
            root.clone(),
            share.to_str().unwrap(),
            &share,
            false,
            false,
            true,
        );
        assert!(matches!(&pending, Lookup::Write(_)));
        active
            .save(&share, &snapshot, &AtomicBool::new(false))
            .unwrap();
        let reopened = disk_snapshot(&root, &share, false);
        assert_eq!(reopened.entries.len(), count);
        assert!(!reopened.truncated);
        assert_eq!(reopened.entries.last().unwrap().name, "texture-20000.hdr");
    }

    #[test]
    fn incomplete_newer_and_cleared_reads_cannot_overwrite_saved_listing() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path().join("data");
        let share = fixture.path().join("share");
        fs::create_dir(&root).unwrap();
        fs::create_dir(&share).unwrap();
        let cancelled = AtomicBool::new(false);
        let initial = DirectorySnapshot {
            entries: vec![LocalFile::folder(
                "old".into(),
                share.join("old").to_str().unwrap().into(),
            )],
            material_depth: MaterialDepth::All,
            truncated: false,
            modified: None,
            created: Instant::now(),
        };
        write_ticket(&root, &share, false)
            .save(&share, &initial, &cancelled)
            .unwrap();
        let older = write_ticket(&root, &share, false);
        let newer = write_ticket(&root, &share, false);
        let mut partial = DirectorySnapshot {
            entries: Vec::new(),
            material_depth: MaterialDepth::All,
            truncated: true,
            modified: None,
            created: Instant::now(),
        };
        assert!(newer.save(&share, &partial, &cancelled).is_err());
        partial.truncated = false;
        partial.material_depth = MaterialDepth::Through(1);
        assert!(newer.save(&share, &partial, &cancelled).is_err());
        assert!(older.save(&share, &initial, &cancelled).is_err());
        assert_eq!(disk_snapshot(&root, &share, false).entries[0].name, "old");

        // The directory depth cap makes this refresh partial. Keep the old
        // complete rows displayed as well as preserving the saved file.
        let mut deep = share.clone();
        for _ in 0..34 {
            deep.push("d");
        }
        fs::create_dir_all(deep).unwrap();
        let partial_refresh = write_ticket(&root, &share, false);
        let listed = list_path(
            &share,
            true,
            &DirectoryCache::default(),
            &cancelled,
            ListingPage {
                material_depth: MaterialDepth::All,
                material_cache_write: Some(&partial_refresh),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(listed.material_from_disk, Some(true));
        assert_eq!(listed.material_cache_incomplete, Some(true));
        assert_eq!(listed.entries[0].name, "old");

        let cleared = write_ticket(&root, &share, false);
        usage(&root, share.to_str().unwrap(), true).unwrap();
        assert!(cleared.save(&share, &initial, &cancelled).is_err());
        assert_eq!(usage(&root, share.to_str().unwrap(), false).unwrap(), 0);
    }
}

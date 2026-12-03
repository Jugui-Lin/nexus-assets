use super::{network_paths::UncDirectory, ConnectionIdentity, Desktop, Workspace};
use crate::folder_browser;
use nexus_core::clean_path;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::VecDeque,
    fs,
    io::{self, ErrorKind, Write},
    path::{Path, PathBuf},
    sync::{atomic::Ordering, Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::Manager;

const PROBE_TIMEOUT: Duration = Duration::from_secs(3);
const PROBE_INTERVAL: Duration = Duration::from_secs(20);
static PROBE_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);

pub(crate) const SHARED_THUMBNAILS: &str = "thumbnail-cache";
pub(crate) const FOLDER_LISTINGS: &str = "explorer-folder-list-cache";
pub(crate) const INDEXED_THUMBNAILS: &str = "indexed-thumbnails";
pub(crate) const LOCAL_TEAM_THUMBNAILS: &str = "team-thumbnail-cache";
pub(crate) const LOCAL_EXPLORER_THUMBNAILS: &str = "explorer-thumbnail-cache";

pub(crate) fn explorer_thumbnail_namespace(team_id: &str) -> String {
    format!("explorer-{}", team_digest(team_id))
}

pub(crate) fn folder_listing_namespace(team_id: &str) -> String {
    format!("team-{}", team_digest(team_id))
}

fn team_digest(team_id: &str) -> String {
    Sha256::digest(team_id.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Status {
    ReadWrite,
    ReadOnly,
    Offline,
    Unconfigured,
    Untrusted,
    Unsupported,
    Legacy,
    Unknown,
    Mixed,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
enum Mode {
    SharedPreferred,
    SharedReadLocalWrite,
    Local,
    LegacyConfigured,
    LegacyPerLibrary,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum CacheReadSource {
    Shared,
    Local,
    Legacy,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum CacheReadKind {
    CatalogThumbnail,
    ExplorerThumbnail,
    FolderListing,
}

#[derive(Clone, PartialEq, Eq)]
struct Key {
    identity: ConnectionIdentity,
    generation: u64,
    revision: Option<u64>,
    root: Option<String>,
    status: Status,
}

impl Key {
    fn current(data: &Workspace) -> Option<Self> {
        data.prefs.connection.as_ref()?;
        let identity = data.prefs.connection_identity.as_ref()?;
        let cached = data
            .cache
            .as_ref()
            .filter(|cache| cache.identity() == *identity);
        let synced = data.synced_thumbnail_settings(identity);
        let shared = data.team_thumbnail_config(identity, cached);
        let root = data.thumbnail_cache_root_for(identity, shared);
        let status = match (shared, root) {
            (Some(_), Some(_)) if !cfg!(windows) => Status::Unsupported,
            (Some(_), Some(root)) if !data.thumbnail_cache_trusted_for(&identity.team_id, root) => {
                Status::Untrusted
            }
            // The actual health is determined by the probe for this key.
            (Some(_), Some(_)) => Status::ReadWrite,
            (Some(_), None) => Status::Unconfigured,
            (None, _) if cached.is_none() && synced.is_none() && root.is_none() => Status::Unknown,
            (None, _) => Status::Legacy,
        };
        Some(Self {
            identity: identity.clone(),
            generation: data.connection_generation,
            revision: shared.map(|settings| settings.revision),
            root: root.map(str::to_owned),
            status,
        })
    }

    fn probe_root(&self) -> Option<PathBuf> {
        let root = self
            .root
            .as_deref()
            .filter(|_| self.status == Status::ReadWrite)?;
        Some(UncDirectory::parse(root)?.text().into())
    }
}

struct Observation {
    key: Key,
    kind: CacheReadKind,
    source: CacheReadSource,
}

#[derive(Clone)]
pub(crate) struct CacheReadReporter {
    key: Key,
    reads: Arc<Mutex<VecDeque<Observation>>>,
}

impl CacheReadReporter {
    pub(crate) fn record(&self, kind: CacheReadKind, mut source: CacheReadSource) {
        if source == CacheReadSource::Shared && self.key.status == Status::Legacy {
            source = CacheReadSource::Legacy;
        }
        if let Ok(mut reads) = self.reads.lock() {
            reads.retain(|read| read.key != self.key || read.kind != kind);
            reads.push_front(Observation {
                key: self.key.clone(),
                kind,
                source,
            });
            reads.truncate(12);
        }
    }
}

#[derive(Default)]
pub(super) struct CacheHealth {
    probes: tokio::sync::Mutex<[Option<Checked>; 3]>,
    reads: Arc<Mutex<VecDeque<Observation>>>,
}

impl CacheHealth {
    pub(super) fn reporter(&self, data: &Workspace) -> Option<CacheReadReporter> {
        Some(CacheReadReporter {
            key: Key::current(data)?,
            reads: Arc::clone(&self.reads),
        })
    }

    fn last_read(&self, key: &Key, kind: CacheReadKind) -> Option<CacheReadSource> {
        self.reads
            .lock()
            .ok()?
            .iter()
            .find(|read| read.key == *key && read.kind == kind)
            .map(|read| read.source)
    }
}

struct Checked {
    key: Key,
    time: Instant,
    status: Status,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CacheLocation {
    status: Status,
    path: Option<String>,
    mode: Mode,
    last_read_source: Option<CacheReadSource>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheHealthReport {
    status: Status,
    shared_root: Option<String>,
    thumbnail_cache: CacheLocation,
    folder_list_cache: CacheLocation,
    local_thumbnail_path: String,
    local_thumbnail_index_path: String,
    local_explorer_thumbnail_path: String,
    local_explorer_folder_thumbnail_path: String,
    local_folder_list_path: String,
}

fn cache_mode(status: &Status, legacy_per_library: bool, legacy_path: bool) -> Mode {
    match status {
        Status::ReadWrite => Mode::SharedPreferred,
        Status::ReadOnly => Mode::SharedReadLocalWrite,
        Status::Legacy if legacy_path => Mode::LegacyConfigured,
        _ if legacy_per_library => Mode::LegacyPerLibrary,
        _ => Mode::Local,
    }
}

pub(super) async fn read(
    app: tauri::AppHandle,
    team_id: String,
    file_workspace: bool,
) -> Result<CacheHealthReport, String> {
    let desktop = app.state::<Desktop>();
    let mut cached = desktop.cache_health.probes.lock().await;
    let prepared = app.clone();
    let key = tauri::async_runtime::spawn_blocking(move || {
        let desktop = prepared.state::<Desktop>();
        let mut data = desktop.data.lock().map_err(|_| "无法读取团队连接设置")?;
        if data.prefs.synced_thumbnail_settings.is_none() {
            desktop.load_thumbnail_catalog(&mut data);
        }
        Key::current(&data).ok_or("请先确认当前团队连接")
    })
    .await
    .map_err(|error| error.to_string())??;
    if key.identity.team_id != team_id {
        return Err("团队工作空间已切换".into());
    }

    let listing_namespace = folder_listing_namespace(&team_id);
    let thumbnail_namespace = explorer_thumbnail_namespace(&team_id);
    let thumbnail_parts = if file_workspace {
        vec![
            ".nexus",
            SHARED_THUMBNAILS,
            &thumbnail_namespace,
            INDEXED_THUMBNAILS,
        ]
    } else {
        vec![".nexus", SHARED_THUMBNAILS]
    };
    let folder_parts = [".nexus", FOLDER_LISTINGS, &listing_namespace];
    let shared_root = key.root.as_deref().filter(|_| key.revision.is_some());
    let location = |parts: &[&str]| {
        shared_root.map(|root| {
            let path = parts
                .iter()
                .fold(PathBuf::from(root), |path, part| path.join(part));
            clean_path(&path)
        })
    };
    let thumbnail_path = location(&thumbnail_parts).or_else(|| {
        let root = key.root.as_deref()?;
        (key.status == Status::Legacy && !file_workspace)
            .then(|| clean_path(&Path::new(root).join(".nexus").join(SHARED_THUMBNAILS)))
    });
    let folders_path = location(&folder_parts);

    let (thumbnails, folders) = if let Some(root) = key.probe_root() {
        let (thumbnail_checks, folder_checks) = cached.split_at_mut(2);
        tokio::join!(
            check(
                &mut thumbnail_checks[usize::from(file_workspace)],
                &app,
                &key,
                root.clone(),
                &thumbnail_parts
            ),
            check(&mut folder_checks[0], &app, &key, root, &folder_parts),
        )
    } else {
        let folders = if key.status == Status::Legacy {
            Status::Unconfigured
        } else {
            key.status.clone()
        };
        (key.status.clone(), folders)
    };
    if !current(&app, &key) {
        return Err("团队缓存设置已变更，请重新检测".into());
    }

    let thumbnail_kind = if file_workspace {
        CacheReadKind::ExplorerThumbnail
    } else {
        CacheReadKind::CatalogThumbnail
    };
    let root = &app.state::<crate::AppState>().inner().root;
    let status = if thumbnails == folders || key.status == Status::Legacy {
        thumbnails.clone()
    } else {
        Status::Mixed
    };
    Ok(CacheHealthReport {
        status,
        shared_root: shared_root.map(str::to_owned),
        thumbnail_cache: CacheLocation {
            mode: cache_mode(
                &thumbnails,
                !file_workspace && matches!(thumbnails, Status::Legacy | Status::Unconfigured),
                thumbnail_path.is_some(),
            ),
            status: thumbnails,
            path: thumbnail_path,
            last_read_source: desktop.cache_health.last_read(&key, thumbnail_kind),
        },
        folder_list_cache: CacheLocation {
            mode: cache_mode(&folders, false, false),
            status: folders,
            path: folders_path,
            last_read_source: desktop
                .cache_health
                .last_read(&key, CacheReadKind::FolderListing),
        },
        local_thumbnail_path: clean_path(&root.join(LOCAL_TEAM_THUMBNAILS)),
        local_thumbnail_index_path: clean_path(&root.join(INDEXED_THUMBNAILS)),
        local_explorer_thumbnail_path: clean_path(&root.join(LOCAL_EXPLORER_THUMBNAILS)),
        local_explorer_folder_thumbnail_path: clean_path(
            &root.join(crate::thumbnail_cache_limit::FOLDER_CACHE),
        ),
        local_folder_list_path: clean_path(&root.join(FOLDER_LISTINGS)),
    })
}

async fn check(
    cached: &mut Option<Checked>,
    app: &tauri::AppHandle,
    key: &Key,
    root: PathBuf,
    parts: &[&str],
) -> Status {
    if let Some(check) = cached
        .as_ref()
        .filter(|check| check.key == *key && check.time.elapsed() < PROBE_INTERVAL)
    {
        return check.status.clone();
    }
    let status = probe(app, key, root, parts).await;
    *cached = Some(Checked {
        key: key.clone(),
        time: Instant::now(),
        status: status.clone(),
    });
    status
}

fn current(app: &tauri::AppHandle, key: &Key) -> bool {
    app.state::<Desktop>()
        .data
        .lock()
        .ok()
        .and_then(|data| Key::current(&data))
        .as_ref()
        == Some(key)
}

async fn probe(app: &tauri::AppHandle, key: &Key, root: PathBuf, parts: &[&str]) -> Status {
    let app = app.clone();
    let key = key.clone();
    let parts: Vec<String> = parts.iter().map(|part| (*part).to_owned()).collect();
    folder_browser::read_with_slots(&PROBE_SLOTS, PROBE_TIMEOUT, move |cancelled| {
        let writable = || !cancelled.load(Ordering::Acquire) && current(&app, &key);
        Ok(probe_directory(&root, &parts, writable))
    })
    .await
    .unwrap_or(Status::Offline)
}

fn real_directory(path: &Path) -> io::Result<PathBuf> {
    let metadata = fs::symlink_metadata(path)?;
    if !metadata.is_dir() || crate::folder_deletion::is_link(&metadata) {
        return Err(ErrorKind::InvalidData.into());
    }
    fs::canonicalize(path)
}

fn write_status(error: io::Error) -> Status {
    match error.kind() {
        ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem => Status::ReadOnly,
        _ if cfg!(windows) && matches!(error.raw_os_error(), Some(19 | 65 | 82 | 112)) => {
            Status::ReadOnly
        }
        _ => Status::Offline,
    }
}

fn probe_directory(root: &Path, parts: &[String], can_write: impl Fn() -> bool) -> Status {
    let Ok(resolved) = real_directory(root) else {
        return Status::Offline;
    };
    if let Some(requested) = UncDirectory::parse(&clean_path(root)) {
        if UncDirectory::parse(&clean_path(&resolved))
            .and_then(|actual| actual.relative_to(&requested))
            .as_deref()
            != Some("")
        {
            return Status::Offline;
        }
    }
    let root = resolved;
    let mut directory = root.clone();
    for part in parts {
        let path = directory.join(part);
        directory = match real_directory(&path) {
            Ok(path) => path,
            Err(error) if error.kind() == ErrorKind::NotFound => {
                if !can_write() {
                    return Status::Offline;
                }
                if let Err(error) = fs::create_dir(&path) {
                    if error.kind() != ErrorKind::AlreadyExists {
                        return write_status(error);
                    }
                }
                match real_directory(&path) {
                    Ok(path) => path,
                    Err(_) => return Status::Offline,
                }
            }
            Err(_) => return Status::Offline,
        };
        if directory == root || !directory.starts_with(&root) {
            return Status::Offline;
        }
    }
    if fs::read_dir(&directory)
        .and_then(|mut entries| entries.next().transpose())
        .is_err()
        || !can_write()
    {
        return Status::Offline;
    }
    match write_scratch(&directory) {
        Ok(()) => Status::ReadWrite,
        Err(error) => write_status(error),
    }
}

fn write_scratch(directory: &Path) -> io::Result<()> {
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // Delete-on-close asks Windows for delete permission before creating the file.
        const FILE_FLAG_DELETE_ON_CLOSE: u32 = 0x0400_0000;
        let path = directory.join(format!(".nexus-cache-health-{}", uuid::Uuid::new_v4()));
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .custom_flags(FILE_FLAG_DELETE_ON_CLOSE)
            .open(&path)?;
        file.write_all(b"Nexus cache health\n")?;
        drop(file);
        match fs::symlink_metadata(&path) {
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error),
            Ok(_) => fs::remove_file(&path),
        }
    }
    #[cfg(not(windows))]
    {
        let mut file = tempfile::Builder::new()
            .prefix(".nexus-cache-health-")
            .tempfile_in(directory)?;
        let wrote = file.write_all(b"Nexus cache health\n");
        let removed = file.close();
        wrote.and(removed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn health_probe_stays_within_product_directories_and_cleans_the_scratch_file() {
        let root = tempfile::tempdir().unwrap();
        let parts = [".nexus".to_owned(), SHARED_THUMBNAILS.to_owned()];
        assert_eq!(
            probe_directory(root.path(), &parts, || false),
            Status::Offline
        );
        assert!(!root.path().join(".nexus").exists());
        assert_eq!(
            probe_directory(root.path(), &parts, || true),
            Status::ReadWrite
        );
        let directory = root.path().join(".nexus").join(SHARED_THUMBNAILS);
        assert_eq!(fs::read_dir(directory).unwrap().count(), 0);
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 1);
    }

    #[test]
    fn health_probe_leaves_conflicts_intact_and_distinguishes_permission_errors() {
        let root = tempfile::tempdir().unwrap();
        let parts = [".nexus".to_owned(), FOLDER_LISTINGS.to_owned()];
        let conflict = root.path().join(".nexus");
        fs::write(&conflict, b"existing").unwrap();
        assert_eq!(
            probe_directory(root.path(), &parts, || true),
            Status::Offline
        );
        assert_eq!(fs::read(conflict).unwrap(), b"existing");
        assert_eq!(
            write_status(ErrorKind::PermissionDenied.into()),
            Status::ReadOnly
        );
        assert_eq!(write_status(ErrorKind::TimedOut.into()), Status::Offline);
    }

    #[test]
    fn observations_are_specific_to_the_connection_and_cache() {
        let health = CacheHealth::default();
        let key = Key {
            identity: ConnectionIdentity {
                team_id: "team".into(),
                member_id: "member".into(),
            },
            generation: 2,
            revision: Some(1),
            root: Some(r"\\fixture\cache".into()),
            status: Status::ReadWrite,
        };
        let reporter = CacheReadReporter {
            key: key.clone(),
            reads: Arc::clone(&health.reads),
        };
        reporter.record(CacheReadKind::FolderListing, CacheReadSource::Shared);
        reporter.record(CacheReadKind::FolderListing, CacheReadSource::Local);
        assert_eq!(
            health.last_read(&key, CacheReadKind::FolderListing),
            Some(CacheReadSource::Local)
        );
        assert_eq!(
            health.last_read(&key, CacheReadKind::ExplorerThumbnail),
            None
        );
        let switched = Key {
            generation: 3,
            ..key
        };
        assert_eq!(
            health.last_read(&switched, CacheReadKind::FolderListing),
            None
        );
    }
}

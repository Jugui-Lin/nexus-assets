use super::{
    locate_path_key, parse_address, Address, DirectorySnapshot, LocalFile, MaterialDepth,
    MATERIAL_MAX_ENTRIES,
};
use crate::workspace_data::workspace_data_directory;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::{self, File},
    io::{ErrorKind, Read, Write},
    path::{Component, Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        LazyLock, Mutex,
    },
    time::Instant,
};

const DIRECTORY: &str = "explorer-folder-list-cache";
const FORMAT_VERSION: u8 = 1;
const MAX_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Eq, Hash, PartialEq)]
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
    version: u8,
    folder: String,
    show_hidden: bool,
    entries: Vec<LocalFile>,
}

pub(super) enum Lookup {
    Hit(DirectorySnapshot),
    Write(WriteTarget),
    Unavailable,
}

pub(super) struct WriteTicket {
    key: Key,
    revision: u64,
}

pub(super) struct WriteTarget(Key);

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

fn storage_directory(root: &Path, folder: &str, create: bool) -> Result<Option<PathBuf>, String> {
    let digest: String = Sha256::digest(folder.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    workspace_data_directory(root, &[DIRECTORY, &digest], create)
}

fn filename(show_hidden: bool) -> &'static str {
    if show_hidden {
        "hidden-v1.json"
    } else {
        "visible-v1.json"
    }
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
    let directory = storage_directory(&key.root, &key.folder, false).ok()??;
    let path = directory.join(filename(key.show_hidden));
    let size = file_size(&path).ok()??;
    if size > MAX_BYTES {
        return None;
    }
    let mut bytes = Vec::with_capacity(size as usize);
    File::open(path)
        .ok()?
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() as u64 > MAX_BYTES {
        return None;
    }
    let mut saved: SavedListing = serde_json::from_slice(&bytes).ok()?;
    if saved.version != FORMAT_VERSION
        || saved.folder != key.folder
        || saved.show_hidden != key.show_hidden
        || saved.entries.len() > MATERIAL_MAX_ENTRIES
    {
        return None;
    }
    for entry in &mut saved.entries {
        let relative = Path::new(&entry.path);
        if !valid_relative(relative, entry) {
            return None;
        }
        let path = folder.join(relative);
        super::validate_file_path(&path).ok()?;
        entry.path = path.into_os_string().into_string().ok()?;
    }
    Some(DirectorySnapshot {
        entries: saved.entries,
        material_depth: MaterialDepth::All,
        truncated: false,
        modified: None,
        created: Instant::now(),
    })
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
    Lookup::Write(WriteTarget(key))
}

impl WriteTarget {
    pub(super) fn begin(self) -> Option<WriteTicket> {
        let key = self.0;
        let mut pending = PENDING.lock().ok()?;
        pending.revision = pending.revision.wrapping_add(1);
        let revision = pending.revision;
        pending.current.insert(
            Key {
                root: key.root.clone(),
                folder: key.folder.clone(),
                show_hidden: key.show_hidden,
            },
            revision,
        );
        Some(WriteTicket { key, revision })
    }
}

struct LimitedWriter {
    file: File,
    written: u64,
}

impl Write for LimitedWriter {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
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
    pub(super) fn previous(&self, folder: &Path) -> Option<DirectorySnapshot> {
        read_listing(&self.key, folder)
    }

    pub(super) fn save(
        &self,
        folder: &Path,
        snapshot: &DirectorySnapshot,
        cancelled: &AtomicBool,
    ) -> Result<(), String> {
        if snapshot.material_depth != MaterialDepth::All
            || snapshot.truncated
            || cancelled.load(Ordering::Acquire)
        {
            return Err("文件列表未完整读取".into());
        }
        let mut entries = Vec::with_capacity(snapshot.entries.len());
        for entry in &snapshot.entries {
            super::check_cancelled(cancelled)?;
            let relative = Path::new(&entry.path)
                .strip_prefix(folder)
                .map_err(|_| "文件列表条目超出缓存文件夹")?;
            if !valid_relative(relative, entry) {
                return Err("文件列表条目无效".into());
            }
            let mut entry = entry.clone();
            entry.path = relative.to_str().ok_or("文件列表条目无效")?.to_owned();
            entries.push(entry);
        }
        let saved = SavedListing {
            version: FORMAT_VERSION,
            folder: self.key.folder.clone(),
            show_hidden: self.key.show_hidden,
            entries,
        };
        let directory = storage_directory(&self.key.root, &self.key.folder, true)?
            .ok_or("无法创建文件列表缓存目录")?;
        let temp = tempfile::NamedTempFile::new_in(&directory).map_err(describe_error)?;
        let writer = LimitedWriter {
            file: temp.reopen().map_err(describe_error)?,
            written: 0,
        };
        use std::io::BufWriter;
        let mut writer = BufWriter::new(writer);
        serde_json::to_writer(&mut writer, &saved).map_err(|error| error.to_string())?;
        writer.flush().map_err(describe_error)?;
        drop(writer);
        temp.as_file().sync_all().map_err(describe_error)?;

        let pending = PENDING.lock().map_err(|_| "文件列表缓存不可用")?;
        if pending.current.get(&self.key) != Some(&self.revision)
            || cancelled.load(Ordering::Acquire)
        {
            return Err("文件列表缓存已更新或清理".into());
        }
        let destination = directory.join(filename(self.key.show_hidden));
        file_size(&destination)?;
        temp.persist(destination)
            .map_err(|error| describe_error(error.error))?;
        Ok(())
    }
}

impl Drop for WriteTicket {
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
    let key = folder_key(&folder);
    let mut pending = PENDING.lock().map_err(|_| "文件列表缓存不可用")?;
    if clear {
        pending
            .current
            .retain(|active, _| active.root != root || active.folder != key);
    }
    let Some(directory) = storage_directory(root, &key, false)? else {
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

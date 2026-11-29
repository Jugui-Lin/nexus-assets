use super::{RecycleListing, RecycledFile};
use crate::{
    indexed_file_move::windows_move::{lock_directory, move_open_file},
    local_explorer::validate_file_path,
};
use sha2::{Digest, Sha256};
use std::{
    fmt::Write as _,
    fs::{self, File, OpenOptions},
    io::ErrorKind,
    os::windows::{fs::OpenOptionsExt, io::AsRawHandle},
    path::{Path, PathBuf},
};
use windows::{
    core::{w, Interface, PCWSTR, PWSTR},
    Win32::{
        Foundation::{HANDLE, PROPERTYKEY},
        Storage::FileSystem::{
            FileIdInfo, GetFileInformationByHandleEx, DELETE, FILE_FLAG_BACKUP_SEMANTICS,
            FILE_FLAG_OPEN_REPARSE_POINT, FILE_ID_INFO, FILE_READ_ATTRIBUTES, FILE_SHARE_READ,
        },
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IBindCtx,
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
        },
        UI::Shell::{
            BHID_EnumItems, FOLDERID_RecycleBinFolder, FileOperation, IEnumShellItems,
            IFileOperation, IFileOperationProgressSink, IShellItem, IShellItem2,
            PropertiesSystem::PSGetPropertyKeyFromName, SHCreateItemFromParsingName,
            SHGetKnownFolderItem, FOFX_EARLYFAILURE, FOF_NOERRORUI, FOF_RENAMEONCOLLISION,
            FOF_SILENT, KF_FLAG_DEFAULT, SIGDN_FILESYSPATH,
        },
    },
};

const LIST_LIMIT: usize = 2_000;
const FILETIME_EPOCH_OFFSET: u64 = 116_444_736_000_000_000;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct FileIdentity {
    volume: u64,
    id: [u8; 16],
}

impl FileIdentity {
    pub(crate) fn read(path: &Path) -> Option<Self> {
        let file = OpenOptions::new()
            .access_mode(0)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0)
            .open(path)
            .ok()?;
        Self::read_handle(&file)
    }

    fn read_handle(file: &File) -> Option<Self> {
        let mut info = FILE_ID_INFO::default();
        unsafe {
            GetFileInformationByHandleEx(
                HANDLE(file.as_raw_handle()),
                FileIdInfo,
                (&mut info as *mut FILE_ID_INFO).cast(),
                size_of::<FILE_ID_INFO>() as u32,
            )
        }
        .ok()?;
        Some(Self {
            volume: info.VolumeSerialNumber,
            id: info.FileId.Identifier,
        })
    }

    pub(crate) fn matches(self, path: &Path) -> bool {
        Self::read(path) == Some(self)
    }

    pub(crate) fn move_to(self, from: &Path, to: &Path) -> Result<(), String> {
        let name = to.file_name().ok_or("目标位置缺少文件名")?;
        let parent = to
            .parent()
            .ok_or("目标位置缺少文件夹")?
            .canonicalize()
            .map_err(|error| format!("无法访问目标文件夹（{error}）"))?;
        let _parent = lock_directory(&parent)?;
        let source = OpenOptions::new()
            .access_mode((FILE_READ_ATTRIBUTES | DELETE).0)
            .share_mode(FILE_SHARE_READ.0)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0)
            .open(from)
            .map_err(|error| format!("无法锁定原件（{error}）"))?;
        if Self::read_handle(&source) != Some(self) {
            return Err("该项目已更换，请刷新后重试。".into());
        }
        let source = same_file::Handle::from_file(source).map_err(|error| error.to_string())?;
        move_open_file(&source, &parent.join(name))
    }
}

struct Apartment;

impl Apartment {
    fn initialize() -> Result<Self, String> {
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }
            .ok()
            .map_err(|error| format!("无法访问 Windows 回收站（{error}）"))?;
        Ok(Self)
    }
}

impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

struct Bin {
    entries: IEnumShellItems,
    name: PROPERTYKEY,
    original_dir: PROPERTYKEY,
    _apartment: Apartment,
}

struct BinItem {
    source: IShellItem,
    data_path: PathBuf,
    original: PathBuf,
}

fn property(name: PCWSTR) -> Result<PROPERTYKEY, String> {
    let mut key = PROPERTYKEY::default();
    unsafe { PSGetPropertyKeyFromName(name, &mut key) }
        .map_err(|error| format!("无法读取回收站属性（{error}）"))?;
    Ok(key)
}

fn shell_string(value: PWSTR) -> Option<String> {
    if value.is_null() {
        return None;
    }
    let text = unsafe { value.to_string() }.ok();
    unsafe { CoTaskMemFree(Some(value.0.cast())) };
    text
}

fn shell_item(path: &Path) -> windows::core::Result<IShellItem> {
    use std::os::windows::ffi::OsStrExt;
    let wide: Vec<_> = path.as_os_str().encode_wide().chain([0]).collect();
    unsafe { SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None::<&IBindCtx>) }
}

fn data_path(source: &IShellItem) -> Option<PathBuf> {
    let path = shell_string(unsafe { source.GetDisplayName(SIGDN_FILESYSPATH) }.ok()?)?;
    Some(PathBuf::from(path))
}

fn item_id(path: &Path) -> String {
    let mut id = String::with_capacity(64);
    for byte in Sha256::digest(path.to_string_lossy().as_bytes()) {
        let _ = write!(id, "{byte:02x}");
    }
    id
}

impl Bin {
    fn open() -> Result<Self, String> {
        let apartment = Apartment::initialize()?;
        let folder: IShellItem =
            unsafe { SHGetKnownFolderItem(&FOLDERID_RecycleBinFolder, KF_FLAG_DEFAULT, None) }
                .map_err(|error| format!("无法打开 Windows 回收站（{error}）"))?;
        let entries = unsafe { folder.BindToHandler(None::<&IBindCtx>, &BHID_EnumItems) }
            .map_err(|error| format!("无法读取 Windows 回收站（{error}）"))?;
        Ok(Self {
            entries,
            name: property(w!("System.FileName"))?,
            original_dir: property(w!("System.Recycle.DeletedFrom"))?,
            _apartment: apartment,
        })
    }

    fn next(&self) -> Result<Option<IShellItem>, String> {
        let mut item = [None];
        unsafe { self.entries.Next(&mut item, None) }
            .map_err(|error| format!("无法读取 Windows 回收站（{error}）"))?;
        Ok(item[0].take())
    }

    fn original(&self, item: &IShellItem2) -> Option<(String, PathBuf)> {
        let read = |property: &PROPERTYKEY| shell_string(unsafe { item.GetString(property) }.ok()?);
        let name = read(&self.name)?;
        let dir = PathBuf::from(read(&self.original_dir)?);
        let original = dir.join(&name);
        if original.parent() != Some(&dir) {
            return None;
        }
        validate_file_path(&original).ok()?;
        Some((name, original))
    }

    fn describe(&self, source: IShellItem, deleted_at: &PROPERTYKEY) -> Option<RecycledFile> {
        let data_path = data_path(&source)?;
        let item: IShellItem2 = source.cast().ok()?;
        let (name, original) = self.original(&item)?;
        let timestamp = unsafe { item.GetFileTime(deleted_at) }
            .ok()
            .and_then(|time| {
                ((u64::from(time.dwHighDateTime) << 32) | u64::from(time.dwLowDateTime))
                    .checked_sub(FILETIME_EPOCH_OFFSET)
            });
        Some(RecycledFile {
            id: item_id(&data_path),
            name,
            original_path: nexus_core::clean_path(&original),
            deleted_at: timestamp.map(|time| time / 10_000),
        })
    }
}

pub(super) fn list() -> Result<RecycleListing, String> {
    let bin = Bin::open()?;
    let deleted_at = property(w!("System.Recycle.DateDeleted"))?;
    let mut entries = Vec::new();
    let mut scanned = 0;
    while scanned < LIST_LIMIT {
        let Some(item) = bin.next()? else {
            break;
        };
        scanned += 1;
        if let Some(row) = bin.describe(item, &deleted_at) {
            entries.push(row);
        }
    }
    entries.sort_by_key(|item| std::cmp::Reverse(item.deleted_at));
    Ok(RecycleListing {
        entries,
        truncated: scanned == LIST_LIMIT && bin.next()?.is_some(),
    })
}

pub(crate) fn identify_recycled_files(
    submitted: &[(PathBuf, FileIdentity)],
) -> Result<Vec<(PathBuf, String)>, String> {
    if submitted.is_empty() {
        return Ok(Vec::new());
    }
    let mut expected: std::collections::HashMap<_, _> = submitted
        .iter()
        .map(|(path, identity)| (nexus_core::clean_path(path).to_lowercase(), *identity))
        .collect();
    let bin = Bin::open()?;
    let mut found = Vec::new();
    // Find matches in the current user’s Windows bin. Paths alone cannot identify a deleted item.
    while !expected.is_empty() {
        let Some(source) = bin.next()? else { break };
        let Some((_, original)) = source.cast().ok().and_then(|item| bin.original(&item)) else {
            continue;
        };
        let key = nexus_core::clean_path(&original).to_lowercase();
        if let Some(identity) = expected.get(&key) {
            if let Some(path) = data_path(&source).filter(|path| identity.matches(path)) {
                found.push((original, item_id(&path)));
                expected.remove(&key);
            }
        }
    }
    Ok(found)
}

fn is_missing(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(false),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(true),
        Err(error) => Err(format!("无法检查原位置（{error}）")),
    }
}

fn move_to_stage(item: &BinItem, stage: &Path) -> windows::core::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    let folder = shell_item(stage)?;
    let name: Vec<_> = item
        .original
        .file_name()
        .unwrap()
        .encode_wide()
        .chain([0])
        .collect();
    unsafe {
        let operation: IFileOperation =
            CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)?;
        operation.SetOperationFlags(
            FOFX_EARLYFAILURE | FOF_NOERRORUI | FOF_SILENT | FOF_RENAMEONCOLLISION,
        )?;
        operation.MoveItem(
            &item.source,
            &folder,
            PCWSTR(name.as_ptr()),
            None::<&IFileOperationProgressSink>,
        )?;
        operation.PerformOperations()
    }
}

fn restore_item(item: BinItem) -> Result<PathBuf, String> {
    if !is_missing(&item.original)? {
        return Err("原位置已有同名项目。请先移走该项目，再重试还原。".into());
    }
    let parent = item.original.parent().ok_or("回收站项目缺少原位置")?;
    if !parent.is_dir() {
        return Err("原文件夹已不存在。请先恢复该文件夹，再重试。".into());
    }
    let identity = FileIdentity::read(&item.data_path).ok_or("回收站中的原件已不可用")?;
    let stage = tempfile::Builder::new()
        .prefix(".nexus-recover-")
        .tempdir_in(parent)
        .map_err(|error| format!("无法准备还原文件的临时目录（{error}）"))?
        .keep();
    let moved = move_to_stage(&item, &stage);
    let staged = stage.join(item.original.file_name().unwrap());
    if !identity.matches(&staged) {
        // Only remove an empty stage. Never discard recovered payloads on an unexpected Shell result.
        if fs::remove_dir(&stage).is_err() {
            return Err(format!(
                "请检查还原目录中的文件：{}",
                nexus_core::clean_path(&stage)
            ));
        }
        return Err(match moved {
            Ok(()) => "Windows 未能从回收站移出该项目。".into(),
            Err(error) => format!("Windows 无法还原该项目（{error}）"),
        });
    }
    if let Err(error) = identity.move_to(&staged, &item.original) {
        return Err(format!(
            "无法放回原位置（{error}）。还原出的文件保留在 {}",
            nexus_core::clean_path(&staged)
        ));
    }
    let _ = fs::remove_dir(stage);
    Ok(item.original)
}

pub(crate) fn restore(id: &str) -> Result<PathBuf, String> {
    if id.len() != 64 || !id.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("无效的回收站项目".into());
    }
    let bin = Bin::open()?;
    while let Some(source) = bin.next()? {
        if let Some(data_path) = data_path(&source).filter(|path| item_id(path) == id) {
            if let Some((_, original)) = source.cast().ok().and_then(|item| bin.original(&item)) {
                return restore_item(BinItem {
                    source,
                    data_path,
                    original,
                });
            }
        }
    }
    Err("此项目已离开 Windows 回收站，请刷新后重试。".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::UI::Shell::FOFX_RECYCLEONDELETE;

    #[test]
    #[ignore = "requires the current Windows user's Recycle Bin for disposable files"]
    fn native_recovery_lists_and_restores_only_when_destination_is_free() {
        let fixture = tempfile::tempdir().unwrap();
        let original = fixture
            .path()
            .join(format!("Nexus-{}.txt", uuid::Uuid::new_v4()));
        fs::write(&original, "recycled payload").unwrap();
        let identity = FileIdentity::read(&original).unwrap();
        let _com = Apartment::initialize().unwrap();
        unsafe {
            let operation: IFileOperation =
                CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER).unwrap();
            operation
                .SetOperationFlags(FOFX_RECYCLEONDELETE | FOF_SILENT | FOF_NOERRORUI)
                .unwrap();
            operation
                .DeleteItem(
                    &shell_item(&original).unwrap(),
                    None::<&IFileOperationProgressSink>,
                )
                .unwrap();
            operation.PerformOperations().unwrap();
        }
        assert!(!original.exists());
        let found = identify_recycled_files(&[(original.clone(), identity)]).unwrap();
        assert_eq!(
            found.len(),
            1,
            "authoritative Windows bin matched by identity"
        );
        let (_, id) = &found[0];
        assert!(list().unwrap().entries.iter().any(|item| &item.id == id));
        fs::write(&original, "new file").unwrap();
        assert!(restore(id).unwrap_err().contains("已有同名"));
        assert_eq!(fs::read_to_string(&original).unwrap(), "new file");
        fs::remove_file(&original).unwrap();
        assert_eq!(restore(id).unwrap(), original);
        assert_eq!(fs::read_to_string(&original).unwrap(), "recycled payload");
        assert!(identify_recycled_files(&[(original, identity)])
            .unwrap()
            .is_empty());
    }
}

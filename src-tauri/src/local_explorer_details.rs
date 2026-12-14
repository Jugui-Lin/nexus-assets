use crate::{folder_browser, local_explorer::validate_file_path};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    fs,
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant, UNIX_EPOCH},
};

const MAX_DETAIL_PATHS: usize = 50;
const MAX_DETAIL_COLUMNS: usize = 32;
const MAX_PATH_LENGTH: usize = 32_768;
const DETAIL_TIMEOUT: Duration = Duration::from_secs(5);
const HOVER_CHILD_LIMIT: usize = 4;
const HOVER_ENTRY_LIMIT: usize = 2_500;
const HOVER_WORK_BUDGET: Duration = Duration::from_millis(850);
static HOVER_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
static DETAIL_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);

#[derive(Serialize)]
pub(crate) struct EntryDetails {
    path: String,
    values: BTreeMap<&'static str, String>,
}

#[tauri::command]
pub(crate) async fn local_explorer_entry_details(
    paths: Vec<String>,
    columns: Vec<String>,
) -> Result<Vec<EntryDetails>, String> {
    if paths.len() > MAX_DETAIL_PATHS || columns.len() > MAX_DETAIL_COLUMNS {
        return Err("一次请求的文件或详情列过多".into());
    }
    if paths.is_empty() || columns.is_empty() {
        return Ok(Vec::new());
    }

    folder_browser::read_with_slots(&DETAIL_SLOTS, DETAIL_TIMEOUT, move |cancelled| {
        Ok(read_details(paths, &columns, cancelled))
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FolderHoverDetails {
    size: Option<u64>,
    folders: Vec<String>,
    files: Vec<String>,
    more_folders: bool,
    more_files: bool,
}

#[tauri::command]
pub(crate) async fn local_explorer_hover_details(
    path: String,
    include_hidden: bool,
) -> Result<FolderHoverDetails, String> {
    let directory = Path::new(&path);
    if path.len() > MAX_PATH_LENGTH {
        return Err("文件夹路径过长".into());
    }
    validate_file_path(directory)?;
    folder_browser::read_with_slots(
        &HOVER_SLOTS,
        Duration::from_millis(1500),
        move |cancelled| read_folder_hover(Path::new(&path), include_hidden, cancelled),
    )
    .await
}

fn read_folder_hover(
    root: &Path,
    _include_hidden: bool,
    cancelled: &AtomicBool,
) -> Result<FolderHoverDetails, String> {
    let metadata = fs::symlink_metadata(root).map_err(|error| error.to_string())?;
    if !metadata.is_dir() || is_directory_link(&metadata) {
        return Err("此位置无法读取文件夹信息".into());
    }
    let mut details = FolderHoverDetails {
        size: Some(0),
        folders: Vec::new(),
        files: Vec::new(),
        more_folders: false,
        more_files: false,
    };
    let started = Instant::now();
    let mut directories = vec![root.to_path_buf()];
    let mut visited = 0;
    'scan: while let Some(directory) = directories.pop() {
        if cancelled.load(Ordering::Acquire) || started.elapsed() >= HOVER_WORK_BUDGET {
            details.size = None;
            break;
        }
        let entries = match fs::read_dir(&directory) {
            Ok(entries) => entries,
            Err(error) if directory == root => return Err(error.to_string()),
            Err(_) => {
                details.size = None;
                continue;
            }
        };
        for entry in entries {
            if visited >= HOVER_ENTRY_LIMIT
                || cancelled.load(Ordering::Acquire)
                || started.elapsed() >= HOVER_WORK_BUDGET
            {
                details.size = None;
                break 'scan;
            }
            visited += 1;
            let Ok((entry, metadata)) =
                entry.and_then(|entry| entry.metadata().map(|metadata| (entry, metadata)))
            else {
                details.size = None;
                continue;
            };
            #[cfg(windows)]
            let visible = crate::local_explorer::visible_windows_entry(&metadata, _include_hidden);
            #[cfg(not(windows))]
            let visible = true;
            if directory == root && visible {
                let (names, more) = if metadata.is_dir() {
                    (&mut details.folders, &mut details.more_folders)
                } else {
                    (&mut details.files, &mut details.more_files)
                };
                if names.len() < HOVER_CHILD_LIMIT {
                    names.push(entry.file_name().to_string_lossy().into_owned());
                } else {
                    *more = true;
                }
            }
            if metadata.is_dir() && !is_directory_link(&metadata) {
                directories.push(entry.path());
            } else if metadata.is_file() {
                details.size = details
                    .size
                    .and_then(|size| size.checked_add(metadata.len()));
            }
        }
    }
    details.folders.sort_unstable();
    details.files.sort_unstable();
    Ok(details)
}

fn is_directory_link(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
        metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0
    }
    #[cfg(not(windows))]
    {
        metadata.file_type().is_symlink()
    }
}

fn read_details(
    paths: Vec<String>,
    columns: &[String],
    cancelled: &AtomicBool,
) -> Vec<EntryDetails> {
    let read_creation_date = columns.iter().any(|column| column == "created");
    let read_link_target = columns.iter().any(|column| column == "linkTarget");
    let find_parent = columns.iter().any(|column| column == "nearestParent");
    let classify_folder = columns.iter().any(|column| column == "isDirectory");
    let check_stamp = columns.iter().any(|column| column == "directoryStamp");
    #[cfg(windows)]
    let properties = windows_details::Properties::new(columns);

    paths
        .into_iter()
        .take_while(|_| !cancelled.load(Ordering::Acquire))
        .map(|path| {
            let file = Path::new(&path);
            let mut values = BTreeMap::new();
            if path.len() <= MAX_PATH_LENGTH && validate_file_path(file).is_ok() {
                if read_creation_date {
                    if let Some(value) = creation_milliseconds(file) {
                        values.insert("created", value);
                    }
                }
                if read_link_target {
                    if let Some(value) = link_target(file) {
                        values.insert("linkTarget", value);
                    }
                }
                if find_parent {
                    if let Some(value) = nearest_parent(file, cancelled) {
                        values.insert("nearestParent", value);
                    }
                }
                if classify_folder || check_stamp {
                    if let Some(metadata) = fs::metadata(file).ok().filter(fs::Metadata::is_dir) {
                        if classify_folder {
                            values.insert("isDirectory", "yes".into());
                        }
                        if check_stamp {
                            if let Some(stamp) = metadata
                                .modified()
                                .ok()
                                .and_then(crate::local_explorer::directory_stamp)
                            {
                                values.insert("directoryStamp", stamp);
                            }
                        }
                    }
                }
                #[cfg(windows)]
                if let Some(properties) = &properties {
                    properties.read(file, &mut values, cancelled);
                }
            }
            EntryDetails { path, values }
        })
        .collect()
}

#[test]
fn folder_change_probe_ignores_missing_paths_and_regular_files() {
    let fixture = tempfile::tempdir().unwrap();
    let root = fixture.path();
    let file = root.join("video.mp4");
    fs::write(&file, b"").unwrap();
    let paths = [root, &file, &root.join("missing")]
        .iter()
        .map(|path| path.to_str().unwrap().to_owned())
        .collect();
    let result = read_details(paths, &["directoryStamp".into()], &AtomicBool::new(false));
    let modified = fs::metadata(root).unwrap().modified().unwrap();
    assert_eq!(
        result[0].values.get("directoryStamp"),
        crate::local_explorer::directory_stamp(modified).as_ref()
    );
    assert!(result[1].values.is_empty() && result[2].values.is_empty());
}

fn link_target(path: &Path) -> Option<String> {
    let symlink = std::fs::read_link(path).ok();
    #[cfg(windows)]
    let symlink = symlink.or_else(|| {
        path.extension()
            .and_then(|value| value.to_str())
            .filter(|value| value.eq_ignore_ascii_case("lnk"))?;
        crate::desktop_shortcut::read_file_shortcut(path)
    });
    let target = symlink?;
    let target = if target.is_absolute() {
        target
    } else {
        path.parent()?.join(target)
    };
    validate_file_path(&target).ok()?;
    target.to_str().map(str::to_owned)
}

fn nearest_parent(path: &Path, cancelled: &AtomicBool) -> Option<String> {
    path.ancestors()
        .skip(1)
        .take_while(|_| !cancelled.load(Ordering::Acquire))
        .filter(|parent| parent.is_absolute())
        .find(|parent| std::fs::metadata(parent).is_ok_and(|entry| entry.is_dir()))?
        .to_str()
        .map(str::to_owned)
}

fn creation_milliseconds(path: &Path) -> Option<String> {
    let created = std::fs::symlink_metadata(path).ok()?.created().ok()?;
    Some(
        created
            .duration_since(UNIX_EPOCH)
            .ok()?
            .as_millis()
            .to_string(),
    )
}

#[cfg(windows)]
mod windows_details {
    use super::{AtomicBool, BTreeMap, Ordering, Path};
    use std::{iter, os::windows::ffi::OsStrExt};
    use windows::{
        core::{w, PCWSTR},
        Win32::{
            Foundation::PROPERTYKEY,
            System::{
                Com::{
                    CoInitializeEx, CoTaskMemFree, CoUninitialize, IBindCtx,
                    COINIT_APARTMENTTHREADED,
                },
                Variant::{VT_EMPTY, VT_NULL},
            },
            UI::Shell::PropertiesSystem::{
                IPropertyStore, PSFormatForDisplayAlloc, PSGetPropertyKeyFromName,
                SHGetPropertyStoreFromParsingName, GPS_BESTEFFORT, PDFF_DEFAULT,
            },
        },
    };

    const MAX_DISPLAY_LENGTH: usize = 2_048;
    const SHELL_COLUMNS: &[(&str, PCWSTR)] = &[
        ("author", w!("System.Author")),
        ("tags", w!("System.Keywords")),
        ("title", w!("System.Title")),
        ("dimensions", w!("System.Image.Dimensions")),
        ("duration", w!("System.Media.Duration")),
        ("attributes", w!("System.FileAttributes")),
        ("copyright", w!("System.Copyright")),
        ("subject", w!("System.Subject")),
        ("comments", w!("System.Comment")),
        ("company", w!("System.Company")),
        ("fileVersion", w!("System.FileVersion")),
        ("owner", w!("System.FileOwner")),
        ("dateTaken", w!("System.Photo.DateTaken")),
    ];

    pub(super) struct Properties {
        columns: Vec<(&'static str, PROPERTYKEY)>,
        _apartment: Apartment,
    }

    impl Properties {
        pub(super) fn new(requested: &[String]) -> Option<Self> {
            let requested = SHELL_COLUMNS
                .iter()
                .copied()
                .filter(|(key, _)| requested.iter().any(|column| column == key));
            let mut requested = requested.peekable();
            requested.peek()?;

            let apartment = Apartment::new()?;
            let columns = requested
                .filter_map(|(column, name)| {
                    let mut key = PROPERTYKEY::default();
                    unsafe { PSGetPropertyKeyFromName(name, &mut key) }.ok()?;
                    Some((column, key))
                })
                .collect::<Vec<_>>();
            (!columns.is_empty()).then_some(Self {
                columns,
                _apartment: apartment,
            })
        }

        pub(super) fn read(
            &self,
            path: &Path,
            values: &mut BTreeMap<&'static str, String>,
            cancelled: &AtomicBool,
        ) {
            if cancelled.load(Ordering::Acquire) {
                return;
            }
            let path: Vec<u16> = path
                .as_os_str()
                .encode_wide()
                .chain(iter::once(0))
                .collect();
            let store = unsafe {
                SHGetPropertyStoreFromParsingName::<_, _, IPropertyStore>(
                    PCWSTR(path.as_ptr()),
                    None::<&IBindCtx>,
                    GPS_BESTEFFORT,
                )
            };
            let Ok(store) = store else {
                return;
            };
            for (column, key) in &self.columns {
                if cancelled.load(Ordering::Acquire) {
                    break;
                }
                if let Some(value) = display_value(&store, key) {
                    values.insert(column, value);
                }
            }
        }
    }

    struct Apartment;

    impl Apartment {
        fn new() -> Option<Self> {
            unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }
                .ok()
                .ok()?;
            Some(Self)
        }
    }

    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }

    fn display_value(store: &IPropertyStore, key: &PROPERTYKEY) -> Option<String> {
        let value = unsafe { store.GetValue(key) }.ok()?;
        if matches!(value.vt(), VT_EMPTY | VT_NULL) {
            return None;
        }
        let formatted = unsafe { PSFormatForDisplayAlloc(key, &value, PDFF_DEFAULT) }.ok()?;
        if formatted.is_null() {
            return None;
        }
        let decoded = unsafe { formatted.to_string() }.ok();
        unsafe { CoTaskMemFree(Some(formatted.0.cast())) };
        let trimmed = decoded.as_deref()?.trim();
        (!trimmed.is_empty()).then(|| trimmed.chars().take(MAX_DISPLAY_LENGTH).collect())
    }
}

use std::{
    ffi::OsStr,
    fs,
    path::{Component, Path, PathBuf, Prefix},
    thread,
    time::{Duration, Instant},
};
use tokio::sync::Semaphore;
use windows::{
    core::{BOOL, PCWSTR},
    Win32::{
        Foundation::{HWND, LPARAM},
        System::Com::{
            CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
        },
        UI::{
            Shell::{SHObjectProperties, SHOP_FILEPATH, SHOP_VOLUMEGUID},
            WindowsAndMessaging::{
                EnumWindows, GetClassNameW, GetForegroundWindow, GetWindowTextW,
                GetWindowThreadProcessId, IsWindowVisible, SetForegroundWindow,
            },
        },
    },
};

static OPEN_PROPERTIES: Semaphore = Semaphore::const_new(1);

pub(super) async fn show(owner: isize, path: PathBuf) -> Result<(), String> {
    let permit = OPEN_PROPERTIES
        .try_acquire()
        .map_err(|_| "正在打开其他文件属性")?;
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        show_native(HWND(owner as _), &path)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn show_native(owner: HWND, path: &Path) -> Result<(), String> {
    crate::local_explorer::validate_file_path(path)?;
    let metadata = fs::symlink_metadata(path)
        .map_err(|error| format!("无法读取「{}」（{error}）", path.display()))?;
    let _apartment = Apartment::initialize()?;
    let shell_path = nexus_core::clean_path(path);
    let mut components = path.components();
    let volume = matches!(
        (components.next(), components.next(), components.next()),
        (
            Some(Component::Prefix(prefix)),
            Some(Component::RootDir),
            None
        ) if matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_))
    );
    let (kind, object) = if volume {
        (SHOP_VOLUMEGUID, shell_path.trim_end_matches(['\\', '/']))
    } else {
        (SHOP_FILEPATH, shell_path.as_str())
    };
    let object: Vec<u16> = object.encode_utf16().chain([0]).collect();

    // The Shell creates its own modeless window, sometimes without attaching it
    // to the supplied HWND. Watch for that window only while Nexus has focus.
    let mut sheets = PropertySheets {
        process: std::process::id(),
        name: path.file_name().and_then(OsStr::to_str),
        stem: (!metadata.is_dir())
            .then(|| path.file_stem().and_then(OsStr::to_str))
            .flatten(),
        found: Vec::new(),
    };
    let should_focus = sheets.name.is_some() && unsafe { GetForegroundWindow() } == owner;
    let previous = should_focus.then(|| sheets.visible());
    if !unsafe { SHObjectProperties(Some(owner), kind, PCWSTR(object.as_ptr()), PCWSTR::null()) }
        .as_bool()
    {
        return Err(format!("Windows 无法打开「{}」的属性", path.display()));
    }
    if let Some(previous) = previous {
        let deadline = Instant::now() + Duration::from_secs(2);
        while unsafe { GetForegroundWindow() } == owner && Instant::now() < deadline {
            if let Some(sheet) = sheets
                .visible()
                .into_iter()
                .find(|sheet| !previous.contains(sheet))
            {
                // Respect clicks that moved focus to another app while opening.
                if unsafe { GetForegroundWindow() } == owner {
                    let _ = unsafe { SetForegroundWindow(sheet) };
                }
                break;
            }
            thread::sleep(Duration::from_millis(25));
        }
    }
    Ok(())
}

struct Apartment;

impl Apartment {
    fn initialize() -> Result<Self, String> {
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) }
            .ok()
            .map_err(|error| format!("无法打开 Windows 文件属性（{error}）"))?;
        Ok(Self)
    }
}

impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

struct PropertySheets<'a> {
    process: u32,
    name: Option<&'a str>,
    stem: Option<&'a str>,
    found: Vec<HWND>,
}

impl PropertySheets<'_> {
    fn visible(&mut self) -> Vec<HWND> {
        let parameter = LPARAM(std::ptr::from_mut(self) as isize);
        let _ = unsafe { EnumWindows(Some(find_property_sheet), parameter) };
        std::mem::take(&mut self.found)
    }
}

unsafe extern "system" fn find_property_sheet(hwnd: HWND, parameter: LPARAM) -> BOOL {
    let sheets = unsafe { &mut *(parameter.0 as *mut PropertySheets<'_>) };
    let mut process = 0;
    let _ = unsafe { GetWindowThreadProcessId(hwnd, Some(&mut process)) };
    if process != sheets.process || !unsafe { IsWindowVisible(hwnd) }.as_bool() {
        return BOOL(1);
    }
    let mut class = [0; 16];
    let class_length = unsafe { GetClassNameW(hwnd, &mut class) }.max(0) as usize;
    if !class[..class_length]
        .iter()
        .copied()
        .eq("#32770".encode_utf16())
    {
        return BOOL(1);
    }
    let mut title = [0; 512];
    let title_length = unsafe { GetWindowTextW(hwnd, &mut title) }.max(0) as usize;
    let title = String::from_utf16_lossy(&title[..title_length]);
    if [sheets.name, sheets.stem]
        .into_iter()
        .flatten()
        .any(|name| {
            title
                .strip_prefix(name)
                .is_some_and(|suffix| suffix.is_empty() || suffix.starts_with(char::is_whitespace))
        })
    {
        sheets.found.push(hwnd);
    }
    BOOL(1)
}

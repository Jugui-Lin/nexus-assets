use std::{
    collections::HashSet,
    ffi::OsStr,
    os::windows::ffi::OsStrExt,
    path::{Path, PathBuf},
    process::Command,
};
use windows::{
    core::{w, HRESULT, PCWSTR, PWSTR},
    Win32::{
        Foundation::{ERROR_CANCELLED, E_ABORT, HWND},
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IBindCtx, IDataObject,
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
        },
        UI::{
            Controls::{
                TaskDialogIndirect, TASKDIALOGCONFIG, TASKDIALOG_BUTTON, TDCBF_CANCEL_BUTTON,
                TDF_ALLOW_DIALOG_CANCELLATION, TDF_POSITION_RELATIVE_TO_WINDOW,
                TDF_USE_COMMAND_LINKS,
            },
            Shell::{
                BHID_DataObject, Common::COMDLG_FILTERSPEC, FileOpenDialog, IAssocHandler,
                IFileOpenDialog, IShellItem, SHAssocEnumHandlers, SHCreateItemFromParsingName,
                ASSOC_FILTER_NONE, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, FOS_NOCHANGEDIR,
                SIGDN_FILESYSPATH,
            },
            WindowsAndMessaging::IDCANCEL,
        },
    },
};

const APPLICATIONS_PER_PAGE: usize = 8;
const FIRST_APPLICATION: i32 = 1000;
const BROWSE: i32 = 900;
const PREVIOUS: i32 = 901;
const NEXT: i32 = 902;

pub(super) fn show(hwnd: HWND, path: &Path) -> Result<(), String> {
    unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) }
        .ok()
        .map_err(|error| format!("无法打开应用选择器：{error}"))?;
    let path = PathBuf::from(nexus_core::clean_path(path));
    let result = choose_and_open(hwnd, &path);
    unsafe { CoUninitialize() };
    result
}

fn wide(text: &OsStr) -> Vec<u16> {
    text.encode_wide().chain([0]).collect()
}

fn shell_string(value: PWSTR) -> Option<String> {
    if value.is_null() {
        return None;
    }
    let text = unsafe { value.to_string() }.ok();
    unsafe { CoTaskMemFree(Some(value.0.cast())) };
    text
}

fn applications_for(path: &Path) -> Vec<(String, IAssocHandler)> {
    let Some(extension) = path.extension().and_then(OsStr::to_str) else {
        return Vec::new();
    };
    let extension = wide(OsStr::new(&format!(".{extension}")));
    let Ok(handlers) =
        (unsafe { SHAssocEnumHandlers(PCWSTR(extension.as_ptr()), ASSOC_FILTER_NONE) })
    else {
        return Vec::new();
    };
    let mut applications = Vec::new();
    let mut seen = HashSet::new();
    loop {
        let mut handler = [None];
        if unsafe { handlers.Next(&mut handler, None) }.is_err() {
            break;
        }
        let [Some(handler)] = handler else { break };
        let Some(name) = unsafe { handler.GetUIName() }.ok().and_then(shell_string) else {
            continue;
        };
        if name.trim().is_empty() {
            continue;
        }
        let key = unsafe { handler.GetName() }
            .ok()
            .and_then(shell_string)
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| name.clone());
        if seen.insert(key.to_lowercase()) {
            applications.push((name, handler));
        }
    }
    applications
}

fn choose_and_open(hwnd: HWND, path: &Path) -> Result<(), String> {
    let applications = applications_for(path);
    let filename = wide(path.file_name().unwrap_or_default());
    let mut start = 0;
    loop {
        let end = (start + APPLICATIONS_PER_PAGE).min(applications.len());
        let mut labels = applications[start..end]
            .iter()
            .enumerate()
            .map(|(index, (name, _))| {
                let label = name.replace('&', "&&");
                (
                    FIRST_APPLICATION + (start + index) as i32,
                    wide(OsStr::new(&label)),
                )
            })
            .collect::<Vec<_>>();
        if start > 0 {
            labels.push((PREVIOUS, wide(OsStr::new("上一页"))));
        }
        if end < applications.len() {
            labels.push((NEXT, wide(OsStr::new("更多应用"))));
        }
        labels.push((BROWSE, wide(OsStr::new("浏览并选择其他应用…"))));
        let buttons = labels
            .iter()
            .map(|(id, text)| TASKDIALOG_BUTTON {
                nButtonID: *id,
                pszButtonText: PCWSTR(text.as_ptr()),
            })
            .collect::<Vec<_>>();
        let dialog = TASKDIALOGCONFIG {
            cbSize: size_of::<TASKDIALOGCONFIG>() as u32,
            hwndParent: hwnd,
            dwFlags: TDF_USE_COMMAND_LINKS
                | TDF_ALLOW_DIALOG_CANCELLATION
                | TDF_POSITION_RELATIVE_TO_WINDOW,
            dwCommonButtons: TDCBF_CANCEL_BUTTON,
            pszWindowTitle: w!("打开方式"),
            pszMainInstruction: w!("选择用于打开此文件的应用"),
            pszContent: PCWSTR(filename.as_ptr()),
            cButtons: buttons.len() as u32,
            pButtons: buttons.as_ptr(),
            nDefaultButton: IDCANCEL.0,
            ..Default::default()
        };
        let mut selected = IDCANCEL.0;
        unsafe { TaskDialogIndirect(&dialog, Some(&mut selected), None, None) }
            .map_err(|error| format!("无法打开应用选择器：{error}"))?;
        match selected {
            BROWSE => return browse_and_open(hwnd, path),
            PREVIOUS => start = start.saturating_sub(APPLICATIONS_PER_PAGE),
            NEXT => start = end,
            id if id >= FIRST_APPLICATION => {
                if let Some((_, handler)) = applications.get((id - FIRST_APPLICATION) as usize) {
                    return invoke_handler(handler, path)
                        .map_err(|error| format!("无法使用所选应用打开文件：{error}"));
                }
                return Ok(());
            }
            _ => return Ok(()),
        }
    }
}

fn invoke_handler(handler: &IAssocHandler, path: &Path) -> windows::core::Result<()> {
    let path = wide(path.as_os_str());
    unsafe {
        let item: IShellItem =
            SHCreateItemFromParsingName(PCWSTR(path.as_ptr()), None::<&IBindCtx>)?;
        let data: IDataObject = item.BindToHandler(None::<&IBindCtx>, &BHID_DataObject)?;
        handler.Invoke(&data)
    }
}

fn browse_for_executable(hwnd: HWND) -> windows::core::Result<Option<PathBuf>> {
    let filters = [COMDLG_FILTERSPEC {
        pszName: w!("应用程序 (*.exe)"),
        pszSpec: w!("*.exe"),
    }];
    unsafe {
        let picker: IFileOpenDialog =
            CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
        picker.SetTitle(w!("选择用于打开文件的应用"))?;
        picker.SetFileTypes(&filters)?;
        picker.SetOptions(
            picker.GetOptions()? | FOS_FORCEFILESYSTEM | FOS_FILEMUSTEXIST | FOS_NOCHANGEDIR,
        )?;
        if let Err(error) = picker.Show(Some(hwnd)) {
            let code = error.code();
            if code == E_ABORT || code == HRESULT::from_win32(ERROR_CANCELLED.0) {
                return Ok(None);
            }
            return Err(error);
        }
        let path = picker.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
        Ok(shell_string(path).map(PathBuf::from))
    }
}

fn browse_and_open(hwnd: HWND, path: &Path) -> Result<(), String> {
    let Some(executable) =
        browse_for_executable(hwnd).map_err(|error| format!("无法选择应用：{error}"))?
    else {
        return Ok(());
    };
    let executable = super::resolve_local_file(&executable)?;
    if !executable
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("exe"))
    {
        return Err("请选择应用的 .exe 文件".into());
    }
    Command::new(nexus_core::clean_path(&executable))
        .arg(path)
        .spawn()
        .map_err(|error| format!("无法使用所选应用打开文件：{error}"))?;
    Ok(())
}

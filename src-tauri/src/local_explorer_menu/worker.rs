use super::{windows_menu, LocalExplorerMenuResult};
use serde::{Deserialize, Serialize};
use std::{
    io::{self, BufRead, BufReader, Read, Write},
    path::Path,
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt},
    process::Command,
    sync::Semaphore,
    time::{timeout_at, Instant},
};
use windows::{
    core::w,
    Win32::{
        Foundation::{COLORREF, HWND},
        System::{
            Ole::{OleInitialize, OleUninitialize},
            Threading::CREATE_NO_WINDOW,
        },
        UI::{
            HiDpi::{GetWindowDpiAwarenessContext, SetThreadDpiAwarenessContext},
            WindowsAndMessaging::{
                AllowSetForegroundWindow, CreateWindowExW, DestroyWindow, GetForegroundWindow,
                SetForegroundWindow, SetLayeredWindowAttributes, ShowWindow, LWA_ALPHA,
                SW_SHOWNOACTIVATE, WS_EX_LAYERED, WS_EX_TOOLWINDOW, WS_POPUP,
            },
        },
    },
};

pub(crate) const SHELL_MENU_WORKER_ARG: &str = "--local-explorer-menu-worker";
const MAX_REQUEST_BYTES: usize = 64 * 1024 * 1024;
const PREPARATION_TIMEOUT: Duration = Duration::from_secs(3);
const SHOW_MENU: u8 = 1;
static ACTIVE_MENU: Semaphore = Semaphore::const_new(1);

#[derive(Deserialize, Serialize)]
pub(super) struct MenuRequest {
    pub(super) owner: usize,
    pub(super) directory_path: String,
    pub(super) selected_paths: Vec<String>,
    pub(super) pointer: windows_menu::MenuPointer,
    pub(super) layout: windows_menu::MenuLayout,
}

#[derive(Deserialize, Serialize)]
enum MenuReply {
    Prepared,
    Finished(LocalExplorerMenuResult),
    Failed(String),
}

pub(super) async fn show(request: MenuRequest) -> Result<LocalExplorerMenuResult, String> {
    let Ok(_menu) = ACTIVE_MENU.try_acquire() else {
        return Ok(LocalExplorerMenuResult::default());
    };
    let Some((mut worker, mut input, output)) = start_worker() else {
        return Ok(LocalExplorerMenuResult::default());
    };
    let Ok(mut message) = serde_json::to_vec(&request) else {
        return Ok(LocalExplorerMenuResult::default());
    };
    if message.len() >= MAX_REQUEST_BYTES {
        return Ok(LocalExplorerMenuResult::default());
    }
    message.push(b'\n');
    let deadline = Instant::now() + PREPARATION_TIMEOUT;
    let mut replies = tokio::io::BufReader::new(output).lines();
    let initial = timeout_at(deadline, async {
        input.write_all(&message).await?;
        replies.next_line().await
    })
    .await;
    match initial {
        Ok(Ok(Some(line))) => match serde_json::from_str::<MenuReply>(&line) {
            Ok(MenuReply::Prepared) => (),
            Ok(MenuReply::Finished(result)) => return Ok(result),
            _ => return Ok(LocalExplorerMenuResult::default()),
        },
        _ => {
            let _ = worker.kill().await;
            return Ok(LocalExplorerMenuResult::default());
        }
    }
    // Grant foreground access only after the shell has finished building the menu.
    // Subsequent user input can revoke foreground permission while it is being built.
    if !worker
        .id()
        .is_some_and(|pid| unsafe { AllowSetForegroundWindow(pid) }.is_ok())
        || !matches!(
            timeout_at(deadline, input.write_all(&[SHOW_MENU])).await,
            Ok(Ok(()))
        )
    {
        let _ = worker.kill().await;
        return Ok(LocalExplorerMenuResult::default());
    }

    // The menu can stay open while the user is choosing a command. Shell code and its
    // window messages stay in the helper, leaving the application window responsive.
    let reply = replies
        .next_line()
        .await
        .ok()
        .flatten()
        .and_then(|line| serde_json::from_str::<MenuReply>(&line).ok());
    match reply {
        Some(MenuReply::Finished(result)) => Ok(result),
        Some(MenuReply::Failed(message)) => Err(message),
        _ => Ok(LocalExplorerMenuResult {
            shown: true,
            ..Default::default()
        }),
    }
}

fn start_worker() -> Option<(
    tokio::process::Child,
    tokio::process::ChildStdin,
    tokio::process::ChildStdout,
)> {
    let mut child = Command::new(std::env::current_exe().ok()?)
        .arg(SHELL_MENU_WORKER_ARG)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW.0)
        .kill_on_drop(true)
        .spawn()
        .ok()?;
    let input = child.stdin.take()?;
    let output = child.stdout.take()?;
    Some((child, input, output))
}

pub(crate) fn run() -> i32 {
    let mut input = BufReader::new(io::stdin());
    let mut message = Vec::new();
    let read = (&mut input)
        .take(MAX_REQUEST_BYTES as u64)
        .read_until(b'\n', &mut message);
    if read.is_err() || message.last() != Some(&b'\n') {
        return 1;
    }
    let Ok(request) = serde_json::from_slice::<MenuRequest>(&message) else {
        return 1;
    };
    let mut output = io::stdout().lock();
    let mut reply = |reply: MenuReply| -> Result<(), String> {
        serde_json::to_writer(&mut output, &reply).map_err(|error| error.to_string())?;
        output.write_all(b"\n").map_err(|error| error.to_string())?;
        output.flush().map_err(|error| error.to_string())
    };
    let result = display(request, || {
        reply(MenuReply::Prepared)?;
        let mut control = [0];
        if input.read_exact(&mut control).is_err() || control[0] != SHOW_MENU {
            return Err("系统菜单已取消".into());
        }
        // A closed parent pipe also dismisses a popup abandoned during shutdown.
        std::thread::Builder::new()
            .name("nexus-shell-menu-parent".into())
            .spawn(move || {
                let _ = input.read(&mut [0]);
                std::process::exit(0);
            })
            .map(|_| ())
            .map_err(|error| error.to_string())
    });
    let final_reply = match result {
        Ok(result) => MenuReply::Finished(result),
        Err(error) => MenuReply::Failed(error),
    };
    if reply(final_reply).is_ok() {
        0
    } else {
        1
    }
}

fn display(
    request: MenuRequest,
    prepare: impl FnOnce() -> Result<(), String>,
) -> Result<LocalExplorerMenuResult, String> {
    let source = HWND(request.owner as _);
    if request.selected_paths.len() > crate::local_explorer::MAX_ENTRIES
        || crate::local_explorer::validate_file_path(Path::new(&request.directory_path)).is_err()
    {
        return Ok(LocalExplorerMenuResult::default());
    }
    let _apartment = Sta::new()?;
    let _ = unsafe { SetThreadDpiAwarenessContext(GetWindowDpiAwarenessContext(source)) };
    let owner = MenuOwner::new(request.pointer.position())?;
    let Some(target) =
        windows_menu::MenuTarget::prepare(&request.directory_path, &request.selected_paths)
    else {
        return Ok(LocalExplorerMenuResult::default());
    };
    windows_menu::show(
        owner.0,
        &request.directory_path,
        request.pointer,
        target,
        request.layout,
        || {
            if unsafe { GetForegroundWindow() } != source {
                return Ok(false);
            }
            prepare()?;
            Ok(unsafe { GetForegroundWindow() } == source && owner.activate())
        },
    )
}

struct Sta;

impl Sta {
    fn new() -> Result<Self, String> {
        unsafe { OleInitialize(None) }
            .map(|_| Self)
            .map_err(|error| error.to_string())
    }
}

impl Drop for Sta {
    fn drop(&mut self) {
        unsafe { OleUninitialize() };
    }
}

struct MenuOwner(HWND);

impl MenuOwner {
    fn new((x, y): (i32, i32)) -> Result<Self, String> {
        let owner = unsafe {
            CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_LAYERED,
                w!("STATIC"),
                w!("Nexus"),
                WS_POPUP,
                x,
                y,
                1,
                1,
                None,
                None,
                None,
                None,
            )
        }
        .map(Self)
        .map_err(|error| error.to_string())?;
        unsafe { SetLayeredWindowAttributes(owner.0, COLORREF(0), 0, LWA_ALPHA) }
            .map_err(|error| error.to_string())?;
        Ok(owner)
    }

    fn activate(&self) -> bool {
        unsafe {
            let _ = ShowWindow(self.0, SW_SHOWNOACTIVATE);
            SetForegroundWindow(self.0).as_bool()
        }
    }
}

impl Drop for MenuOwner {
    fn drop(&mut self) {
        let _ = unsafe { DestroyWindow(self.0) };
    }
}

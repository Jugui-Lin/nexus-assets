use super::{windows_menu, LocalExplorerMenuResult};
use futures_util::future::{select, Either};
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
    sync::{oneshot, Semaphore},
    time::{timeout, timeout_at, Instant},
};
use windows::{
    core::w,
    Win32::{
        Foundation::{COLORREF, HWND, LPARAM, WPARAM},
        System::{
            Ole::{OleInitialize, OleUninitialize},
            Threading::CREATE_NO_WINDOW,
        },
        UI::{
            HiDpi::{GetWindowDpiAwarenessContext, SetThreadDpiAwarenessContext},
            WindowsAndMessaging::{
                AllowSetForegroundWindow, CreateWindowExW, DestroyWindow, GetForegroundWindow,
                GetWindowThreadProcessId, SendMessageTimeoutW, SetForegroundWindow,
                SetLayeredWindowAttributes, ShowWindow, LWA_ALPHA, SMTO_ABORTIFHUNG, SMTO_BLOCK,
                SW_SHOWNOACTIVATE, WM_NULL, WS_EX_LAYERED, WS_EX_TOOLWINDOW, WS_POPUP,
            },
        },
    },
};

pub(crate) const SHELL_MENU_WORKER_ARG: &str = "--local-explorer-menu-worker";
const MAX_REQUEST_BYTES: usize = 64 * 1024 * 1024;
const PREPARATION_TIMEOUT: Duration = Duration::from_secs(2);
const EXTENDED_PREPARATION_TIMEOUT: Duration = Duration::from_secs(3);
const TRACKING_POLL: Duration = Duration::from_millis(500);
const TRACKING_STALL_TIMEOUT: Duration = Duration::from_secs(3);
const SHOW_MENU: u8 = 1;
static ACTIVE_MENU: Semaphore = Semaphore::const_new(1);

#[derive(Deserialize, Serialize)]
pub(super) struct MenuRequest {
    pub(super) owner: usize,
    pub(super) directory_path: String,
    pub(super) selected_paths: Vec<String>,
    pub(super) pointer: windows_menu::MenuPointer,
    #[serde(default)]
    pub(super) can_rename: bool,
    #[serde(default)]
    pub(super) track_recycle: bool,
    pub(super) layout: windows_menu::MenuLayout,
}

#[derive(Deserialize, Serialize)]
enum MenuReply {
    Prepared,
    Tracking(usize),
    Invoking,
    Finished(LocalExplorerMenuResult),
    Failed(String),
}

pub(super) async fn show(
    request: MenuRequest,
    mut cancellation: Option<oneshot::Receiver<()>>,
) -> Result<LocalExplorerMenuResult, String> {
    let Ok(_menu) = ACTIVE_MENU.try_acquire() else {
        return Ok(LocalExplorerMenuResult::default());
    };
    // A selection from an inactive window cannot claim the native popup.
    if was_cancelled(cancellation.as_mut()) || !owns_foreground(request.owner) {
        return Ok(LocalExplorerMenuResult::default());
    }
    drive_worker(request, cancellation).await
}

async fn drive_worker(
    request: MenuRequest,
    mut cancellation: Option<oneshot::Receiver<()>>,
) -> Result<LocalExplorerMenuResult, String> {
    let preparation_timeout = if request.pointer.extended() {
        EXTENDED_PREPARATION_TIMEOUT
    } else {
        PREPARATION_TIMEOUT
    };
    let Ok(mut message) = serde_json::to_vec(&request) else {
        return Ok(LocalExplorerMenuResult::default());
    };
    if message.len() >= MAX_REQUEST_BYTES {
        return Ok(LocalExplorerMenuResult::default());
    }
    message.push(b'\n');
    let deadline = Instant::now() + preparation_timeout;
    let Some((mut worker, mut input, output)) = start_worker() else {
        return Ok(LocalExplorerMenuResult::default());
    };
    let mut replies = tokio::io::BufReader::new(output).lines();
    let initial = {
        let preparation = std::pin::pin!(timeout_at(deadline, async {
            input.write_all(&message).await?;
            replies.next_line().await
        }));
        if let Some(cancel) = cancellation.as_mut() {
            match select(preparation, cancel).await {
                Either::Left((initial, _)) => initial,
                Either::Right((Ok(()), _)) => {
                    let _ = worker.kill().await;
                    return Ok(LocalExplorerMenuResult::default());
                }
                Either::Right((Err(_), preparation)) => preparation.await,
            }
        } else {
            preparation.await
        }
    };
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
    if !owns_foreground(request.owner)
        || !worker
            .id()
            .is_some_and(|pid| unsafe { AllowSetForegroundWindow(pid) }.is_ok())
        || was_cancelled(cancellation.as_mut())
        || !matches!(
            timeout_at(deadline, input.write_all(&[SHOW_MENU])).await,
            Ok(Ok(()))
        )
    {
        let _ = worker.kill().await;
        return Ok(LocalExplorerMenuResult::default());
    }

    // Once SHOW_MENU is sent, the native popup owns Escape. The app must not
    // terminate its helper on a frontend cancellation after a command was chosen.
    // The popup can remain open indefinitely while it is processing window messages.
    // A blocked shell extension can also hang after QueryContextMenu, during drawing.
    let mut owner = None;
    let mut last_response = Instant::now();
    let mut invoking = false;
    loop {
        let line = if invoking {
            replies.next_line().await
        } else {
            match timeout(TRACKING_POLL, replies.next_line()).await {
                Ok(line) => line,
                Err(_) => {
                    if let (Some(owner), Some(pid)) = (owner, worker.id()) {
                        if tokio::task::spawn_blocking(move || responds(owner, pid))
                            .await
                            .unwrap_or_default()
                        {
                            last_response = Instant::now();
                        }
                    }
                    if last_response.elapsed() >= TRACKING_STALL_TIMEOUT {
                        let _ = worker.kill().await;
                        return Ok(LocalExplorerMenuResult::default());
                    }
                    continue;
                }
            }
        };
        match line
            .ok()
            .flatten()
            .and_then(|line| serde_json::from_str::<MenuReply>(&line).ok())
        {
            Some(MenuReply::Tracking(window)) => owner = Some(window),
            Some(MenuReply::Invoking) => invoking = true,
            Some(MenuReply::Finished(result)) => return Ok(result),
            Some(MenuReply::Failed(message)) if invoking => return Err(message),
            _ if invoking => return Err("Windows 菜单命令提前结束".into()),
            _ => return Ok(LocalExplorerMenuResult::default()),
        }
    }
}

fn owns_foreground(window: usize) -> bool {
    window != 0 && unsafe { GetForegroundWindow() } == HWND(window as _)
}

fn was_cancelled(cancellation: Option<&mut oneshot::Receiver<()>>) -> bool {
    cancellation.is_some_and(|cancel| cancel.try_recv().is_ok())
}

fn responds(owner: usize, expected_pid: u32) -> bool {
    let window = HWND(owner as _);
    let mut pid = 0;
    unsafe {
        GetWindowThreadProcessId(window, Some(&mut pid)) != 0
            && pid == expected_pid
            && SendMessageTimeoutW(
                window,
                WM_NULL,
                WPARAM(0),
                LPARAM(0),
                SMTO_ABORTIFHUNG | SMTO_BLOCK,
                250,
                None,
            )
            .0 != 0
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
    let mut input = Some(input);
    let result = display(request, |message| {
        let prepared = matches!(message, MenuReply::Prepared);
        reply(message)?;
        if !prepared {
            return Ok(());
        }
        let mut input = input.take().ok_or("系统菜单已准备")?;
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
    mut notify: impl FnMut(MenuReply) -> Result<(), String>,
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
    let Some(target) = windows_menu::MenuTarget::prepare(
        &request.directory_path,
        &request.selected_paths,
        request.can_rename,
        request.track_recycle,
    ) else {
        return Ok(LocalExplorerMenuResult::default());
    };
    let result = windows_menu::show(
        owner.0,
        &request.directory_path,
        request.pointer,
        target,
        request.layout,
        || crate::local_explorer_drop::can_track_recycle_paths(&request.selected_paths),
        |stage| match stage {
            windows_menu::MenuStage::Show => {
                if unsafe { GetForegroundWindow() } != source {
                    return Ok(false);
                }
                notify(MenuReply::Prepared)?;
                if unsafe { GetForegroundWindow() } != source || !owner.activate() {
                    return Ok(false);
                }
                notify(MenuReply::Tracking(owner.0 .0 as usize))?;
                Ok(true)
            }
            windows_menu::MenuStage::Invoke => {
                notify(MenuReply::Invoking)?;
                Ok(true)
            }
        },
    );
    if result
        .as_ref()
        .is_ok_and(|menu| menu.shown && !menu.command_invoked)
        && unsafe { GetForegroundWindow() } == owner.0
    {
        let _ = unsafe { SetForegroundWindow(source) };
    }
    result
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

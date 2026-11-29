use super::{DropTransferOutcome, TransferFailure};
use std::{
    collections::{BTreeMap, HashMap},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{Emitter, Window};
use windows::{
    core::{implement, Ref, Result, HRESULT, PCWSTR},
    Win32::{
        System::Com::CoTaskMemFree,
        UI::Shell::{
            IFileOperationProgressSink, IFileOperationProgressSink_Impl, IShellItem,
            COPYENGINE_S_DONT_PROCESS_CHILDREN, COPYENGINE_S_PENDING, COPYENGINE_S_USER_IGNORED,
            COPYENGINE_S_USER_RETRY, SIGDN_FILESYSPATH,
        },
    },
};

#[derive(Clone, Copy)]
enum ItemResult {
    Completed,
    Skipped,
    Failed,
}

struct State {
    items: HashMap<String, Option<ItemResult>>,
    failures: BTreeMap<String, TransferFailure>,
    processed: usize,
    estimate: Option<(u32, u32)>,
    last_event: Option<Instant>,
    finish_error: Option<String>,
}

#[derive(Clone)]
pub(super) struct TransferMonitor {
    state: Arc<Mutex<State>>,
    listener: Option<(Window, String)>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct TransferProgress<'a> {
    transfer_id: &'a str,
    completed: usize,
    total: usize,
    estimated_completed: Option<u32>,
    estimated_total: Option<u32>,
}

fn path_key(path: &Path) -> String {
    nexus_core::clean_path(path).to_lowercase()
}

fn shell_path(item: Ref<IShellItem>) -> Option<String> {
    let name = unsafe { item.as_ref()?.GetDisplayName(SIGDN_FILESYSPATH) }.ok()?;
    let path = unsafe { name.to_string() }.ok();
    unsafe { CoTaskMemFree(Some(name.0.cast())) };
    path
}

impl TransferMonitor {
    pub(super) fn new(sources: &[PathBuf], listener: Option<(Window, String)>) -> Self {
        Self {
            state: Arc::new(Mutex::new(State {
                items: sources
                    .iter()
                    .map(|source| (path_key(source), None))
                    .collect(),
                failures: BTreeMap::new(),
                processed: 0,
                estimate: None,
                last_event: None,
                finish_error: None,
            })),
            listener,
        }
    }

    pub(super) fn sink(&self) -> IFileOperationProgressSink {
        TransferProgressSink {
            monitor: self.clone(),
        }
        .into()
    }

    fn emit(&self) {
        let Some((window, id)) = &self.listener else {
            return;
        };
        let Ok(mut state) = self.state.lock() else {
            return;
        };
        let now = Instant::now();
        if state
            .last_event
            .is_some_and(|last| now.duration_since(last) < Duration::from_millis(120))
        {
            return;
        }
        state.last_event = Some(now);
        let progress = TransferProgress {
            transfer_id: id,
            completed: state.processed,
            total: state.items.len(),
            estimated_completed: state.estimate.map(|(completed, _)| completed),
            estimated_total: state.estimate.map(|(_, total)| total),
        };
        drop(state);
        let _ = window.emit_to(window.label(), "nexus-file-transfer-progress", progress);
    }

    fn record(&self, item: Ref<IShellItem>, status: HRESULT, has_output: bool) {
        if status == COPYENGINE_S_PENDING
            || status == COPYENGINE_S_USER_RETRY
            || (status == COPYENGINE_S_DONT_PROCESS_CHILDREN && !has_output)
        {
            return;
        }
        let Some(path) = shell_path(item) else {
            return;
        };
        let key = path_key(Path::new(&path));
        let result = if status == COPYENGINE_S_USER_IGNORED {
            ItemResult::Skipped
        } else if status.is_err() {
            ItemResult::Failed
        } else {
            ItemResult::Completed
        };
        if let Ok(mut state) = self.state.lock() {
            if let Some(entry) = state.items.get_mut(&key) {
                let first = entry.replace(result).is_none();
                state.processed += usize::from(first);
            }
            if matches!(result, ItemResult::Failed) {
                state.failures.insert(
                    key,
                    TransferFailure {
                        path,
                        error: windows::core::Error::from_hresult(status).to_string(),
                    },
                );
            } else {
                state.failures.remove(&key);
            }
        }
        self.emit();
    }

    pub(super) fn outcome(&self, error: Option<String>, attached: bool) -> DropTransferOutcome {
        let state = self
            .state
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        let total = state.items.len();
        let skipped = state
            .items
            .values()
            .filter(|result| matches!(result, Some(ItemResult::Skipped)))
            .count();
        let error = error
            .or_else(|| state.finish_error.clone())
            .or_else(|| (!state.failures.is_empty()).then(|| "有文件操作未完成。".into()));
        let completed = if error.is_none() {
            Some(total - skipped)
        } else if attached {
            Some(
                state
                    .items
                    .values()
                    .filter(|result| matches!(result, Some(ItemResult::Completed)))
                    .count(),
            )
        } else {
            None
        };
        DropTransferOutcome {
            completed,
            total: Some(total),
            skipped,
            failure_items: state.failures.values().cloned().collect(),
            error,
        }
    }
}

#[implement(IFileOperationProgressSink)]
struct TransferProgressSink {
    monitor: TransferMonitor,
}

#[allow(non_snake_case)]
impl IFileOperationProgressSink_Impl for TransferProgressSink_Impl {
    fn StartOperations(&self) -> Result<()> {
        self.monitor.emit();
        Ok(())
    }

    fn FinishOperations(&self, result: HRESULT) -> Result<()> {
        if result.is_err() {
            if let Ok(mut state) = self.monitor.state.lock() {
                state.finish_error = Some(windows::core::Error::from_hresult(result).to_string());
            }
        }
        Ok(())
    }

    fn PreRenameItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR) -> Result<()> {
        Ok(())
    }

    fn PostRenameItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: &PCWSTR,
        _: HRESULT,
        _: Ref<IShellItem>,
    ) -> Result<()> {
        Ok(())
    }

    fn PreMoveItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: Ref<IShellItem>,
        _: &PCWSTR,
    ) -> Result<()> {
        Ok(())
    }

    fn PostMoveItem(
        &self,
        _: u32,
        item: Ref<IShellItem>,
        _: Ref<IShellItem>,
        _: &PCWSTR,
        result: HRESULT,
        output: Ref<IShellItem>,
    ) -> Result<()> {
        self.monitor.record(item, result, output.as_ref().is_some());
        Ok(())
    }

    fn PreCopyItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: Ref<IShellItem>,
        _: &PCWSTR,
    ) -> Result<()> {
        Ok(())
    }

    fn PostCopyItem(
        &self,
        _: u32,
        item: Ref<IShellItem>,
        _: Ref<IShellItem>,
        _: &PCWSTR,
        result: HRESULT,
        output: Ref<IShellItem>,
    ) -> Result<()> {
        self.monitor.record(item, result, output.as_ref().is_some());
        Ok(())
    }

    fn PreDeleteItem(&self, _: u32, _: Ref<IShellItem>) -> Result<()> {
        Ok(())
    }

    fn PostDeleteItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: HRESULT,
        _: Ref<IShellItem>,
    ) -> Result<()> {
        Ok(())
    }

    fn PreNewItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR) -> Result<()> {
        Ok(())
    }

    fn PostNewItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: &PCWSTR,
        _: &PCWSTR,
        _: u32,
        _: HRESULT,
        _: Ref<IShellItem>,
    ) -> Result<()> {
        Ok(())
    }

    fn UpdateProgress(&self, total: u32, completed: u32) -> Result<()> {
        if self.monitor.listener.is_none() {
            return Ok(());
        }
        if let Ok(mut state) = self.monitor.state.lock() {
            state.estimate = (total > 0 && completed <= total).then_some((completed, total));
        }
        self.monitor.emit();
        Ok(())
    }

    fn ResetTimer(&self) -> Result<()> {
        Ok(())
    }

    fn PauseTimer(&self) -> Result<()> {
        Ok(())
    }

    fn ResumeTimer(&self) -> Result<()> {
        Ok(())
    }
}

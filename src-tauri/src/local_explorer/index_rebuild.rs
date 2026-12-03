use super::check_cancelled;
use serde::Serialize;
use std::{
    collections::VecDeque,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, LazyLock, Mutex,
    },
    time::Duration,
};

const RECENT_REBUILDS: usize = 12;
static REBUILDS: LazyLock<Mutex<VecDeque<Arc<Rebuild>>>> = LazyLock::new(Default::default);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Status {
    Scanning,
    Preparing,
    Publishing,
    Completed,
    Cancelled,
    Failed,
}

impl Status {
    fn cancellable(self) -> bool {
        matches!(self, Self::Scanning | Self::Preparing)
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct State {
    status: Status,
    files_scanned: usize,
    folders_scanned: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct Progress {
    id: String,
    #[serde(flatten)]
    state: State,
}

pub(super) struct Rebuild {
    id: String,
    cancelled: AtomicBool,
    state: Mutex<State>,
}

impl Rebuild {
    fn new() -> Self {
        Self {
            id: uuid::Uuid::new_v4().to_string(),
            cancelled: AtomicBool::new(false),
            state: Mutex::new(State {
                status: Status::Scanning,
                files_scanned: 0,
                folders_scanned: 0,
                error: None,
            }),
        }
    }

    pub(super) fn cancelled(&self) -> &AtomicBool {
        &self.cancelled
    }

    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    pub(super) fn scanned_folder(&self) {
        let mut state = self.state();
        if state.status == Status::Scanning {
            state.folders_scanned += 1;
        }
    }

    pub(super) fn scanned_file(&self) {
        let mut state = self.state();
        if state.status == Status::Scanning {
            state.files_scanned += 1;
        }
    }

    pub(super) fn prepare(&self) -> Result<(), String> {
        let mut state = self.state();
        check_cancelled(&self.cancelled)?;
        state.status = Status::Preparing;
        Ok(())
    }

    pub(super) fn publish(&self) -> Result<(), String> {
        let mut state = self.state();
        check_cancelled(&self.cancelled)?;
        state.status = Status::Publishing;
        Ok(())
    }

    fn stop(&self, status: Status, error: Option<String>) {
        let mut state = self.state();
        if state.status.cancellable() {
            self.cancelled.store(true, Ordering::Release);
            state.status = status;
            state.error = error;
        }
    }

    fn finish(&self, result: Result<(), String>) {
        let mut state = self.state();
        if self.cancelled.load(Ordering::Acquire) {
            return;
        }
        match result {
            Ok(()) => state.status = Status::Completed,
            Err(error) => {
                state.status = Status::Failed;
                state.error = Some(error);
            }
        }
    }

    fn progress(&self) -> Progress {
        Progress {
            id: self.id.clone(),
            state: self.state().clone(),
        }
    }
}

pub(super) fn start(
    slots: &'static tokio::sync::Semaphore,
    timeout: Duration,
    rebuild: impl FnOnce(&Rebuild) -> Result<(), String> + Send + 'static,
) -> Result<Progress, String> {
    let slot = slots
        .try_acquire()
        .map_err(|_| "仍有索引正在更新，请稍后再试")?;
    let mut recent = REBUILDS.lock().map_err(|_| "索引更新状态不可用")?;
    let job = Arc::new(Rebuild::new());
    let worker = Arc::clone(&job);
    let (send, mut receive) = tokio::sync::oneshot::channel();
    std::thread::Builder::new()
        .name("nexus-team-index-rebuild".into())
        .spawn(move || {
            let result = rebuild(&worker);
            drop(slot);
            worker.finish(result);
            let _ = send.send(());
        })
        .map_err(|error| format!("无法启动团队索引更新：{error}"))?;

    recent.push_back(Arc::clone(&job));
    if recent.len() > RECENT_REBUILDS {
        recent.pop_front();
    }
    drop(recent);

    let watchdog = Arc::clone(&job);
    tauri::async_runtime::spawn(async move {
        let outcome = match tokio::time::timeout(timeout, &mut receive).await {
            Ok(outcome) => outcome,
            Err(_) => {
                watchdog.stop(
                    Status::Failed,
                    Some("这个文件夹响应较慢，已结束索引更新".into()),
                );
                receive.await
            }
        };
        if outcome.is_err() {
            watchdog.finish(Err("团队索引更新提前结束".into()));
        }
    });

    Ok(job.progress())
}

pub(super) fn status(id: &str) -> Result<Progress, String> {
    Ok(find(id)?.progress())
}

pub(super) fn cancel(id: &str) -> Result<Progress, String> {
    let job = find(id)?;
    job.stop(Status::Cancelled, None);
    Ok(job.progress())
}

fn find(id: &str) -> Result<Arc<Rebuild>, String> {
    REBUILDS
        .lock()
        .map_err(|_| "索引更新状态不可用")?
        .iter()
        .find(|job| job.id == id)
        .cloned()
        .ok_or_else(|| "找不到本次索引更新".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local_explorer::{material_cache, rebuild_material_index_with_scan, MaterialDepth};
    use crate::team_desktop::ExplorerSharedCacheScope;
    use std::fs;

    #[test]
    fn cancel_and_publish_have_one_order_and_keep_the_final_counts() {
        let stopped = Rebuild::new();
        stopped.scanned_folder();
        stopped.scanned_file();
        stopped.prepare().unwrap();
        stopped.stop(Status::Cancelled, None);
        assert!(stopped.publish().is_err());
        stopped.finish(Err("目录读取已取消".into()));
        stopped.scanned_file();
        let state = stopped.progress().state;
        assert_eq!(state.status, Status::Cancelled);
        assert_eq!((state.files_scanned, state.folders_scanned), (1, 1));
        assert_eq!(state.error, None);

        let publishing = Rebuild::new();
        publishing.prepare().unwrap();
        publishing.publish().unwrap();
        publishing.stop(Status::Cancelled, None);
        assert_eq!(publishing.progress().state.status, Status::Publishing);
        assert!(!publishing.cancelled().load(Ordering::Acquire));
        publishing.finish(Ok(()));
        assert_eq!(publishing.progress().state.status, Status::Completed);
    }

    #[test]
    fn tracked_scan_counts_source_entries_and_cancel_preserves_the_complete_snapshot() {
        let fixture = tempfile::tempdir().unwrap();
        let source = fixture.path().join("source");
        let cache_root = fixture.path().join("cache");
        fs::create_dir_all(source.join("included")).unwrap();
        fs::create_dir_all(source.join("private/nested")).unwrap();
        fs::create_dir_all(source.join(".nexus")).unwrap();
        fs::create_dir(&cache_root).unwrap();
        fs::write(source.join("original.png"), b"old").unwrap();
        fs::write(source.join("private/nested/excluded.png"), b"").unwrap();
        fs::write(source.join(".nexus/internal.png"), b"").unwrap();

        let scope = ExplorerSharedCacheScope {
            root: cache_root,
            team_id: "team-a".into(),
            unc_path: r"\\nas\work\source".into(),
            excluded: vec!["private".into()],
            connection_generation: 1,
            cache_reads: None,
        };
        let cache = material_cache::SharedCache::new(scope.clone(), false);
        let rebuild = |job: &Rebuild, validate: &dyn Fn() -> Result<(), String>| {
            let ticket = cache
                .clone()
                .target(MaterialDepth::All, true)
                .begin()
                .unwrap();
            rebuild_material_index_with_scan(
                &source,
                false,
                &ticket,
                job.cancelled(),
                Some(job),
                &scope.excluded,
                || {
                    validate()?;
                    job.publish()
                },
            )
            .map(|_| ())
        };
        let files = || {
            cache
                .read(&source, MaterialDepth::All)
                .unwrap()
                .entries
                .into_iter()
                .filter(|entry| !entry.is_directory)
                .map(|entry| entry.name)
                .collect::<Vec<_>>()
        };

        let first = Rebuild::new();
        first.finish(rebuild(&first, &|| Ok(())));
        assert_eq!(first.progress().state.status, Status::Completed);
        assert_eq!(files(), ["original.png"]);
        fs::write(source.join("included/new.png"), b"new").unwrap();

        let stopped = Rebuild::new();
        let result = rebuild(&stopped, &|| {
            let status = serde_json::to_value(stopped.progress()).unwrap();
            assert_eq!(status["status"], "preparing");
            assert_eq!(status["filesScanned"], 2);
            assert_eq!(status["foldersScanned"], 2);
            stopped.stop(Status::Cancelled, None);
            Ok(())
        });
        assert!(result.is_err());
        stopped.finish(result);
        assert_eq!(stopped.progress().state.status, Status::Cancelled);
        assert_eq!(files(), ["original.png"]);

        let updated = Rebuild::new();
        updated.finish(rebuild(&updated, &|| Ok(())));
        assert_eq!(updated.progress().state.status, Status::Completed);
        assert_eq!(files().len(), 2);
    }
}

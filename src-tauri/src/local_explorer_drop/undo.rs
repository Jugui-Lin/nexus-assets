use crate::local_explorer_recovery::windows::FileIdentity;
use std::{
    collections::VecDeque,
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
    sync::Mutex,
};

const HISTORY_LIMIT: usize = 32;
const BATCH_LIMIT: usize = 512;

pub(super) enum Step {
    Rename(PathChange),
    Move(PathChange),
    Recycle { original: PathBuf, id: String },
}

pub(super) struct PathChange {
    pub(super) original: PathBuf,
    pub(super) current: PathBuf,
    pub(super) identity: FileIdentity,
}

enum Record {
    Batch(Vec<Step>),
    Unavailable(&'static str),
}

static HISTORY: Mutex<VecDeque<Record>> = Mutex::new(VecDeque::new());

fn remember(record: Record) {
    let mut history = HISTORY.lock().unwrap_or_else(|error| error.into_inner());
    history.push_back(record);
    while history.len() > HISTORY_LIMIT {
        history.pop_front();
    }
}

pub(super) fn unavailable(reason: &'static str) {
    remember(Record::Unavailable(reason));
}

pub(super) fn remember_steps(steps: Vec<Step>) {
    if !steps.is_empty() {
        remember(Record::Batch(steps));
    }
}

pub(super) fn take() -> Result<Vec<Step>, String> {
    match HISTORY
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .pop_back()
    {
        Some(Record::Batch(steps)) => Ok(steps),
        Some(Record::Unavailable(reason)) => Err(reason.into()),
        None => Err("暂无可撤销的文件操作。".into()),
    }
}

pub(super) fn forget_recycle(id: &str) {
    let mut history = HISTORY.lock().unwrap_or_else(|error| error.into_inner());
    history.retain_mut(|record| match record {
        Record::Batch(steps) => {
            steps.retain(|step| !matches!(step, Step::Recycle { id: key, .. } if key == id));
            !steps.is_empty()
        }
        Record::Unavailable(_) => true,
    });
}

fn is_missing(path: &Path) -> bool {
    fs::symlink_metadata(path).is_err_and(|error| error.kind() == ErrorKind::NotFound)
}

impl PathChange {
    pub(super) fn verify(&self, rename: bool) -> Result<(), String> {
        if !self.identity.matches(&self.current) {
            return Err(format!(
                "撤销目标已移动或更换：{}",
                nexus_core::clean_path(&self.current)
            ));
        }
        if !is_missing(&self.original) {
            let case_only = rename
                && nexus_core::clean_path(&self.original)
                    .eq_ignore_ascii_case(&nexus_core::clean_path(&self.current))
                && self.identity.matches(&self.original);
            if !case_only {
                return Err(format!(
                    "原位置已有同名项目：{}",
                    nexus_core::clean_path(&self.original)
                ));
            }
        }
        if !self.original.parent().is_some_and(Path::is_dir) {
            return Err("原文件夹已不存在。请先恢复该文件夹，再重试。".into());
        }
        Ok(())
    }

    pub(super) fn move_back(&self) -> Result<(), String> {
        self.identity.move_to(&self.current, &self.original)
    }

    fn was_moved(&self) -> bool {
        is_missing(&self.original) && self.identity.matches(&self.current)
    }
}

pub(super) fn renamed(original: &Path, current: PathBuf, identity: Option<FileIdentity>) {
    if original == current {
        return;
    }
    if let Some(identity) = identity.filter(|identity| identity.matches(&current)) {
        remember_steps(vec![Step::Rename(PathChange {
            original: original.to_owned(),
            current,
            identity,
        })]);
    } else {
        unavailable("无法验证刚重命名的项目，本次重命名无法撤销。");
    }
}

pub(super) struct MoveCandidates {
    matched: Vec<PathChange>,
    tracked_all: bool,
}

impl MoveCandidates {
    pub(super) fn before(sources: &[PathBuf], destination: &Path) -> Self {
        let mut matched = Vec::new();
        let mut tracked_all = sources.len() <= BATCH_LIMIT;
        if tracked_all {
            for path in sources {
                let candidate = path.file_name().and_then(|name| {
                    let current = destination.join(name);
                    if !is_missing(&current) {
                        return None;
                    }
                    let identity = FileIdentity::read(path)?;
                    Some(PathChange {
                        original: path.clone(),
                        current,
                        identity,
                    })
                });
                if let Some(candidate) = candidate {
                    matched.push(candidate);
                } else {
                    tracked_all = false;
                }
            }
        }
        Self {
            matched,
            tracked_all,
        }
    }

    pub(super) fn finish(self, completed: bool) {
        if completed {
            if self.tracked_all && !self.matched.is_empty() {
                let steps = self
                    .matched
                    .into_iter()
                    .map(|change| change.was_moved().then_some(Step::Move(change)))
                    .collect::<Option<Vec<_>>>();
                if let Some(steps) = steps {
                    remember_steps(steps);
                    return;
                }
            }
        } else if !self.matched.iter().any(PathChange::was_moved) {
            return;
        }
        unavailable("本次移动有重名、跨磁盘或部分完成的项目，无法安全撤销。");
    }
}

pub(super) struct RecycleCandidates {
    matched: Vec<(PathBuf, FileIdentity)>,
    expected: usize,
}

impl RecycleCandidates {
    pub(super) fn before(items: &[PathBuf]) -> Self {
        let matched = if items.len() <= BATCH_LIMIT {
            items
                .iter()
                .filter_map(|item| Some((item.clone(), FileIdentity::read(item)?)))
                .collect()
        } else {
            Vec::new()
        };
        Self {
            matched,
            expected: items.len(),
        }
    }

    pub(super) fn finish(self, completed: bool) {
        if self.expected == 0 {
            return;
        }
        const UNVERIFIED: &str = "无法核对整次删除记录。请在 Windows 回收站中还原所需项目。";
        if completed && self.expected != self.matched.len() {
            unavailable(UNVERIFIED);
            return;
        }
        let matched =
            crate::local_explorer_recovery::windows::identify_recycled_files(&self.matched)
                .unwrap_or_default();
        if !matched.is_empty() && matched.len() == self.expected {
            remember_steps(
                matched
                    .into_iter()
                    .map(|(original, id)| Step::Recycle { original, id })
                    .collect(),
            );
        } else if completed || !matched.is_empty() {
            unavailable(UNVERIFIED);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guarded_undo_move_preserves_new_file_at_the_old_path() {
        let scratch = tempfile::tempdir().unwrap();
        let original = scratch.path().join("original.txt");
        let current = scratch.path().join("moved.txt");
        fs::write(&original, "original payload").unwrap();
        let identity = FileIdentity::read(&original).unwrap();
        fs::rename(&original, &current).unwrap();
        let change = PathChange {
            original: original.clone(),
            current: current.clone(),
            identity,
        };
        change.verify(false).unwrap();
        fs::write(&original, "new file").unwrap();
        assert!(change.move_back().is_err());
        assert_eq!(fs::read_to_string(&original).unwrap(), "new file");
        assert_eq!(fs::read_to_string(&current).unwrap(), "original payload");
        fs::remove_file(&original).unwrap();
        change.move_back().unwrap();
        assert_eq!(fs::read_to_string(&original).unwrap(), "original payload");
    }
}

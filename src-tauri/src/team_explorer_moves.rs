use super::{network_paths, ActiveConnection, Desktop};
use nexus_core::team::{
    asset_format, relative_path, WatchFileMove, WatchFileMoves, MAX_WATCH_FILE_MOVES,
};
use reqwest::Method;
use serde_json::Value;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::{Emitter, Manager};

pub(crate) struct ExplorerFileMoves {
    active: ActiveConnection,
    batches: Vec<(String, Vec<WatchFileMove>)>,
}

fn relative_to(path: &Path, root: &Path) -> Option<String> {
    let relative = nexus_core::relative_folder(root, path).or_else(|| {
        network_paths::folder_unc(path)?.relative_to(&network_paths::folder_unc(root)?)
    })?;
    if relative.split('/').any(|part| part.starts_with('.'))
        || relative_path(&relative)?.components().count() > 32
    {
        return None;
    }
    asset_format(&relative)?;
    Some(relative)
}

impl Desktop {
    fn plan_explorer_file_moves(
        &self,
        moves: Vec<(PathBuf, PathBuf)>,
    ) -> Option<ExplorerFileMoves> {
        let (active, mounts) = {
            let data = self.data.lock().ok()?;
            let cached = data.cache.as_ref()?;
            let mounts = cached
                .catalog
                .libraries
                .iter()
                .filter(|library| library.watching)
                .filter_map(|library| {
                    Some((
                        library.id.clone(),
                        PathBuf::from(data.resolved_mount(cached, &library.id)?),
                    ))
                })
                .collect::<Vec<_>>();
            (data.active_connection().ok()?, mounts)
        };
        let mut grouped: HashMap<String, Vec<WatchFileMove>> = HashMap::new();
        for (source, target) in moves {
            if source == target || !source.is_absolute() || !target.is_absolute() {
                continue;
            }
            let mut matches = mounts.iter().filter_map(|(library, root)| {
                let from = relative_to(&source, root)?;
                let to = relative_to(&target, root)?;
                Some((library, WatchFileMove { from, to }))
            });
            if let (Some((library, movement)), None) = (matches.next(), matches.next()) {
                if movement.from != movement.to {
                    grouped.entry(library.clone()).or_default().push(movement);
                }
            }
        }
        let batches = grouped
            .into_iter()
            .flat_map(|(library, moves)| {
                moves
                    .chunks(MAX_WATCH_FILE_MOVES)
                    .map(|batch| (library.clone(), batch.to_vec()))
                    .collect::<Vec<_>>()
            })
            .collect::<Vec<_>>();
        (!batches.is_empty()).then_some(ExplorerFileMoves { active, batches })
    }

    async fn record_explorer_file_moves(
        &self,
        active: &ActiveConnection,
        library: &str,
        moves: WatchFileMoves,
    ) -> Result<Value, String> {
        if self.active_connection()? != *active {
            return Err("团队连接已切换".into());
        }
        let body = serde_json::to_vec(&moves).map_err(|error| error.to_string())?;
        let route = format!("/v1/libraries/{library}/file-moves");
        self.request(&active.config, Method::POST, &route, Some(body))
            .await
    }
}

pub(crate) async fn prepare(
    window: &tauri::Window,
    moves: Vec<(PathBuf, PathBuf)>,
) -> Option<ExplorerFileMoves> {
    let desktop = window.try_state::<Desktop>()?;
    let mut plan = tauri::async_runtime::spawn_blocking({
        let app = window.app_handle().clone();
        move || app.try_state::<Desktop>()?.plan_explorer_file_moves(moves)
    })
    .await
    .ok()??;
    let mut ready = Vec::new();
    // An unavailable team service should not stall the disk operation.
    let _ = tokio::time::timeout(Duration::from_secs(4), async {
        for (library, moves) in plan.batches {
            let payload = WatchFileMoves::Prepare {
                moves: moves.clone(),
            };
            if desktop
                .record_explorer_file_moves(&plan.active, &library, payload)
                .await
                .is_ok()
            {
                ready.push((library, moves));
            }
        }
    })
    .await;
    plan.batches = ready;
    (!plan.batches.is_empty()).then_some(plan)
}

pub(crate) async fn commit(window: &tauri::Window, plan: ExplorerFileMoves) {
    let Some(desktop) = window.try_state::<Desktop>() else {
        return;
    };
    let mut synced = false;
    let _ = tokio::time::timeout(Duration::from_secs(4), async {
        for (library, moves) in plan.batches {
            let payload = WatchFileMoves::Commit { moves };
            synced |= desktop
                .record_explorer_file_moves(&plan.active, &library, payload)
                .await
                .is_ok();
        }
    })
    .await;
    if synced
        && desktop
            .active_connection()
            .is_ok_and(|current| current == plan.active)
    {
        let _ = window.emit("nexus-team-catalog-changed", &plan.active.identity.team_id);
    }
}

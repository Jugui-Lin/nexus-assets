use super::*;
use std::time::UNIX_EPOCH;

pub(super) fn routes() -> Router<Store> {
    Router::new().route(
        "/v1/libraries/{library}/file-moves",
        post(handle).layer(DefaultBodyLimit::max(2 * 1024 * 1024)),
    )
}

struct MovePath {
    relative: String,
    folder: String,
    name: String,
}

impl MovePath {
    fn parse(relative: String) -> Option<Self> {
        link_relative_path(&relative)?;
        asset_format(&relative)?;
        let (folder, name) = relative.rsplit_once('/').unwrap_or(("", &relative));
        Some(Self {
            folder: folder.into(),
            name: name.into(),
            relative,
        })
    }

    fn parent(&self, root: &FilePath) -> Option<PathBuf> {
        checked_scan_branch(root, &self.folder).ok().flatten()
    }

    fn identity(&self, root: &FilePath) -> Option<(String, u64, u64)> {
        let path = self.parent(root)?.join(&self.name);
        let metadata = fs::symlink_metadata(&path).ok()?;
        if !metadata.is_file() || fs::canonicalize(&path).ok()? != path {
            return None;
        }
        let identity = scan_file_identity(&path, &metadata)?;
        let modified = metadata
            .modified()
            .ok()?
            .duration_since(UNIX_EPOCH)
            .ok()?
            .as_millis() as u64;
        Some((identity, metadata.len(), modified))
    }

    fn is_gone(&self, root: &FilePath, target: &Self) -> bool {
        let Some(parent) = self.parent(root) else {
            return false;
        };
        let path = parent.join(&self.name);
        match fs::symlink_metadata(&path) {
            Err(failure) => failure.kind() == std::io::ErrorKind::NotFound,
            Ok(_)
                if cfg!(windows)
                    && self.relative.to_lowercase() == target.relative.to_lowercase() =>
            {
                // A case-only rename still resolves the old spelling through Win32.
                fs::canonicalize(path).is_ok_and(|resolved| resolved == root.join(&target.relative))
            }
            Ok(_) => false,
        }
    }
}

async fn handle(
    State(store): State<Store>,
    headers: HeaderMap,
    Path(library): Path<String>,
    Json(payload): Json<WatchFileMoves>,
) -> ApiResult<Value> {
    let invalid = || error(StatusCode::BAD_REQUEST, "请选择同一团队库内的索引文件");
    let (prepare, moves) = match payload {
        WatchFileMoves::Prepare { moves } => (true, moves),
        WatchFileMoves::Commit { moves } => (false, moves),
    };
    if Uuid::parse_str(&library).is_err() || !(1..=MAX_WATCH_FILE_MOVES).contains(&moves.len()) {
        return Err(invalid());
    }
    let moves = moves
        .into_iter()
        .map(|movement| {
            if movement.from == movement.to {
                return None;
            }
            Some((
                MovePath::parse(movement.from)?,
                MovePath::parse(movement.to)?,
            ))
        })
        .collect::<Option<Vec<_>>>()
        .ok_or_else(invalid)?;

    let Json((root, moves)) = with_member(store.clone(), headers.clone(), {
        let library = library.clone();
        move |conn, _| {
            let root = watch_root(conn, &library)?;
            for (from, to) in &moves {
                check_rescan_visible(conn, &library, &from.folder)?;
                check_rescan_visible(conn, &library, &to.folder)?;
            }
            Ok((root, moves))
        }
    })
    .await?;

    let (root, checked) = tokio::task::spawn_blocking(move || {
        let canonical = fs::canonicalize(&root).map_err(|_| watch_busy())?;
        if !canonical.is_dir() || nexus_core::clean_path(&canonical) != root {
            return Err(watch_busy());
        }
        let checked = moves
            .into_iter()
            .filter_map(|(from, to)| {
                let attributes = if prepare {
                    from.identity(&canonical)
                } else if from.is_gone(&canonical, &to) {
                    to.identity(&canonical)
                } else {
                    None
                }?;
                Some((from, to, attributes))
            })
            .collect::<Vec<_>>();
        Ok((root, checked))
    })
    .await
    .map_err(|_| watch_busy())??;

    with_member(store, headers, move |conn, _| {
        let tx = conn
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(db_error)?;
        if watch_root(&tx, &library)? != root {
            return Err(watch_busy());
        }
        let mut matched = 0;
        for (from, to, (identity, size, modified)) in checked {
            check_rescan_visible(&tx, &library, &from.folder)?;
            check_rescan_visible(&tx, &library, &to.folder)?;
            if prepare {
                matched += tx
                    .execute(
                        "INSERT INTO watched_file_identities(asset,identity)
                     SELECT id,?3 FROM assets WHERE library=?1 AND relative=?2 AND available=1
                     ON CONFLICT(asset) DO UPDATE SET identity=excluded.identity",
                        params![library, from.relative, identity],
                    )
                    .map_err(db_error)?;
                continue;
            }
            let current: Option<String> = tx
                .query_row(
                    "SELECT data FROM assets JOIN watched_file_identities ON asset=assets.id
                 WHERE library=?1 AND relative=?2 AND identity=?3
                       AND NOT EXISTS(SELECT 1 FROM assets WHERE library=?1 AND relative=?4)",
                    params![library, from.relative, identity, to.relative],
                    |row| row.get(0),
                )
                .optional()
                .map_err(db_error)?;
            if let Some(current) = current {
                matched += relocate_watched_asset(
                    &tx,
                    parse_asset(current, size, modified)?,
                    &to.relative,
                )?;
            }
        }
        if !prepare && matched > 0 {
            bump_revision(&tx)?;
        }
        let revision = team_revision(&tx)?;
        tx.commit().map_err(db_error)?;
        Ok(json!({"matched": matched,"revision": revision}))
    })
    .await
}

#[cfg(all(test, any(unix, windows)))]
mod tests {
    use super::*;

    #[tokio::test]
    async fn in_app_move_preserves_legacy_asset_metadata_and_organization() {
        let dir = tempfile::tempdir().unwrap();
        let mount = dir.path().join("mount");
        let source = mount.join("old/椅子.obj");
        let target = mount.join("new/改名.obj");
        fs::create_dir_all(source.parent().unwrap()).unwrap();
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        fs::write(&source, "v 0 0 0\n").unwrap();
        let library = Uuid::new_v4().to_string();
        let mut db = open_store(&dir.path().join("db")).unwrap();
        let auth = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        db.execute("INSERT INTO team VALUES(1,'test','团队',1)", [])
            .unwrap();
        db.execute(
            "INSERT INTO members VALUES('member','成员','member',?1,1)",
            [token_digest(auth)],
        )
        .unwrap();
        db.execute("INSERT INTO libraries VALUES(?1,'素材')", [&library])
            .unwrap();
        configure_library_watch(&mut db, &library, &mount).unwrap();
        let mut old = scan_team_tree(&mount, |_| {}).unwrap().files;
        old[0].file_identity = None;
        old[0].tags.push("保留标签".into());
        old[0].notes = "保留备注".into();
        old[0].name = "自定义名称".into();
        sync_files(&db, &library, &old, "成员", true, "").unwrap();
        let id: String = db
            .query_row("SELECT id FROM assets", [], |row| row.get(0))
            .unwrap();
        db.execute("INSERT INTO shared_favorites(asset) VALUES(?1)", [&id])
            .unwrap();
        db.execute(
            "INSERT INTO shared_collections VALUES('collection','项目资料')",
            [],
        )
        .unwrap();
        db.execute(
            "INSERT INTO shared_collection_members VALUES('collection',?1)",
            [&id],
        )
        .unwrap();

        let store = Store(Arc::new(Mutex::new(db)));
        let mut headers = HeaderMap::new();
        headers.insert("authorization", format!("Bearer {auth}").parse().unwrap());
        let movement = WatchFileMove {
            from: "old/椅子.obj".into(),
            to: "new/改名.obj".into(),
        };
        let call = |payload| {
            handle(
                State(store.clone()),
                headers.clone(),
                Path(library.clone()),
                Json(payload),
            )
        };
        let prepare = call(WatchFileMoves::Prepare {
            moves: vec![movement.clone()],
        })
        .await
        .unwrap()
        .0;
        assert_eq!(prepare["matched"], 1);
        let temporary = mount.join("old/中间位置.obj");
        fs::rename(&source, &temporary).unwrap();
        fs::write(&target, "v 0 0 0\n").unwrap();
        let commit = || {
            call(WatchFileMoves::Commit {
                moves: vec![movement.clone()],
            })
        };
        let incorrect = commit().await.unwrap().0;
        assert_eq!(incorrect["matched"], 0);
        assert_eq!(incorrect["revision"], prepare["revision"]);
        fs::remove_file(&target).unwrap();
        fs::rename(&temporary, &target).unwrap();
        let moved = commit().await.unwrap().0;
        assert_eq!(moved["matched"], 1);
        assert_eq!(commit().await.unwrap().0["revision"], moved["revision"]);
        let case_change = WatchFileMove {
            from: movement.to,
            to: "new/改名.OBJ".into(),
        };
        let ready = call(WatchFileMoves::Prepare {
            moves: vec![case_change.clone()],
        })
        .await
        .unwrap()
        .0;
        assert_eq!(ready["matched"], 1);
        fs::rename(&target, mount.join(&case_change.to)).unwrap();
        let committed = call(WatchFileMoves::Commit {
            moves: vec![case_change.clone()],
        })
        .await
        .unwrap()
        .0;
        assert_eq!(committed["matched"], 1);
        let db = store.0.lock().unwrap();
        let (current_id, relative, data, favorite, collected): (
            String,
            String,
            String,
            bool,
            bool,
        ) = db
            .query_row(
                "SELECT id,relative,data,
                    EXISTS(SELECT 1 FROM shared_favorites WHERE asset=assets.id),
                    EXISTS(SELECT 1 FROM shared_collection_members WHERE asset=assets.id)
             FROM assets WHERE available=1",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                },
            )
            .unwrap();
        assert_eq!(
            (current_id, relative, favorite, collected),
            (id, case_change.to, true, true)
        );
        let asset: SharedAsset = serde_json::from_str(&data).unwrap();
        assert_eq!(asset.name, old[0].name);
        assert_eq!(asset.tags, old[0].tags);
        assert_eq!(asset.notes, old[0].notes);
    }
}

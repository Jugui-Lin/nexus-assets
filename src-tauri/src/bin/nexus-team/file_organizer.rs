use super::{db_error, error, valid_tag_name, with_member, ApiError, ApiResult, Store};
use axum::{
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode},
    routing::get,
    Json, Router,
};
use nexus_core::team::normalize_unc_directory;
use rusqlite::{params, Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};

const MAX_FILES: u64 = 5_000;
const MAX_TAGS_PER_FILE: u64 = 30;
const MAX_PINS: u64 = 500;

pub(super) fn init_schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS file_organization_revision (
            singleton INTEGER PRIMARY KEY CHECK(singleton=1),
            revision INTEGER NOT NULL
        );
        INSERT OR IGNORE INTO file_organization_revision VALUES (1,0);
        CREATE TABLE IF NOT EXISTS file_organization_files (
            path_key TEXT PRIMARY KEY,
            path TEXT NOT NULL,
            favorite INTEGER NOT NULL DEFAULT 0 CHECK(favorite IN (0,1))
        ) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS file_organization_tags (
            path_key TEXT NOT NULL REFERENCES file_organization_files(path_key) ON DELETE CASCADE,
            tag_key TEXT NOT NULL,
            name TEXT NOT NULL,
            PRIMARY KEY(path_key,tag_key)
        ) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS file_organization_pins (
            path_key TEXT NOT NULL UNIQUE,
            path TEXT NOT NULL
        );",
    )
}

pub(super) fn routes() -> Router<Store> {
    Router::new().route(
        "/v1/file-organization",
        get(list).put(set).layer(DefaultBodyLimit::max(12 * 1024)),
    )
}

#[derive(Serialize)]
struct File {
    path: String,
    favorite: bool,
    tags: Vec<String>,
}

#[derive(Serialize)]
struct Pin {
    path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    team_id: String,
    member_id: String,
    revision: u64,
    files: Vec<File>,
    pins: Vec<Pin>,
}

fn snapshot(conn: &Connection, member_id: String) -> rusqlite::Result<Snapshot> {
    let team_id = conn.query_row("SELECT id FROM team WHERE singleton=1", [], |row| {
        row.get(0)
    })?;
    let revision = conn.query_row(
        "SELECT revision FROM file_organization_revision WHERE singleton=1",
        [],
        |row| row.get(0),
    )?;
    let mut query = conn.prepare(
        "SELECT f.path,f.favorite,t.name FROM file_organization_files f
         LEFT JOIN file_organization_tags t ON f.path_key=t.path_key
         ORDER BY f.path_key,t.tag_key",
    )?;
    let mut rows = query.query([])?;
    let mut files: Vec<File> = Vec::new();
    while let Some(row) = rows.next()? {
        let path: String = row.get(0)?;
        if !files.last().is_some_and(|file| file.path == path) {
            files.push(File {
                path,
                favorite: row.get(1)?,
                tags: Vec::new(),
            });
        }
        if let (Some(file), Some(tag)) = (files.last_mut(), row.get::<_, Option<String>>(2)?) {
            file.tags.push(tag);
        }
    }
    let mut pins = conn.prepare("SELECT path FROM file_organization_pins ORDER BY rowid")?;
    let pins = pins
        .query_map([], |row| Ok(Pin { path: row.get(0)? }))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(Snapshot {
        team_id,
        member_id,
        revision,
        files,
        pins,
    })
}

async fn list(State(store): State<Store>, headers: HeaderMap) -> ApiResult<Snapshot> {
    with_member(store, headers, |conn, member| {
        let tx = conn.transaction().map_err(db_error)?;
        let result = snapshot(&tx, member.id).map_err(db_error)?;
        tx.commit().map_err(db_error)?;
        Ok(result)
    })
    .await
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Favorite,
    Tag,
    Pin,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Change {
    path: String,
    kind: Kind,
    enabled: bool,
    tag: Option<String>,
}

fn canonical_path(input: &str, kind: Kind) -> Result<String, ApiError> {
    normalize_unc_directory(input)
        .map(|path| path.replace('\\', "/"))
        .filter(|path| matches!(kind, Kind::Pin) || path[2..].split('/').count() >= 3)
        .ok_or_else(|| error(StatusCode::BAD_REQUEST, "请使用有效的共享文件或文件夹路径"))
}

fn ensure_file(conn: &Connection, key: &str, path: &str) -> Result<(), ApiError> {
    let exists = conn
        .query_row(
            "SELECT EXISTS (SELECT 1 FROM file_organization_files WHERE path_key=?1)",
            [key],
            |row| row.get::<_, bool>(0),
        )
        .map_err(db_error)?;
    if !exists {
        let count: u64 = conn
            .query_row("SELECT COUNT(*) FROM file_organization_files", [], |row| {
                row.get(0)
            })
            .map_err(db_error)?;
        if count >= MAX_FILES {
            return Err(error(
                StatusCode::CONFLICT,
                "团队共享标签和收藏已达到文件上限",
            ));
        }
        conn.execute(
            "INSERT INTO file_organization_files(path_key,path) VALUES (?1,?2)",
            [key, path],
        )
        .map_err(db_error)?;
    }
    Ok(())
}

fn set_pin(conn: &Connection, key: &str, path: &str, enabled: bool) -> Result<usize, ApiError> {
    if !enabled {
        return conn
            .execute(
                "DELETE FROM file_organization_pins WHERE path_key=?1",
                [key],
            )
            .map_err(db_error);
    }
    let exists = conn
        .query_row(
            "SELECT EXISTS (SELECT 1 FROM file_organization_pins WHERE path_key=?1)",
            [key],
            |row| row.get::<_, bool>(0),
        )
        .map_err(db_error)?;
    if exists {
        return Ok(0);
    }
    let count: u64 = conn
        .query_row("SELECT COUNT(*) FROM file_organization_pins", [], |row| {
            row.get(0)
        })
        .map_err(db_error)?;
    if count >= MAX_PINS {
        return Err(error(StatusCode::CONFLICT, "团队快速访问已达到上限"));
    }
    conn.execute(
        "INSERT INTO file_organization_pins(path_key,path) VALUES (?1,?2)",
        [key, path],
    )
    .map_err(db_error)
}

fn set_tag(
    conn: &Connection,
    key: &str,
    path: &str,
    name: &str,
    enabled: bool,
) -> Result<usize, ApiError> {
    let tag_key = name.to_lowercase();
    if !enabled {
        return conn
            .execute(
                "DELETE FROM file_organization_tags WHERE path_key=?1 AND tag_key=?2",
                params![key, tag_key],
            )
            .map_err(db_error);
    }
    let (exists, count) = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM file_organization_tags WHERE path_key=?1 AND tag_key=?2),
                (SELECT COUNT(*) FROM file_organization_tags WHERE path_key=?1)",
            params![key, tag_key],
            |row| Ok((row.get::<_, bool>(0)?, row.get::<_, u64>(1)?)),
        )
        .map_err(db_error)?;
    if exists {
        return Ok(0);
    }
    if count >= MAX_TAGS_PER_FILE {
        return Err(error(StatusCode::CONFLICT, "此文件的团队标签已达到上限"));
    }
    ensure_file(conn, key, path)?;
    conn.execute(
        "INSERT INTO file_organization_tags(path_key,tag_key,name) VALUES (?1,?2,?3)",
        params![key, tag_key, name],
    )
    .map_err(db_error)
}

async fn set(
    State(store): State<Store>,
    headers: HeaderMap,
    Json(change): Json<Change>,
) -> ApiResult<Snapshot> {
    with_member(store, headers, move |conn, member| {
        let path = canonical_path(&change.path, change.kind)?;
        let key = path.to_lowercase();
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(db_error)?;
        let affected = match (change.kind, change.tag.as_deref()) {
            (Kind::Pin, None) => set_pin(&tx, &key, &path, change.enabled)?,
            (Kind::Favorite, None) => {
                if change.enabled {
                    ensure_file(&tx, &key, &path)?;
                }
                tx.execute(
                    "UPDATE file_organization_files SET favorite=?2 WHERE path_key=?1 AND favorite<>?2",
                    params![key, change.enabled],
                )
                .map_err(db_error)?
            }
            (Kind::Tag, Some(tag)) => set_tag(&tx, &key, &path, valid_tag_name(tag)?, change.enabled)?,
            _ => return Err(error(StatusCode::BAD_REQUEST, "团队标签操作的参数无效")),
        };
        if affected != 0 {
            if !change.enabled && !matches!(change.kind, Kind::Pin) {
                tx.execute(
                    "DELETE FROM file_organization_files WHERE path_key=?1 AND favorite=0
                     AND NOT EXISTS (SELECT 1 FROM file_organization_tags WHERE path_key=?1)",
                    [&key],
                )
                .map_err(db_error)?;
            }
            tx.execute(
                "UPDATE file_organization_revision SET revision=revision+1 WHERE singleton=1",
                [],
            )
            .map_err(db_error)?;
        }
        let result = snapshot(&tx, member.id).map_err(db_error)?;
        tx.commit().map_err(db_error)?;
        Ok(result)
    })
    .await
}

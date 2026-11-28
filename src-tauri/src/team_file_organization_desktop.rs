use super::{network_paths, Connection, ConnectionIdentity, Desktop, Method, StatusCode};
use nexus_core::team::{normalize_unc_directory, MAX_UNC_LENGTH};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;

const ROUTE: &str = "/v1/file-organization";
const CONTEXT_CHANGED: &str = "团队连接已切换，请重新打开文件整理";
const MAX_RESPONSE_BYTES: usize = 64 * 1024 * 1024;

#[derive(PartialEq)]
struct ConfiguredConnection {
    config: Connection,
    identity: Option<ConnectionIdentity>,
    generation: u64,
}

#[derive(Deserialize, Serialize)]
struct FileRecord {
    path: String,
    favorite: bool,
    tags: Vec<String>,
}

#[derive(Deserialize, Serialize)]
struct FolderPin {
    path: String,
}

#[derive(Deserialize)]
struct Snapshot {
    #[serde(flatten)]
    identity: ConnectionIdentity,
    revision: u64,
    files: Vec<FileRecord>,
    pins: Vec<FolderPin>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum ChangeKind {
    Favorite,
    Tag,
    Pin,
}

fn configured_connection(state: &Desktop) -> Result<Option<ConfiguredConnection>, String> {
    let data = state.data.lock().map_err(|_| "无法读取团队连接设置")?;
    Ok(data
        .prefs
        .connection
        .clone()
        .map(|config| ConfiguredConnection {
            config,
            identity: data.prefs.connection_identity.clone(),
            generation: data.connection_generation,
        }))
}

fn ensure_connection(state: &Desktop, current: &ConfiguredConnection) -> Result<(), String> {
    if configured_connection(state)?.as_ref() != Some(current) {
        return Err(CONTEXT_CHANGED.into());
    }
    Ok(())
}

async fn verified_identity(
    state: &Desktop,
    connection: &ConfiguredConnection,
) -> Result<ConnectionIdentity, String> {
    let identity = state
        .request(&connection.config, Method::GET, "/v1/info", None)
        .await?;
    if connection
        .identity
        .as_ref()
        .is_some_and(|saved| saved != &identity)
    {
        return Err(CONTEXT_CHANGED.into());
    }
    ensure_connection(state, connection)?;
    Ok(identity)
}

pub(super) async fn online_members(state: &Desktop) -> Result<Value, String> {
    let Some(connection) = configured_connection(state)? else {
        return Ok(Value::Null);
    };
    let identity = verified_identity(state, &connection).await?;
    let request =
        state.authenticated_request(&connection.config, Method::POST, "/v1/presence", None);
    let response = Desktop::send(request).await?;
    if response.status() == StatusCode::NOT_FOUND {
        ensure_connection(state, &connection)?;
        return Ok(Value::Null);
    }
    let result: Value = Desktop::decode_response(response).await?;
    ensure_connection(state, &connection)?;
    if !result["members"].as_array().is_some_and(|members| {
        members.iter().any(|member| {
            member["self"].as_bool() == Some(true)
                && member["id"].as_str() == Some(identity.member_id.as_str())
        })
    }) {
        return Err(CONTEXT_CHANGED.into());
    }
    Ok(result)
}

fn unavailable(connection: Option<&ConfiguredConnection>) -> Value {
    let identity = connection.and_then(|connection| connection.identity.as_ref());
    json!({
        "available":false,"configured":connection.is_some(),
        "teamId":identity.map(|identity| &identity.team_id),
        "memberId":identity.map(|identity| &identity.member_id),
        "revision":0,"files":[],"pins":[],
    })
}

fn canonical_unc_path(path: &str) -> Option<String> {
    normalize_unc_directory(path).map(|path| path.replace('\\', "/"))
}

fn shared_path(path: &str) -> Result<String, String> {
    if path.len() > MAX_UNC_LENGTH {
        return Err("共享路径过长".into());
    }
    network_paths::folder_unc(Path::new(path))
        .and_then(|network| canonical_unc_path(&network.text()))
        .ok_or_else(|| "团队整理仅支持 SMB 共享路径或映射网络驱动器".into())
}

async fn read_snapshot(
    state: &Desktop,
    connection: &ConfiguredConnection,
    method: Method,
    body: Option<Vec<u8>>,
    expected: Option<&ConnectionIdentity>,
) -> Result<Value, String> {
    let reading = method == Method::GET;
    let mut response =
        Desktop::send(state.authenticated_request(&connection.config, method, ROUTE, body)).await?;
    ensure_connection(state, connection)?;
    let status = response.status();
    if status == StatusCode::NOT_FOUND {
        return if reading {
            Ok(unavailable(Some(connection)))
        } else {
            Err("请先更新团队服务以同步文件整理".into())
        };
    }
    let too_large = "团队文件整理数据过大";
    if response
        .content_length()
        .is_some_and(|size| size > MAX_RESPONSE_BYTES as u64)
    {
        return Err(too_large.into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "无法读取团队文件整理数据")?
    {
        if chunk.len() > MAX_RESPONSE_BYTES - bytes.len() {
            return Err(too_large.into());
        }
        bytes.extend_from_slice(&chunk);
    }
    ensure_connection(state, connection)?;
    if !status.is_success() {
        return Err(serde_json::from_slice::<Value>(&bytes)
            .ok()
            .and_then(|value| value["error"].as_str().map(str::to_owned))
            .unwrap_or_else(|| format!("团队服务返回错误 {status}")));
    }
    let snapshot: Snapshot =
        serde_json::from_slice(&bytes).map_err(|_| "团队服务返回了无法读取的文件整理数据")?;
    if expected.is_some_and(|identity| identity != &snapshot.identity) {
        return Err(CONTEXT_CHANGED.into());
    }
    if snapshot
        .files
        .iter()
        .map(|entry| &entry.path)
        .chain(snapshot.pins.iter().map(|entry| &entry.path))
        .any(|path| canonical_unc_path(path).as_ref() != Some(path))
    {
        return Err("团队服务返回了无效的共享路径".into());
    }
    Ok(json!({
        "available":true,"configured":true,
        "teamId":snapshot.identity.team_id,"memberId":snapshot.identity.member_id,
        "revision":snapshot.revision,"files":snapshot.files,"pins":snapshot.pins,
    }))
}

#[tauri::command]
pub(crate) async fn team_file_organization(
    state: tauri::State<'_, Desktop>,
) -> Result<Value, String> {
    let Some(connection) = configured_connection(&state)? else {
        return Ok(unavailable(None));
    };
    read_snapshot(
        &state,
        &connection,
        Method::GET,
        None,
        connection.identity.as_ref(),
    )
    .await
}

#[tauri::command]
pub(crate) async fn team_set_file_organization(
    state: tauri::State<'_, Desktop>,
    team_id: String,
    path: String,
    kind: ChangeKind,
    enabled: bool,
    tag: Option<String>,
) -> Result<Value, String> {
    let _operation = state.begin_storage_operation()?;
    let connection = configured_connection(&state)?.ok_or("请先连接团队")?;
    if connection
        .identity
        .as_ref()
        .is_some_and(|identity| identity.team_id != team_id)
    {
        return Err(CONTEXT_CHANGED.into());
    }
    let path = tauri::async_runtime::spawn_blocking(move || shared_path(&path))
        .await
        .map_err(|error| error.to_string())??;
    let identity = verified_identity(&state, &connection).await?;
    if identity.team_id != team_id {
        return Err(CONTEXT_CHANGED.into());
    }
    let body = serde_json::to_vec(&json!({"path":path,"kind":kind,"enabled":enabled,"tag":tag}))
        .map_err(|error| error.to_string())?;
    read_snapshot(
        &state,
        &connection,
        Method::PUT,
        Some(body),
        Some(&identity),
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn path_identity_is_a_portable_smb_path() {
        assert_eq!(
            shared_path(r"\\?\UNC\Server\Team\素材\preview.png").as_deref(),
            Ok("//Server/Team/素材/preview.png")
        );
        assert_eq!(
            shared_path("//server/Team/folder").as_deref(),
            Ok("//server/Team/folder")
        );
        assert!(shared_path(r"\\server\Team\..\elsewhere").is_err());
        assert!(shared_path(r"\\server\ADMIN$\elsewhere").is_err());
        assert!(shared_path("relative/file.jpg").is_err());
    }
}

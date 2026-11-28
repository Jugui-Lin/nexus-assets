use super::{
    favorites_key, network_paths, organization, relative_path, Connection, ConnectionIdentity,
    Desktop, Method, SharedAsset, Workspace,
};
use crate::{library_visibility, lock_db, AppState};
use nexus_core::{clean_path, team_organization::Organization, Asset};
use serde::Serialize;
use serde_json::{json, Value};
use std::{collections::HashMap, path::Path};
use tauri::{AppHandle, Manager};

const CONTEXT_CHANGED: &str = "团队连接已切换，请重新打开收藏";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MaterialFavorites {
    configured: bool,
    team_id: Option<String>,
    member_id: Option<String>,
    entries: Vec<FavoriteEntry>,
}

impl MaterialFavorites {
    fn new(configured: bool, identity: Option<&ConnectionIdentity>) -> Self {
        Self {
            configured,
            team_id: identity.map(|identity| identity.team_id.clone()),
            member_id: identity.map(|identity| identity.member_id.clone()),
            entries: Vec::new(),
        }
    }

    fn with_path_aliases(mut self) -> Self {
        for entry in &mut self.entries {
            entry.canonical_path = entry
                .path
                .as_deref()
                .and_then(|path| network_paths::folder_unc(Path::new(path)))
                .map(|network| network.text());
        }
        self
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FavoriteEntry {
    id: String,
    path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    canonical_path: Option<String>,
    name: String,
    ext: String,
    kind: String,
    size: u64,
    modified: Value,
    added: Value,
    tags: Vec<String>,
    rating: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    favorite_at: Option<u64>,
}

impl From<Asset> for FavoriteEntry {
    fn from(asset: Asset) -> Self {
        Self {
            id: asset.id,
            path: (!asset.path.is_empty()).then_some(asset.path),
            canonical_path: None,
            name: asset.name,
            ext: asset.ext,
            kind: asset.kind,
            size: asset.size,
            modified: asset.modified,
            added: asset.added,
            tags: asset.tags,
            rating: asset.rating,
            favorite_at: asset.favorite_at,
        }
    }
}

fn team_entry(asset: &SharedAsset, root: Option<&str>, favorite_at: Option<u64>) -> FavoriteEntry {
    FavoriteEntry {
        id: format!("team:{}", asset.id),
        path: root
            .zip(relative_path(&asset.relative_path))
            .map(|(root, path)| clean_path(&Path::new(root).join(path))),
        canonical_path: None,
        name: asset.name.clone(),
        ext: asset.ext.clone(),
        kind: asset.kind.clone(),
        size: asset.size,
        modified: json!(asset.modified),
        added: json!(asset.added),
        tags: asset.tags.clone(),
        rating: asset.rating,
        favorite_at,
    }
}

struct FavoriteConnection {
    config: Connection,
    identity: Option<ConnectionIdentity>,
    generation: u64,
}

impl FavoriteConnection {
    fn check(&self, data: &Workspace, identity: &ConnectionIdentity) -> Result<(), String> {
        if data.connection_generation != self.generation
            || data.prefs.connection.as_ref() != Some(&self.config)
            || data
                .prefs
                .connection_identity
                .as_ref()
                .is_some_and(|current| current != identity)
            || data
                .cache
                .as_ref()
                .is_some_and(|cached| cached.identity() != *identity)
        {
            return Err(CONTEXT_CHANGED.into());
        }
        Ok(())
    }
}

fn team_favorites(
    desktop: &Desktop,
    data: &mut Workspace,
    identity: &ConnectionIdentity,
    organization: Option<&Organization>,
) -> (MaterialFavorites, bool) {
    let mut result = MaterialFavorites::new(true, Some(identity));
    let remote = organization.filter(|organization| organization.available);
    let key = format!("{}:{}", identity.team_id, identity.member_id);
    let local = data.prefs.favorites.get(&key);
    if remote.map_or_else(
        || local.is_none_or(|local| local.is_empty()),
        |remote| remote.favorite_ids.is_empty(),
    ) {
        return (result, false);
    }
    if data.cache.is_none() {
        data.cache = desktop.load_local_catalog(data);
    }
    let Some(cache) = data
        .cache
        .as_ref()
        .filter(|cache| cache.identity() == *identity)
    else {
        return (result, true);
    };
    let ids: Vec<&str> = if let Some(remote) = remote {
        remote.favorite_ids.iter().map(String::as_str).collect()
    } else {
        data.prefs
            .favorites
            .get(&favorites_key(cache))
            .into_iter()
            .flatten()
            .map(String::as_str)
            .collect()
    };
    let mut mounts = HashMap::new();
    for id in &ids {
        let Some(asset) = cache.asset(id) else {
            continue;
        };
        let root = mounts
            .entry(&asset.library_id)
            .or_insert_with(|| data.resolved_mount(cache, &asset.library_id));
        let favorite_at = remote
            .and_then(|remote| remote.favorite_times.as_ref())
            .and_then(|times| times.get(*id))
            .copied();
        result
            .entries
            .push(team_entry(asset, root.as_deref(), favorite_at));
    }
    let missing = result.entries.len() < ids.len();
    (result, missing)
}

#[tauri::command]
pub(crate) async fn material_favorites_cached(app: AppHandle) -> Result<MaterialFavorites, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let desktop = app.state::<Desktop>();
        let mut data = desktop.data.lock().map_err(|_| "无法读取团队连接设置")?;
        let configured = data.prefs.connection.is_some();
        let identity = data.prefs.connection_identity.clone();
        let mut result = MaterialFavorites::new(configured, identity.as_ref());
        if let Some(identity) = identity.as_ref().filter(|_| configured) {
            result = team_favorites(&desktop, &mut data, identity, None).0;
        }
        drop(data);
        if !configured {
            let state = app.state::<AppState>();
            let catalog = lock_db(&state)?;
            result.entries = library_visibility::visible_favorites(&catalog)?
                .into_iter()
                .map(FavoriteEntry::from)
                .collect();
        }
        Ok(result.with_path_aliases())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub(crate) async fn material_favorites_refresh(
    app: AppHandle,
    team_id: Option<String>,
    member_id: Option<String>,
) -> Result<MaterialFavorites, String> {
    let desktop = app.state::<Desktop>();
    let connection = {
        let data = desktop.data.lock().map_err(|_| "无法读取团队连接设置")?;
        FavoriteConnection {
            config: data.prefs.connection.clone().ok_or("请先连接团队")?,
            identity: data.prefs.connection_identity.clone(),
            generation: data.connection_generation,
        }
    };
    let identity = match &connection.identity {
        Some(identity) => identity.clone(),
        None => {
            desktop
                .request(&connection.config, Method::GET, "/v1/info", None)
                .await?
        }
    };
    if team_id.as_ref().is_some_and(|id| id != &identity.team_id)
        || member_id
            .as_ref()
            .is_some_and(|id| id != &identity.member_id)
    {
        return Err(CONTEXT_CHANGED.into());
    }
    let organization = organization::read_organization(&desktop, &connection.config).await?;
    let worker_app = app.clone();
    let (connection, identity, organization, result, missing, revision) =
        tauri::async_runtime::spawn_blocking(move || {
            let desktop = worker_app.state::<Desktop>();
            let mut data = desktop.data.lock().map_err(|_| "无法读取团队目录")?;
            connection.check(&data, &identity)?;
            let (result, missing) =
                team_favorites(&desktop, &mut data, &identity, Some(&organization));
            let revision = data.cache.as_ref().map(|cache| cache.revision);
            Ok::<_, String>((
                connection,
                identity,
                organization,
                result,
                missing,
                revision,
            ))
        })
        .await
        .map_err(|error| error.to_string())??;
    let result = if missing {
        desktop
            .synchronize_catalog_with(
                revision,
                &connection.config,
                connection.generation,
                |data, _| connection.check(data, &identity),
            )
            .await?;
        tauri::async_runtime::spawn_blocking(move || {
            let desktop = app.state::<Desktop>();
            let mut data = desktop.data.lock().map_err(|_| "无法读取团队目录")?;
            connection.check(&data, &identity)?;
            Ok::<_, String>(team_favorites(&desktop, &mut data, &identity, Some(&organization)).0)
        })
        .await
        .map_err(|error| error.to_string())??
    } else {
        result
    };
    tauri::async_runtime::spawn_blocking(move || result.with_path_aliases())
        .await
        .map_err(|error| error.to_string())
}

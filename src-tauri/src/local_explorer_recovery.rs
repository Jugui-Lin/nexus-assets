use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RecycledFile {
    id: String,
    name: String,
    original_path: String,
    deleted_at: Option<u64>,
    directory: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RecycleListing {
    entries: Vec<RecycledFile>,
    truncated: bool,
}

#[tauri::command]
pub(crate) async fn local_explorer_recycle_bin() -> Result<RecycleListing, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(windows::list)
            .await
            .map_err(|error| error.to_string())?
    }
    #[cfg(not(windows))]
    Err("当前平台不支持 Windows 回收站".into())
}

#[tauri::command]
pub(crate) async fn local_explorer_restore_recycled_file(id: String) -> Result<String, String> {
    #[cfg(windows)]
    {
        let _permit = crate::local_explorer_drop::FILE_OPERATION
            .try_acquire()
            .map_err(|_| "请等当前文件操作完成")?;
        let path = tauri::async_runtime::spawn_blocking(move || {
            let path = windows::restore(&id)?;
            crate::local_explorer_drop::forget_file_undo_recycle(&id);
            Ok::<_, String>(path)
        })
        .await
        .map_err(|error| error.to_string())??;
        crate::local_explorer::invalidate_local_file_parent(&path);
        Ok(nexus_core::clean_path(&path))
    }
    #[cfg(not(windows))]
    {
        let _ = id;
        Err("当前平台不支持 Windows 回收站".into())
    }
}

#[cfg(windows)]
pub(super) mod windows;

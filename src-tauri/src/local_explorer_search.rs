use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    path::{Component, Path},
    ptr,
};
use windows::{
    core::{w, BSTR, GUID, HSTRING, PCWSTR},
    Win32::{
        Storage::FileSystem::GetDriveTypeW,
        System::{
            Com::{
                CLSIDFromProgID, CoCreateInstance, CoInitializeEx, CoUninitialize, IDispatch,
                CLSCTX_INPROC_SERVER, CLSCTX_LOCAL_SERVER, COINIT_MULTITHREADED, DISPATCH_FLAGS,
                DISPATCH_METHOD, DISPATCH_PROPERTYGET, DISPATCH_PROPERTYPUT, DISPPARAMS,
            },
            Ole::DISPID_PROPERTYPUT,
            Search::{CSearchManager, ISearchManager},
            Variant::{VARIANT, VT_NULL},
        },
    },
};

const MAX_RESULTS: usize = 200;
const DRIVE_REMOTE: u32 = 4;
const FORMATS: [&str; 3] = ["doc", "docx", "pdf"];
const SOURCE: &str = "Provider=Search.CollatorDSO;Extended Properties='Application=Windows';";
const UNAVAILABLE: &str = "Windows 搜索索引暂时无法查询，请确认 Windows Search 服务正在运行。";
static ACTIVE_SEARCHES: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum DocumentField {
    All,
    Contents,
    Title,
    Author,
}

impl DocumentField {
    fn properties(self) -> &'static [&'static str] {
        match self {
            Self::All => &["System.Search.Contents", "System.Title", "System.Author"],
            Self::Contents => &["System.Search.Contents"],
            Self::Title => &["System.Title"],
            Self::Author => &["System.Author"],
        }
    }
}

#[derive(Serialize)]
struct DocumentMatch {
    path: String,
    title: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct DocumentSearch {
    matches: Vec<DocumentMatch>,
    indexed: Option<bool>,
    truncated: bool,
}

#[tauri::command]
pub(crate) async fn local_explorer_search_documents(
    directory: String,
    query: String,
    field: DocumentField,
    recursive: bool,
) -> Result<DocumentSearch, String> {
    let _permit = ACTIVE_SEARCHES
        .try_acquire()
        .map_err(|_| "文档搜索正在进行，请稍后重试。")?;
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = _permit;
        search(&directory, &query, field, recursive)
    })
    .await
    .map_err(|_| "无法完成文档搜索。")?
}

fn local_directory(address: &str) -> Option<String> {
    let address = address.replace('/', "\\");
    let bytes = address.as_bytes();
    if !matches!(bytes, [letter, b':', b'\\', ..] if letter.is_ascii_alphabetic())
        || bytes.len() > 32768
        || address.chars().any(char::is_control)
        || address[3..].contains([':', '?', '*', '"', '<', '>', '|'])
        || Path::new(&address)
            .components()
            .any(|part| matches!(part, Component::ParentDir))
    {
        return None;
    }
    Some(if address.len() == 3 {
        address
    } else {
        address.trim_end_matches('\\').to_owned()
    })
}

fn literal(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

fn document_sql(directory: &str, query: &str, field: DocumentField, recursive: bool) -> String {
    let depth = if recursive { "SCOPE" } else { "DIRECTORY" };
    let location = literal(&format!("file:{}", directory.replace('\\', "/")));
    let format_filter = FORMATS
        .iter()
        .map(|extension| format!("System.FileExtension = '.{extension}'"))
        .collect::<Vec<_>>()
        .join(" OR ");
    let terms = literal(query);
    let search = field
        .properties()
        .iter()
        .map(|property| format!("FREETEXT({property}, {terms})"))
        .collect::<Vec<_>>()
        .join(" OR ");
    format!(
        "SELECT TOP {} System.ItemUrl, System.Title, System.Search.Rank FROM SystemIndex \
         WHERE {depth}={location} AND ({format_filter}) AND ({search}) \
         ORDER BY System.Search.Rank DESC, System.ItemUrl ASC",
        MAX_RESULTS + 1
    )
}

fn eligible_path(directory: &str, item_url: &str, recursive: bool) -> Option<String> {
    let (protocol, value) = item_url.split_once(':')?;
    if !protocol.eq_ignore_ascii_case("file") {
        return None;
    }
    // ItemPathDisplay localizes folder names. ItemUrl contains the actual Windows path.
    let path = local_directory(value.strip_prefix("///").unwrap_or(value))?;
    let prefix = format!("{}\\", directory.trim_end_matches('\\').to_lowercase());
    let key = path.to_lowercase();
    let relative = key.strip_prefix(&prefix)?;
    let format = Path::new(&path).extension()?.to_str()?;
    if relative.is_empty()
        || (!recursive && relative.contains('\\'))
        || !FORMATS.iter().any(|item| format.eq_ignore_ascii_case(item))
    {
        return None;
    }
    Some(path)
}

fn search(
    directory: &str,
    query: &str,
    field: DocumentField,
    recursive: bool,
) -> Result<DocumentSearch, String> {
    let directory = local_directory(directory)
        .ok_or("请选择本机磁盘上的文件夹。文档搜索使用本机 Windows 搜索索引。")?;
    let root = HSTRING::from(&directory[..3]);
    if unsafe { GetDriveTypeW(&root) } == DRIVE_REMOTE {
        return Err("此位置是网络驱动器。文档搜索使用本机 Windows 搜索索引。".into());
    }
    let query = query.trim();
    if query.is_empty() || query.chars().count() > 256 || query.chars().any(char::is_control) {
        return Err("请输入最多 256 个字符的搜索词。".into());
    }

    let _com = ComApartment::initialize().map_err(|_| UNAVAILABLE)?;
    let sql = document_sql(&directory, query, field, recursive);
    let records = indexed_documents(&sql).map_err(|_| UNAVAILABLE)?;
    let truncated = records.len() > MAX_RESULTS;
    let mut seen = HashSet::new();
    let matches: Vec<_> = records
        .into_iter()
        .filter_map(|record| {
            let path = eligible_path(&directory, &record.path, recursive)?;
            seen.insert(path.to_lowercase())
                .then_some(DocumentMatch { path, ..record })
        })
        .take(MAX_RESULTS)
        .collect();
    let indexed = if matches.is_empty() {
        indexing_scope(&directory, recursive).ok()
    } else {
        Some(true)
    };
    Ok(DocumentSearch {
        matches,
        indexed,
        truncated,
    })
}

struct ComApartment;

impl ComApartment {
    fn initialize() -> windows::core::Result<Self> {
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).ok()? };
        Ok(Self)
    }
}

impl Drop for ComApartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

fn indexing_scope(directory: &str, recursive: bool) -> windows::core::Result<bool> {
    let folder = HSTRING::from(format!("{}\\", directory.trim_end_matches('\\')));
    unsafe {
        let manager: ISearchManager = CoCreateInstance(
            &CSearchManager,
            None,
            CLSCTX_LOCAL_SERVER | CLSCTX_INPROC_SERVER,
        )?;
        let scope = manager
            .GetCatalog(w!("SystemIndex"))?
            .GetCrawlScopeManager()?;
        if scope.IncludedInCrawlScope(&folder)?.as_bool() {
            Ok(true)
        } else {
            Ok(recursive && scope.HasChildScopeRule(&folder)?.as_bool())
        }
    }
}

fn call<const N: usize>(
    object: &IDispatch,
    name: PCWSTR,
    flags: DISPATCH_FLAGS,
    mut args: [VARIANT; N],
) -> windows::core::Result<VARIANT> {
    let null_iid = GUID::zeroed();
    let mut method = 0;
    let mut named = DISPID_PROPERTYPUT;
    let property_put = flags == DISPATCH_PROPERTYPUT;
    args.reverse();
    let params = DISPPARAMS {
        rgvarg: args.as_mut_ptr(),
        cArgs: N as u32,
        rgdispidNamedArgs: if property_put {
            &mut named
        } else {
            ptr::null_mut()
        },
        cNamedArgs: u32::from(property_put),
    };
    let mut answer = VARIANT::default();
    unsafe {
        object.GetIDsOfNames(&null_iid, &name, 1, 0, &mut method)?;
        object.Invoke(
            method,
            &null_iid,
            0,
            flags,
            &params,
            Some(&mut answer),
            None,
            None,
        )?;
    }
    Ok(answer)
}

fn property(object: &IDispatch, name: PCWSTR) -> windows::core::Result<VARIANT> {
    call(object, name, DISPATCH_PROPERTYGET, [])
}

fn field(fields: &IDispatch, name: &str) -> windows::core::Result<Option<String>> {
    let entry = IDispatch::try_from(&call(
        fields,
        w!("Item"),
        DISPATCH_PROPERTYGET,
        [name.into()],
    )?)?;
    let value = property(&entry, w!("Value"))?;
    if value.is_empty() || value.vt() == VT_NULL {
        return Ok(None);
    }
    let text = BSTR::try_from(&value)?.to_string();
    Ok((!text.is_empty()).then_some(text))
}

fn indexed_documents(sql: &str) -> windows::core::Result<Vec<DocumentMatch>> {
    let connection: IDispatch = unsafe {
        let provider = CLSIDFromProgID(w!("ADODB.Connection"))?;
        CoCreateInstance(&provider, None, CLSCTX_INPROC_SERVER)?
    };
    call(
        &connection,
        w!("ConnectionTimeout"),
        DISPATCH_PROPERTYPUT,
        [8_i32.into()],
    )?;
    call(
        &connection,
        w!("CommandTimeout"),
        DISPATCH_PROPERTYPUT,
        [12_i32.into()],
    )?;
    call(
        &connection,
        w!("Open"),
        DISPATCH_METHOD,
        [SOURCE.into(), "".into(), "".into(), (-1_i32).into()],
    )?;
    let records = IDispatch::try_from(&call(
        &connection,
        w!("Execute"),
        DISPATCH_METHOD,
        [sql.into()],
    )?)?;
    let fields = IDispatch::try_from(&property(&records, w!("Fields"))?)?;
    let mut matches = Vec::new();
    while matches.len() <= MAX_RESULTS && !bool::try_from(&property(&records, w!("EOF"))?)? {
        if let Some(path) = field(&fields, "System.ItemUrl")? {
            let title = field(&fields, "System.Title").ok().flatten();
            matches.push(DocumentMatch { path, title });
        }
        call(&records, w!("MoveNext"), DISPATCH_METHOD, [])?;
    }
    call(&records, w!("Close"), DISPATCH_METHOD, [])?;
    call(&connection, w!("Close"), DISPATCH_METHOD, [])?;
    Ok(matches)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn document_query_escapes_scope_and_terms_and_restricts_fields() {
        let sql = document_sql(r"C:\A's Work", "crew's notes", DocumentField::All, true);
        assert!(sql.contains("TOP 201"));
        assert!(sql.contains("SCOPE='file:C:/A''s Work'"));
        assert!(sql.contains("FREETEXT(System.Search.Contents, 'crew''s notes')"));
        assert!(sql.contains("FREETEXT(System.Title, 'crew''s notes')"));
        assert!(sql.contains("FREETEXT(System.Author, 'crew''s notes')"));
        for extension in FORMATS {
            assert!(sql.contains(&format!("System.FileExtension = '.{extension}'")));
        }
        let author = document_sql(r"D:\Docs", "Client", DocumentField::Author, false);
        assert!(author.contains("DIRECTORY='file:D:/Docs'"));
        assert!(author.contains("FREETEXT(System.Author, 'Client')"));
        assert!(!author.contains("FREETEXT(System.Search.Contents"));
    }

    #[test]
    fn result_paths_respect_directory_depth_and_valid_document_formats() {
        let folder = r"C:\Team\Docs";
        assert!(eligible_path(folder, "file:c:/team/docs/proposal.DOCX", false).is_some());
        assert!(eligible_path(folder, "file:///C:/Team/Docs/old/proposal.pdf", true).is_some());
        assert!(eligible_path(folder, "file:C:/Team/Docs/old/proposal.pdf", false).is_none());
        assert!(eligible_path(folder, "file:C:/Team/Docs2/proposal.doc", true).is_none());
        assert!(eligible_path(folder, "file:C:/Team/Docs/proposal.pdf.exe", true).is_none());
        assert!(eligible_path(folder, "file:C:/Team/Docs/../outside.pdf", true).is_none());
        assert!(eligible_path(folder, "file://nas/team/docs/proposal.pdf", true).is_none());
        assert!(local_directory(r"\\nas\project\Docs").is_none());
        assert!(local_directory(r"\\?\C:\Docs").is_none());
        assert_eq!(local_directory("C:/"), Some("C:\\".to_string()));
    }
}

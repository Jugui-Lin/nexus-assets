use super::{Connection, ConnectionIdentity};
use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct RememberedTeam {
    pub(super) connection: Connection,
    pub(super) identity: ConnectionIdentity,
    #[serde(default)]
    pub(super) reconnect_on_start: bool,
}

#[cfg(any(windows, test))]
impl RememberedTeam {
    fn validate(&self) -> Result<(), String> {
        let connection = &self.connection;
        if !super::valid_access_token(&connection.token)
            || super::endpoint(&connection.url, connection.allow_lan_http).as_deref()
                != Ok(connection.url.as_str())
            || uuid::Uuid::parse_str(&self.identity.team_id).is_err()
            || uuid::Uuid::parse_str(&self.identity.member_id).is_err()
        {
            return Err("保存的团队凭据无效".into());
        }
        Ok(())
    }

    fn decode(bytes: &[u8]) -> Result<Self, String> {
        let record: Self = serde_json::from_slice(bytes).map_err(|_| "保存的团队凭据无法读取")?;
        record.validate()?;
        Ok(record)
    }
}

#[cfg(all(windows, not(test)))]
mod windows_store {
    use super::RememberedTeam;
    use std::{ptr, ptr::NonNull, slice};
    use windows::{
        core::{w, HRESULT, PCWSTR, PWSTR},
        Win32::{
            Foundation::ERROR_NOT_FOUND,
            Security::Credentials::{
                CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW,
                CRED_MAX_CREDENTIAL_BLOB_SIZE, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC,
            },
        },
    };

    const TARGET: PCWSTR = w!("studio.nexus.assets/team-identity/v1");

    struct CredentialBuffer(NonNull<CREDENTIALW>);

    impl Drop for CredentialBuffer {
        fn drop(&mut self) {
            // CredReadW allocates a single buffer that also owns CredentialBlob.
            unsafe { CredFree(self.0.as_ptr().cast()) };
        }
    }

    pub(super) fn load() -> Result<Option<RememberedTeam>, String> {
        let mut raw = ptr::null_mut();
        // TARGET is NUL-terminated and raw receives the owned system allocation.
        match unsafe { CredReadW(TARGET, CRED_TYPE_GENERIC, None, &mut raw) } {
            Ok(()) => (),
            Err(error) if error.code() == HRESULT::from_win32(ERROR_NOT_FOUND.0) => {
                return Ok(None)
            }
            Err(_) => return Err("无法读取 Windows 中保存的团队身份".into()),
        }
        let buffer = CredentialBuffer(NonNull::new(raw).ok_or("保存的团队凭据无法读取")?);
        let credential = unsafe { buffer.0.as_ref() };
        let size = credential.CredentialBlobSize;
        if size == 0 || size > CRED_MAX_CREDENTIAL_BLOB_SIZE || credential.CredentialBlob.is_null()
        {
            return Err("保存的团队凭据无法读取".into());
        }
        // CredReadW owns the blob for the duration of this borrow.
        let bytes = unsafe { slice::from_raw_parts(credential.CredentialBlob, size as usize) };
        RememberedTeam::decode(bytes).map(Some)
    }

    pub(super) fn save(record: &RememberedTeam) -> Result<(), String> {
        record.validate()?;
        let mut bytes = serde_json::to_vec(record).map_err(|_| "无法保存团队凭据")?;
        if bytes.len() > CRED_MAX_CREDENTIAL_BLOB_SIZE as usize {
            return Err("团队凭据超出 Windows 可保存的长度".into());
        }
        let credential = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: PWSTR(TARGET.0.cast_mut()),
            CredentialBlobSize: bytes.len() as u32,
            CredentialBlob: bytes.as_mut_ptr(),
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            ..Default::default()
        };
        // CredWriteW copies the input synchronously. Drop the staging bytes afterward.
        let saved = unsafe { CredWriteW(&credential, 0) };
        bytes.fill(0);
        saved.map_err(|_| "无法将团队身份保存到 Windows 凭据管理器".into())
    }

    pub(super) fn forget() -> Result<(), String> {
        // TARGET is the same dedicated generic credential used for read and write.
        match unsafe { CredDeleteW(TARGET, CRED_TYPE_GENERIC, None) } {
            Ok(()) => Ok(()),
            Err(error) if error.code() == HRESULT::from_win32(ERROR_NOT_FOUND.0) => Ok(()),
            Err(_) => Err("无法清除 Windows 中保存的团队身份".into()),
        }
    }
}

#[cfg(all(windows, not(test)))]
pub(super) fn load() -> Result<Option<RememberedTeam>, String> {
    windows_store::load()
}

#[cfg(all(windows, not(test)))]
pub(super) fn save(record: &RememberedTeam) -> Result<(), String> {
    windows_store::save(record)
}

#[cfg(all(windows, not(test)))]
pub(super) fn forget() -> Result<(), String> {
    windows_store::forget()
}

#[cfg(any(not(windows), test))]
pub(super) fn load() -> Result<Option<RememberedTeam>, String> {
    Ok(None)
}

#[cfg(all(not(windows), not(test)))]
pub(super) fn save(_: &RememberedTeam) -> Result<(), String> {
    Err("当前平台不支持在应用数据之外保存团队身份".into())
}

#[cfg(test)]
pub(super) fn save(record: &RememberedTeam) -> Result<(), String> {
    record.validate()
}

#[cfg(any(not(windows), test))]
pub(super) fn forget() -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> RememberedTeam {
        RememberedTeam {
            connection: Connection {
                url: "http://192.168.0.106:47822".into(),
                token: "ab".repeat(32),
                allow_lan_http: true,
            },
            identity: ConnectionIdentity {
                team_id: "2b88936c-5fcd-49bc-8f79-cbec1270a972".into(),
                member_id: "db5d1d07-fe3e-4694-bc1d-2fd59ba92b62".into(),
            },
            reconnect_on_start: true,
        }
    }

    #[test]
    fn remembers_the_same_team_address_and_member() {
        let original = fixture();
        let record = RememberedTeam::decode(&serde_json::to_vec(&original).unwrap()).unwrap();
        assert!(record.connection == original.connection);
        assert!(record.identity == original.identity);
        assert!(record.reconnect_on_start);
    }

    #[test]
    fn refuses_corrupt_or_untrusted_saved_credentials() {
        let mut record = fixture();
        record.connection.allow_lan_http = false;
        assert!(RememberedTeam::decode(&serde_json::to_vec(&record).unwrap()).is_err());
        assert!(RememberedTeam::decode(b"not a saved team credential").is_err());

        let mut record = fixture();
        record.connection.token = "invalid".into();
        assert!(RememberedTeam::decode(&serde_json::to_vec(&record).unwrap()).is_err());

        let mut record = fixture();
        record.identity.member_id = "invalid".into();
        assert!(RememberedTeam::decode(&serde_json::to_vec(&record).unwrap()).is_err());
    }
}

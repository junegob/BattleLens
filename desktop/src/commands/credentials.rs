// Windows Credential Manager credential commands (FR-003, FR-044, contracts/desktop-ipc.md).
//
// Service key format: ShowdownEnhanced:<server>:<username>. Secrets are never returned in errors
// or logged; errors are plain-language codes only.

const CREDENTIAL_PREFIX: &str = "ShowdownEnhanced";

fn validate_identifier(label: &str, value: &str) -> Result<(), String> {
    if value.is_empty()
        || value.len() > 256
        || value.contains('\0')
        || value.contains('\r')
        || value.contains('\n')
    {
        return Err(format!("credential_invalid_{label}"));
    }
    Ok(())
}

pub(crate) fn credential_service_key(server: &str, username: &str) -> Result<String, String> {
    validate_identifier("server", server)?;
    validate_identifier("username", username)?;
    Ok(format!("{CREDENTIAL_PREFIX}:{server}:{username}"))
}

fn entry_for(server: &str, username: &str) -> Result<keyring::Entry, String> {
    let key = credential_service_key(server, username)?;
    // Use the service key directly as the Windows Credential Manager target name so the stored
    // entry is exactly `ShowdownEnhanced:<server>:<username>` (no extra username prefix).
    keyring::Entry::new_with_target(&key, &key, username)
        .map_err(|_| "credential_unavailable".to_string())
}

fn map_keyring_error(err: keyring::Error) -> String {
    match err {
        keyring::Error::NoEntry => "credential_not_found".to_string(),
        keyring::Error::NoStorageAccess(_) => "credential_access_denied".to_string(),
        keyring::Error::PlatformFailure(_) => "credential_store_failed".to_string(),
        keyring::Error::BadEncoding(_) => "credential_decode_failed".to_string(),
        keyring::Error::TooLong(_, _) => "credential_invalid_key".to_string(),
        keyring::Error::Invalid(_, _) => "credential_invalid_key".to_string(),
        keyring::Error::Ambiguous(_) => "credential_ambiguous".to_string(),
        _ => "credential_store_failed".to_string(),
    }
}

/// Store a password in Windows Credential Manager. The password is not returned or echoed.
#[tauri::command]
pub fn credentials_store(server: String, username: String, password: String) -> Result<(), String> {
    if password.is_empty() {
        return Err("credential_empty_password".to_string());
    }
    let entry = entry_for(&server, &username)?;
    entry.set_password(&password).map_err(map_keyring_error)
}

/// Load a stored password for the single launch-restore attempt or an explicit user reconnect.
#[tauri::command]
pub fn credentials_load(server: String, username: String) -> Result<Option<String>, String> {
    let entry = entry_for(&server, &username)?;
    match entry.get_password() {
        Ok(password) => Ok(Some(password)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(err) => Err(map_keyring_error(err)),
    }
}

/// Delete the stored password (called on sign-out and account switch).
#[tauri::command]
pub fn credentials_delete(server: String, username: String) -> Result<(), String> {
    let entry = entry_for(&server, &username)?;
    match entry.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(err) => Err(map_keyring_error(err)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_exact_service_key_format() {
        assert_eq!(
            credential_service_key("sim3.psim.us", "Alice").unwrap(),
            "ShowdownEnhanced:sim3.psim.us:Alice"
        );
        assert_eq!(
            credential_service_key("localhost:8000", "TestUser").unwrap(),
            "ShowdownEnhanced:localhost:8000:TestUser"
        );
    }

    #[test]
    fn rejects_invalid_identifiers_without_echoing_secrets() {
        assert!(credential_service_key("", "Alice").is_err());
        assert!(credential_service_key("sim3.psim.us", "").is_err());
        assert!(credential_service_key("bad\nserver", "Alice").is_err());
        assert!(credential_service_key("sim3.psim.us", "bad\0user").is_err());
    }

    #[test]
    fn maps_keyring_errors_to_plain_language_codes() {
        assert_eq!(
            map_keyring_error(keyring::Error::NoEntry),
            "credential_not_found"
        );
        assert_eq!(
            map_keyring_error(keyring::Error::Invalid("service".into(), "bad".into())),
            "credential_invalid_key"
        );
        assert!(map_keyring_error(keyring::Error::NoEntry).contains("credential"));
    }
}

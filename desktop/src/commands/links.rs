// External Showdown link command (rules/account pages only).

use url::Url;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

fn is_allowed_external(url: &Url) -> bool {
    if url.scheme() != "https" {
        return false;
    }
    if url.host_str() != Some("pokemonshowdown.com") {
        return false;
    }
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    let path = url.path();
    path == "/rules"
        || path.starts_with("/rules/")
        || path == "/account"
        || path.starts_with("/account/")
}

#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|_| "external_url_rejected".to_string())?;
    if !is_allowed_external(&parsed) {
        return Err("external_url_rejected".to_string());
    }

    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", parsed.as_str()])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|_| "external_open_failed".to_string())?;
        Ok(())
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(parsed.as_str())
            .spawn()
            .map_err(|_| "external_open_failed".to_string())?;
        Ok(())
    }

    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = parsed;
        Err("unsupported_platform".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allowlists_only_rules_and_account_pages() {
        assert!(is_allowed_external(
            &Url::parse("https://pokemonshowdown.com/rules").unwrap()
        ));
        assert!(is_allowed_external(
            &Url::parse("https://pokemonshowdown.com/account").unwrap()
        ));
        assert!(!is_allowed_external(
            &Url::parse("http://pokemonshowdown.com/rules").unwrap()
        ));
        assert!(!is_allowed_external(
            &Url::parse("https://evil.example/rules").unwrap()
        ));
        assert!(!is_allowed_external(
            &Url::parse("https://pokemonshowdown.com/other").unwrap()
        ));
        assert!(!is_allowed_external(
            &Url::parse("https://user@pokemonshowdown.com/rules").unwrap()
        ));
    }
}

// Showdown login HTTP request command (FR-001, FR-002, FR-044, contracts/desktop-ipc.md).
//
// POSTs the documented form fields `name`, `pass`, `challstr` with an honest User-Agent and maps
// failures to plain-language reason codes. The password is held only for this request and is
// never logged, stored, or echoed in results/errors.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use url::Url;

const OFFICIAL_LOGIN_URL: &str = "https://play.pokemonshowdown.com/api/login";
const MAX_SERVER_MESSAGE_LEN: usize = 240;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginInput {
    pub server_mode: String,
    #[serde(default)]
    pub local_login_url: Option<String>,
    pub username: String,
    pub password: String,
    pub challstr: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct LoginSuccess {
    pub ok: bool,
    pub assertion: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LoginFailure {
    pub ok: bool,
    pub reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub server_message: Option<String>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(untagged)]
pub enum LoginResult {
    Success(LoginSuccess),
    Failure(LoginFailure),
}

fn success(assertion: String) -> LoginResult {
    LoginResult::Success(LoginSuccess {
        ok: true,
        assertion,
    })
}

fn failure(reason: &str, server_message: Option<String>) -> LoginResult {
    LoginResult::Failure(LoginFailure {
        ok: false,
        reason: reason.to_string(),
        server_message,
    })
}

fn replace_case_insensitive(haystack: &str, needle: &str, replacement: &str) -> String {
    if needle.is_empty() {
        return haystack.to_string();
    }
    // Redact exact occurrences first (covers non-ASCII secrets), then ASCII case-insensitive
    // occurrences. `to_ascii_lowercase` preserves byte offsets, so slicing is always char-safe.
    let exact = haystack.replace(needle, replacement);
    let haystack_lower = exact.to_ascii_lowercase();
    let needle_lower = needle.to_ascii_lowercase();
    let mut result = String::with_capacity(exact.len());
    let mut cursor = 0usize;
    while let Some(found) = haystack_lower[cursor..].find(&needle_lower) {
        let start = cursor + found;
        result.push_str(&exact[cursor..start]);
        result.push_str(replacement);
        cursor = start + needle_lower.len();
    }
    result.push_str(&exact[cursor..]);
    result
}

/// Sanitize any server-provided login text: remove line breaks and any password echo, cap length.
fn sanitize_server_message(raw: &str, password: &str) -> Option<String> {
    let mut text = raw.replace(['\r', '\n'], " ").trim().to_string();
    if !password.is_empty() {
        text = replace_case_insensitive(&text, password, "[redacted]");
    }
    if text.chars().count() > MAX_SERVER_MESSAGE_LEN {
        text = text.chars().take(MAX_SERVER_MESSAGE_LEN).collect();
    }
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

fn classify_action_error(message: &str) -> &'static str {
    let lower = message.to_lowercase();
    if lower.contains("too many")
        || lower.contains("rate limit")
        || lower.contains("rate-limit")
        || lower.contains("ratelimit")
        || lower.contains("try again later")
        || lower.contains("flood")
    {
        return "rate_limited";
    }
    if lower.contains("banned")
        || lower.contains("ban ")
        || lower.contains("locked")
        || lower.contains("lock ")
        || lower.contains("muted")
        || lower.contains("mute ")
        || lower.contains("moderat")
        || lower.contains("restricted")
        || lower.contains("suspended")
        || lower.contains("disabled")
    {
        return "moderated";
    }
    if lower.contains("not registered")
        || lower.contains("unregistered")
        || lower.contains("no account")
        || lower.contains("doesn't exist")
        || lower.contains("does not exist")
        || lower.contains("invalid username")
        || lower.contains("username is not")
        || lower.contains("name is not")
    {
        return "unregistered";
    }
    if lower.contains("password")
        || lower.contains("incorrect")
        || lower.contains("wrong")
        || lower.contains("invalid")
        || lower.contains("authentication")
        || lower.contains("login")
    {
        return "invalid_credentials";
    }
    "server_error"
}

/// Map a login endpoint HTTP response body (and status) to the contract result.
fn parse_login_response(status_code: u16, body: &str, password: &str) -> LoginResult {
    if status_code == 429 {
        return failure("rate_limited", sanitize_server_message(body, password));
    }
    let trimmed = body.trim();
    let json_text = if let Some(stripped) = trimmed.strip_prefix(']') {
        stripped.trim()
    } else {
        trimmed
    };
    let parsed: serde_json::Value = match serde_json::from_str(json_text) {
        Ok(value) => value,
        Err(_) => {
            if status_code >= 500 {
                return failure("server_error", None);
            }
            return failure("server_error", sanitize_server_message(trimmed, password));
        }
    };

    if let Some(action_error) = parsed.get("actionerror").and_then(|v| v.as_str()) {
        if !action_error.trim().is_empty() {
            let reason = classify_action_error(action_error);
            return failure(reason, sanitize_server_message(action_error, password));
        }
    }

    let assertion = parsed
        .get("assertion")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let login_status = parsed
        .get("status")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_lowercase();
    let curuser_logged_in = parsed
        .get("curuser")
        .and_then(|v| v.get("loggedin"))
        .and_then(|v| v.as_bool());

    // Login assertions must not break the /trn protocol line.
    if assertion.contains('<') || assertion.contains('\r') || assertion.contains('\n') {
        return failure("server_error", None);
    }
    if let Some(rest) = assertion.strip_prefix(";;") {
        let reason = classify_action_error(rest);
        return failure(reason, sanitize_server_message(rest, password));
    }
    if assertion.starts_with(';') {
        return failure("invalid_credentials", None);
    }

    if login_status == "signed-in" && !assertion.is_empty() && curuser_logged_in != Some(false) {
        return success(assertion);
    }
    if login_status == "guest" {
        return failure("unregistered", None);
    }
    if login_status == "password-required" || login_status == "google-required" {
        return failure("invalid_credentials", None);
    }

    if status_code == 403 && !assertion.is_empty() {
        return failure("moderated", None);
    }
    if status_code >= 500 {
        return failure("server_error", None);
    }
    if !assertion.is_empty() && curuser_logged_in == Some(true) {
        return success(assertion);
    }
    failure(
        "server_error",
        sanitize_server_message(
            parsed.get("message").and_then(|v| v.as_str()).unwrap_or(""),
            password,
        ),
    )
}

fn is_loopback_host(host: &str) -> bool {
    let host = host.to_ascii_lowercase();
    host == "localhost" || host == "127.0.0.1" || host == "::1" || host == "[::1]"
}

fn resolve_login_url(input: &LoginInput) -> Result<Url, String> {
    let raw = match input.server_mode.as_str() {
        "official" => OFFICIAL_LOGIN_URL.to_string(),
        "local" => input
            .local_login_url
            .clone()
            .ok_or_else(|| "local_login_url_missing".to_string())?,
        _ => return Err("server_mode_invalid".to_string()),
    };
    let parsed = Url::parse(&raw).map_err(|_| "login_url_invalid".to_string())?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("login_url_invalid".to_string());
    }
    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    match parsed.scheme() {
        "https" if host == "play.pokemonshowdown.com" || is_loopback_host(&host) => Ok(parsed),
        "http" if is_loopback_host(&host) => Ok(parsed),
        _ => Err("host_not_allowed".to_string()),
    }
}

/// Perform the documented Showdown login POST. Never logs, stores, or returns the password.
#[tauri::command]
pub async fn login(input: LoginInput) -> LoginResult {
    if input.username.trim().is_empty()
        || input.password.is_empty()
        || input.challstr.trim().is_empty()
    {
        return failure("invalid_credentials", None);
    }
    let url = match resolve_login_url(&input) {
        Ok(url) => url,
        Err(_) => return failure("server_error", None),
    };

    let user_agent = format!("ShowdownEnhanced/{}", env!("CARGO_PKG_VERSION"));
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(user_agent)
        .build()
    {
        Ok(client) => client,
        Err(_) => return failure("network_unreachable", None),
    };

    let response = match client
        .post(url)
        .form(&[
            ("name", input.username.as_str()),
            ("pass", input.password.as_str()),
            ("challstr", input.challstr.as_str()),
        ])
        .send()
        .await
    {
        Ok(response) => response,
        Err(_) => return failure("network_unreachable", None),
    };

    let status = response.status().as_u16();
    let body = match response.text().await {
        Ok(text) => text,
        Err(_) => return failure("network_unreachable", None),
    };
    parse_login_response(status, &body, &input.password)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_success_and_failure_contract_shapes() {
        let ok = success("assert-1".to_string());
        assert_eq!(
            serde_json::to_value(&ok).unwrap(),
            serde_json::json!({ "ok": true, "assertion": "assert-1" })
        );
        let failed = failure("invalid_credentials", Some("Wrong password".into()));
        assert_eq!(
            serde_json::to_value(&failed).unwrap(),
            serde_json::json!({
                "ok": false,
                "reason": "invalid_credentials",
                "serverMessage": "Wrong password"
            })
        );
    }

    #[test]
    fn parses_successful_signed_in_response_with_leading_bracket() {
        let body = r#"]{"status":"signed-in","assertion":"abc123","curuser":{"username":"Alice","loggedin":true}}"#;
        assert_eq!(
            parse_login_response(200, body, "secret"),
            success("abc123".into())
        );
    }

    #[test]
    fn maps_unregistered_guest_and_action_errors() {
        let guest = r#"]{"status":"guest","assertion":"","curuser":{"loggedin":false}}"#;
        assert_eq!(
            parse_login_response(200, guest, "pw"),
            failure("unregistered", None)
        );

        let wrong = r#"]{"status":"signed-in","actionerror":"Invalid password for Alice"}"#;
        match parse_login_response(200, wrong, "pw") {
            LoginResult::Failure(f) => assert_eq!(f.reason, "invalid_credentials"),
            other => panic!("unexpected {other:?}"),
        }

        let not_registered = r#"]{"actionerror":"That username is not registered."}"#;
        match parse_login_response(200, not_registered, "pw") {
            LoginResult::Failure(f) => assert_eq!(f.reason, "unregistered"),
            other => panic!("unexpected {other:?}"),
        }

        let rate = r#"]{"actionerror":"Too many login attempts. Try again later."}"#;
        match parse_login_response(200, rate, "pw") {
            LoginResult::Failure(f) => assert_eq!(f.reason, "rate_limited"),
            other => panic!("unexpected {other:?}"),
        }

        let moderated = r#"]{"actionerror":"Your account is locked by moderation."}"#;
        match parse_login_response(200, moderated, "pw") {
            LoginResult::Failure(f) => assert_eq!(f.reason, "moderated"),
            other => panic!("unexpected {other:?}"),
        }

        let status_429 = parse_login_response(429, "slow down", "pw");
        match status_429 {
            LoginResult::Failure(f) => assert_eq!(f.reason, "rate_limited"),
            other => panic!("unexpected {other:?}"),
        }

        let server_down = parse_login_response(503, "upstream error", "pw");
        match server_down {
            LoginResult::Failure(f) => assert_eq!(f.reason, "server_error"),
            other => panic!("unexpected {other:?}"),
        }
    }

    #[test]
    fn never_echoes_the_password_in_failures_or_server_messages() {
        let secret = "SuperSecret-9834";
        let body = r#"]{"actionerror":"Invalid password SuperSecret-9834 for account (SUPERSECRET-9834)"}"#;
        let result = parse_login_response(200, body, secret);
        match result {
            LoginResult::Failure(f) => {
                assert_eq!(f.reason, "invalid_credentials");
                let message = f.server_message.clone().unwrap_or_default();
                assert!(!message.contains(secret));
                assert!(!message.to_lowercase().contains(&secret.to_lowercase()));
                assert!(message.contains("[redacted]"));
                assert!(!serde_json::to_string(&f).unwrap().contains(secret));
            }
            other => panic!("unexpected {other:?}"),
        }
        assert_eq!(
            sanitize_server_message("line1\nline2", secret),
            Some("line1 line2".into())
        );
    }

    #[test]
    fn redacts_unicode_password_echoes_without_panicking() {
        let secret = "päss-İ-9834";
        let message = format!("Invalid password {secret} for this account.");
        let sanitized = sanitize_server_message(&message, secret).unwrap();
        assert!(!sanitized.contains(secret));
        assert!(sanitized.contains("[redacted]"));
    }

    #[test]
    fn rejects_protocol_breaking_assertions() {
        let body =
            r#"]{"status":"signed-in","assertion":"bad\n|/trn Evil","curuser":{"loggedin":true}}"#;
        match parse_login_response(200, body, "pw") {
            LoginResult::Failure(f) => assert_eq!(f.reason, "server_error"),
            other => panic!("unexpected {other:?}"),
        }
    }

    #[test]
    fn validates_login_urls_to_official_or_loopback_only() {
        let official = LoginInput {
            server_mode: "official".into(),
            local_login_url: None,
            username: "Alice".into(),
            password: "pw".into(),
            challstr: "c".into(),
        };
        assert!(resolve_login_url(&official).is_ok());

        let local_host = LoginInput {
            server_mode: "local".into(),
            local_login_url: Some("http://localhost:8000/api/login".into()),
            username: "Alice".into(),
            password: "pw".into(),
            challstr: "c".into(),
        };
        assert!(resolve_login_url(&local_host).is_ok());
        let local_ok = LoginInput {
            server_mode: "local".into(),
            local_login_url: Some("http://127.0.0.1:8000/api/login".into()),
            username: "Alice".into(),
            password: "pw".into(),
            challstr: "c".into(),
        };
        assert!(resolve_login_url(&local_ok).is_ok());

        let evil = LoginInput {
            server_mode: "local".into(),
            local_login_url: Some("https://evil.example/api/login".into()),
            username: "Alice".into(),
            password: "pw".into(),
            challstr: "c".into(),
        };
        assert!(resolve_login_url(&evil).is_err());

        let missing = LoginInput {
            server_mode: "local".into(),
            local_login_url: None,
            username: "Alice".into(),
            password: "pw".into(),
            challstr: "c".into(),
        };
        assert!(resolve_login_url(&missing).is_err());
    }
}

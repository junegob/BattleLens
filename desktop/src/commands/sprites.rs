// On-demand sprite cache. Sprites are not bundled with the app: when the WebView asks for a
// sprite, the Rust layer validates the URL against the allowlisted official Showdown image host,
// returns a local cached copy from app-data when present, or downloads it once and stores it under
// <app-data>/sprite-cache for subsequent launches (including offline use).

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use tauri::Manager;
use url::Url;

const SPRITE_HOST: &str = "play.pokemonshowdown.com";
const SPRITE_PATH_PREFIX: &str = "/sprites/";
const MAX_SPRITE_BYTES: usize = 5 * 1024 * 1024;

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Serialize)]
pub struct SpritePayload {
    pub mime: String,
    pub data: String,
    pub cached: bool,
}

fn fnv1a_64(input: &str) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    for byte in input.bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

fn validate_sprite_url(raw: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw).map_err(|_| "sprite_url_rejected".to_string())?;
    if parsed.scheme() != "https" {
        return Err("sprite_url_rejected".to_string());
    }
    if parsed.host_str() != Some(SPRITE_HOST)
        || parsed.port().is_some()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return Err("sprite_url_rejected".to_string());
    }
    let path = parsed.path();
    if !path.starts_with(SPRITE_PATH_PREFIX)
        || path.contains("..")
        || path.contains("//")
        || !path
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'/' | b'-' | b'_' | b'.'))
    {
        return Err("sprite_url_rejected".to_string());
    }
    let lower = path.to_ascii_lowercase();
    if !lower.ends_with(".png") && !lower.ends_with(".gif") {
        return Err("sprite_url_rejected".to_string());
    }
    Ok(parsed)
}

fn extension_for(url: &Url) -> &'static str {
    if url.path().to_ascii_lowercase().ends_with(".gif") {
        "gif"
    } else {
        "png"
    }
}

fn mime_for(ext: &str) -> &'static str {
    if ext == "gif" {
        "image/gif"
    } else {
        "image/png"
    }
}

fn cache_file_path(root: &Path, url: &Url) -> PathBuf {
    let ext = extension_for(url);
    root.join("sprite-cache")
        .join(format!("{:016x}.{}", fnv1a_64(url.as_str()), ext))
}

fn write_cache_atomic(cache_dir: &Path, path: &Path, bytes: &[u8]) -> Result<(), ()> {
    fs::create_dir_all(cache_dir).map_err(|_| ())?;
    let counter = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let temp_path = cache_dir.join(format!(".tmp-{}-{counter}", std::process::id()));
    let write_result = (|| -> Result<(), std::io::Error> {
        fs::write(&temp_path, bytes)?;
        fs::rename(&temp_path, path)
    })();
    if write_result.is_err() {
        let _ = fs::remove_file(&temp_path);
        return Err(());
    }
    Ok(())
}

#[tauri::command]
pub async fn sprite_cache_fetch(
    app: tauri::AppHandle,
    url: String,
) -> Result<SpritePayload, String> {
    let validated = validate_sprite_url(&url)?;
    let root = app
        .path()
        .app_data_dir()
        .map_err(|_| "sprite_cache_unavailable".to_string())?;
    let path = cache_file_path(&root, &validated);
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "sprite_cache_unavailable".to_string())?;
    let ext = file_name.rsplit('.').next().unwrap_or("png");
    let mime = mime_for(ext).to_string();

    if let Ok(bytes) = fs::read(&path) {
        if !bytes.is_empty() && bytes.len() <= MAX_SPRITE_BYTES {
            return Ok(SpritePayload {
                mime,
                data: STANDARD.encode(bytes),
                cached: true,
            });
        }
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!("ShowdownEnhanced/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|_| "sprite_fetch_failed".to_string())?;
    let response = client
        .get(validated.clone())
        .send()
        .await
        .map_err(|_| "sprite_fetch_failed".to_string())?;
    if !response.status().is_success() {
        return Err("sprite_fetch_failed".to_string());
    }
    if let Some(length) = response.content_length() {
        if length > MAX_SPRITE_BYTES as u64 {
            return Err("sprite_too_large".to_string());
        }
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|_| "sprite_fetch_failed".to_string())?;
    if bytes.len() > MAX_SPRITE_BYTES {
        return Err("sprite_too_large".to_string());
    }

    if let Some(cache_dir) = path.parent() {
        let _ = write_cache_atomic(cache_dir, &path, &bytes);
    }

    Ok(SpritePayload {
        mime,
        data: STANDARD.encode(&bytes),
        cached: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_allowlisted_sprite_urls() {
        assert!(
            validate_sprite_url("https://play.pokemonshowdown.com/sprites/ani/pikachu.gif").is_ok()
        );
        assert!(validate_sprite_url(
            "https://play.pokemonshowdown.com/sprites/dex/arceus-water.png"
        )
        .is_ok());
        assert!(validate_sprite_url(
            "https://play.pokemonshowdown.com/sprites/pokemonicons-sheet.png"
        )
        .is_ok());
        assert!(
            validate_sprite_url("https://play.pokemonshowdown.com/sprites/types/Water.png").is_ok()
        );
        assert!(validate_sprite_url(
            "https://play.pokemonshowdown.com/sprites/ani-shiny/pikachu.gif"
        )
        .is_ok());
        assert!(validate_sprite_url(
            "https://play.pokemonshowdown.com/sprites/ani-back-shiny/gyarados.gif"
        )
        .is_ok());
        assert!(validate_sprite_url(
            "https://play.pokemonshowdown.com/sprites/itemicons-sheet.png"
        )
        .is_ok());
        assert!(validate_sprite_url(
            "https://play.pokemonshowdown.com/sprites/categories/Physical.png"
        )
        .is_ok());
        assert!(validate_sprite_url(
            "https://play.pokemonshowdown.com/sprites/categories/Special.png"
        )
        .is_ok());
        assert!(validate_sprite_url(
            "https://play.pokemonshowdown.com/sprites/categories/Status.png"
        )
        .is_ok());

        for bad in [
            "http://play.pokemonshowdown.com/sprites/ani/pikachu.gif",
            "https://evil.example/sprites/ani/pikachu.gif",
            "https://play.pokemonshowdown.com/other/pikachu.gif",
            "https://play.pokemonshowdown.com/sprites/ani/pikachu.svg",
            "https://play.pokemonshowdown.com/sprites/ani/pikachu.gif?x=1",
            "https://play.pokemonshowdown.com/sprites/ani/pikachu.gif#x",
            "https://play.pokemonshowdown.com/sprites/../secret.png",
            "https://play.pokemonshowdown.com/sprites/ani/pika chu.gif",
            "https://user:pass@play.pokemonshowdown.com/sprites/ani/pikachu.gif",
            "https://play.pokemonshowdown.com:444/sprites/ani/pikachu.gif",
        ] {
            assert!(validate_sprite_url(bad).is_err(), "should reject {bad}");
        }
    }

    #[test]
    fn cache_paths_are_stable_and_confined_to_sprite_cache() {
        let root = Path::new("root");
        let png = validate_sprite_url("https://play.pokemonshowdown.com/sprites/dex/pikachu.png")
            .unwrap();
        let gif = validate_sprite_url("https://play.pokemonshowdown.com/sprites/ani/pikachu.gif")
            .unwrap();
        let png_path = cache_file_path(root, &png);
        assert_eq!(png_path, cache_file_path(root, &png));
        assert!(png_path.starts_with(root.join("sprite-cache")));
        assert_eq!(png_path.extension().and_then(|e| e.to_str()), Some("png"));
        assert_eq!(
            cache_file_path(root, &gif)
                .extension()
                .and_then(|e| e.to_str()),
            Some("gif")
        );
        assert_ne!(png_path, cache_file_path(root, &gif));
        assert_eq!(fnv1a_64("hello"), 0xa430_d846_80aa_bd0b);
    }
}

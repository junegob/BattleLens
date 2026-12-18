// App-data confined file storage commands with atomic writes.

use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use tauri::Manager;

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

fn reject_path() -> String {
    "storage_path_rejected".to_string()
}

fn resolve_confined(root: &Path, rel: &str) -> Result<PathBuf, String> {
    if rel.is_empty() || rel.contains('\0') {
        return Err(reject_path());
    }
    let candidate = Path::new(rel);
    if candidate.is_absolute() {
        return Err(reject_path());
    }

    let mut normalized = PathBuf::new();
    for component in candidate.components() {
        match component {
            Component::Normal(part) => normalized.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(reject_path());
            }
        }
    }
    if normalized.as_os_str().is_empty() {
        return Err(reject_path());
    }

    let resolved = root.join(&normalized);
    if !resolved.starts_with(root) {
        return Err(reject_path());
    }
    Ok(resolved)
}

fn app_data_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let root = app
        .path()
        .app_data_dir()
        .map_err(|_| "storage_root_unavailable".to_string())?;
    fs::create_dir_all(&root).map_err(|_| "storage_root_unavailable".to_string())?;
    Ok(root)
}

#[tauri::command]
pub fn storage_read(app: tauri::AppHandle, rel_path: String) -> Result<Option<String>, String> {
    let root = app_data_root(&app)?;
    let path = resolve_confined(&root, &rel_path)?;
    match fs::read_to_string(&path) {
        Ok(contents) => Ok(Some(contents)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err("storage_read_failed".to_string()),
    }
}

#[tauri::command]
pub fn storage_write(
    app: tauri::AppHandle,
    rel_path: String,
    contents: String,
) -> Result<(), String> {
    let root = app_data_root(&app)?;
    let path = resolve_confined(&root, &rel_path)?;
    let parent = path.parent().ok_or_else(reject_path)?;
    fs::create_dir_all(parent).map_err(|_| "storage_write_failed".to_string())?;

    let counter = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let temp_name = format!(".tmp-{}-{counter}", std::process::id());
    let temp_path = parent.join(temp_name);

    let write_result = (|| -> Result<(), std::io::Error> {
        let mut file = fs::File::create(&temp_path)?;
        file.write_all(contents.as_bytes())?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp_path, &path)
    })();

    match write_result {
        Ok(()) => Ok(()),
        Err(_) => {
            let _ = fs::remove_file(&temp_path);
            Err("storage_write_failed".to_string())
        }
    }
}

#[tauri::command]
pub fn storage_list(app: tauri::AppHandle, rel_dir: String) -> Result<Vec<String>, String> {
    let root = app_data_root(&app)?;
    let dir = if rel_dir.is_empty() {
        root.clone()
    } else {
        resolve_confined(&root, &rel_dir)?
    };

    match fs::read_dir(&dir) {
        Ok(entries) => {
            let mut names = Vec::new();
            for entry in entries {
                let entry = entry.map_err(|_| "storage_list_failed".to_string())?;
                if let Some(name) = entry.file_name().to_str() {
                    names.push(name.to_string());
                }
            }
            names.sort();
            Ok(names)
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(_) => Err("storage_list_failed".to_string()),
    }
}

#[tauri::command]
pub fn storage_delete(app: tauri::AppHandle, rel_path: String) -> Result<(), String> {
    let root = app_data_root(&app)?;
    let path = resolve_confined(&root, &rel_path)?;
    match fs::metadata(&path) {
        Ok(metadata) => {
            let result = if metadata.is_dir() {
                fs::remove_dir_all(&path)
            } else {
                fs::remove_file(&path)
            };
            result.map_err(|_| "storage_delete_failed".to_string())
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err("storage_delete_failed".to_string()),
    }
}

#[tauri::command]
pub fn storage_app_data_dir(app: tauri::AppHandle) -> Result<String, String> {
    let root = app_data_root(&app)?;
    Ok(root.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_traversal_and_absolute_paths() {
        let root = Path::new("root");
        assert!(resolve_confined(root, "settings.json").is_ok());
        assert!(resolve_confined(root, "teams/index.json").is_ok());
        let mut bad_paths = vec![
            "",
            "..",
            "../secret",
            "teams/../../secret",
            "/etc/passwd",
            "teams\\..\\..\\secret",
        ];
        #[cfg(windows)]
        bad_paths.push("C:\\Windows\\system.ini");
        for bad in bad_paths {
            assert!(
                resolve_confined(root, bad).is_err(),
                "accepted bad path: {bad}"
            );
        }
    }
}

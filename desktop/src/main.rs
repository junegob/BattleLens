#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;

use commands::{credentials, links, login, sprites, storage, ws};

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(ws::WsState::default())
        .invoke_handler(tauri::generate_handler![
            storage::storage_read,
            storage::storage_write,
            storage::storage_list,
            storage::storage_delete,
            storage::storage_app_data_dir,
            sprites::sprite_cache_fetch,
            ws::ws_connect,
            ws::ws_send,
            ws::ws_disconnect,
            links::open_external,
            credentials::credentials_store,
            credentials::credentials_load,
            credentials::credentials_delete,
            login::login,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Battle Lens");
}

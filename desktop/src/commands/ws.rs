// Single-connection Showdown WebSocket bridge with honest identity and no auto-retry.

use std::sync::Mutex;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::mpsc;
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;
use url::Url;

enum Outgoing {
    Text(String),
    Close,
}

#[derive(Default)]
struct WsStateInner {
    connecting: bool,
    active_id: Option<u64>,
    tx: Option<mpsc::UnboundedSender<Outgoing>>,
    next_id: u64,
}

#[derive(Default)]
pub struct WsState {
    inner: Mutex<WsStateInner>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WsConnectOptions {
    pub url: String,
    pub client_name: String,
    pub client_version: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct WsMessageEvent {
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct WsCloseEvent {
    pub code: u16,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct WsErrorEvent {
    pub message: String,
}

fn is_loopback_host(host: &str) -> bool {
    let host = host.to_ascii_lowercase();
    host == "localhost" || host == "127.0.0.1" || host == "::1" || host == "[::1]"
}

fn validate_ws_url(raw: &str) -> Result<Url, String> {
    let url = Url::parse(raw).map_err(|_| "invalid_url".to_string())?;
    if !url.username().is_empty() || url.password().is_some() {
        return Err("url_rejected".to_string());
    }
    let host = url.host_str().unwrap_or("").to_ascii_lowercase();
    let is_official = host == "sim3.psim.us" || host == "play.pokemonshowdown.com";
    let loopback = is_loopback_host(&host);

    match url.scheme() {
        "wss" if is_official || loopback => Ok(url),
        "ws" if loopback => Ok(url),
        "wss" | "ws" => Err("host_not_allowed".to_string()),
        _ => Err("scheme_not_allowed".to_string()),
    }
}

fn sanitize_error(message: &str) -> String {
    let line = message.lines().next().unwrap_or("WebSocket error");
    line.chars().take(200).collect()
}

#[tauri::command]
pub async fn ws_connect(
    app: AppHandle,
    state: State<'_, WsState>,
    opts: WsConnectOptions,
) -> Result<(), String> {
    let url = validate_ws_url(&opts.url)?;

    let connection_id = {
        let mut inner = state
            .inner
            .lock()
            .map_err(|_| "ws_state_unavailable".to_string())?;
        if inner.connecting || inner.active_id.is_some() {
            return Err("already_connected".to_string());
        }
        inner.connecting = true;
        inner.next_id += 1;
        inner.next_id
    };

    let client_name = if opts.client_name.trim().is_empty() {
        "ShowdownEnhanced".to_string()
    } else {
        opts.client_name.trim().to_string()
    };
    let client_version = if opts.client_version.trim().is_empty() {
        env!("CARGO_PKG_VERSION").to_string()
    } else {
        opts.client_version.trim().to_string()
    };
    let user_agent = format!("{}/{}", client_name, client_version);

    let mut request = match url.as_str().into_client_request() {
        Ok(request) => request,
        Err(_) => {
            reset_connecting(&state);
            return Err("invalid_request".to_string());
        }
    };
    let header_value = match HeaderValue::from_str(&user_agent) {
        Ok(value) => value,
        Err(_) => {
            reset_connecting(&state);
            return Err("invalid_client_identity".to_string());
        }
    };
    request.headers_mut().insert("User-Agent", header_value);

    let connect_result =
        tokio::time::timeout(Duration::from_secs(15), connect_async(request)).await;

    let ws_stream = match connect_result {
        Ok(Ok((stream, _response))) => stream,
        Ok(Err(_)) => {
            reset_connecting(&state);
            return Err("connection_failed".to_string());
        }
        Err(_) => {
            reset_connecting(&state);
            return Err("connection_timeout".to_string());
        }
    };

    let (tx, mut rx) = mpsc::unbounded_channel::<Outgoing>();
    {
        let mut inner = state
            .inner
            .lock()
            .map_err(|_| "ws_state_unavailable".to_string())?;
        inner.connecting = false;
        inner.active_id = Some(connection_id);
        inner.tx = Some(tx);
    }

    let _ = app.emit("ws:open", ());

    let app_task = app.clone();
    tauri::async_runtime::spawn(async move {
        let (mut sink, mut stream) = ws_stream.split();

        loop {
            tokio::select! {
                incoming = stream.next() => {
                    match incoming {
                        Some(Ok(Message::Text(text))) => {
                            let _ = app_task.emit(
                                "ws:message",
                                WsMessageEvent { text: text.to_string() },
                            );
                        }
                        Some(Ok(Message::Ping(payload))) => {
                            let _ = sink.send(Message::Pong(payload)).await;
                        }
                        Some(Ok(Message::Pong(_))) => {}
                        Some(Ok(Message::Close(frame))) => {
                            let (code, reason) = match frame {
                                Some(frame) => (
                                    u16::from(frame.code),
                                    frame.reason.to_string(),
                                ),
                                None => (1000, String::new()),
                            };
                            let _ = app_task.emit(
                                "ws:close",
                                WsCloseEvent { code, reason },
                            );
                            break;
                        }
                        Some(Ok(_)) => {}
                        Some(Err(err)) => {
                            let _ = app_task.emit(
                                "ws:error",
                                WsErrorEvent { message: sanitize_error(&err.to_string()) },
                            );
                            let _ = app_task.emit(
                                "ws:close",
                                WsCloseEvent { code: 1006, reason: "connection_error".to_string() },
                            );
                            break;
                        }
                        None => {
                            let _ = app_task.emit(
                                "ws:close",
                                WsCloseEvent { code: 1000, reason: String::new() },
                            );
                            break;
                        }
                    }
                }
                command = rx.recv() => {
                    match command {
                        Some(Outgoing::Text(text)) => {
                            if let Err(err) = sink.send(Message::Text(text.into())).await {
                                let _ = app_task.emit(
                                    "ws:error",
                                    WsErrorEvent { message: sanitize_error(&err.to_string()) },
                                );
                                let _ = app_task.emit(
                                    "ws:close",
                                    WsCloseEvent { code: 1006, reason: "send_failed".to_string() },
                                );
                                break;
                            }
                        }
                        Some(Outgoing::Close) => {
                            let _ = sink.send(Message::Close(None)).await;
                            let _ = app_task.emit(
                                "ws:close",
                                WsCloseEvent { code: 1000, reason: "client_disconnect".to_string() },
                            );
                            break;
                        }
                        None => break,
                    }
                }
            }
        }

        let state = app_task.state::<WsState>();
        if let Ok(mut inner) = state.inner.lock() {
            if inner.active_id == Some(connection_id) {
                inner.active_id = None;
                inner.tx = None;
            }
        };
    });

    Ok(())
}

fn reset_connecting(state: &State<'_, WsState>) {
    if let Ok(mut inner) = state.inner.lock() {
        inner.connecting = false;
    }
}

#[tauri::command]
pub fn ws_send(state: State<'_, WsState>, message: String) -> Result<(), String> {
    let inner = state
        .inner
        .lock()
        .map_err(|_| "ws_state_unavailable".to_string())?;
    let tx = inner
        .tx
        .as_ref()
        .ok_or_else(|| "not_connected".to_string())?;
    tx.send(Outgoing::Text(message))
        .map_err(|_| "not_connected".to_string())
}

#[tauri::command]
pub fn ws_disconnect(state: State<'_, WsState>) -> Result<(), String> {
    let inner = state
        .inner
        .lock()
        .map_err(|_| "ws_state_unavailable".to_string())?;
    if let Some(tx) = inner.tx.as_ref() {
        let _ = tx.send(Outgoing::Close);
    }
    Ok(())
}

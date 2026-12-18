// Typed frontend IPC wrappers. This is the only module allowed to call Tauri invoke/listen.

import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export type ServerMode = 'official' | 'local';

export interface LoginInput {
  serverMode: ServerMode;
  localLoginUrl?: string;
  username: string;
  password: string;
  challstr: string;
}

export type LoginResult =
  | { ok: true; assertion: string }
  | {
      ok: false;
      reason:
        | 'invalid_credentials'
        | 'unregistered'
        | 'rate_limited'
        | 'moderated'
        | 'network_unreachable'
        | 'server_error';
      serverMessage?: string;
    };

export interface WsConnectOptions {
  url: string;
  clientName: string;
  clientVersion: string;
}

export interface WsMessageEvent {
  text: string;
}

export interface WsCloseEvent {
  code: number;
  reason: string;
}

export interface WsErrorEvent {
  message: string;
}

/** Reject paths that could escape the app-data storage root. */
export function assertConfinedStoragePath(relPath: string): string {
  if (typeof relPath !== 'string' || relPath.length === 0) {
    throw new Error('storage_path_rejected');
  }
  if (relPath.includes('\0')) throw new Error('storage_path_rejected');
  if (/^[a-zA-Z]:/.test(relPath)) throw new Error('storage_path_rejected');
  if (relPath.startsWith('/') || relPath.startsWith('\\')) {
    throw new Error('storage_path_rejected');
  }
  const segments = relPath.split(/[\\/]/);
  if (segments.some((segment) => segment === '..')) {
    throw new Error('storage_path_rejected');
  }
  if (segments.every((segment) => segment === '' || segment === '.')) {
    throw new Error('storage_path_rejected');
  }
  return relPath;
}

export function assertConfinedStorageDir(relDir: string): string {
  if (relDir === '') return '';
  return assertConfinedStoragePath(relDir);
}

// Credentials (OS credential store only: Windows Credential Manager or Linux Secret Service)
export function credentialsStore(
  server: string,
  username: string,
  password: string,
): Promise<void> {
  return invoke<void>('credentials_store', { server, username, password });
}

export function credentialsLoad(server: string, username: string): Promise<string | null> {
  return invoke<string | null>('credentials_load', { server, username });
}

export function credentialsDelete(server: string, username: string): Promise<void> {
  return invoke<void>('credentials_delete', { server, username });
}

// Login POST
export function login(input: LoginInput): Promise<LoginResult> {
  return invoke<LoginResult>('login', { input });
}

// WebSocket bridge
export function wsConnect(opts: WsConnectOptions): Promise<void> {
  return invoke<void>('ws_connect', { opts });
}

export function wsSend(message: string): Promise<void> {
  return invoke<void>('ws_send', { message });
}

export function wsDisconnect(): Promise<void> {
  return invoke<void>('ws_disconnect');
}

// Storage (app-data confined)
export async function storageRead(relPath: string): Promise<string | null> {
  return invoke<string | null>('storage_read', {
    relPath: assertConfinedStoragePath(relPath),
  });
}

export async function storageWrite(relPath: string, contents: string): Promise<void> {
  return invoke<void>('storage_write', {
    relPath: assertConfinedStoragePath(relPath),
    contents,
  });
}

export async function storageList(relDir: string): Promise<string[]> {
  return invoke<string[]>('storage_list', {
    relDir: assertConfinedStorageDir(relDir),
  });
}

export async function storageDelete(relPath: string): Promise<void> {
  return invoke<void>('storage_delete', {
    relPath: assertConfinedStoragePath(relPath),
  });
}

export function storageAppDataDir(): Promise<string> {
  return invoke<string>('storage_app_data_dir');
}

// Local sprite cache (validated + downloaded by the Rust shell, stored under app-data)
export interface SpritePayload {
  mime: string;
  data: string;
  cached: boolean;
}

export function fetchCachedSprite(url: string): Promise<SpritePayload> {
  return invoke<SpritePayload>('sprite_cache_fetch', { url });
}

// External links (allowlisted in Rust)
export function openExternal(url: string): Promise<void> {
  return invoke<void>('open_external', { url });
}

export interface WsEventHandlers {
  onOpen?: () => void;
  onMessage?: (event: WsMessageEvent) => void;
  onClose?: (event: WsCloseEvent) => void;
  onError?: (event: WsErrorEvent) => void;
}

/** Subscribe to the four Rust WebSocket bridge events; returns one unlisten function. */
export async function subscribeWsEvents(handlers: WsEventHandlers): Promise<UnlistenFn> {
  const unlisteners: UnlistenFn[] = [];
  if (handlers.onOpen) {
    unlisteners.push(await listen('ws:open', () => handlers.onOpen?.()));
  }
  if (handlers.onMessage) {
    unlisteners.push(
      await listen<WsMessageEvent>('ws:message', (event) => handlers.onMessage?.(event.payload)),
    );
  }
  if (handlers.onClose) {
    unlisteners.push(
      await listen<WsCloseEvent>('ws:close', (event) => handlers.onClose?.(event.payload)),
    );
  }
  if (handlers.onError) {
    unlisteners.push(
      await listen<WsErrorEvent>('ws:error', (event) => handlers.onError?.(event.payload)),
    );
  }
  return () => {
    for (const unlisten of unlisteners) unlisten();
  };
}

export function onWsOpen(handler: () => void): Promise<UnlistenFn> {
  return listen('ws:open', () => handler());
}

export function onWsMessage(handler: (event: WsMessageEvent) => void): Promise<UnlistenFn> {
  return listen<WsMessageEvent>('ws:message', (event) => handler(event.payload));
}

export function onWsClose(handler: (event: WsCloseEvent) => void): Promise<UnlistenFn> {
  return listen<WsCloseEvent>('ws:close', (event) => handler(event.payload));
}

export function onWsError(handler: (event: WsErrorEvent) => void): Promise<UnlistenFn> {
  return listen<WsErrorEvent>('ws:error', (event) => handler(event.payload));
}

/** Subscribe to Battle Lens room deep links (battlelens://room/<roomid>) inside Tauri. */
export async function subscribeDeepLinks(handler: (urls: string[]) => void): Promise<UnlistenFn> {
  if (typeof window === 'undefined') return () => {};
  const tauriWindow = window as unknown as {
    __TAURI_INTERNALS__?: unknown;
    __TAURI__?: unknown;
  };
  if (!tauriWindow.__TAURI_INTERNALS__ && !tauriWindow.__TAURI__) return () => {};
  let unlisten: UnlistenFn = () => {};
  try {
    const deepLink = await import('@tauri-apps/plugin-deep-link');
    unlisten = await deepLink.onOpenUrl((urls) => handler(urls));
    try {
      const current = await deepLink.getCurrent();
      if (Array.isArray(current) && current.length > 0) handler(current);
    } catch {
      // No launch URL is available; the event listener remains active for later links.
    }
    return unlisten;
  } catch {
    return () => {};
  }
}

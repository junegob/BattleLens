import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.fn();
const listenMock = vi.fn();

vi.mock('../../app/node_modules/@tauri-apps/api/core.js', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock('../../app/node_modules/@tauri-apps/api/event.js', () => ({
  listen: (...args: unknown[]) => listenMock(...args),
}));

import {
  assertConfinedStoragePath,
  credentialsDelete,
  credentialsLoad,
  credentialsStore,
  fetchCachedSprite,
  login,
  openExternal,
  storageAppDataDir,
  storageDelete,
  storageList,
  storageRead,
  storageWrite,
  subscribeDeepLinks,
  subscribeWsEvents,
  wsConnect,
  wsDisconnect,
  wsSend,
} from '../../app/src/net/ipc';

beforeEach(() => {
  invokeMock.mockReset();
  listenMock.mockReset();
  invokeMock.mockResolvedValue(undefined);
  listenMock.mockResolvedValue(() => {});
});

describe('typed frontend IPC wrappers', () => {
  it('maps every camelCase API 1:1 to its snake_case Rust command', async () => {
    await credentialsStore('showdown', 'Alice', 'secret');
    expect(invokeMock).toHaveBeenLastCalledWith('credentials_store', {
      server: 'showdown',
      username: 'Alice',
      password: 'secret',
    });

    invokeMock.mockResolvedValueOnce('pw');
    await expect(credentialsLoad('showdown', 'Alice')).resolves.toBe('pw');
    expect(invokeMock).toHaveBeenLastCalledWith('credentials_load', {
      server: 'showdown',
      username: 'Alice',
    });

    await credentialsDelete('showdown', 'Alice');
    expect(invokeMock).toHaveBeenLastCalledWith('credentials_delete', {
      server: 'showdown',
      username: 'Alice',
    });

    const loginInput = {
      serverMode: 'official' as const,
      username: 'Alice',
      password: 'secret',
      challstr: 'chall|str',
    };
    invokeMock.mockResolvedValueOnce({ ok: true, assertion: 'assert' });
    await expect(login(loginInput)).resolves.toEqual({ ok: true, assertion: 'assert' });
    expect(invokeMock).toHaveBeenLastCalledWith('login', { input: loginInput });

    const wsOpts = {
      url: 'wss://sim3.psim.us/showdown/websocket',
      clientName: 'Battle Lens',
      clientVersion: '0.1.7',
    };
    await wsConnect(wsOpts);
    expect(invokeMock).toHaveBeenLastCalledWith('ws_connect', { opts: wsOpts });

    await wsSend('|/search gen9monotype');
    expect(invokeMock).toHaveBeenLastCalledWith('ws_send', {
      message: '|/search gen9monotype',
    });

    await wsDisconnect();
    expect(invokeMock).toHaveBeenLastCalledWith('ws_disconnect');

    invokeMock.mockResolvedValueOnce('{"x":1}');
    await expect(storageRead('settings.json')).resolves.toBe('{"x":1}');
    expect(invokeMock).toHaveBeenLastCalledWith('storage_read', { relPath: 'settings.json' });

    await storageWrite('teams/index.json', '[]');
    expect(invokeMock).toHaveBeenLastCalledWith('storage_write', {
      relPath: 'teams/index.json',
      contents: '[]',
    });

    invokeMock.mockResolvedValueOnce(['index.json', 'abc.txt']);
    await expect(storageList('teams')).resolves.toEqual(['index.json', 'abc.txt']);
    expect(invokeMock).toHaveBeenLastCalledWith('storage_list', { relDir: 'teams' });

    await storageDelete('teams/abc.txt');
    expect(invokeMock).toHaveBeenLastCalledWith('storage_delete', {
      relPath: 'teams/abc.txt',
    });

    invokeMock.mockResolvedValueOnce('C:\\Users\\test\\AppData\\Roaming\\Battle Lens');
    await expect(storageAppDataDir()).resolves.toBe(
      'C:\\Users\\test\\AppData\\Roaming\\Battle Lens',
    );
    expect(invokeMock).toHaveBeenLastCalledWith('storage_app_data_dir');

    await openExternal('https://pokemonshowdown.com/rules');
    expect(invokeMock).toHaveBeenLastCalledWith('open_external', {
      url: 'https://pokemonshowdown.com/rules',
    });

    const spriteUrl = 'https://play.pokemonshowdown.com/sprites/dex/pikachu.png';
    invokeMock.mockResolvedValueOnce({ mime: 'image/png', data: 'AA==', cached: true });
    await expect(fetchCachedSprite(spriteUrl)).resolves.toEqual({
      mime: 'image/png',
      data: 'AA==',
      cached: true,
    });
    expect(invokeMock).toHaveBeenLastCalledWith('sprite_cache_fetch', { url: spriteUrl });
  });

  it('returns a no-op deep-link unsubscriber outside the Tauri runtime', async () => {
    const unlisten = await subscribeDeepLinks(() => {});
    expect(typeof unlisten).toBe('function');
    unlisten();
    expect(listenMock).not.toHaveBeenCalled();
  });

  it('subscribes to the four ws bridge events', async () => {
    const unlisten = await subscribeWsEvents({
      onOpen: () => {},
      onMessage: () => {},
      onClose: () => {},
      onError: () => {},
    });
    expect(listenMock.mock.calls.map((call) => call[0])).toEqual([
      'ws:open',
      'ws:message',
      'ws:close',
      'ws:error',
    ]);
    expect(typeof unlisten).toBe('function');
    unlisten();
  });
});

describe('storage path confinement (frontend)', () => {
  it('accepts relative confined paths and rejects traversal or absolute paths', () => {
    expect(assertConfinedStoragePath('settings.json')).toBe('settings.json');
    expect(assertConfinedStoragePath('teams/index.json')).toBe('teams/index.json');

    for (const bad of [
      '',
      '..',
      '../secret.json',
      'teams/../../secret.json',
      '..\\secret.json',
      '/etc/passwd',
      '\\Windows\\System32',
      'C:\\Users\\me\\secret.txt',
      'C:/Users/me/secret.txt',
      'teams//bad\0.json',
    ]) {
      expect(() => assertConfinedStoragePath(bad)).toThrow();
    }
  });

  it('rejects confined-path violations before invoking Rust storage', async () => {
    await expect(storageRead('../settings.json')).rejects.toThrow();
    await expect(storageWrite('C:\\escape.json', 'x')).rejects.toThrow();
    await expect(storageList('..')).rejects.toThrow();
    await expect(storageDelete('/absolute')).rejects.toThrow();
    expect(invokeMock).not.toHaveBeenCalled();
  });
});

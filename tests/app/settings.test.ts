import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.fn();
const listenMock = vi.fn();

vi.mock('../../app/node_modules/@tauri-apps/api/core.js', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock('../../app/node_modules/@tauri-apps/api/event.js', () => ({
  listen: (...args: unknown[]) => listenMock(...args),
}));

import { DEFAULT_SETTINGS, SETTINGS_PATH, createSettingsStore } from '../../app/src/state/settings';
import { applyResolvedTheme, resolveTheme } from '../../app/src/state/theme';
import { assertConfinedStoragePath } from '../../app/src/net/ipc';

function memoryStorage(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
  const reads: string[] = [];
  const writes: string[] = [];
  return {
    files,
    reads,
    writes,
    async read(path: string) {
      reads.push(path);
      return files.get(path) ?? null;
    },
    async write(path: string, contents: string) {
      writes.push(path);
      files.set(path, contents);
    },
  };
}

beforeEach(() => {
  invokeMock.mockReset();
  listenMock.mockReset();
});

describe('settings store', () => {
  it('uses defaults with official server mode when settings.json is absent', async () => {
    const storage = memoryStorage();
    const store = createSettingsStore(storage);
    const settings = await store.load();
    expect(settings).toEqual(DEFAULT_SETTINGS);
    expect(settings.serverMode).toBe('official');
    expect(settings.localServerUrl).toBeNull();
    expect(settings.coachFeedVisible).toBe(true);
    expect(settings.battleAnimations).toBe(true);
    expect(settings.lastTeamId).toBeNull();
    expect(settings.lastFormatId).toBeNull();
    expect(settings.theme).toBe('system');
    expect(settings.favoriteFormats).toEqual([]);
    expect(storage.reads).toEqual([SETTINGS_PATH]);
  });

  it('persists and reloads settings through storage', async () => {
    const storage = memoryStorage();
    const store = createSettingsStore(storage);
    await store.load();

    const updated = await store.update({
      serverMode: 'local',
      localServerUrl: 'ws://localhost:8000/showdown/websocket',
      coachFeedVisible: false,
      battleAnimations: false,
      lastTeamId: 'team-1',
      lastFormatId: 'gen9doublesou',
      theme: 'dark',
      favoriteFormats: ['gen9monotype', 'gen9ou'],
    });
    expect(updated.serverMode).toBe('local');
    expect(updated.coachFeedVisible).toBe(false);
    expect(updated.battleAnimations).toBe(false);
    expect(updated.lastFormatId).toBe('gen9doublesou');
    expect(updated.theme).toBe('dark');
    expect(updated.favoriteFormats).toEqual(['gen9monotype', 'gen9ou']);
    expect(storage.writes).toContain(SETTINGS_PATH);

    const saved = JSON.parse(storage.files.get(SETTINGS_PATH)!);
    expect(saved).toEqual({
      serverMode: 'local',
      localServerUrl: 'ws://localhost:8000/showdown/websocket',
      coachFeedVisible: false,
      battleAnimations: false,
      lastTeamId: 'team-1',
      lastFormatId: 'gen9doublesou',
      theme: 'dark',
      favoriteFormats: ['gen9monotype', 'gen9ou'],
    });

    const reloaded = createSettingsStore(storage);
    await expect(reloaded.load()).resolves.toEqual(updated);
  });

  it('falls back to defaults on corrupt JSON and coerces invalid field values', async () => {
    const corrupt = memoryStorage({ [SETTINGS_PATH]: '{not json' });
    await expect(createSettingsStore(corrupt).load()).resolves.toEqual(DEFAULT_SETTINGS);

    const invalid = memoryStorage({
      [SETTINGS_PATH]: JSON.stringify({
        serverMode: 'unknown',
        localServerUrl: 42,
        coachFeedVisible: 'yes',
        battleAnimations: 'yes',
        lastTeamId: 7,
        lastFormatId: 'bad format!',
        theme: 'neon',
        favoriteFormats: ['bad format!', 7],
      }),
    });
    const settings = await createSettingsStore(invalid).load();
    expect(settings).toEqual({
      serverMode: 'official',
      localServerUrl: null,
      coachFeedVisible: true,
      battleAnimations: true,
      lastTeamId: null,
      lastFormatId: null,
      theme: 'system',
      favoriteFormats: [],
    });
  });

  it('notifies subscribers of setting changes', async () => {
    const storage = memoryStorage();
    const store = createSettingsStore(storage);
    const seen: boolean[] = [];
    const unsubscribe = store.subscribe((settings) => seen.push(settings.coachFeedVisible));
    await store.update({ coachFeedVisible: false });
    unsubscribe();
    await store.update({ coachFeedVisible: true });
    expect(seen).toEqual([false]);
  });
});

describe('theme preference resolution', () => {
  it('follows the system scheme for system and honours explicit light/dark overrides', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');

    const fakeDoc = {
      documentElement: {
        dataset: {} as Record<string, string>,
        style: {} as Record<string, string>,
      },
    };
    expect(applyResolvedTheme('dark', false, fakeDoc as unknown as Document)).toBe('dark');
    expect(fakeDoc.documentElement.dataset.theme).toBe('dark');
    expect(fakeDoc.documentElement.style.colorScheme).toBe('dark');
    expect(applyResolvedTheme('light', true, fakeDoc as unknown as Document)).toBe('light');
    expect(fakeDoc.documentElement.dataset.theme).toBe('light');
  });
});

describe('storage path confinement contract', () => {
  it('confines settings and data paths to the app-data root', () => {
    expect(assertConfinedStoragePath('settings.json')).toBe('settings.json');
    expect(() => assertConfinedStoragePath('../settings.json')).toThrow();
    expect(() => assertConfinedStoragePath('C:\\settings.json')).toThrow();
  });

  it('routes default settings persistence through storageRead/storageWrite', async () => {
    invokeMock.mockResolvedValueOnce(null);
    invokeMock.mockResolvedValueOnce(undefined);
    const store = createSettingsStore();
    await expect(store.load()).resolves.toEqual(DEFAULT_SETTINGS);
    expect(invokeMock.mock.calls[0]).toEqual(['storage_read', { relPath: 'settings.json' }]);
    await store.update({ lastTeamId: 'abc' });
    expect(invokeMock).toHaveBeenLastCalledWith('storage_write', {
      relPath: 'settings.json',
      contents: JSON.stringify({ ...DEFAULT_SETTINGS, lastTeamId: 'abc' }, null, 2),
    });
  });
});

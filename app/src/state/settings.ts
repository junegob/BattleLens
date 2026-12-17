// Settings store persisted as settings.json through the storage IPC wrappers.

import { assertConfinedStoragePath, storageRead, storageWrite } from '../net/ipc';

export type SettingsServerMode = 'official' | 'local';

export interface Settings {
  serverMode: SettingsServerMode;
  localServerUrl: string | null;
  coachFeedVisible: boolean;
  lastTeamId: string | null;
}

export const SETTINGS_PATH = 'settings.json';

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  serverMode: 'official',
  localServerUrl: null,
  coachFeedVisible: true,
  lastTeamId: null,
});

export interface SettingsStorage {
  read(path: string): Promise<string | null>;
  write(path: string, contents: string): Promise<void>;
}

const defaultStorage: SettingsStorage = {
  read: (path) => storageRead(path),
  write: (path, contents) => storageWrite(path, contents),
};

type Listener = (settings: Settings) => void;

export function sanitizeSettings(value: unknown): Settings {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const serverMode: SettingsServerMode =
    raw.serverMode === 'local' || raw.serverMode === 'official' ? raw.serverMode : 'official';
  const localServerUrl =
    typeof raw.localServerUrl === 'string' && raw.localServerUrl.trim().length > 0
      ? raw.localServerUrl.trim()
      : null;
  const coachFeedVisible =
    typeof raw.coachFeedVisible === 'boolean'
      ? raw.coachFeedVisible
      : DEFAULT_SETTINGS.coachFeedVisible;
  const lastTeamId =
    typeof raw.lastTeamId === 'string' && raw.lastTeamId.length > 0 ? raw.lastTeamId : null;
  return { serverMode, localServerUrl, coachFeedVisible, lastTeamId };
}

export class SettingsStore {
  private settings: Settings = { ...DEFAULT_SETTINGS };
  private loaded = false;
  private readonly listeners = new Set<Listener>();
  private readonly storage: SettingsStorage;
  private readonly path: string;

  constructor(storage: SettingsStorage = defaultStorage, path: string = SETTINGS_PATH) {
    this.storage = storage;
    this.path = assertConfinedStoragePath(path);
  }

  async load(): Promise<Settings> {
    let parsed: unknown = null;
    try {
      const text = await this.storage.read(this.path);
      if (text) parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    this.settings = sanitizeSettings(parsed ?? DEFAULT_SETTINGS);
    this.loaded = true;
    return this.get();
  }

  get(): Settings {
    return { ...this.settings };
  }

  isLoaded(): boolean {
    return this.loaded;
  }

  async save(next: Settings): Promise<void> {
    this.settings = sanitizeSettings(next);
    const payload: Settings = {
      serverMode: this.settings.serverMode,
      localServerUrl: this.settings.localServerUrl,
      coachFeedVisible: this.settings.coachFeedVisible,
      lastTeamId: this.settings.lastTeamId,
    };
    await this.storage.write(this.path, JSON.stringify(payload, null, 2));
    this.notify();
  }

  async update(partial: Partial<Settings>): Promise<Settings> {
    const next = sanitizeSettings({ ...this.settings, ...partial });
    await this.save(next);
    return this.get();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const snapshot = this.get();
    for (const listener of this.listeners) listener(snapshot);
  }
}

export function createSettingsStore(
  storage: SettingsStorage = defaultStorage,
  path: string = SETTINGS_PATH,
): SettingsStore {
  return new SettingsStore(storage, path);
}

/** Default shared settings store used by the app. */
export const settingsStore = createSettingsStore();

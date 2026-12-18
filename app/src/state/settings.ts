// Settings store persisted as settings.json through the storage IPC wrappers.

import { assertConfinedStoragePath, storageRead, storageWrite } from '../net/ipc';

export type SettingsServerMode = 'official' | 'local';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface Settings {
  serverMode: SettingsServerMode;
  localServerUrl: string | null;
  coachFeedVisible: boolean;
  battleAnimations: boolean;
  lastTeamId: string | null;
  /** Last game format the player selected in the Lobby, restored on launch. */
  lastFormatId: string | null;
  theme: ThemePreference;
  /** Favorite format ids, persisted locally and shown first in format pickers. */
  favoriteFormats: string[];
}

export const SETTINGS_PATH = 'settings.json';

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  serverMode: 'official',
  localServerUrl: null,
  coachFeedVisible: true,
  battleAnimations: true,
  lastTeamId: null,
  lastFormatId: null,
  theme: 'system',
  favoriteFormats: [],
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
  const battleAnimations =
    typeof raw.battleAnimations === 'boolean'
      ? raw.battleAnimations
      : DEFAULT_SETTINGS.battleAnimations;
  const lastTeamId =
    typeof raw.lastTeamId === 'string' && raw.lastTeamId.length > 0 ? raw.lastTeamId : null;
  const rawLastFormat =
    typeof raw.lastFormatId === 'string' ? raw.lastFormatId.trim().toLowerCase() : '';
  const lastFormatId = /^[a-z0-9][a-z0-9-]{0,63}$/.test(rawLastFormat) ? rawLastFormat : null;
  const theme: ThemePreference =
    raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : 'system';
  const favoriteFormats = Array.isArray(raw.favoriteFormats)
    ? [
        ...new Set(
          raw.favoriteFormats
            .filter((value): value is string => typeof value === 'string')
            .map((value) => value.trim().toLowerCase())
            .filter((value) => /^[a-z0-9]{2,80}$/.test(value)),
        ),
      ]
    : [];
  return {
    serverMode,
    localServerUrl,
    coachFeedVisible,
    battleAnimations,
    lastTeamId,
    lastFormatId,
    theme,
    favoriteFormats,
  };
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
    return { ...this.settings, favoriteFormats: [...this.settings.favoriteFormats] };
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
      battleAnimations: this.settings.battleAnimations,
      lastTeamId: this.settings.lastTeamId,
      lastFormatId: this.settings.lastFormatId,
      theme: this.settings.theme,
      favoriteFormats: [...this.settings.favoriteFormats],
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

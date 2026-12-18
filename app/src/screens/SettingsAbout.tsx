import { useEffect, useState } from 'preact/hooks';

import { getDataVersion } from '../../../coach/src/dex';

const THEME_OPTIONS: ReadonlyArray<{
  id: ThemePreference;
  label: string;
  description: string;
  icon: IconName;
}> = [
  {
    id: 'system',
    label: 'System',
    description: 'Follow your system light or dark setting',
    icon: 'monitor',
  },
  {
    id: 'light',
    label: 'Light',
    description: 'Bright surfaces with type-colour accents',
    icon: 'sun',
  },
  {
    id: 'dark',
    label: 'Dark',
    description: 'Black surfaces with type-colour accents',
    icon: 'moon',
  },
];
import type { DataVersion } from '../../../coach/src/protocol/types';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { Icon, type IconName } from '../components/Icon';
import { UpdatesPanel } from '../components/UpdatesPanel';
import { openExternal as defaultOpenExternal } from '../net/ipc';
import { CLIENT_NAME, CLIENT_VERSION } from '../net/showdown-client';
import type { UpdateService } from '../state/updater';
import type { UpdateManager } from '../state/update-manager';
import {
  settingsStore,
  type Settings,
  type SettingsServerMode,
  type ThemePreference,
} from '../state/settings';

export const SHOWDOWN_RULES_URL = 'https://pokemonshowdown.com/rules';
export const SHOWDOWN_ACCOUNT_URL = 'https://pokemonshowdown.com/account';

export const VENDORED_CLIENT_COMMIT = '1926a241109d15260626dbdb1aa3dd6edc976a54';

export interface SettingsSavePayload {
  serverMode: SettingsServerMode;
  localServerUrl: string | null;
}

export interface SettingsAboutProps {
  /** Current saved settings; when null/undefined and not loading/error the empty state renders. */
  settings?: Settings | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  /** Persist serverSelection through the settings store; must never reconnect or sign in. */
  onSaveSettings?: (next: SettingsSavePayload) => Promise<void> | void;
  /** Persist and apply the colour theme preference immediately. */
  onThemeChange?: (theme: ThemePreference) => Promise<void> | void;
  /** Persist the optional battle animation preference immediately. */
  onBattleAnimationsChange?: (enabled: boolean) => Promise<void> | void;
  /** External links are opened only through the allowlisted Rust open_external command. */
  onOpenExternal?: (url: string) => Promise<void> | void;
  /** Canonical DataVersion object; defaults to getDataVersion(). */
  dataVersion?: DataVersion;
  clientVersion?: string;
  /** Injected in tests; defaults to the signed Tauri updater service. */
  updateService?: UpdateService;
  /** Shared manager from the app shell, including automatic update checks. */
  updateManager?: UpdateManager;
}

/** Format an ISO timestamp using the host/system locale through Intl defaults. */
export function formatLocaleDateTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

/** Format a number using the host/system locale through Intl defaults. */
export function formatLocaleNumber(value: number): string {
  return new Intl.NumberFormat(undefined).format(value);
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]'
  );
}

/** Validate an explicitly configured local Showdown server WebSocket URL. */
export function validateLocalServerUrl(
  raw: string,
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      error:
        'Enter the local Showdown server WebSocket URL (for example ws://localhost:8000/showdown/websocket).',
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'That local server URL is not valid.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Local server URLs must not include a username or password.' };
  }
  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    return { ok: false, error: 'The local server URL must start with ws:// or wss://.' };
  }
  if (!isLoopbackHost(parsed.hostname)) {
    return {
      ok: false,
      error: 'Only a local server on localhost, 127.0.0.1, or ::1 can be configured.',
    };
  }
  return { ok: true, url: trimmed };
}

function localPortFromUrl(url: string | null): number | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (!parsed.port) return null;
    const port = Number.parseInt(parsed.port, 10);
    return Number.isFinite(port) ? port : null;
  } catch {
    return null;
  }
}

/**
 * Settings & About screen (T081, FR-042, FR-043, FR-053): explicit official/local server
 * selection with a validated loopback local URL, canonical DataVersion fields from
 * getDataVersion(), client version, licence/attribution info, allowlisted external links,
 * system-locale date/number formatting, and loading/empty/error/populated states. Saving
 * server settings never triggers a reconnect or automatic sign-in.
 */
export function SettingsAbout({
  settings = null,
  loading = false,
  error = null,
  onRetry,
  onSaveSettings,
  onThemeChange,
  onBattleAnimationsChange,
  onOpenExternal,
  dataVersion,
  clientVersion = CLIENT_VERSION,
  updateService,
  updateManager,
}: SettingsAboutProps) {
  const [mode, setMode] = useState<SettingsServerMode>(settings?.serverMode ?? 'official');
  const [localUrl, setLocalUrl] = useState(settings?.localServerUrl ?? '');
  const [formError, setFormError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [themeError, setThemeError] = useState<string | null>(null);
  const [animationsError, setAnimationsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'application' | 'about'>('application');

  useEffect(() => {
    setMode(settings?.serverMode ?? 'official');
    setLocalUrl(settings?.localServerUrl ?? '');
  }, [settings?.serverMode, settings?.localServerUrl]);

  if (loading) {
    return <LoadingState label="Loading settings and About information…" />;
  }
  if (error) {
    return (
      <ErrorState
        title="Could not load settings"
        message={error}
        onRetry={onRetry ? () => void Promise.resolve(onRetry()).catch(() => {}) : undefined}
      />
    );
  }
  if (!settings) {
    return (
      <EmptyState
        title="No settings available"
        description="Settings could not be read from local storage yet. Retry to load them."
      >
        {onRetry && (
          <button
            type="button"
            class="button"
            onClick={() => {
              void Promise.resolve(onRetry()).catch(() => {});
            }}
          >
            Try again
          </button>
        )}
      </EmptyState>
    );
  }

  const version = dataVersion ?? getDataVersion();
  const openExternal = onOpenExternal ?? defaultOpenExternal;
  const savedPort =
    settings.serverMode === 'local' ? localPortFromUrl(settings.localServerUrl) : null;

  const openLink = async (url: string): Promise<void> => {
    setLinkError(null);
    try {
      await Promise.resolve(openExternal(url));
    } catch {
      setLinkError('Could not open the link. Check that the link is allowed.');
    }
  };

  const changeTheme = async (theme: ThemePreference): Promise<void> => {
    setThemeError(null);
    try {
      if (onThemeChange) await Promise.resolve(onThemeChange(theme));
      else await settingsStore.update({ theme });
    } catch {
      setThemeError('Could not save the theme preference. Try again.');
    }
  };

  const activeTheme: ThemePreference = settings.theme ?? 'system';
  const animationsEnabled = settings.battleAnimations !== false;
  const changeBattleAnimations = async (enabled: boolean): Promise<void> => {
    setAnimationsError(null);
    try {
      if (onBattleAnimationsChange) await Promise.resolve(onBattleAnimationsChange(enabled));
      else await settingsStore.update({ battleAnimations: enabled });
    } catch {
      setAnimationsError('Could not save the battle animations preference. Try again.');
    }
  };

  const handleSubmit = async (event: Event): Promise<void> => {
    event.preventDefault();
    setFormError(null);
    setSavedNotice(null);
    const trimmed = localUrl.trim();
    if (mode === 'local') {
      const validation = validateLocalServerUrl(trimmed);
      if (!validation.ok) {
        setFormError(validation.error);
        return;
      }
    }
    const next: SettingsSavePayload = {
      serverMode: mode,
      localServerUrl: trimmed.length > 0 ? trimmed : null,
    };
    setSaving(true);
    try {
      if (onSaveSettings) {
        await Promise.resolve(onSaveSettings(next));
      } else {
        await settingsStore.update(next);
      }
      setSavedNotice('Server settings saved. The app did not reconnect or sign in automatically.');
    } catch {
      setFormError('Could not save settings. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section class="screen-section settings-about-screen" aria-labelledby="settings-about-heading">
      <header class="settings-about-header">
        <h3 id="settings-about-heading" class="section-heading">
          Settings &amp; About
        </h3>
        <p class="settings-about-intro">
          Choose application settings, or review version, licence, and attribution information.
        </p>
      </header>

      <div class="settings-tabs" role="tablist" aria-label="Settings sections">
        <button
          id="settings-tab-application"
          type="button"
          role="tab"
          class={`settings-tab${activeTab === 'application' ? ' is-selected' : ''}`}
          aria-selected={activeTab === 'application'}
          aria-controls="settings-panel-application"
          onClick={() => setActiveTab('application')}
        >
          Application
        </button>
        <button
          id="settings-tab-about"
          type="button"
          role="tab"
          class={`settings-tab${activeTab === 'about' ? ' is-selected' : ''}`}
          aria-selected={activeTab === 'about'}
          aria-controls="settings-panel-about"
          onClick={() => setActiveTab('about')}
        >
          About
        </button>
      </div>

      <div
        id="settings-panel-application"
        class="settings-tab-panel"
        role="tabpanel"
        aria-labelledby="settings-tab-application"
        hidden={activeTab !== 'application'}
      >
        <section class="settings-panel appearance-panel" aria-labelledby="appearance-heading">
          <div class="panel-heading">
            <h4 id="appearance-heading">Appearance</h4>
          </div>
          <p class="picker-note">
            Choose a colour theme. System follows your operating system light or dark setting.
          </p>
          {themeError && (
            <p class="field-error" role="alert">
              {themeError}
            </p>
          )}
          <div class="theme-options" role="group" aria-label="Color theme">
            {THEME_OPTIONS.map((option) => {
              const selected = activeTheme === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  class={`theme-option${selected ? ' is-selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => {
                    void changeTheme(option.id);
                  }}
                >
                  <span class="theme-option-icon" aria-hidden="true">
                    <Icon name={option.icon} />
                  </span>
                  <span class="theme-option-text">
                    <strong>{option.label}</strong>
                    <span>{option.description}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section class="settings-panel" aria-labelledby="battle-animations-heading">
          <h4 id="battle-animations-heading">Battle animations</h4>
          <p class="picker-note">
            Show lightweight visual effects for logged moves, hits, statuses, stat changes, and
            faints. System reduced-motion settings always disable animations.
          </p>
          {animationsError && (
            <p class="field-error" role="alert">
              {animationsError}
            </p>
          )}
          <label class="settings-toggle-label">
            <input
              type="checkbox"
              name="battle-animations"
              checked={animationsEnabled}
              onChange={(event) => {
                void changeBattleAnimations(event.currentTarget.checked);
              }}
            />
            <span>
              <strong>Enable battle animations</strong>
              <span>Uses only already-logged events and existing cached sprites.</span>
            </span>
          </label>
        </section>

        <UpdatesPanel
          clientVersion={clientVersion}
          updateService={updateService}
          updateManager={updateManager}
        />

        <details class="settings-advanced">
          <summary>Show advanced</summary>
          <div class="settings-advanced-body">
            <section class="settings-panel" aria-labelledby="server-settings-heading">
              <h4 id="server-settings-heading">Server</h4>
              <p class="picker-note">
                The official Pokémon Showdown server is used by default. A local Showdown server is
                only contacted when you explicitly select it and save its URL.
              </p>
              {formError && (
                <p class="field-error" role="alert">
                  {formError}
                </p>
              )}
              <form class="settings-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
                <fieldset class="server-mode-fieldset">
                  <legend>Server mode</legend>
                  <label class="settings-radio-label">
                    <input
                      type="radio"
                      name="server-mode"
                      value="official"
                      checked={mode === 'official'}
                      onChange={() => {
                        setMode('official');
                        setSavedNotice(null);
                        setFormError(null);
                      }}
                    />
                    Official Pokémon Showdown server
                  </label>
                  <label class="settings-radio-label">
                    <input
                      type="radio"
                      name="server-mode"
                      value="local"
                      checked={mode === 'local'}
                      onChange={() => {
                        setMode('local');
                        setSavedNotice(null);
                        setFormError(null);
                      }}
                    />
                    Local Showdown server (development or practice)
                  </label>
                </fieldset>

                <div class="form-field">
                  <label for="local-server-url">Local server WebSocket URL</label>
                  <input
                    id="local-server-url"
                    name="local-server-url"
                    type="url"
                    value={localUrl}
                    placeholder="ws://localhost:8000/showdown/websocket"
                    aria-describedby="local-server-url-help"
                    onInput={(event) => {
                      setLocalUrl(event.currentTarget.value);
                      setSavedNotice(null);
                    }}
                  />
                  <p id="local-server-url-help" class="picker-note">
                    Required only when Local is selected. Use a loopback URL on localhost,
                    127.0.0.1, or ::1; remote hosts are rejected.
                  </p>
                </div>

                <div class="inline-actions">
                  <button type="submit" class="button button-primary" disabled={saving}>
                    {saving ? 'Saving…' : 'Save server settings'}
                  </button>
                </div>
                <p class="picker-note">
                  Changing server settings does not reconnect, sign in, or sign out automatically.
                </p>
              </form>

              {savedNotice && (
                <p class="settings-saved" role="status" aria-live="polite">
                  {savedNotice}
                </p>
              )}

              <dl class="settings-current" aria-label="Saved server settings">
                <div class="settings-row">
                  <dt>Saved server mode</dt>
                  <dd data-field="serverMode">
                    {settings.serverMode === 'local' ? 'Local server' : 'Official server'}
                  </dd>
                </div>
                <div class="settings-row">
                  <dt>Saved local server URL</dt>
                  <dd data-field="localServerUrl">{settings.localServerUrl ?? 'None'}</dd>
                </div>
                {savedPort !== null && (
                  <div class="settings-row">
                    <dt>Local server port</dt>
                    <dd data-field="localServerPort">{formatLocaleNumber(savedPort)}</dd>
                  </div>
                )}
              </dl>
            </section>
          </div>
        </details>
      </div>

      <div
        id="settings-panel-about"
        class="settings-tab-panel"
        role="tabpanel"
        aria-labelledby="settings-tab-about"
        hidden={activeTab !== 'about'}
      >
        <section class="settings-panel" aria-labelledby="about-version-heading">
          <h4 id="about-version-heading">Version and game data</h4>
          <dl class="version-grid" aria-label="Data version">
            <div class="settings-row">
              <dt>Client</dt>
              <dd data-field="clientVersion">
                {CLIENT_NAME} {clientVersion}
              </dd>
            </div>
            <div class="settings-row">
              <dt>@pkmn/dex</dt>
              <dd data-field="pkmnDex">{version.pkmnDex}</dd>
            </div>
            <div class="settings-row">
              <dt>@pkmn/sim</dt>
              <dd data-field="pkmnSim">{version.pkmnSim}</dd>
            </div>
            <div class="settings-row">
              <dt>Vendored Showdown client commit</dt>
              <dd data-field="clientPin">{version.clientPin}</dd>
            </div>
            <div class="settings-row">
              <dt>Data generated</dt>
              <dd data-field="generatedAt">
                <time dateTime={version.generatedAt}>
                  {formatLocaleDateTime(version.generatedAt)}
                </time>{' '}
                <code class="version-raw">{version.generatedAt}</code>
              </dd>
            </div>
          </dl>
          <p class="picker-note">
            Dates and numbers follow your system locale; interface and explanation text are in
            English.
          </p>
        </section>

        <section class="settings-panel" aria-labelledby="about-licence-heading">
          <h4 id="about-licence-heading">Licence and attribution</h4>
          <ul class="about-list">
            <li>
              Battle Lens is licensed under the GNU Affero General Public License v3.0
              (AGPL-3.0-only). Complete corresponding source is offered with every distributed
              build.
            </li>
            <li>
              The repository vendors unmodified modules from{' '}
              <code>smogon/pokemon-showdown-client</code> commit{' '}
              <code>{VENDORED_CLIENT_COMMIT}</code> under AGPL-3.0 for Showdown text import/export
              and shared-dex shims, with attribution recorded in{' '}
              <code>teambuilder/vendor/VENDOR.md</code>.
            </li>
            <li>
              Game data and protocol libraries are provided by <code>@pkmn/dex</code>,{' '}
              <code>@pkmn/sim</code>, <code>@pkmn/protocol</code>, <code>@pkmn/client</code>, and{' '}
              <code>@pkmn/img</code> under the MIT licence.
            </li>
            <li>
              Sprites and icons are not included in this app. <code>@pkmn/img</code> resolves their
              URLs and the desktop shell downloads them on demand from the allowlisted official
              Showdown image endpoints (<code>play.pokemonshowdown.com</code> and{' '}
              <code>pokemonshowdown.com</code>), then caches them locally in the app data folder.
              Pokémon artwork remains the property of its respective rights holders.
            </li>
            <li>
              Battle Lens is an unofficial, fan-made client. It is not affiliated with, endorsed by,
              or sponsored by Pokémon Showdown, Smogon, Nintendo, Creatures Inc., GAME FREAK inc.,
              or The Pokémon Company.
            </li>
          </ul>
        </section>

        <section class="settings-panel" aria-labelledby="about-links-heading">
          <h4 id="about-links-heading">Showdown rules and account</h4>
          <p class="picker-note">
            These links open in your default browser through the allowlisted external-link command.
          </p>
          {linkError && (
            <p class="field-error" role="alert">
              {linkError}
            </p>
          )}
          <div class="inline-actions">
            <button
              type="button"
              class="button"
              onClick={() => {
                void openLink(SHOWDOWN_RULES_URL);
              }}
            >
              Open Pokémon Showdown rules
            </button>
            <button
              type="button"
              class="button"
              onClick={() => {
                void openLink(SHOWDOWN_ACCOUNT_URL);
              }}
            >
              Open Showdown account page
            </button>
          </div>
        </section>
      </div>
    </section>
  );
}

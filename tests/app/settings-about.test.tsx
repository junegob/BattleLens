import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

const invokeMock = vi.fn();
const listenMock = vi.fn();

vi.mock('../../app/node_modules/@tauri-apps/api/core.js', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock('../../app/node_modules/@tauri-apps/api/event.js', () => ({
  listen: (...args: unknown[]) => listenMock(...args),
}));

import {
  SettingsAbout,
  SHOWDOWN_ACCOUNT_URL,
  SHOWDOWN_RULES_URL,
  formatLocaleDateTime,
  formatLocaleNumber,
  validateLocalServerUrl,
} from '../../app/src/screens/SettingsAbout';
import { getDataVersion } from '../../coach/src/dex';
import { DEFAULT_SETTINGS, type Settings } from '../../app/src/state/settings';
import { CLIENT_VERSION } from '../../app/src/net/showdown-client';
import { formatByteCount, UpdatesPanel } from '../../app/src/components/UpdatesPanel';
import type { AvailableUpdate, UpdateService } from '../../app/src/state/updater';
import type { UpdateManager } from '../../app/src/state/update-manager';

let container: HTMLElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  invokeMock.mockReset();
  listenMock.mockReset();
  invokeMock.mockResolvedValue(null);
});

afterEach(() => {
  render(null, container);
  container.remove();
  document.body.innerHTML = '';
});

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mount(node: ReturnType<typeof h>): Promise<void> {
  await act(async () => {
    render(node, container);
  });
  await flush();
}

function buttonByText(pattern: RegExp): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find((candidate) =>
    pattern.test(candidate.textContent ?? ''),
  ) as HTMLButtonElement | undefined;
  if (!button) throw new Error(`button matching ${pattern} not found`);
  return button;
}

function setInputValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

const OFFICIAL_SETTINGS: Settings = {
  ...DEFAULT_SETTINGS,
  serverMode: 'official',
  localServerUrl: null,
};

describe('SettingsAbout screen (T081, FR-042, FR-043, FR-053)', () => {
  it('renders loading, empty, error, and populated states', async () => {
    await mount(h(SettingsAbout, { loading: true }));
    expect(container.querySelector('[role="status"]')?.textContent).toMatch(/loading/i);

    await mount(h(SettingsAbout, { settings: null }));
    expect(container.querySelector('.state-empty')).not.toBeNull();
    expect(container.textContent).toMatch(/no settings available/i);

    const retry = vi.fn();
    await mount(
      h(SettingsAbout, {
        settings: null,
        error: 'Could not read saved settings.',
        onRetry: retry,
      }),
    );
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not read saved settings.',
    );
    await act(async () => {
      buttonByText(/try again/i).click();
    });
    await flush();
    expect(retry).toHaveBeenCalledTimes(1);

    await mount(h(SettingsAbout, { settings: OFFICIAL_SETTINGS }));
    expect(container.textContent).toContain('Settings & About');
    expect(container.textContent).toContain('Official Pokémon Showdown server');
    expect(container.querySelector('[data-field="serverMode"]')?.textContent).toBe(
      'Official server',
    );
  });

  it('shows the canonical DataVersion object with all four fields, client version, and attribution', async () => {
    const version = getDataVersion();
    await mount(h(SettingsAbout, { settings: OFFICIAL_SETTINGS, dataVersion: version }));
    expect(container.querySelector('[data-field="pkmnDex"]')?.textContent).toBe(version.pkmnDex);
    expect(container.querySelector('[data-field="pkmnSim"]')?.textContent).toBe(version.pkmnSim);
    expect(container.querySelector('[data-field="clientPin"]')?.textContent).toBe(
      version.clientPin,
    );
    const generated = container.querySelector('[data-field="generatedAt"]')!;
    expect(generated.textContent).toContain(formatLocaleDateTime(version.generatedAt));
    expect(generated.textContent).toContain(version.generatedAt);
    expect(container.querySelector('[data-field="clientVersion"]')?.textContent).toContain(
      CLIENT_VERSION,
    );
    expect(container.textContent).toContain('GNU Affero General Public License v3.0');
    expect(container.textContent).toContain('AGPL-3.0-only');
    expect(container.textContent).toContain('@pkmn/dex');
    expect(container.textContent).toContain('MIT');
    expect(container.textContent).toContain('unmodified Showdown team text parser/serializer');
    expect(container.textContent).toContain('not affiliated with, endorsed by, or sponsored by');
  });

  it('persists explicit official/local mode and validated loopback URL and never auto-connects', async () => {
    const onSaveSettings = vi.fn(async () => {});
    await mount(h(SettingsAbout, { settings: OFFICIAL_SETTINGS, onSaveSettings }));

    // Official mode saves with the existing URL preserved/nullable.
    await act(async () => {
      const form = container.querySelector('form') as HTMLFormElement;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();
    expect(onSaveSettings).toHaveBeenLastCalledWith({
      serverMode: 'official',
      localServerUrl: null,
    });

    // Local mode requires an explicit validated URL.
    const localRadio = container.querySelector(
      'input[name="server-mode"][value="local"]',
    ) as HTMLInputElement;
    await act(async () => {
      localRadio.click();
    });
    await flush();
    await act(async () => {
      (container.querySelector('form') as HTMLFormElement).dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });
    await flush();
    expect(onSaveSettings).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(
      /local Showdown server/i,
    );

    for (const bad of [
      'https://localhost:8000/showdown/websocket',
      'ws://example.com:8000/showdown/websocket',
      'ws://user:pass@localhost:8000/showdown/websocket',
      'not a url',
    ]) {
      const result = validateLocalServerUrl(bad);
      expect(result.ok, bad).toBe(false);
    }
    expect(validateLocalServerUrl('ws://localhost:8000/showdown/websocket')).toEqual({
      ok: true,
      url: 'ws://localhost:8000/showdown/websocket',
    });
    expect(validateLocalServerUrl('wss://127.0.0.1:8000/showdown/websocket').ok).toBe(true);

    const localInput = container.querySelector('#local-server-url') as HTMLInputElement;
    await act(async () => {
      setInputValue(localInput, 'ws://localhost:8000/showdown/websocket');
    });
    await flush();
    await act(async () => {
      (container.querySelector('form') as HTMLFormElement).dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });
    await flush();
    expect(onSaveSettings).toHaveBeenLastCalledWith({
      serverMode: 'local',
      localServerUrl: 'ws://localhost:8000/showdown/websocket',
    });
    expect(container.querySelector('.settings-saved')?.textContent).toMatch(
      /did not reconnect or sign in automatically/i,
    );
    expect(invokeMock).not.toHaveBeenCalledWith('ws_connect', expect.anything());
    expect(invokeMock).not.toHaveBeenCalledWith('login', expect.anything());
  });

  it('persists through the settings store by default without triggering connection IPC', async () => {
    await mount(h(SettingsAbout, { settings: OFFICIAL_SETTINGS }));
    const localRadio = container.querySelector(
      'input[name="server-mode"][value="local"]',
    ) as HTMLInputElement;
    await act(async () => {
      localRadio.click();
    });
    await flush();
    await act(async () => {
      setInputValue(
        container.querySelector('#local-server-url') as HTMLInputElement,
        'ws://127.0.0.1:8000/showdown/websocket',
      );
    });
    await flush();
    await act(async () => {
      (container.querySelector('form') as HTMLFormElement).dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });
    await flush();
    expect(invokeMock).toHaveBeenCalledWith('storage_write', {
      relPath: 'settings.json',
      contents: expect.stringContaining('"serverMode": "local"'),
    });
    const invokedCommands = invokeMock.mock.calls.map((call) => call[0]);
    expect(invokedCommands).not.toContain('ws_connect');
    expect(invokedCommands).not.toContain('login');
  });

  it('opens rules and account links only through the allowlisted openExternal callback', async () => {
    const onOpenExternal = vi.fn(async () => {});
    await mount(h(SettingsAbout, { settings: OFFICIAL_SETTINGS, onOpenExternal }));
    expect(container.querySelectorAll('a[href]')).toHaveLength(0);
    await act(async () => {
      buttonByText(/open Pokémon Showdown rules/i).click();
    });
    await flush();
    expect(onOpenExternal).toHaveBeenCalledWith(SHOWDOWN_RULES_URL);
    await act(async () => {
      buttonByText(/open Showdown account page/i).click();
    });
    await flush();
    expect(onOpenExternal).toHaveBeenCalledWith(SHOWDOWN_ACCOUNT_URL);
    expect(SHOWDOWN_RULES_URL).toBe('https://pokemonshowdown.com/rules');
    expect(SHOWDOWN_ACCOUNT_URL).toBe('https://pokemonshowdown.com/account');

    onOpenExternal.mockRejectedValueOnce(new Error('external_url_rejected'));
    await act(async () => {
      buttonByText(/open Pokémon Showdown rules/i).click();
    });
    await flush();
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/could not open/i);
  });

  it('uses system-locale date and number formatting for generatedAt and local port', async () => {
    const version = { ...getDataVersion(), generatedAt: '2026-12-17T12:34:56.000Z' };
    const settings: Settings = {
      ...OFFICIAL_SETTINGS,
      serverMode: 'local',
      localServerUrl: 'ws://localhost:8000/showdown/websocket',
    };
    await mount(h(SettingsAbout, { settings, dataVersion: version }));
    const expectedDate = new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(version.generatedAt));
    expect(container.querySelector('[data-field="generatedAt"]')?.textContent).toContain(
      expectedDate,
    );
    expect(container.querySelector('[data-field="localServerPort"]')?.textContent).toBe(
      new Intl.NumberFormat(undefined).format(8000),
    );
    expect(formatLocaleNumber(12345)).toBe(new Intl.NumberFormat(undefined).format(12345));
    expect(formatLocaleDateTime('not-a-date')).toBe('not-a-date');
  });

  it('is keyboard accessible with labelled controls and focusable buttons', async () => {
    const onSaveSettings = vi.fn(async () => {});
    await mount(h(SettingsAbout, { settings: OFFICIAL_SETTINGS, onSaveSettings }));
    expect(container.querySelector('fieldset legend')?.textContent).toBe('Server mode');
    expect(container.querySelector('label[for="local-server-url"]')?.textContent).toMatch(/local/i);
    const radioOfficial = container.querySelector(
      'input[type="radio"][value="official"]',
    ) as HTMLInputElement;
    const radioLocal = container.querySelector(
      'input[type="radio"][value="local"]',
    ) as HTMLInputElement;
    expect(radioOfficial.checked).toBe(true);
    expect(radioLocal.name).toBe(radioOfficial.name);
    radioLocal.focus();
    expect(document.activeElement).toBe(radioLocal);

    const focusable = [
      ...container.querySelectorAll('button, input, select, textarea, [tabindex]'),
    ];
    for (const control of focusable) {
      expect((control as HTMLElement).tabIndex).toBeGreaterThanOrEqual(0);
    }
    const save = buttonByText(/save server settings/i);
    expect(save.type).toBe('submit');
  });

  it('separates Application and About into tabs and keeps server settings in a collapsed Show advanced box', async () => {
    await mount(h(SettingsAbout, { settings: OFFICIAL_SETTINGS }));
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(['Application', 'About']);
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('true');
    expect(tabs[1]!.getAttribute('aria-selected')).toBe('false');

    const applicationPanel = container.querySelector('#settings-panel-application') as HTMLElement;
    const aboutPanel = container.querySelector('#settings-panel-about') as HTMLElement;
    expect(applicationPanel.hidden).toBe(false);
    expect(aboutPanel.hidden).toBe(true);
    expect(applicationPanel.contains(container.querySelector('#appearance-heading'))).toBe(true);
    expect(applicationPanel.contains(container.querySelector('#battle-animations-heading'))).toBe(
      true,
    );
    expect(aboutPanel.contains(container.querySelector('#about-version-heading'))).toBe(true);
    expect(aboutPanel.contains(container.querySelector('#about-licence-heading'))).toBe(true);
    expect(aboutPanel.contains(container.querySelector('#about-links-heading'))).toBe(true);

    const advanced = container.querySelector('details.settings-advanced') as HTMLDetailsElement;
    expect(advanced).not.toBeNull();
    expect(advanced.open).toBe(false);
    expect(advanced.querySelector('summary')?.textContent?.trim()).toBe('Show advanced');
    expect(advanced.contains(container.querySelector('form'))).toBe(true);
    expect(applicationPanel.contains(advanced)).toBe(true);

    await act(async () => {
      tabs[1]!.click();
    });
    await flush();
    expect(tabs[1]!.getAttribute('aria-selected')).toBe('true');
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('false');
    expect(applicationPanel.hidden).toBe(true);
    expect(aboutPanel.hidden).toBe(false);

    await act(async () => {
      tabs[0]!.click();
    });
    await flush();
    expect(applicationPanel.hidden).toBe(false);
    expect(aboutPanel.hidden).toBe(true);
  });

  it('offers a persisted Battle animations toggle', async () => {
    const onBattleAnimationsChange = vi.fn(async () => {});
    await mount(
      h(SettingsAbout, {
        settings: { ...OFFICIAL_SETTINGS, battleAnimations: true },
        onBattleAnimationsChange,
      }),
    );
    const toggle = container.querySelector('input[name="battle-animations"]') as HTMLInputElement;
    expect(toggle).not.toBeNull();
    expect(toggle.checked).toBe(true);
    expect(container.textContent).toContain('Battle animations');
    await act(async () => {
      toggle.click();
    });
    await flush();
    expect(onBattleAnimationsChange).toHaveBeenCalledWith(false);

    await mount(
      h(SettingsAbout, {
        settings: { ...OFFICIAL_SETTINGS, battleAnimations: false },
        onBattleAnimationsChange,
      }),
    );
    const offToggle = container.querySelector(
      'input[name="battle-animations"]',
    ) as HTMLInputElement;
    expect(offToggle.checked).toBe(false);
    await act(async () => {
      offToggle.click();
    });
    await flush();
    expect(onBattleAnimationsChange).toHaveBeenLastCalledWith(true);
  });

  it('offers System, Light, and Dark appearance choices and persists the selected theme', async () => {
    const onThemeChange = vi.fn(async () => {});
    await mount(
      h(SettingsAbout, {
        settings: { ...OFFICIAL_SETTINGS, theme: 'system' },
        onThemeChange,
      }),
    );
    const options = [...container.querySelectorAll<HTMLButtonElement>('.theme-option')];
    expect(options.map((button) => button.querySelector('strong')?.textContent)).toEqual([
      'System',
      'Light',
      'Dark',
    ]);
    expect(options[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(options[1]!.getAttribute('aria-pressed')).toBe('false');
    await act(async () => {
      options[2]!.click();
    });
    await flush();
    expect(onThemeChange).toHaveBeenCalledWith('dark');
    await act(async () => {
      options[1]!.click();
    });
    await flush();
    expect(onThemeChange).toHaveBeenCalledWith('light');
  });

  it('checks for updates in the Application tab and reports when the app is up to date', async () => {
    const check = vi.fn(async () => null);
    const service: UpdateService = { check, relaunch: vi.fn(async () => {}) };
    await mount(h(SettingsAbout, { settings: OFFICIAL_SETTINGS, updateService: service }));
    expect(container.querySelector('#updates-heading')?.textContent).toBe('Updates');
    expect(container.querySelector('[data-field="updates-client-version"]')?.textContent).toBe(
      CLIENT_VERSION,
    );
    expect(
      container
        .querySelector('#settings-panel-application')
        ?.contains(container.querySelector('.updates-panel') ?? null),
    ).toBe(true);

    await act(async () => {
      buttonByText(/^check for updates$/i).click();
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')?.textContent).toMatch(/up to date/i);
    expect(service.relaunch).not.toHaveBeenCalled();
  });

  it('downloads and installs an available update after showing notes and progress, then restarts', async () => {
    let finishInstall: (() => void) | null = null;
    let progressHandler:
      ((progress: { downloadedBytes: number; contentLength: number | null }) => void) | null = null;
    const close = vi.fn(async () => {});
    const update: AvailableUpdate = {
      version: '0.2.0',
      currentVersion: CLIENT_VERSION,
      date: '2026-12-18T12:00:00.000Z',
      body: 'Includes coach improvements and fixes.',
      downloadAndInstall: (onProgress) => {
        progressHandler = onProgress;
        return new Promise<void>((resolve) => {
          finishInstall = resolve;
        });
      },
      close,
    };
    const service: UpdateService = {
      check: vi.fn(async () => update),
      relaunch: vi.fn(async () => {}),
    };
    await mount(h(SettingsAbout, { settings: OFFICIAL_SETTINGS, updateService: service }));

    await act(async () => {
      buttonByText(/^check for updates$/i).click();
    });
    await flush();
    expect(container.textContent).toContain('Version 0.2.0 is available.');
    expect(container.textContent).toContain('Includes coach improvements and fixes.');

    await act(async () => {
      buttonByText(/download and install v0\.2\.0/i).click();
    });
    await flush();
    expect(container.textContent).toMatch(/downloading and installing version 0\.2\.0/i);
    await act(async () => {
      progressHandler?.({ downloadedBytes: 0, contentLength: 4096 });
      await Promise.resolve();
    });
    await flush();
    expect(container.textContent).toContain('0%');
    await act(async () => {
      progressHandler?.({ downloadedBytes: 2048, contentLength: 4096 });
      await Promise.resolve();
    });
    await flush();
    expect(container.textContent).toContain('50%');
    expect(container.textContent).toContain('2 KB');

    await act(async () => {
      finishInstall?.();
      await Promise.resolve();
    });
    await flush();
    expect(container.textContent).toMatch(/restart battle lens/i);
    const restart = buttonByText(/restart now/i);
    await act(async () => {
      restart.click();
    });
    await flush();
    expect(service.relaunch).toHaveBeenCalledTimes(1);
  });

  it('reports update check and install failures in plain language', async () => {
    const unavailable: UpdateService = {
      check: vi.fn(async () => {
        throw new Error('updates_unavailable');
      }),
      relaunch: vi.fn(async () => {}),
    };
    await mount(h(SettingsAbout, { settings: OFFICIAL_SETTINGS, updateService: unavailable }));
    await act(async () => {
      buttonByText(/^check for updates$/i).click();
    });
    await flush();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'In-app updates are available in the installed desktop app.',
    );

    const failingUpdate: AvailableUpdate = {
      version: '0.2.0',
      currentVersion: CLIENT_VERSION,
      date: null,
      body: null,
      downloadAndInstall: vi.fn(async () => {
        throw new Error('network down');
      }),
      close: vi.fn(async () => {}),
    };
    const networkFailure: UpdateService = {
      check: vi.fn(async () => failingUpdate),
      relaunch: vi.fn(async () => {}),
    };
    const second = h(SettingsAbout, {
      settings: OFFICIAL_SETTINGS,
      updateService: networkFailure,
    });
    await mount(second);
    await act(async () => {
      buttonByText(/^check for updates$/i).click();
    });
    await flush();
    await act(async () => {
      buttonByText(/download and install v0\.2\.0/i).click();
    });
    await flush();
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(
      /could not download or install the update/i,
    );

    await mount(h(SettingsAbout, { settings: OFFICIAL_SETTINGS }));
    await act(async () => {
      buttonByText(/^check for updates$/i).click();
    });
    await flush();
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(
      /available in the installed desktop app/i,
    );

    expect(formatByteCount(512)).toBe('1 KB');
    expect(formatByteCount(2 * 1024 * 1024)).toBe('2.0 MB');
  });

  it('renders the standalone UpdatesPanel with loading, available, and ready states', async () => {
    const close = vi.fn(async () => {});
    const service: UpdateService = {
      check: vi.fn(async () => ({
        version: '0.2.0',
        currentVersion: '0.1.0',
        date: 'not-a-date',
        body: 'Notes',
        downloadAndInstall: vi.fn(async () => {}),
        close,
      })),
      relaunch: vi.fn(async () => {}),
    };
    await mount(h(UpdatesPanel, { clientVersion: '0.1.0', updateService: service }));
    await act(async () => {
      buttonByText(/^check for updates$/i).click();
    });
    await flush();
    expect(container.textContent).toContain('Released not-a-date.');
    await act(async () => {
      buttonByText(/download and install v0\.2\.0/i).click();
    });
    await flush();
    expect(container.querySelector('[role="status"]')?.textContent).toMatch(/finished installing/i);
    expect(close).toHaveBeenCalled();
  });

  it('shows an automatically flagged update with a formatted changelog without rechecking', async () => {
    const update: AvailableUpdate = {
      version: '0.2.0',
      currentVersion: CLIENT_VERSION,
      date: '2026-12-18T12:00:00.000Z',
      body: [
        '### Features',
        '- Added **automatic** update checks with `battlelens` support.',
        '',
        '### Fixes',
        '- Fixed a crash on launch.',
      ].join('\n'),
      downloadAndInstall: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
    };
    const manager: UpdateManager = {
      phase: 'available',
      update,
      message: null,
      downloadedBytes: 0,
      contentLength: null,
      installFinished: false,
      checkForUpdates: vi.fn(async () => {}),
      installUpdate: vi.fn(async () => {}),
      restartApp: vi.fn(async () => {}),
    };
    const check = vi.fn(async () => null);
    await mount(
      h(UpdatesPanel, {
        clientVersion: CLIENT_VERSION,
        updateService: { check, relaunch: vi.fn(async () => {}) },
        updateManager: manager,
      }),
    );
    expect(check).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Version 0.2.0 is available.');
    expect(container.querySelector('.updates-notes h5')?.textContent).toBe('Changelog');
    const headings = [...container.querySelectorAll('.release-note-heading')];
    expect(headings.map((heading) => heading.textContent)).toEqual(['Features', 'Fixes']);
    expect(container.querySelector('.release-note-heading.is-feature')).not.toBeNull();
    expect(container.querySelector('.release-note-heading.is-fix')).not.toBeNull();
    const items = [...container.querySelectorAll('.release-notes-list li')];
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain('Added automatic update checks');
    expect(items[0]?.querySelector('strong')?.textContent).toBe('automatic');
    expect(items[0]?.querySelector('code')?.textContent).toBe('battlelens');
    expect(items[1]?.textContent).toBe('Fixed a crash on launch.');
    expect(container.querySelector('.updates-notes')?.textContent).not.toContain('###');
    expect(update.downloadAndInstall).not.toHaveBeenCalled();
  });
});

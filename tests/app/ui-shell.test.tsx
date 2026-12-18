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

import { AccountMenu } from '../../app/src/components/AccountMenu';
import { ConnectionStatus } from '../../app/src/components/ConnectionStatus';
import { SpeciesSprite } from '../../app/src/components/SpeciesSprite';
import { Lobby } from '../../app/src/screens/Lobby';
import type { AccountSession } from '../../app/src/state/session';
import type { AvailableUpdate, UpdateService } from '../../app/src/state/updater';

function makeSession(overrides: Partial<AccountSession> = {}): AccountSession {
  return {
    username: '',
    credentialKey: '',
    serverUrl: 'wss://sim3.psim.us/showdown/websocket',
    connectionState: 'disconnected',
    sessionId: null,
    conflictNotice: null,
    serverMode: 'official',
    credentialStored: false,
    lastError: null,
    moderationNotice: null,
    moderationBlocked: false,
    advertisedFormatIds: [],
    serverMessages: [],
    ...overrides,
  };
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

let container: HTMLElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  render(null, container);
  container.remove();
  document.body.innerHTML = '';
});

describe('application shell and workflow affordances', () => {
  it('shows only a plain sign-in form when signed out, with no sidebar or navigation', async () => {
    listenMock.mockResolvedValue(() => {});
    invokeMock.mockResolvedValue(null);
    const { AppShell } = await import('../../app/src/main.tsx');
    await act(async () => {
      render(h(AppShell, {}), container);
    });

    // First paint is a neutral loading screen, never a flash of the sign-in buttons.
    const launch = container.querySelector('.launch-shell');
    expect(launch).not.toBeNull();
    expect(launch?.getAttribute('role')).toBe('status');
    expect(launch?.textContent).toContain('Battle Lens');
    expect(container.querySelector('.auth-shell')).toBeNull();
    expect(container.querySelectorAll('button')).toHaveLength(0);

    for (let attempt = 0; attempt < 20 && !container.querySelector('.auth-shell'); attempt += 1) {
      await flush();
    }

    expect(container.querySelector('.launch-shell')).toBeNull();
    expect(container.querySelector('.auth-shell')).not.toBeNull();
    expect(container.querySelector('.app-sidebar')).toBeNull();
    expect(container.querySelector('nav')).toBeNull();
    expect(container.querySelector('.sign-in-panel')).not.toBeNull();
    expect(container.querySelector('input[name="username"]')).not.toBeNull();
    expect(container.querySelector('input[name="password"]')).not.toBeNull();
    const submit = container.querySelector<HTMLButtonElement>('button[type="submit"]');
    expect(submit?.textContent?.trim()).toBe('Sign in');

    const themeToggle = container.querySelector<HTMLButtonElement>('.theme-toggle');
    expect(themeToggle).not.toBeNull();
    expect(themeToggle?.textContent?.trim()).toBe('');
    expect(themeToggle?.getAttribute('aria-label')).toMatch(/color theme/i);
  });

  it('flags an available update in the shell from the automatic boot check', async () => {
    listenMock.mockResolvedValue(() => {});
    invokeMock.mockResolvedValue(null);
    const update: AvailableUpdate = {
      version: '0.2.0',
      currentVersion: '0.1.1',
      date: '2026-12-18T12:00:00.000Z',
      body: '- Added automatic update checks.',
      downloadAndInstall: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
    };
    const service: UpdateService = {
      check: vi.fn(async () => update),
      relaunch: vi.fn(async () => {}),
    };
    const { AppShell } = await import('../../app/src/main.tsx');
    await act(async () => {
      render(h(AppShell, { updateService: service }), container);
    });
    for (let attempt = 0; attempt < 20 && !container.querySelector('.auth-shell'); attempt += 1) {
      await flush();
    }
    expect(service.check).toHaveBeenCalledTimes(1);
    const pill = container.querySelector('.update-available-pill');
    expect(pill?.textContent).toContain('Update 0.2.0 available');
    expect(update.downloadAndInstall).not.toHaveBeenCalled();
  });

  it('puts Sign out in the top-bar account menu', async () => {
    const onSignOut = vi.fn(async () => {});
    await act(async () => {
      render(h(AccountMenu, { username: 'Alice', onSignOut }), container);
    });
    await flush();

    expect(container.querySelector('.nav-button')).toBeNull();
    expect(container.querySelector('[role="menuitem"]')).toBeNull();
    const trigger = container.querySelector<HTMLButtonElement>('.account-menu-trigger')!;
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.textContent).toContain('Alice');

    await act(async () => {
      trigger.click();
    });
    await flush();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const signOutItem = container.querySelector<HTMLButtonElement>('[role="menuitem"]');
    expect(signOutItem?.textContent).toMatch(/sign out/i);

    await act(async () => {
      signOutItem!.click();
    });
    await flush();
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="menuitem"]')).toBeNull();
  });

  it('handles connection status and Reconnect from the top status-bar control', async () => {
    const onReconnect = vi.fn(async () => {});
    await act(async () => {
      render(h(ConnectionStatus, { state: 'connected', onReconnect }), container);
    });
    await flush();
    expect(container.querySelector('button')).toBeNull();
    expect(container.querySelector('.status-pill')).toBeNull();
    expect(container.textContent).not.toContain('Connected');

    await act(async () => {
      render(h(ConnectionStatus, { state: 'disconnected', onReconnect }), container);
    });
    await flush();
    const reconnect = container.querySelector('button.status-pill-reconnect') as HTMLButtonElement;
    expect(reconnect).not.toBeNull();
    expect(reconnect.textContent).toMatch(/disconnected/i);
    expect(reconnect.textContent).toMatch(/reconnect/i);
    await act(async () => {
      reconnect.click();
    });
    await flush();
    expect(onReconnect).toHaveBeenCalledTimes(1);

    await act(async () => {
      render(h(ConnectionStatus, { state: 'disconnected', blocked: true, onReconnect }), container);
    });
    await flush();
    const blockedReconnect = container.querySelector(
      'button.status-pill-reconnect',
    ) as HTMLButtonElement;
    expect(blockedReconnect.disabled).toBe(true);

    await act(async () => {
      render(h(ConnectionStatus, { state: 'reconnecting', onReconnect }), container);
    });
    await flush();
    expect(container.querySelector('button')).toBeNull();
    expect(container.querySelector('.status-pill')?.textContent).toContain('Reconnecting');
  });

  it('loads sprites through the local desktop sprite cache and renders them from blob URLs', async () => {
    const tauriWindow = window as unknown as { __TAURI_INTERNALS__?: unknown };
    const previous = tauriWindow.__TAURI_INTERNALS__;
    tauriWindow.__TAURI_INTERNALS__ = {};
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:sprite-cache-test');
    URL.revokeObjectURL = vi.fn();
    invokeMock.mockResolvedValue({ mime: 'image/png', data: 'eA==', cached: true });
    try {
      await act(async () => {
        render(h(SpeciesSprite, { species: 'Pikachu', class: 'test-sprite' }), container);
      });
      await flush();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(invokeMock).toHaveBeenCalledWith('sprite_cache_fetch', {
        url: expect.stringContaining('https://play.pokemonshowdown.com/sprites/'),
      });
      const image = container.querySelector('img.test-sprite') as HTMLImageElement;
      expect(image).not.toBeNull();
      expect(image.getAttribute('src')).toBe('blob:sprite-cache-test');
    } finally {
      if (previous === undefined) delete tauriWindow.__TAURI_INTERNALS__;
      else tauriWindow.__TAURI_INTERNALS__ = previous;
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it('removes the queue checklist and puts a Start queue button at the bottom right of the lobby', async () => {
    await act(async () => {
      render(
        h(Lobby, {
          session: makeSession({
            username: 'Alice',
            connectionState: 'connected',
            credentialStored: true,
          }),
          advertisedFormatIds: ['gen9monotype'],
          teams: [
            {
              id: 't-preview',
              name: 'Preview Team',
              validation: {
                verdict: 'accepted',
                messages: [],
                checkedAt: '2026-12-17T00:00:00.000Z',
                source: 'local-preview',
              },
              showdownText: '',
            },
          ],
          selectedTeamId: 't-preview',
          queued: false,
          onSelectTeam: vi.fn(),
          onJoinQueue: vi.fn(),
          onCancelQueue: vi.fn(),
        }),
        container,
      );
    });
    await flush();

    expect(container.textContent).not.toContain('Queue checklist');
    expect(container.querySelector('.lobby-summary')).toBeNull();
    expect(container.querySelector('.readiness-list')).toBeNull();

    const actionBar = container.querySelector('.lobby-action-bar') as HTMLElement;
    expect(actionBar).not.toBeNull();
    expect(actionBar.closest('.lobby-main')).not.toBeNull();
    const start = [...actionBar.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Start queue',
    ) as HTMLButtonElement;
    expect(start).toBeTruthy();
    expect(start.disabled).toBe(true);
    expect(actionBar.textContent).not.toMatch(/server-validated team/i);
    expect(actionBar.textContent).not.toMatch(/only a team accepted by the server validator/i);
  });
});

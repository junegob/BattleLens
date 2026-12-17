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
import { SpeciesSprite } from '../../app/src/components/SpeciesSprite';
import { Lobby } from '../../app/src/screens/Lobby';
import type { AccountSession } from '../../app/src/state/session';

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

  it('shows an explicit match-readiness checklist that explains the queue gate', async () => {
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
          onReconnect: vi.fn(),
        }),
        container,
      );
    });
    await flush();

    const checks = [...container.querySelectorAll<HTMLElement>('.readiness-item')];
    expect(checks.map((item) => item.getAttribute('data-check'))).toEqual([
      'account',
      'connection',
      'format',
      'team',
    ]);
    const byId = (id: string) =>
      container.querySelector<HTMLElement>(`.readiness-item[data-check="${id}"]`)!;
    expect(byId('account').classList.contains('is-ready')).toBe(true);
    expect(byId('connection').classList.contains('is-ready')).toBe(true);
    expect(byId('format').classList.contains('is-ready')).toBe(true);
    expect(byId('team').classList.contains('is-blocked')).toBe(true);
    expect(byId('team').textContent).toMatch(/not validated by the server/i);

    const join = [...container.querySelectorAll('button')].find((button) =>
      /join.*queue/i.test(button.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(join.disabled).toBe(true);
  });
});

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
  it('groups navigation by workflow, marks the active screen, and reveals study only in context', async () => {
    listenMock.mockResolvedValue(() => {});
    invokeMock.mockResolvedValue(null);
    const { AppShell } = await import('../../app/src/main.tsx');
    await act(async () => {
      render(h(AppShell, {}), container);
    });
    await flush();

    const groupLabels = [...container.querySelectorAll('.nav-group-label')].map(
      (label) => label.textContent,
    );
    expect(groupLabels).toEqual(['Play', 'Teams', 'Review', 'Account']);

    const navButtons = [...container.querySelectorAll('nav button')] as HTMLButtonElement[];
    expect(navButtons.length).toBeGreaterThanOrEqual(8);
    expect(navButtons.some((button) => button.textContent?.trim() === 'Team study')).toBe(false);

    const teamsButton = navButtons.find((button) => /^Teams$/.test(button.textContent ?? ''))!;
    await act(async () => {
      teamsButton.click();
    });
    await flush();

    const activeButton = container.querySelector<HTMLButtonElement>('nav button.is-active');
    expect(activeButton?.textContent?.trim()).toBe('Teams');
    expect(activeButton?.getAttribute('aria-current')).toBe('page');
    expect(container.textContent).toContain('Saved teams');

    const status = container.querySelector('.topbar-status .status-pill');
    expect(status?.getAttribute('data-connection-state')).toBe('disconnected');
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

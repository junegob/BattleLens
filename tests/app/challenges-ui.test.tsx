// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

import {
  FriendChallenges,
  type FriendChallengesProps,
} from '../../app/src/components/FriendChallenges';
import { Lobby } from '../../app/src/screens/Lobby';
import type { AccountSession } from '../../app/src/state/session';

const SERVER_TEAM = {
  verdict: 'accepted' as const,
  messages: [],
  checkedAt: '2026-12-18T00:00:00.000Z',
  source: 'server' as const,
};

const ADVERTISED_FORMATS = [
  {
    id: 'gen9monotype',
    name: '[Gen 9] Monotype',
    section: 'Swords Dance',
    column: 1,
    flags: {
      preset: false,
      searchShow: true,
      challengeShow: true,
      tournamentShow: true,
      teambuilderLevel: null,
      partner: false,
      bestOfDefault: false,
      teraPreviewDefault: false,
      itemClauseDefault: false,
    },
  },
  {
    id: 'gen9nationaldexmonotype',
    name: '[Gen 9] National Dex Monotype',
    section: 'Swords Dance',
    column: 1,
    flags: {
      preset: false,
      searchShow: false,
      challengeShow: false,
      tournamentShow: true,
      teambuilderLevel: null,
      partner: false,
      bestOfDefault: false,
      teraPreviewDefault: false,
      itemClauseDefault: false,
    },
  },
];

function makeSession(overrides: Partial<AccountSession> = {}): AccountSession {
  return {
    username: 'Bob',
    credentialKey: '',
    serverUrl: 'wss://sim3.psim.us/showdown/websocket',
    connectionState: 'connected',
    sessionId: 'session',
    conflictNotice: null,
    serverMode: 'official',
    credentialStored: true,
    lastError: null,
    moderationNotice: null,
    moderationBlocked: false,
    advertisedFormatIds: ['gen9monotype', 'gen9nationaldexmonotype'],
    advertisedFormats: ADVERTISED_FORMATS,
    serverMessages: [],
    ...overrides,
  };
}

async function flush(): Promise<void> {
  await act(async () => {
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

async function mount(node: ReturnType<typeof h>): Promise<void> {
  await act(async () => {
    render(node, container);
  });
  await flush();
}

function setInputValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function buttonByText(text: string): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === text,
  ) as HTMLButtonElement | undefined;
  if (!button) throw new Error(`button ${text} not found`);
  return button;
}

async function click(element: HTMLElement): Promise<void> {
  await act(async () => {
    element.click();
  });
  await flush();
}

function challengeProps(overrides: Partial<FriendChallengesProps> = {}): FriendChallengesProps {
  return {
    incoming: [],
    outgoing: null,
    advertisedFormats: ADVERTISED_FORMATS,
    formatName: 'Gen 9 Monotype',
    challengeable: true,
    formatAvailable: true,
    isRandomFormat: false,
    selectedTeamName: 'Server Team',
    teamReady: true,
    connected: true,
    blocked: false,
    selfUsername: 'Bob',
    pendingChallengeTarget: null,
    serverError: null,
    recentPlayers: [],
    onRemoveRecentPlayer: vi.fn(async () => {}),
    onToggleFavoriteRecentPlayer: vi.fn(async () => {}),
    onChallenge: vi.fn(async () => ({ ok: true })),
    onAccept: vi.fn(async () => ({ ok: true })),
    onReject: vi.fn(async () => ({ ok: true })),
    onCancel: vi.fn(async () => ({ ok: true })),
    ...overrides,
  };
}

describe('FriendChallenges panel', () => {
  it('sends a challenge in the selected format and reports immediate errors', async () => {
    const onChallenge = vi
      .fn()
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: 'Enter a valid Showdown username.' });
    await mount(h(FriendChallenges, challengeProps({ onChallenge })));

    expect(container.textContent).toContain('Play a friend');
    expect(container.textContent).toContain('Using Gen 9 Monotype with Server Team.');
    const input = container.querySelector('#lobby-challenge-user') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(buttonByText('Challenge player').disabled).toBe(true);

    await act(async () => setInputValue(input, 'Alice'));
    await flush();
    expect(buttonByText('Challenge player').disabled).toBe(false);
    await click(buttonByText('Challenge player'));
    expect(onChallenge).toHaveBeenCalledWith('Alice');
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toBe(
      'Challenge request sent to Alice.',
    );
    expect(input.value).toBe('');

    await act(async () => setInputValue(input, 'Bad-Name'));
    await flush();
    await click(buttonByText('Challenge player'));
    expect(onChallenge).toHaveBeenLastCalledWith('Bad-Name');
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toBe(
      'Enter a valid Showdown username.',
    );
  });

  it('shows recent opponents with favorites for quick rematches and lets players remove entries', async () => {
    const onChallenge = vi.fn(async () => ({ ok: true }));
    const onRemoveRecentPlayer = vi.fn(async () => {});
    const onToggleFavoriteRecentPlayer = vi.fn(async () => {});
    await mount(h(FriendChallenges, challengeProps({ recentPlayers: [] })));
    const emptyRecent = container.querySelector('.challenge-recent') as HTMLElement;
    expect(emptyRecent.textContent).toContain('Recent opponents');
    expect(emptyRecent.textContent).not.toContain('Recent friends');
    expect(emptyRecent.textContent).toContain('will appear here');

    await mount(
      h(
        FriendChallenges,
        challengeProps({
          recentPlayers: [
            { userId: 'alice', name: 'Alice', favorite: false },
            { userId: 'bob', name: 'Bob', favorite: true },
          ],
          onChallenge,
          onRemoveRecentPlayer,
          onToggleFavoriteRecentPlayer,
        }),
      ),
    );
    const items = [...container.querySelectorAll('.recent-player-item')];
    expect(items).toHaveLength(2);
    // Favorites are pinned above non-favorites while keeping their recency order.
    expect(items[0]?.getAttribute('data-user-id')).toBe('bob');
    expect(items[0]?.getAttribute('data-favorite')).toBe('true');
    expect(items[0]?.textContent).toContain('Bob');
    expect(items[1]?.getAttribute('data-user-id')).toBe('alice');
    expect(items[1]?.getAttribute('data-favorite')).toBe('false');

    const challengeAlice = container.querySelector(
      'button[aria-label="Challenge Alice"]',
    ) as HTMLButtonElement;
    expect(challengeAlice).not.toBeNull();
    await click(challengeAlice);
    expect(onChallenge).toHaveBeenCalledWith('Alice');
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toBe(
      'Challenge request sent to Alice.',
    );

    const favoriteAlice = container.querySelector(
      'button[aria-label="Add Alice to favorite opponents"]',
    ) as HTMLButtonElement;
    expect(favoriteAlice).not.toBeNull();
    expect(favoriteAlice.getAttribute('aria-pressed')).toBe('false');
    await click(favoriteAlice);
    expect(onToggleFavoriteRecentPlayer).toHaveBeenCalledWith('alice', true);

    const unfavoriteBob = container.querySelector(
      'button[aria-label="Remove Bob from favorite opponents"]',
    ) as HTMLButtonElement;
    expect(unfavoriteBob).not.toBeNull();
    expect(unfavoriteBob.getAttribute('aria-pressed')).toBe('true');
    await click(unfavoriteBob);
    expect(onToggleFavoriteRecentPlayer).toHaveBeenCalledWith('bob', false);

    const removeBob = container.querySelector(
      'button[aria-label="Remove Bob from recent opponents"]',
    ) as HTMLButtonElement;
    expect(removeBob).not.toBeNull();
    await click(removeBob);
    expect(onRemoveRecentPlayer).toHaveBeenCalledWith('bob');

    await mount(
      h(
        FriendChallenges,
        challengeProps({
          recentPlayers: [{ userId: 'alice', name: 'Alice', favorite: false }],
          challengeable: false,
          formatAvailable: false,
        }),
      ),
    );
    const disabledRecent = container.querySelector(
      'button[aria-label="Challenge Alice"]',
    ) as HTMLButtonElement;
    expect(disabledRecent.disabled).toBe(true);
  });

  it('disables challenges when the format is not challengeable, no team is ready, or disconnected', async () => {
    await mount(
      h(
        FriendChallenges,
        challengeProps({
          challengeable: false,
          formatName: 'National Dex Monotype',
          isRandomFormat: false,
          teamReady: false,
          selectedTeamName: null,
        }),
      ),
    );
    expect(container.querySelector('#lobby-challenge-hint')?.textContent).toContain(
      'not challengeable on this server',
    );
    expect(buttonByText('Challenge player').disabled).toBe(true);

    await mount(
      h(
        FriendChallenges,
        challengeProps({
          isRandomFormat: false,
          teamReady: false,
          selectedTeamName: null,
        }),
      ),
    );
    expect(container.querySelector('#lobby-challenge-hint')?.textContent).toContain(
      'Select a server-validated team for Gen 9 Monotype',
    );
    expect(buttonByText('Challenge player').disabled).toBe(true);

    await mount(
      h(
        FriendChallenges,
        challengeProps({
          connected: false,
        }),
      ),
    );
    expect(container.querySelector('#lobby-challenge-hint')?.textContent).toContain(
      'Sign in and connect',
    );
    expect(buttonByText('Challenge player').disabled).toBe(true);

    await mount(
      h(
        FriendChallenges,
        challengeProps({
          isRandomFormat: true,
          selectedTeamName: null,
          formatName: 'Random Battle',
        }),
      ),
    );
    expect(container.textContent).toContain('Using Random Battle with a random team.');
    const input = container.querySelector('#lobby-challenge-user') as HTMLInputElement;
    await act(async () => setInputValue(input, 'Alice'));
    await flush();
    expect(buttonByText('Challenge player').disabled).toBe(false);
  });

  it('copies a one-click Battle Lens challenge link for the signed-in player', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    await mount(h(FriendChallenges, challengeProps({ selfUsername: 'Bob' })));
    const copy = buttonByText('Copy link');
    expect(copy.getAttribute('aria-label')).toBe('Copy challenge link');
    expect(copy.disabled).toBe(false);
    await click(copy);
    expect(writeText).toHaveBeenCalledWith('battlelens://challenge/Bob');
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toBe(
      'Copied challenge link.',
    );

    await mount(h(FriendChallenges, challengeProps({ selfUsername: '' })));
    expect(buttonByText('Copy link').disabled).toBe(true);
  });

  it('shows a pending challenge link while waiting for a connected session', async () => {
    await mount(
      h(
        FriendChallenges,
        challengeProps({
          pendingChallengeTarget: 'Alice',
          connected: false,
        }),
      ),
    );
    const pending = container.querySelector('.challenge-pending-link') as HTMLElement;
    expect(pending).not.toBeNull();
    expect(pending.textContent).toContain('Alice');
    expect(pending.textContent).toContain('Sign in and connect');
  });

  it('renders incoming challenges with format labels, accept/reject actions, and server errors', async () => {
    const onAccept = vi.fn(async () => ({ ok: true }));
    const onReject = vi.fn(async () => ({ ok: false, error: 'Challenge expired.' }));
    await mount(
      h(
        FriendChallenges,
        challengeProps({
          incoming: [
            { from: 'alice', fromName: 'Alice', format: 'gen9monotype' },
            { from: 'carol', fromName: 'Carol', format: 'gen9ou' },
          ],
          onAccept,
          onReject,
        }),
      ),
    );
    const items = [...container.querySelectorAll('.challenge-item')];
    expect(items).toHaveLength(2);
    expect(items[0]?.getAttribute('data-from')).toBe('alice');
    expect(items[0]?.textContent).toContain('Alice challenged you to');
    expect(items[0]?.textContent).toContain('Gen 9 Monotype');
    expect(items[1]?.textContent).toContain('Carol');
    expect(items[1]?.textContent).toContain('OU');

    const acceptButtons = [...container.querySelectorAll('button')].filter(
      (button) => button.textContent?.trim() === 'Accept challenge',
    ) as HTMLButtonElement[];
    await click(acceptButtons[0]!);
    expect(onAccept).toHaveBeenCalledWith('alice');
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toBe(
      'Challenge accepted. Starting battle...',
    );

    const rejectButtons = [...container.querySelectorAll('button')].filter(
      (button) => button.textContent?.trim() === 'Reject',
    ) as HTMLButtonElement[];
    await click(rejectButtons[1]!);
    expect(onReject).toHaveBeenCalledWith('carol');
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toBe('Challenge expired.');

    await mount(
      h(
        FriendChallenges,
        challengeProps({
          serverError: "The user 'Alice' is not accepting challenges right now.",
        }),
      ),
    );
    const alert = container.querySelector('.lobby-room-feedback[role="alert"]');
    expect(alert?.textContent).toBe("The user 'Alice' is not accepting challenges right now.");
  });

  it('shows an outgoing challenge with cancel and blocks starting another until cancelled', async () => {
    const onCancel = vi.fn(async () => ({ ok: true }));
    await mount(
      h(
        FriendChallenges,
        challengeProps({
          outgoing: { to: 'alice', toName: 'Alice', format: 'gen9monotype' },
          onCancel,
        }),
      ),
    );
    const outgoing = container.querySelector('.challenge-outgoing') as HTMLElement;
    expect(outgoing).not.toBeNull();
    expect(outgoing.textContent).toContain('Alice');
    expect(outgoing.textContent).toContain('Gen 9 Monotype');
    expect(buttonByText('Challenge player').disabled).toBe(true);
    expect(container.querySelector('#lobby-challenge-hint')?.textContent).toContain(
      'Cancel your pending challenge',
    );

    await click(buttonByText('Cancel challenge'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('renders inside the Lobby when challenge props are provided', async () => {
    await mount(
      h(Lobby, {
        session: makeSession(),
        advertisedFormatIds: ['gen9monotype'],
        advertisedFormats: ADVERTISED_FORMATS,
        teams: [
          {
            id: 't-server',
            name: 'Server Team',
            format: 'gen9monotype',
            validation: SERVER_TEAM,
            packedTeam: 'P2',
            showdownText: '',
          },
        ],
        selectedTeamId: 't-server',
        selectedFormatId: 'gen9monotype',
        queued: false,
        onSelectTeam: vi.fn(),
        onJoinQueue: vi.fn(async () => {}),
        onCancelQueue: vi.fn(async () => {}),
        challenges: challengeProps(),
      }),
    );
    expect(container.querySelector('.lobby-challenges')).not.toBeNull();
    expect(container.querySelector('.lobby-challenges')?.textContent).toContain('Play a friend');
  });
});

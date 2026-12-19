import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

import { getAbility, getItem, getMove } from '../../coach/src/dex';
import { parseAdvertisedFormats } from '../../coach/src/protocol/stream';
import {
  createSetForSpecies,
  updateEv,
  updateIv,
  updateNature,
} from '../../teambuilder/src/set-editor';
import { Battle, BattleHeaderInfo } from '../../app/src/screens/Battle';
import { Lobby } from '../../app/src/screens/Lobby';
import { SignIn } from '../../app/src/screens/SignIn';
import { BattleStore, type BattleHistoryStorage } from '../../app/src/state/battle';
import { createSettingsStore } from '../../app/src/state/settings';
import type { AccountSession } from '../../app/src/state/session';

function memoryStorage(): BattleHistoryStorage {
  const files = new Map<string, string>();
  return {
    async read(path: string) {
      return files.get(path) ?? null;
    },
    async write(path: string, contents: string) {
      files.set(path, contents);
    },
  };
}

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

const SERVER_TEAM = {
  verdict: 'accepted' as const,
  messages: [],
  checkedAt: '2026-12-17T00:00:00.000Z',
  source: 'server' as const,
};

const PREVIEW_TEAM = {
  verdict: 'accepted' as const,
  messages: [],
  checkedAt: '2026-12-17T00:00:00.000Z',
  source: 'local-preview' as const,
};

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

function setInputValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('SignIn screen (FR-001-FR-003, FR-045)', () => {
  it('renders empty (signed-out), loading, error, and populated (signed-in) states', async () => {
    const onSignIn = vi.fn(async () => {});
    await mount(h(SignIn, { session: makeSession(), onSignIn, onSignOut: vi.fn() }));
    expect(container.querySelector('.state-empty')).not.toBeNull();
    expect(container.textContent).toMatch(/not signed in|no saved session/i);
    const username = container.querySelector('input[name="username"]') as HTMLInputElement;
    const password = container.querySelector('input[name="password"]') as HTMLInputElement;
    expect(username).not.toBeNull();
    expect(password).not.toBeNull();
    expect(password.type).toBe('password');
    expect(container.querySelector('label[for="signin-username"]')?.textContent).toMatch(
      /username/i,
    );
    expect(container.querySelector('label[for="signin-password"]')?.textContent).toMatch(
      /password/i,
    );
    // Typing a username must not fabricate a saved-account block or change panel width.
    await act(async () => {
      setInputValue(username, 'junegob');
    });
    await flush();
    expect(container.querySelector('.saved-session-panel')).toBeNull();
    expect(container.querySelector('.state-empty')).not.toBeNull();
    expect(container.textContent).not.toContain('Saved account');
    const signInCss = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    const signInScreenRule = /\.sign-in-screen\s*\{[^}]*\}/s.exec(signInCss)?.[0] ?? '';
    expect(signInScreenRule).toContain('width: 100%');
    expect(signInScreenRule).toContain('max-width: 23rem');

    await mount(h(SignIn, { session: makeSession(), onSignIn, onSignOut: vi.fn(), loading: true }));
    expect(container.querySelector('[role="status"]')?.textContent).toMatch(/signing in/i);

    await mount(
      h(SignIn, {
        session: makeSession({ lastError: 'The username or password is incorrect.' }),
        onSignIn,
        onSignOut: vi.fn(),
        error: 'The username or password is incorrect.',
      }),
    );
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      'The username or password is incorrect.',
    );
    expect(container.textContent).not.toContain('super-secret-pw');

    const signedIn = makeSession({
      username: 'Alice',
      connectionState: 'connected',
      sessionId: 'session-1',
      credentialKey: 'Battle Lens:sim3.psim.us:Alice',
      credentialStored: true,
    });
    const onSignOut = vi.fn(async () => {});
    await mount(h(SignIn, { session: signedIn, onSignIn, onSignOut }));
    expect(container.textContent).toContain('Alice');
    expect(container.textContent).toMatch(/signed in/i);
    expect(container.textContent).not.toMatch(/Connection:/i);
    expect(container.textContent).toContain('Credential saved');
    expect(container.querySelector('.state-empty')).toBeNull();
  });

  it('submits via keyboard form controls, never echoes the password, and offers sign-out controls', async () => {
    const onSignIn = vi.fn(async () => {});
    const onSignOut = vi.fn(async () => {});

    await mount(
      h(SignIn, {
        session: makeSession({
          username: 'Alice',
          connectionState: 'disconnected',
          credentialStored: true,
          lastError: 'Could not reach the Pokémon Showdown server.',
        }),
        onSignIn,
        onSignOut,
      }),
    );

    const username = container.querySelector('input[name="username"]') as HTMLInputElement;
    const password = container.querySelector('input[name="password"]') as HTMLInputElement;
    await act(async () => {
      username.focus();
      setInputValue(username, 'Alice');
      setInputValue(password, 'super-secret-pw');
    });
    await flush();
    expect(document.activeElement).toBe(username);

    const form = container.querySelector('form') as HTMLFormElement;
    expect(form).not.toBeNull();
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();
    expect(onSignIn).toHaveBeenCalledWith('Alice', 'super-secret-pw');
    expect(container.textContent).not.toContain('super-secret-pw');

    // Signed-in populated state offers sign-out; connection controls live in the top status bar.
    await mount(
      h(SignIn, {
        session: makeSession({
          username: 'Alice',
          connectionState: 'connected',
          credentialStored: true,
        }),
        onSignIn,
        onSignOut,
      }),
    );
    const signOutButton = [...container.querySelectorAll('button')].find((button) =>
      /sign out/i.test(button.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(signOutButton).toBeTruthy();
    signOutButton.focus();
    expect(document.activeElement).toBe(signOutButton);
    await act(async () => {
      signOutButton.click();
    });
    await flush();
    expect(onSignOut).toHaveBeenCalledTimes(1);

    await mount(
      h(SignIn, {
        session: makeSession({
          username: 'Alice',
          connectionState: 'disconnected',
          credentialStored: true,
        }),
        onSignIn,
        onSignOut,
      }),
    );
    expect(
      [...container.querySelectorAll('button')].some((button) =>
        /reconnect/i.test(button.textContent ?? ''),
      ),
    ).toBe(false);
    expect(container.textContent).not.toMatch(/Connection:/i);
    expect(container.querySelector('.saved-session-panel')?.textContent).toContain(
      'Saved account: Alice',
    );
    const savedUsername = container.querySelector('input[name="username"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(savedUsername, 'Bob');
    });
    await flush();
    expect(container.querySelector('.saved-session-panel')?.textContent).toContain(
      'Saved account: Alice',
    );
  });
});

describe('SignIn moderation handling', () => {
  it('blocks sign-in controls during moderation but still offers sign-out', async () => {
    const notice = 'You are locked from the Monotype ladder for 30 minutes.';
    const onSignIn = vi.fn(async () => {});
    const onSignOut = vi.fn(async () => {});
    await mount(
      h(SignIn, {
        session: makeSession({
          username: 'Alice',
          connectionState: 'disconnected',
          credentialStored: true,
          moderationNotice: notice,
          moderationBlocked: true,
        }),
        onSignIn,
        onSignOut,
      }),
    );
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(notice);
    const username = container.querySelector('input[name="username"]') as HTMLInputElement;
    const password = container.querySelector('input[name="password"]') as HTMLInputElement;
    expect(username.disabled).toBe(true);
    expect(password.disabled).toBe(true);
    const signOutButton = [...container.querySelectorAll('button')].find((button) =>
      /sign out/i.test(button.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(signOutButton).toBeTruthy();
    expect(signOutButton.disabled).toBe(false);
    await act(async () => {
      signOutButton.click();
    });
    await flush();
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(onSignIn).not.toHaveBeenCalled();
  });
});

describe('Lobby screen (FR-004, FR-007, FR-014, FR-045)', () => {
  const teams = [
    { id: 't-preview', name: 'Preview Team', validation: PREVIEW_TEAM, packedTeam: 'P1' },
    { id: 't-server', name: 'Server Team', validation: SERVER_TEAM, packedTeam: 'P2' },
  ];

  it('renders loading, empty, error, and populated states', async () => {
    const baseProps = {
      session: makeSession({
        username: 'Alice',
        connectionState: 'connected',
        credentialStored: true,
      }),
      advertisedFormatIds: ['gen9monotype'],
      teams,
      selectedTeamId: 't-server',
      queued: false,
      onSelectTeam: vi.fn(),
      onJoinQueue: vi.fn(async () => {}),
      onCancelQueue: vi.fn(async () => {}),
    };

    await mount(h(Lobby, { ...baseProps, loading: true }));
    expect(container.querySelector('[role="status"]')?.textContent).toMatch(/loading/i);

    await mount(h(Lobby, { ...baseProps, teams: [] }));
    expect(container.querySelector('.state-empty')).not.toBeNull();
    expect(container.textContent).toMatch(/no saved teams/i);

    await mount(h(Lobby, { ...baseProps, error: 'Could not read saved teams.' }));
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      'Could not read saved teams.',
    );

    await mount(h(Lobby, baseProps));
    expect(container.textContent).toContain('Server Team');
    expect(container.textContent).toContain('Preview Team');
    expect(container.textContent).toContain('Preview (not final)');
    expect(container.textContent).not.toContain('Ready to search');
    expect(container.querySelector('.queue-ready-note')).toBeNull();
    const start = [...container.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Start queue',
    ) as HTMLButtonElement;
    expect(start.disabled).toBe(false);
  });

  it('shows all six party sprites for each saved team in the lobby', async () => {
    const members = ['Pelipper', 'Barraskewda', 'Greninja', 'Toxapex', 'Gyarados', 'Blastoise'].map(
      (species, index) => ({ species, shiny: index === 0 }),
    );
    await mount(
      h(Lobby, {
        session: makeSession({ username: 'Alice', connectionState: 'connected' }),
        advertisedFormatIds: ['gen9monotype'],
        teams: [
          {
            id: 't-six',
            name: 'Water Squad',
            format: 'gen9monotype',
            sharedType: 'Water',
            validation: SERVER_TEAM,
            members,
          },
        ],
        selectedTeamId: 't-six',
        queued: false,
        onSelectTeam: vi.fn(),
        onJoinQueue: vi.fn(async () => {}),
        onCancelQueue: vi.fn(async () => {}),
      }),
    );
    const strip = container.querySelector('.team-option-sprites') as HTMLElement;
    expect(strip).not.toBeNull();
    expect(strip.getAttribute('aria-label')).toContain(
      'Pelipper, Barraskewda, Greninja, Toxapex, Gyarados, Blastoise',
    );
    const sprites = [...strip.querySelectorAll('img.team-option-sprite-img')];
    expect(sprites).toHaveLength(6);
    expect(strip.querySelectorAll('.team-option-sprite')).toHaveLength(6);
  });

  it('offers an edit shortcut for saved teams unless editing is locked', async () => {
    const onEditTeam = vi.fn();
    const baseProps = {
      session: makeSession({ username: 'Alice', connectionState: 'connected' }),
      advertisedFormatIds: ['gen9monotype'],
      teams,
      selectedTeamId: 't-server',
      queued: false,
      onSelectTeam: vi.fn(),
      onJoinQueue: vi.fn(async () => {}),
      onCancelQueue: vi.fn(async () => {}),
      onEditTeam,
    };
    await mount(h(Lobby, baseProps));
    const editServer = container.querySelector(
      'button[aria-label="Edit Server Team"]',
    ) as HTMLButtonElement;
    expect(editServer).not.toBeNull();
    expect(editServer.disabled).toBe(false);
    expect(editServer.title).toBe('Edit Server Team');
    await act(async () => {
      editServer.click();
    });
    expect(onEditTeam).toHaveBeenCalledWith('t-server');

    onEditTeam.mockClear();
    await mount(h(Lobby, { ...baseProps, queued: true }));
    const queuedEdit = container.querySelector(
      'button[aria-label="Edit Server Team"]',
    ) as HTMLButtonElement;
    expect(queuedEdit.disabled).toBe(true);
    expect(queuedEdit.title).toMatch(/disabled/i);
    await act(async () => {
      queuedEdit.click();
    });
    expect(onEditTeam).not.toHaveBeenCalled();
  });

  it('enforces the exact queue gate and requires explicit join/cancel actions', async () => {
    const onJoinQueue = vi.fn(async () => {});
    const onSelectTeam = vi.fn();
    const onCancelQueue = vi.fn(async () => {});

    await mount(
      h(Lobby, {
        session: makeSession({ username: 'Alice', connectionState: 'connected' }),
        advertisedFormatIds: ['gen9monotype'],
        teams,
        selectedTeamId: 't-preview',
        queued: false,
        onSelectTeam,
        onJoinQueue,
        onCancelQueue,
      }),
    );

    const previewRadio = container.querySelector('input[value="t-preview"]') as HTMLInputElement;
    expect(previewRadio).not.toBeNull();
    await act(async () => {
      previewRadio.click();
    });
    await flush();
    expect(onSelectTeam).toHaveBeenCalledWith('t-preview');

    const joinButton = [...container.querySelectorAll('button')].find((button) =>
      /start queue/i.test(button.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(joinButton).toBeTruthy();
    expect(joinButton.disabled).toBe(true);
    expect(container.textContent).not.toContain(
      'Select a server-validated team and make sure this format is available to start the queue.',
    );
    expect(container.textContent).not.toContain(
      'Preview (not final): only a team accepted by the server validator can start the queue.',
    );
    await act(async () => {
      joinButton.click();
    });
    await flush();
    expect(onJoinQueue).not.toHaveBeenCalled();

    await mount(
      h(Lobby, {
        session: makeSession({ username: 'Alice', connectionState: 'connected' }),
        advertisedFormatIds: ['gen9monotype'],
        teams,
        selectedTeamId: 't-server',
        queued: false,
        onSelectTeam,
        onJoinQueue,
        onCancelQueue,
      }),
    );
    const enabledJoin = [...container.querySelectorAll('button')].find((button) =>
      /start queue/i.test(button.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(enabledJoin.disabled).toBe(false);
    enabledJoin.focus();
    expect(document.activeElement).toBe(enabledJoin);
    await act(async () => {
      enabledJoin.click();
    });
    await flush();
    expect(onJoinQueue).toHaveBeenCalledWith('t-server');

    await mount(
      h(Lobby, {
        session: makeSession({ username: 'Alice', connectionState: 'connected' }),
        advertisedFormatIds: ['gen9monotype'],
        teams,
        selectedTeamId: 't-server',
        queued: true,
        onSelectTeam,
        onJoinQueue,
        onCancelQueue,
      }),
    );
    expect(container.textContent).toMatch(/queued|searching/i);
    const cancelButton = [...container.querySelectorAll('button')].find((button) =>
      /cancel queue/i.test(button.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(cancelButton).not.toBeNull();
    await act(async () => {
      cancelButton.click();
    });
    await flush();
    expect(onCancelQueue).toHaveBeenCalledTimes(1);
  });

  it('supports other advertised formats and random formats that need no saved team', async () => {
    const onSelectFormat = vi.fn();
    const onJoinQueue = vi.fn(async () => {});
    await mount(
      h(Lobby, {
        session: makeSession({ username: 'Alice', connectionState: 'connected' }),
        advertisedFormatIds: ['gen9ou', 'gen9randombattle'],
        selectedFormatId: 'gen9ou',
        teams: [
          {
            id: 't-ou',
            name: 'OU Team',
            format: 'gen9ou',
            validation: SERVER_TEAM,
            showdownText: '',
          },
        ],
        selectedTeamId: 't-ou',
        queued: false,
        onSelectTeam: vi.fn(),
        onSelectFormat,
        onJoinQueue,
        onCancelQueue: vi.fn(async () => {}),
      }),
    );
    expect(container.textContent).toContain('Queue for OU');
    expect(container.textContent).not.toContain('Server advertises OU');
    expect(container.querySelector('.format-ready')).toBeNull();
    const formatInput = container.querySelector(
      'input[role="combobox"][aria-label="Game format"]',
    ) as HTMLInputElement;
    expect(formatInput).not.toBeNull();
    expect(formatInput.value).toBe('OU');
    await act(async () => {
      formatInput.click();
    });
    await flush();
    expect(
      [...container.querySelectorAll('.searchable-select-option')].map((option) =>
        option.getAttribute('data-value'),
      ),
    ).toEqual(['gen9ou', 'gen9randombattle']);
    await act(async () => setInputValue(formatInput, 'random'));
    await flush();
    const randomOption = container.querySelector(
      '.searchable-select-option[data-value="gen9randombattle"]',
    ) as HTMLButtonElement;
    expect(randomOption).not.toBeNull();
    expect(container.querySelector('.searchable-select-option[data-value="gen9ou"]')).toBeNull();
    await act(async () => {
      randomOption.click();
    });
    await flush();
    expect(onSelectFormat).toHaveBeenCalledWith('gen9randombattle');
    const join = [...container.querySelectorAll('button')].find((button) =>
      /start queue/i.test(button.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(join.disabled).toBe(false);
    await act(async () => {
      join.click();
    });
    await flush();
    expect(onJoinQueue).toHaveBeenCalledWith('t-ou');

    await mount(
      h(Lobby, {
        session: makeSession({ username: 'Alice', connectionState: 'connected' }),
        advertisedFormatIds: ['gen9ou', 'gen9randombattle'],
        selectedFormatId: 'gen9randombattle',
        teams: [],
        selectedTeamId: null,
        queued: false,
        onSelectTeam: vi.fn(),
        onSelectFormat,
        onJoinQueue,
        onCancelQueue: vi.fn(async () => {}),
      }),
    );
    expect(container.textContent).toContain('Queue for Random Battle');
    expect(container.textContent).toMatch(/random format/i);
    expect(container.textContent).not.toContain('No saved teams');
    const randomJoin = [...container.querySelectorAll('button')].find((button) =>
      /start queue/i.test(button.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(randomJoin.disabled).toBe(false);
    await act(async () => {
      randomJoin.click();
    });
    await flush();
    expect(onJoinQueue).toHaveBeenLastCalledWith(null);
  });

  it('groups advertised modes by server section and generation, including server-only modes', async () => {
    const advertisedFormats = parseAdvertisedFormats(
      [
        ',1',
        'Featured Tiers',
        '[Gen 9] Monotype',
        '[Gen 9] OU',
        ',1',
        'S/V Singles',
        '[Gen 9] Random Battle,#',
        ',2',
        'S/V Doubles',
        '[Gen 9] Doubles OU',
        ',2',
        'Past Gens OU',
        '[Gen 8] OU',
        ',3',
        'Champions',
        '[Champions] Random Battle,#',
      ].join('|'),
    );
    const advertisedFormatIds = advertisedFormats.map((format) => format.id);
    const onSelectFormat = vi.fn();
    const onJoinQueue = vi.fn(async () => {});
    await mount(
      h(Lobby, {
        session: makeSession({ username: 'Alice', connectionState: 'connected' }),
        advertisedFormatIds,
        advertisedFormats,
        selectedFormatId: 'championsrandombattle',
        teams: [],
        selectedTeamId: null,
        queued: false,
        onSelectTeam: vi.fn(),
        onSelectFormat,
        onJoinQueue,
        onCancelQueue: vi.fn(async () => {}),
      }),
    );
    expect(container.textContent).toContain('Queue for [Champions] Random Battle');
    expect(container.textContent).toMatch(/random format/i);
    const start = [...container.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Start queue',
    ) as HTMLButtonElement;
    expect(start.disabled).toBe(false);
    await act(async () => {
      start.click();
    });
    await flush();
    expect(onJoinQueue).toHaveBeenLastCalledWith(null);

    const formatInput = container.querySelector(
      'input[role="combobox"][aria-label="Game format"]',
    ) as HTMLInputElement;
    await act(async () => {
      formatInput.click();
    });
    await flush();
    expect(container.querySelectorAll('.format-picker-column')).toHaveLength(3);
    expect(
      [...container.querySelectorAll('.format-picker-section-title')].map(
        (heading) => heading.textContent,
      ),
    ).toEqual(['Featured Tiers', 'S/V Singles', 'S/V Doubles', 'Past Gens OU', 'Champions']);
    const optionValues = () =>
      [...container.querySelectorAll('.searchable-select-option')].map((option) =>
        option.getAttribute('data-value'),
      );
    expect(optionValues()).toEqual([
      'gen9monotype',
      'gen9ou',
      'gen9randombattle',
      'gen9doublesou',
      'gen8ou',
      'championsrandombattle',
    ]);

    const gen9Button = [...container.querySelectorAll('.format-picker-gen-button')].find(
      (button) => button.textContent?.trim() === 'Gen 9',
    ) as HTMLButtonElement;
    expect(gen9Button).toBeTruthy();
    await act(async () => {
      gen9Button.click();
    });
    await flush();
    expect(optionValues()).toEqual(['gen9monotype', 'gen9ou', 'gen9randombattle', 'gen9doublesou']);
    await act(async () => {
      gen9Button.click();
    });
    await flush();
    expect(optionValues()).toHaveLength(6);

    await act(async () => setInputValue(formatInput, 'past gens'));
    await flush();
    expect(optionValues()).toEqual(['gen8ou']);
    const gen8Option = container.querySelector(
      '.searchable-select-option[data-value="gen8ou"]',
    ) as HTMLButtonElement;
    await act(async () => {
      gen8Option.click();
    });
    await flush();
    expect(onSelectFormat).toHaveBeenCalledWith('gen8ou');
  });

  it('lets the player favorite and unfavorite formats in the format picker', async () => {
    const onToggleFavoriteFormat = vi.fn();
    await mount(
      h(Lobby, {
        session: makeSession({ username: 'Alice', connectionState: 'connected' }),
        advertisedFormatIds: ['gen9monotype', 'gen9ou'],
        selectedFormatId: 'gen9monotype',
        favoriteFormatIds: ['gen9ou'],
        onToggleFavoriteFormat,
        teams: [],
        selectedTeamId: null,
        queued: false,
        onSelectTeam: vi.fn(),
        onJoinQueue: vi.fn(async () => {}),
        onCancelQueue: vi.fn(async () => {}),
      }),
    );
    const formatInput = container.querySelector(
      'input[role="combobox"][aria-label="Game format"]',
    ) as HTMLInputElement;
    await act(async () => {
      formatInput.click();
    });
    await flush();
    const favorites = container.querySelector('.format-picker-favorites') as HTMLElement;
    expect(favorites).not.toBeNull();
    expect(favorites.textContent).toContain('Favorites');
    expect(favorites.querySelector('[data-value="gen9ou"]')).not.toBeNull();
    // Favorited formats are lifted into the Favorites section rather than repeated below.
    expect(
      container.querySelectorAll('.searchable-select-option[data-value="gen9ou"]'),
    ).toHaveLength(1);
    const removeStar = container.querySelector(
      'button[aria-label="Remove OU from favorites"]',
    ) as HTMLButtonElement;
    expect(removeStar).not.toBeNull();
    expect(removeStar.getAttribute('aria-pressed')).toBe('true');
    await act(async () => {
      removeStar.click();
    });
    await flush();
    expect(onToggleFavoriteFormat).toHaveBeenCalledWith('gen9ou');
    const addStar = container.querySelector(
      'button[aria-label="Add Gen 9 Monotype to favorites"]',
    ) as HTMLButtonElement;
    expect(addStar).not.toBeNull();
    await act(async () => {
      addStar.click();
    });
    await flush();
    expect(onToggleFavoriteFormat).toHaveBeenLastCalledWith('gen9monotype');
    // The picker stays open after toggling a favorite.
    expect(container.querySelector('.format-picker-menu')).not.toBeNull();
  });

  it('shows format unavailable from the advertised list without queueing another format, and surfaces moderation', async () => {
    const onJoinQueue = vi.fn(async () => {});
    const onCancelQueue = vi.fn(async () => {});

    await mount(
      h(Lobby, {
        session: makeSession({ username: 'Alice', connectionState: 'connected' }),
        advertisedFormatIds: ['gen9ou', 'randombattle'],
        teams,
        selectedTeamId: 't-server',
        queued: false,
        onSelectTeam: vi.fn(),
        onJoinQueue,
        onCancelQueue,
      }),
    );
    expect(container.textContent).toMatch(/gen 9 monotype is not available/i);
    const joinButton = [...container.querySelectorAll('button')].find((button) =>
      /start queue/i.test(button.textContent ?? ''),
    ) as HTMLButtonElement | undefined;
    if (joinButton) {
      expect(joinButton.disabled).toBe(true);
      await act(async () => {
        joinButton.click();
      });
      await flush();
    }
    expect(onJoinQueue).not.toHaveBeenCalled();

    const notice = 'You are locked from the Monotype ladder for 30 minutes.';
    await mount(
      h(Lobby, {
        session: makeSession({
          username: 'Alice',
          connectionState: 'connected',
          moderationNotice: notice,
          moderationBlocked: true,
        }),
        advertisedFormatIds: ['gen9monotype'],
        teams,
        selectedTeamId: 't-server',
        queued: false,
        onSelectTeam: vi.fn(),
        onJoinQueue,
        onCancelQueue,
      }),
    );
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(notice);
    const blockedJoin = [...container.querySelectorAll('button')].find((button) =>
      /start queue/i.test(button.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(blockedJoin.disabled).toBe(true);

    await mount(
      h(Lobby, {
        session: makeSession({
          username: 'Alice',
          connectionState: 'disconnected',
          credentialStored: true,
        }),
        advertisedFormatIds: [],
        teams,
        selectedTeamId: 't-server',
        queued: false,
        onSelectTeam: vi.fn(),
        onJoinQueue,
        onCancelQueue,
      }),
    );
    expect(container.querySelector('.recovery-panel')).toBeNull();
    expect(
      [...container.querySelectorAll('button')].some((button) =>
        /reconnect/i.test(button.textContent ?? ''),
      ),
    ).toBe(false);
    expect(container.textContent).toMatch(/sign in, connect/i);

    // Moderation block keeps the notice visible in the Lobby.
    const blockedNotice = 'Your account is locked from ladder play.';
    await mount(
      h(Lobby, {
        session: makeSession({
          username: 'Alice',
          connectionState: 'disconnected',
          credentialStored: true,
          moderationNotice: blockedNotice,
          moderationBlocked: true,
        }),
        advertisedFormatIds: [],
        teams,
        selectedTeamId: 't-server',
        queued: false,
        onSelectTeam: vi.fn(),
        onJoinQueue,
        onCancelQueue,
      }),
    );
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(blockedNotice);
    expect(
      [...container.querySelectorAll('button')].some((button) =>
        /reconnect/i.test(button.textContent ?? ''),
      ),
    ).toBe(false);
  });
});

const OWN_POKEMON =
  '"side":{"id":"p1","name":"Alice","pokemon":[' +
  '{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":true},' +
  '{"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Blastoise","details":"Blastoise, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Venusaur","details":"Venusaur, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Snorlax","details":"Snorlax, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Dragonite","details":"Dragonite, M","condition":"100/100","moves":[],"active":false}]}';

const ACTIVE_REQUEST =
  `|request|{${OWN_POKEMON},"active":[{"moves":[` +
  '{"move":"Thunderbolt","id":"thunderbolt","pp":24,"maxpp":24,"disabled":false},' +
  '{"move":"Surf","id":"surf","pp":15,"maxpp":15,"disabled":true}]}]}';

const FORCED_SWITCH_REQUEST = `|request|{${OWN_POKEMON},"forceSwitch":[true]}`;

const PREVIEW_REQUEST =
  '|request|{"teamPreview":true,"side":{"id":"p1","name":"Alice","pokemon":[' +
  '{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":true},' +
  '{"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Blastoise","details":"Blastoise, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Venusaur","details":"Venusaur, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Snorlax","details":"Snorlax, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Dragonite","details":"Dragonite, M","condition":"100/100","moves":[],"active":false}]}}';

function battleStream(body: string, battleId = 'battle-gen9monotype-1234'): string {
  return [
    `>${battleId}`,
    '|player|p1|Alice|1|',
    '|player|p2|Bob|2|',
    '|teamsize|p1|6',
    '|teamsize|p2|6',
    '|gametype|singles',
    '|gen|9',
    '|tier|[Gen 9] Monotype',
    '|clearpoke',
    '|poke|p1|Pikachu, M|',
    '|poke|p1|Charizard, M|',
    '|poke|p1|Blastoise, M|',
    '|poke|p1|Venusaur, M|',
    '|poke|p1|Snorlax, M|',
    '|poke|p1|Dragonite, M|',
    '|poke|p2|Gyarados, M|',
    '|poke|p2|Vaporeon, M|',
    '|poke|p2|Toxapex, M|',
    '|poke|p2|Ferrothorn, M|',
    '|poke|p2|Slowbro, M|',
    '|poke|p2|Keldeo, M|',
    '|start',
    '|switch|p1a: Pikachu|Pikachu, M|100/100',
    '|switch|p2a: Gyarados|Gyarados, M|100/100',
    '|turn|1',
    body,
  ].join('\n');
}

const PREVIEW_STREAM = [
  '>battle-gen9monotype-1234',
  '|player|p1|Alice|1|',
  '|player|p2|Bob|2|',
  '|teamsize|p1|6',
  '|teamsize|p2|6',
  '|gametype|singles',
  '|gen|9',
  '|tier|[Gen 9] Monotype',
  '|clearpoke',
  '|poke|p1|Pikachu, M|',
  '|poke|p1|Charizard, M|',
  '|poke|p1|Blastoise, M|',
  '|poke|p1|Venusaur, M|',
  '|poke|p1|Snorlax, M|',
  '|poke|p1|Dragonite, M|',
  '|poke|p2|Gyarados, M|',
  '|poke|p2|Vaporeon, M|',
  '|poke|p2|Toxapex, M|',
  '|poke|p2|Ferrothorn, M|',
  '|poke|p2|Slowbro, M|',
  '|poke|p2|Keldeo, M|',
  '|teampreview',
  PREVIEW_REQUEST,
].join('\n');

async function createStoreWithStream(stream: string) {
  const sent: string[] = [];
  const store = new BattleStore({
    send: async (message) => {
      sent.push(message);
    },
    storage: memoryStorage(),
    teamUsed: { id: 'team-1', name: 'Water Squad' },
    now: () => '2026-12-17T12:00:00.000Z',
  });
  await store.ingestServerStream(stream);
  return { store, sent };
}

function opponentRowFrom(arena: HTMLElement): HTMLElement {
  return arena.querySelector('.battle-arena-row-opponent') as HTMLElement;
}

function selfRowFrom(arena: HTMLElement): HTMLElement {
  return arena.querySelector('.battle-arena-row-self') as HTMLElement;
}

describe('Battle screen and components (FR-008-FR-012, FR-015, FR-045, FR-051)', () => {
  it('renders loading, empty, and error states', async () => {
    await mount(
      h(Battle, {
        battle: null,
        loading: true,
        onChooseMove: vi.fn(),
        onChooseSwitch: vi.fn(),
        onMovePreview: vi.fn(),
        onConfirmPreview: vi.fn(),
        onRequestForfeit: vi.fn(),
        onConfirmForfeit: vi.fn(),
        onCancelForfeit: vi.fn(),
        onQueueAgain: vi.fn(),
      }),
    );
    expect(container.querySelector('[role="status"]')?.textContent).toMatch(/loading/i);

    await mount(
      h(Battle, {
        battle: null,
        onChooseMove: vi.fn(),
        onChooseSwitch: vi.fn(),
        onMovePreview: vi.fn(),
        onConfirmPreview: vi.fn(),
        onRequestForfeit: vi.fn(),
        onConfirmForfeit: vi.fn(),
        onCancelForfeit: vi.fn(),
        onQueueAgain: vi.fn(),
      }),
    );
    expect(container.querySelector('.state-empty')).not.toBeNull();
    expect(container.textContent).toMatch(/no battle/i);

    await mount(
      h(Battle, {
        battle: null,
        error: 'Could not read the battle stream.',
        onChooseMove: vi.fn(),
        onChooseSwitch: vi.fn(),
        onMovePreview: vi.fn(),
        onConfirmPreview: vi.fn(),
        onRequestForfeit: vi.fn(),
        onConfirmForfeit: vi.fn(),
        onCancelForfeit: vi.fn(),
        onQueueAgain: vi.fn(),
      }),
    );
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      'Could not read the battle stream.',
    );
  });

  it('renders shiny sprites in team preview and active HUD', async () => {
    const preview = await createStoreWithStream(
      PREVIEW_STREAM.replace('|poke|p1|Pikachu, M|', '|poke|p1|Pikachu, M, shiny|').replace(
        '|poke|p2|Gyarados, M|',
        '|poke|p2|Gyarados, M, shiny|',
      ),
    );
    await mount(h(Battle, { battle: preview.store.getSnapshot() }));
    const previewItem = (name: string) =>
      [...container.querySelectorAll('.team-preview-item')].find((item) =>
        item.textContent?.includes(name),
      ) as HTMLElement | undefined;
    expect(previewItem('Pikachu')?.querySelector('img')?.getAttribute('src')).toContain(
      'ani-shiny',
    );
    expect(previewItem('Gyarados')?.querySelector('img')?.getAttribute('src')).toContain(
      'ani-shiny',
    );
    expect(previewItem('Charizard')?.querySelector('img')?.getAttribute('src')).not.toContain(
      'ani-shiny',
    );

    const shinyRequest = ACTIVE_REQUEST.replace(
      '"details":"Pikachu, M"',
      '"details":"Pikachu, M, shiny"',
    ).replace('"details":"Charizard, M"', '"details":"Charizard, M, shiny"');
    const active = await createStoreWithStream(
      battleStream(shinyRequest)
        .replace('|poke|p1|Pikachu, M|', '|poke|p1|Pikachu, M, shiny|')
        .replace('|poke|p2|Gyarados, M|', '|poke|p2|Gyarados, M, shiny|')
        .replace('|switch|p1a: Pikachu|Pikachu, M|', '|switch|p1a: Pikachu|Pikachu, M, shiny|')
        .replace('|switch|p2a: Gyarados|Gyarados, M|', '|switch|p2a: Gyarados|Gyarados, M, shiny|'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    expect(
      container.querySelector('[data-side="self"] img.mon-sprite')?.getAttribute('src'),
    ).toContain('ani-back-shiny');
    expect(
      container.querySelector('[data-side="opponent"] img.mon-sprite')?.getAttribute('src'),
    ).toContain('ani-shiny');
    expect(container.querySelector('.switch-card')).toBeNull();
  });

  it('hides the inline Tera control in formats without Terastallization and shows it when allowed', async () => {
    const monotype = await createStoreWithStream(battleStream(ACTIVE_REQUEST));
    await mount(h(Battle, { battle: monotype.store.getSnapshot() }));
    expect(container.querySelectorAll('[data-field="tera"]')).toHaveLength(0);
    expect(container.querySelectorAll('.mon-tera-inline')).toHaveLength(0);
    expect(container.querySelector('.mon-detail-row-tera')).toBeNull();

    const ou = await createStoreWithStream(battleStream(ACTIVE_REQUEST, 'battle-gen9ou-1234'));
    await mount(h(Battle, { battle: ou.store.getSnapshot() }));
    const teraFields = [...container.querySelectorAll('[data-field="tera"]')];
    expect(teraFields).toHaveLength(2);
    expect(container.querySelectorAll('.mon-tera-inline')).toHaveLength(2);
    expect(container.querySelectorAll('.mon-tera-inline.is-unlit')).toHaveLength(2);
    expect(container.querySelectorAll('.mon-detail-row-tera')).toHaveLength(0);
    expect(container.querySelector('.mon-details')?.textContent).not.toMatch(/Tera/);
  });

  it('shows Terastallization with a lit inline Tera indicator beside the type and changes the active type and panel colors', async () => {
    const active = await createStoreWithStream(
      battleStream(
        [ACTIVE_REQUEST, '|-terastallize|p2a: Gyarados|Steel'].join('\n'),
        'battle-gen9ou-1250',
      ),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const opponentPanel = container.querySelector('[data-side="opponent"]') as HTMLElement;
    expect(opponentPanel.className).toContain('is-terastallized');
    expect(opponentPanel.getAttribute('data-type')).toBe('Steel');
    expect(opponentPanel.getAttribute('data-type2')).toBeNull();
    expect(
      [...opponentPanel.querySelectorAll('.mon-type-row .type-badge')].map((badge) =>
        badge.getAttribute('data-type'),
      ),
    ).toEqual(['Steel']);
    expect(opponentPanel.querySelector('.mon-type-row .mon-tera-crystal')).not.toBeNull();
    expect(
      opponentPanel
        .querySelector('.mon-type-row .type-matchup-trigger')
        ?.getAttribute('aria-label'),
    ).toBe('Steel type matchups');
    const baseTypeRow = opponentPanel.querySelector('.mon-type-base-row') as HTMLElement;
    expect(baseTypeRow).not.toBeNull();
    expect(
      [...baseTypeRow.querySelectorAll('.type-badge')].map((badge) =>
        badge.getAttribute('data-type'),
      ),
    ).toEqual(['Water', 'Flying']);
    expect(opponentPanel.querySelector('.mon-tera-base-types')?.getAttribute('title')).toContain(
      'overridden by Terastallization',
    );

    const teraIndicator = opponentPanel.querySelector('[data-field="tera"]') as HTMLElement;
    expect(teraIndicator).not.toBeNull();
    expect(teraIndicator.className).toContain('mon-tera-active-type');
    expect(teraIndicator.getAttribute('data-terastallized')).toBe('true');
    expect(teraIndicator.getAttribute('data-type')).toBe('Steel');
    expect(teraIndicator.querySelector('.mon-tera-crystal')).not.toBeNull();
    expect(teraIndicator.querySelector('.type-badge')?.getAttribute('data-type')).toBe('Steel');
    expect(teraIndicator.textContent).not.toContain('(Terastallized)');
    expect(teraIndicator.textContent).not.toContain('(not Terastallized)');
    expect(opponentPanel.querySelector('.mon-tera-inline')).toBeNull();
    expect(opponentPanel.querySelector('.mon-detail-row-tera')).toBeNull();

    const selfPanel = container.querySelector('[data-side="self"]') as HTMLElement;
    expect(selfPanel.getAttribute('data-type')).toBe('Electric');
    expect(selfPanel.className).not.toContain('is-terastallized');
    const selfTera = selfPanel.querySelector('.mon-tera-inline') as HTMLElement;
    expect(selfTera).not.toBeNull();
    expect(selfTera.classList.contains('is-unlit')).toBe(true);
    expect(selfTera.classList.contains('is-lit')).toBe(false);
    const selfTypeLine = selfPanel.querySelector('.mon-type-line') as HTMLElement;
    expect(selfTypeLine).not.toBeNull();
    expect(selfTypeLine.parentElement).toBe(selfPanel);
    expect(selfPanel.querySelector('.mon-details [data-field="tera"]')).toBeNull();

    const css = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    expect(css).toMatch(
      /\.mon-type-line\s*\{[^}]*grid-area:\s*types[^}]*flex-wrap:\s*wrap[^}]*align-items:\s*center/s,
    );
    expect(css).toMatch(/\.mon-type-main\s*\{[^}]*flex-wrap:\s*nowrap[^}]*align-items:\s*center/s);
    expect(css).toMatch(/\.mon-tera-inline\s*\{[^}]*padding:\s*0 0\.25rem/s);
    expect(css).toMatch(/\.mon-panel\.is-terastallized\s*\{/);
    expect(css).toMatch(/\.mon-info\s*\{[^}]*align-self:\s*stretch[^}]*\}/s);
    expect(css).toMatch(
      /\.mon-sprite-column\s*\{[^}]*grid-area:\s*sprite[^}]*justify-content:\s*flex-start/s,
    );
    expect(css).toMatch(
      /\.mon-panel-self\s*\{[^}]*'sprite title side'[^}]*'sprite types types'[^}]*'sprite info info'/s,
    );
    expect(css).toMatch(
      /\.mon-panel-opponent\s*\{[^}]*'title side sprite'[^}]*'types types sprite'[^}]*'info info sprite'/s,
    );
    expect(css).toMatch(/\.mon-title\s*\{[^}]*align-items:\s*flex-start[^}]*text-align:\s*left/s);
    expect(css).toMatch(
      /\.mon-panel-opponent \.mon-title\s*\{[^}]*align-items:\s*flex-start[^}]*text-align:\s*left/s,
    );
    expect(css).toMatch(/\.mon-type-line\s*\{[^}]*justify-content:\s*flex-start/s);
    expect(css).toMatch(
      /\.mon-panel-opponent \.mon-type-line\s*\{[^}]*justify-content:\s*flex-start/s,
    );
    expect(css).toMatch(
      /\.mon-opponent-header-side\s*\{[^}]*align-items:\s*flex-end[^}]*justify-self:\s*end/s,
    );
    expect(css).toMatch(
      /\.mon-name\s*\{[^}]*overflow:\s*hidden[^}]*text-overflow:\s*ellipsis[^}]*white-space:\s*nowrap/s,
    );
    expect(css).toMatch(/\.mon-sprite-wrap\s*\{[^}]*align-self:\s*flex-start/s);
    expect(css).toMatch(/\.mon-sprite-wrap\s*\{[^}]*display:\s*flex[^}]*align-items:\s*center/s);
    expect(css).toMatch(
      /\.mon-sprite-wrap \.mon-sprite\s*\{[^}]*max-width:\s*86%[^}]*max-height:\s*86%/s,
    );
    expect(css).toMatch(/\.mon-stats-trigger\s*\{[^}]*position:\s*absolute[^}]*inset:\s*0/s);
    expect(css).toMatch(
      /\.battle-active-panels\.is-doubles \.mon-boost-chips\s*\{[^}]*flex-direction:\s*column[^}]*align-items:\s*flex-start/s,
    );
    expect(css).toMatch(/\.mon-panel-opponent \.mon-sprite-wrap\s*\{[^}]*align-self:\s*flex-end/s);
    expect(css).toMatch(/\.mon-panel\.is-fainted\s*\{[^}]*filter:\s*grayscale\(1\)/s);
    expect(css).toMatch(
      /\.mon-panel\.is-fainted:not\(\.fx-faint\)[^{]*\{[^}]*animation:\s*none\s*!important/s,
    );
    expect(css).toMatch(
      /\.mon-tera-inline\.is-unlit \.mon-tera-crystal,[^{]*\.mon-tera-inline\.is-unlit \.mon-tera-type-row\s*\{[^}]*filter:\s*grayscale\(1\)[^}]*opacity:/s,
    );
    expect(css).toMatch(
      /\.mon-type-row\.is-tera-overridden \.type-badge,\s*\.mon-type-base-row \.type-badge\s*\{[^}]*filter:\s*grayscale\(1\)[^}]*opacity:/s,
    );
    expect(css).toMatch(/\.mon-tera-inline\.is-tera-planned\s*\{/);
    expect(css).not.toMatch(/\.mon-detail-row-tera/);
    expect(selfPanel.querySelector('.mon-panel-header')).toBeNull();
    expect(selfPanel.querySelector('.mon-title')?.parentElement).toBe(selfPanel);
    expect(selfPanel.querySelector('.mon-header-side')?.parentElement).toBe(selfPanel);
  });

  it('shows both actives, field conditions, revealed info, timer, log, and live coach cards with no advice UI', async () => {
    const { store } = await createStoreWithStream(
      battleStream(
        [
          ACTIVE_REQUEST,
          '|-status|p1a: Pikachu|par',
          '|-start|p1a: Pikachu|confusion',
          '|-boost|p2a: Gyarados|atk|1',
          '|-ability|p2a: Gyarados|Intimidate|boost',
          '|-item|p2a: Gyarados|Leftovers',
          '|-terastallize|p1a: Pikachu|Electric',
          '|-weather|RainDance',
          '|-fieldstart|move: Electric Terrain',
          '|-sidestart|p2: Bob|move: Stealth Rock',
          '|-sidestart|p1: Alice|move: Reflect',
          '|-sidestart|p1: Alice|move: Tailwind',
          '|inactive|Time left: 90 | 300 | 1',
          '|message|Your move was rejected because the timer expired.',
          '|raw|Server broadcast: Please follow the rules.',
          '|c|Staff|Welcome to the battle room!',
          '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
          '|-damage|p1a: Pikachu|50/100 par',
        ].join('\n'),
      ),
    );

    const snapshot = store.getSnapshot();
    expect(snapshot.cards.length).toBeGreaterThan(0);

    await mount(
      h(Battle, {
        battle: snapshot,
        onChooseMove: async (index: number) => store.chooseMove(index),
        onChooseSwitch: async (slot: number) => store.chooseSwitch(slot),
        onMovePreview: async (index: number, direction: number) =>
          store.movePreview(index, direction as -1 | 1),
        onConfirmPreview: async () => store.confirmTeamPreview(),
        onRequestForfeit: () => store.requestForfeit(),
        onConfirmForfeit: async () => store.confirmForfeit(),
        onCancelForfeit: () => store.cancelForfeit(),
        onQueueAgain: vi.fn(),
      }),
    );

    const mainColumn = container.querySelector('.battle-main-column') as HTMLElement;
    const mainChildren = [...mainColumn.children].map((child) => child.className);
    expect(mainChildren[0]).toContain('battle-actives');
    expect(mainChildren[1]).toContain('battle-chat');
    const battleBox = mainColumn.querySelector('.battle-actives') as HTMLElement;
    expect(battleBox.querySelector('.battle-controls')).not.toBeNull();
    expect(battleBox.querySelector('.move-grid')).not.toBeNull();
    expect(
      /\.move-grid\s*\{[^}]*grid-auto-rows:\s*1fr[^}]*\}/s.test(
        readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8'),
      ),
    ).toBe(true);
    expect(container.textContent).not.toContain('Your moves');
    const sideColumn = container.querySelector('.battle-side-column') as HTMLElement;
    expect(sideColumn).not.toBeNull();
    const fieldPanel = sideColumn.querySelector('.field-bar');
    expect(fieldPanel).not.toBeNull();
    expect(fieldPanel?.querySelector('.field-bar-header')).toBeNull();
    expect(fieldPanel?.textContent).not.toMatch(/Field - Turn/i);
    expect(fieldPanel?.textContent).toContain('Weather');
    expect(fieldPanel?.textContent).toContain('Terrain');
    expect(fieldPanel?.textContent).not.toMatch(/remaining/i);
    expect(fieldPanel?.querySelector('.field-tile-wide')).toBeNull();
    const everyoneGroup = fieldPanel?.querySelector('.field-group-everyone') as HTMLElement;
    const selfGroup = fieldPanel?.querySelector('.field-group-self') as HTMLElement;
    const opponentGroup = fieldPanel?.querySelector('.field-group-opponent') as HTMLElement;
    expect(everyoneGroup?.textContent).toContain('Everyone');
    expect(everyoneGroup?.textContent).toContain('Weather');
    expect(everyoneGroup?.textContent).toContain('Terrain');
    expect(everyoneGroup?.textContent).not.toContain('Stealth Rock');
    expect(selfGroup?.textContent).toContain('Your side');
    expect(selfGroup?.textContent).toContain('Reflect');
    expect(selfGroup?.textContent).toContain('Tailwind');
    expect(selfGroup?.textContent).toContain('Active');
    expect(selfGroup?.textContent).not.toContain('Stealth Rock');
    expect(selfGroup?.textContent).not.toContain('Just you');
    expect(opponentGroup?.textContent).toContain("Opponent's side");
    expect(opponentGroup?.textContent).toContain('Stealth Rock');
    expect(opponentGroup?.textContent).not.toContain('Reflect');
    expect(opponentGroup?.textContent).not.toContain('Just opponent');
    expect(container.querySelector('.battle-coach-column')).toBeNull();
    expect(container.querySelector('.battle-header .status-pill')).toBeNull();
    expect(container.querySelector('.recovery-panel')).toBeNull();

    const text = container.textContent ?? '';
    expect(text).toContain('Pikachu');
    expect(text).toContain('Gyarados');
    const sprite = container.querySelector('img.mon-sprite') as HTMLImageElement;
    expect(sprite).not.toBeNull();
    expect(sprite.src).toContain('play.pokemonshowdown.com');
    const selfSprite = container.querySelector(
      '[data-side="self"] img.mon-sprite',
    ) as HTMLImageElement;
    const opponentSprite = container.querySelector(
      '[data-side="opponent"] img.mon-sprite',
    ) as HTMLImageElement;
    expect(selfSprite.src).toContain('ani-back');
    expect(opponentSprite.src).not.toContain('ani-back');
    const opponentMonIcon = container.querySelector(
      '[data-side="opponent"] .mon-icon',
    ) as HTMLElement;
    expect(opponentMonIcon).not.toBeNull();
    expect(opponentMonIcon.style.backgroundPosition).toBe('-400px -300px');
    expect(text).toContain('HP');
    expect(text).toContain('50%');
    expect(text).toContain('par');
    expect(text).toMatch(/battle bond|\+1|Attack/i);
    const boostsRow = container.querySelector(
      '[data-side="opponent"] .mon-detail-row-stages',
    ) as HTMLElement;
    expect(boostsRow).not.toBeNull();
    expect(boostsRow.closest('.mon-sprite-column')).toBeNull();
    const battleDetails = boostsRow.closest('.mon-battle-details') as HTMLElement;
    expect(battleDetails).not.toBeNull();
    expect(battleDetails.closest('.mon-details-stats')).not.toBeNull();
    const boostChips = [...boostsRow.querySelectorAll('.mon-boost-chip')] as HTMLElement[];
    expect(boostChips).toHaveLength(1);
    expect(boostChips[0]?.textContent).toContain('Atk');
    expect(boostChips[0]?.textContent).toContain('+1');
    expect(boostChips[0]?.getAttribute('data-direction')).toBe('up');
    expect(text).toContain('Intimidate');
    expect(text).toContain('Leftovers');
    const itemIcon = container.querySelector(
      '[data-side="opponent"] .mon-item-field .item-icon',
    ) as HTMLElement;
    expect(itemIcon).not.toBeNull();
    expect(itemIcon.style.backgroundImage).toContain('itemicons-sheet.png');
    const battleCssForItem = readFileSync(
      resolve(__dirname, '../../app/src/styles/base.css'),
      'utf8',
    );
    expect(battleCssForItem).toMatch(
      /\.mon-panel\.game-combatant \.mon-battle-details\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1\.5fr\) minmax\(0, 1fr\) minmax\(0, 1fr\)/s,
    );
    expect(battleCssForItem).toMatch(
      /\.mon-panel-opponent \.mon-battle-details\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 1fr\) minmax\(0, 1\.5fr\)/s,
    );
    expect(battleCssForItem).toMatch(
      /\.mon-panel\.game-combatant \.mon-battle-details\s*\{[^}]*align-items:\s*stretch/s,
    );
    expect(battleCssForItem).toMatch(
      /\.mon-battle-details \.mon-detail-row-stages\s*\{[^}]*grid-area:\s*stats/s,
    );
    expect(battleCssForItem).not.toMatch(
      /\.mon-detail-row\.mon-detail-row-stages\s*\{[^}]*grid-column:\s*1 \/ -1/s,
    );
    expect(battleCssForItem).toMatch(
      /\.mon-battle-details \.mon-detail-row-ability\s*\{[^}]*grid-area:\s*ability/s,
    );
    expect(battleCssForItem).toMatch(
      /\.mon-battle-details \.mon-detail-row-item\s*\{[^}]*grid-area:\s*item/s,
    );
    expect(battleCssForItem).toMatch(
      /\.battle-active-panels\.is-doubles \.mon-battle-details\s*\{[^}]*grid-template-areas:\s*'stats ability'\s*'stats item'/s,
    );
    expect(battleCssForItem).toMatch(
      /\.mon-panel\.game-combatant \.mon-detail-row\.mon-detail-row-item \.mon-item-value\s*\{[^}]*min-width:\s*0[^}]*overflow:\s*hidden[^}]*text-overflow:\s*ellipsis[^}]*white-space:\s*nowrap/s,
    );
    expect(battleCssForItem).toMatch(
      /\.mon-detail-row dd\.mon-item-field\s*\{[^}]*min-width:\s*0[^}]*max-width:\s*100%/s,
    );
    expect(battleCssForItem).toMatch(
      /\.mon-panel\.game-combatant \.mon-detail-row-ability \.mon-hover-trigger\s*\{[^}]*white-space:\s*nowrap/s,
    );
    const detailTooltipRule =
      /\.battle-detail-tooltip\s*\{[^}]*\}/s.exec(battleCssForItem)?.[0] ?? '';
    expect(detailTooltipRule).toContain('position: fixed');
    expect(detailTooltipRule).toContain('z-index: var(--z-tooltip)');
    const itemField = container.querySelector(
      '[data-side="opponent"] .mon-item-field',
    ) as HTMLElement;
    expect(itemField.querySelector('.mon-item-desc')).toBeNull();
    expect(itemField.querySelector('[role="tooltip"]')).toBeNull();
    const leftovers = getItem('Leftovers');
    const leftoversDesc = leftovers.shortDesc || leftovers.desc;
    expect(itemField.textContent).not.toContain(leftoversDesc);
    const itemTrigger = itemField.querySelector('.mon-hover-trigger') as HTMLButtonElement;
    expect(itemTrigger).not.toBeNull();
    await act(async () => {
      itemTrigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const itemTooltip = document.querySelector('#battle-item-tip-opponent') as HTMLElement;
    expect(itemTooltip).not.toBeNull();
    expect(itemField.contains(itemTooltip)).toBe(false);
    expect(document.body.contains(itemTooltip)).toBe(true);
    expect(itemTooltip.textContent).toContain('Leftovers');
    expect(itemTooltip.textContent).toContain(leftoversDesc);
    expect(itemTrigger.getAttribute('aria-describedby')).toBe(itemTooltip.id);
    await act(async () => {
      itemTrigger.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('#battle-item-tip-opponent')).toBeNull();

    const abilityField = container.querySelector(
      '[data-side="opponent"] [data-field="ability"]',
    ) as HTMLElement;
    expect(
      abilityField.closest('.mon-detail-row')?.classList.contains('mon-detail-row-ability'),
    ).toBe(true);
    const intimidate = getAbility('Intimidate');
    const intimidateDesc = intimidate.shortDesc || intimidate.desc;
    expect(abilityField.querySelector('[role="tooltip"]')).toBeNull();
    expect(abilityField.textContent).not.toContain(intimidateDesc);
    const abilityTrigger = abilityField.querySelector('.mon-hover-trigger') as HTMLButtonElement;
    expect(abilityTrigger).not.toBeNull();
    const triggerRect = vi.spyOn(abilityTrigger, 'getBoundingClientRect').mockReturnValue({
      x: 24,
      y: 120,
      left: 24,
      top: 120,
      right: 112,
      bottom: 140,
      width: 88,
      height: 20,
      toJSON() {
        return {};
      },
    } as DOMRect);
    await act(async () => {
      abilityTrigger.focus();
    });
    await flush();
    const abilityTooltip = document.querySelector('#battle-ability-tip-opponent') as HTMLElement;
    expect(abilityTooltip).not.toBeNull();
    expect(abilityField.contains(abilityTooltip)).toBe(false);
    expect(document.body.contains(abilityTooltip)).toBe(true);
    expect(abilityTooltip.style.left).toBe('24px');
    expect(parseFloat(abilityTooltip.style.top)).toBeGreaterThanOrEqual(8);
    expect(abilityTooltip.textContent).toContain('Intimidate');
    expect(abilityTooltip.textContent).toContain(intimidateDesc);
    triggerRect.mockRestore();
    const selfPanel = container.querySelector('[data-side="self"]') as HTMLElement;
    const selfHpRow = selfPanel.querySelector('.hp-bar-row') as HTMLElement;
    expect(selfHpRow).not.toBeNull();
    expect(selfHpRow.querySelectorAll('.mon-status-icon')).toHaveLength(2);
    const selfHeaderSide = selfPanel.querySelector('.mon-self-header-side') as HTMLElement;
    expect(selfHeaderSide).not.toBeNull();
    const selfHeaderKids = [...selfHeaderSide.children].map((child) => child.className);
    expect(selfHeaderKids[0]).toContain('badge-level');
    expect(selfHeaderSide.querySelector('.mon-status-list')).toBeNull();
    expect(selfHeaderSide.querySelector('.badge-level')?.textContent).toBe('Level 100');
    const statusIcons = [...selfHpRow.querySelectorAll('.mon-status-icon')] as HTMLButtonElement[];
    expect(statusIcons.map((icon) => icon.textContent)).toEqual(['PAR', 'CNF']);
    expect(container.querySelector('[data-side="self"] [data-field="status"]')).toBeNull();
    expect(container.querySelector('[data-side="self"] .mon-badges .badge-status')).toBeNull();
    const parIcon = statusIcons[0]!;
    expect(parIcon.getAttribute('aria-label')).toMatch(/Paralysis/i);
    await act(async () => {
      parIcon.focus();
    });
    await flush();
    const parTip = document.querySelector('#battle-status-tip-self-par') as HTMLElement;
    expect(parTip).not.toBeNull();
    expect(parTip.textContent).toContain('Paralysis');
    expect(parTip.textContent).toContain('50%');
    expect(parTip.textContent).toContain('25%');
    expect(parTip.querySelector('.mon-status-tick')).toBeNull();
    await act(async () => {
      parIcon.blur();
    });
    await flush();
    expect(document.querySelector('#battle-status-tip-self-par')).toBeNull();
    const cnfIcon = statusIcons[1]!;
    await act(async () => {
      cnfIcon.focus();
    });
    await flush();
    const cnfTip = document.querySelector('#battle-status-tip-self-confusion') as HTMLElement;
    expect(cnfTip).not.toBeNull();
    expect(cnfTip.textContent).toContain('Confusion');
    expect(cnfTip.textContent).toContain('33%');
    expect(cnfTip.textContent).toContain('40-power');
    expect(cnfTip.querySelector('.mon-status-tick')).toBeNull();
    await act(async () => {
      cnfIcon.blur();
    });
    await flush();
    expect(container.querySelector('[data-side="self"] .mon-name')?.textContent).toBe('Pikachu');
    expect(container.querySelector('[data-side="self"] .mon-species-sub')).toBeNull();
    expect(container.querySelector('[data-field="tera"]')).toBeNull();
    expect(text).toMatch(/Electric/i);
    expect(text).toMatch(/turn 1/i);
    expect(text).toMatch(/RainDance|rain/i);
    expect(text).toContain('Electric Terrain');
    expect(text).toContain('Stealth Rock');
    expect(text).toContain('Reflect');
    expect(text).toContain('Tailwind');
    const timerTrigger = container.querySelector('.battle-timer-trigger') as HTMLButtonElement;
    expect(timerTrigger).not.toBeNull();
    expect(timerTrigger.textContent).toContain('90s');
    expect(timerTrigger.getAttribute('aria-label')).toMatch(/timer/i);
    expect(timerTrigger.querySelector('.battle-timer-icon')).not.toBeNull();
    expect(container.querySelector('.battle-arena-aside-timer .state-panel')).toBeNull();
    await act(async () => {
      timerTrigger.focus();
    });
    await flush();
    const timerTip = document.querySelector('.battle-timer-tooltip') as HTMLElement;
    expect(timerTip).not.toBeNull();
    expect(timerTip.textContent).toContain('300');
    expect(timerTip.textContent).toMatch(/grace/i);
    await act(async () => {
      timerTrigger.blur();
    });
    await flush();
    expect(text).toContain('Your move was rejected because the timer expired.');
    // Server notices live in the Battle Log, not in a separate notices box.
    expect(container.querySelector('.battle-notices')).toBeNull();
    expect(
      [...container.querySelectorAll('.coach-card-notice')].some((card) =>
        card.textContent?.includes('Your move was rejected because the timer expired.'),
      ),
    ).toBe(true);
    // Raw battle logs are not shown; room chat appears in the collapsible floating widget.
    expect(container.querySelector('.battle-raw-details')).toBeNull();
    expect(container.querySelector('.battle-log')).toBeNull();
    expect(container.querySelector('.server-message-raw')).toBeNull();
    expect(text).not.toContain('Server broadcast: Please follow the rules.');
    const chatPanel = container.querySelector('.battle-chat') as HTMLElement;
    expect(chatPanel).not.toBeNull();
    expect(chatPanel.classList.contains('is-collapsed')).toBe(true);
    const chatUnread = chatPanel.querySelector('.battle-chat-unread') as HTMLElement;
    expect(chatUnread.textContent).toBe('1');
    expect(chatUnread.getAttribute('aria-label')).toBe('1 unread message');
    const chatToggle = chatPanel.querySelector('.battle-chat-toggle') as HTMLButtonElement;
    expect(chatToggle).not.toBeNull();
    await act(async () => {
      chatToggle.click();
    });
    await flush();
    expect(chatPanel.textContent).toContain('Staff');
    expect(chatPanel.textContent).toContain('Welcome to the battle room!');

    // Live coach feed integrated and auto-populated, with hide/reopen control.
    expect(container.querySelector('.coach-feed')).not.toBeNull();
    expect(container.querySelectorAll('.coach-card').length).toBeGreaterThan(0);
    expect(container.querySelector('.coach-feed-toggle')).not.toBeNull();
    expect(text).toMatch(/Waterfall/);

    // Retrospective-only UI: no recommendation/prediction/threat surfaces.
    const lower = text.toLowerCase();
    for (const forbidden of [
      'recommend',
      'best move',
      'win probability',
      'prediction',
      'threat alert',
      'should switch',
      'damage range',
    ]) {
      expect(lower).not.toContain(forbidden);
    }

    // Move controls are keyboard-focusable buttons; disabled moves are not clickable.
    const moveButtons = [
      ...container.querySelectorAll('.battle-move-button'),
    ] as HTMLButtonElement[];
    expect(moveButtons.length).toBeGreaterThanOrEqual(2);
    const thunderbolt = moveButtons.find((button) => /Thunderbolt/.test(button.textContent ?? ''))!;
    const surf = moveButtons.find((button) => /Surf/.test(button.textContent ?? ''))!;
    expect(thunderbolt.disabled).toBe(false);
    expect(surf.disabled).toBe(true);
    // Move buttons show full inline details like the team builder cards.
    const thunderboltDetails = getMove('Thunderbolt');
    const thunderboltText = thunderbolt.textContent ?? '';
    expect(thunderbolt.querySelector('.battle-move-head .move-type-chip')).not.toBeNull();
    expect(
      thunderbolt.querySelector('.move-category-icon, .move-category-fallback'),
    ).not.toBeNull();
    expect(thunderboltText).toContain('Power');
    expect(thunderboltText).toContain('90');
    expect(thunderboltText).toContain('Accuracy');
    expect(thunderboltText).toContain('100%');
    expect(thunderboltText).toContain('PP');
    expect(thunderboltText).toContain('24/24');
    expect(thunderboltText).toContain('Priority');
    expect(thunderboltText).toContain('0');
    expect(thunderboltText).toContain(
      thunderboltDetails.shortDesc || thunderboltDetails.desc || 'No description available.',
    );
    const thunderboltEffectiveness = thunderbolt.querySelector(
      '.battle-move-head .battle-move-effectiveness',
    );
    expect(thunderboltEffectiveness?.textContent).toBe('4× vs Gyarados');
    expect(thunderboltEffectiveness?.getAttribute('data-multiplier')).toBe('4');
    expect(thunderboltEffectiveness?.getAttribute('data-tone')).toBe('super');
    expect(thunderboltEffectiveness?.getAttribute('title')).toContain('Gyarados');
    expect(
      thunderbolt
        .querySelector('.battle-move-head')
        ?.lastElementChild?.classList.contains('battle-move-effectiveness-list'),
    ).toBe(true);
    expect(thunderboltText).not.toContain('Effectiveness');
    const surfEffectiveness = surf.querySelector('.battle-move-effectiveness');
    expect(surfEffectiveness?.textContent).toBe('0.5× vs Gyarados');
    expect(surfEffectiveness?.getAttribute('data-tone')).toBe('resisted');
    const battleCss = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    const effectivenessRule =
      /\.battle-move-effectiveness-list\s*\{[^}]*\}/s.exec(battleCss)?.[0] ?? '';
    expect(effectivenessRule).toContain('margin-left: auto');
    expect(surf.textContent).toContain('15/15');
    expect(surf.querySelector('.battle-move-desc')?.textContent).toBe(
      getMove('Surf').shortDesc || getMove('Surf').desc || 'No description available.',
    );
    thunderbolt.focus();
    expect(document.activeElement).toBe(thunderbolt);
    await act(async () => {
      thunderbolt.click();
    });
    await flush();
  });

  it('shows the full move detail tooltip on hover and focus in the move selection area', async () => {
    const morningSunRequest =
      `|request|{${OWN_POKEMON},"active":[{"moves":[` +
      '{"move":"Morning Sun","id":"morningsun","pp":8,"maxpp":8,"disabled":false},' +
      '{"move":"Thunderbolt","id":"thunderbolt","pp":24,"maxpp":24,"disabled":false}]}]}';
    const { store } = await createStoreWithStream(battleStream(morningSunRequest));
    const onChooseMove = vi.fn();
    await mount(h(Battle, { battle: store.getSnapshot(), onChooseMove }));

    const morningSun = [...container.querySelectorAll('.battle-move-button')].find((button) =>
      /Morning Sun/.test(button.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(morningSun).toBeTruthy();
    const moveSlot = morningSun.closest('.battle-move-slot') as HTMLElement;
    expect(moveSlot).not.toBeNull();
    const dexMove = getMove('Morning Sun');
    expect(morningSun.querySelector('.battle-move-desc')?.textContent).toBe(
      dexMove.shortDesc || dexMove.desc || 'No description available.',
    );
    expect(morningSun.querySelector('.battle-move-effectiveness')).toBeNull();
    const referenceCardRule =
      /\.reference-card\s*\{[^}]*\}/s.exec(
        readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8'),
      )?.[0] ?? '';
    expect(referenceCardRule).toContain('pointer-events: none');

    await act(async () => {
      moveSlot.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const tip = document.querySelector('.reference-card') as HTMLElement;
    expect(tip).not.toBeNull();
    expect(tip.closest('.tooltip-portal-host')).not.toBeNull();
    expect(moveSlot.contains(tip)).toBe(false);
    expect(morningSun.getAttribute('aria-describedby')).toBe(tip.id);
    expect(tip.textContent).toContain('Morning Sun');
    expect(tip.textContent).toContain(dexMove.desc || dexMove.shortDesc);
    expect(tip.textContent).toContain('2/3');
    expect(tip.textContent).toContain('1/4');
    expect(tip.textContent).toContain('The user');
    expect(tip.textContent).toContain('PP');
    expect(tip.style.left).toMatch(/px$/);

    await act(async () => {
      moveSlot.dispatchEvent(
        new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }),
      );
    });
    await flush();
    expect(document.querySelector('.reference-card')).toBeNull();

    await act(async () => {
      morningSun.focus();
    });
    await flush();
    expect(document.querySelector('.reference-card')).not.toBeNull();
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.reference-card')).toBeNull();

    await act(async () => {
      morningSun.click();
    });
    await flush();
    expect(onChooseMove).toHaveBeenCalledWith(1);
  });

  it('dismisses stale battle hover tooltips when the pointer moves away or controls lock', async () => {
    const active = await createStoreWithStream(battleStream(ACTIVE_REQUEST));
    const onChooseMove = vi.fn();
    const pikachuSet = createSetForSpecies('Pikachu', 'Electric');
    await mount(
      h(Battle, {
        battle: active.store.getSnapshot(),
        onChooseMove,
        ownTeamSets: [pikachuSet],
      }),
    );
    const moveSlot = container.querySelector('.battle-move-slot') as HTMLElement;
    const pointerMoveTo = async (target: EventTarget) => {
      await act(async () => {
        target.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
      });
      await flush();
    };

    // Hovering a move card opens its reference tooltip; moving the pointer elsewhere closes it.
    await act(async () => {
      moveSlot.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.reference-card')).not.toBeNull();
    await pointerMoveTo(document.body);
    expect(document.querySelector('.reference-card')).toBeNull();

    // Clicking to choose a move immediately dismisses the tooltip before the animation lock.
    await act(async () => {
      moveSlot.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const moveButton = moveSlot.querySelector('.battle-move-button') as HTMLButtonElement;
    await act(async () => {
      moveButton.click();
    });
    await flush();
    expect(onChooseMove).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.reference-card')).toBeNull();

    // A tooltip that was open when controls lock for an animation cannot stay stuck.
    await act(async () => {
      moveSlot.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.reference-card')).not.toBeNull();
    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-1234',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|40/100',
      ].join('\n'),
    );
    await mount(
      h(Battle, {
        battle: active.store.getSnapshot(),
        onChooseMove,
        ownTeamSets: [pikachuSet],
      }),
    );
    await flush();
    expect(container.querySelector('.battle-controls')?.className).toContain('is-locked');
    expect(document.querySelector('.reference-card')).toBeNull();

    // Own-panel sprite/type tooltips also dismiss whenever the pointer leaves their trigger.
    const selfPanel = container.querySelector('.mon-panel-self') as HTMLElement;
    const statsTrigger = selfPanel.querySelector('.mon-stats-trigger') as HTMLButtonElement;
    await act(async () => {
      statsTrigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.mon-stats-tooltip')).not.toBeNull();
    await pointerMoveTo(document.body);
    expect(document.querySelector('.mon-stats-tooltip')).toBeNull();

    const typeTrigger = selfPanel.querySelector(
      '.mon-type-row .type-matchup-trigger',
    ) as HTMLButtonElement;
    await act(async () => {
      typeTrigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.type-matchup-card')).not.toBeNull();
    await pointerMoveTo(document.body);
    expect(document.querySelector('.type-matchup-card')).toBeNull();
  });

  it('renders floating tooltips in a top-most body portal above all app layers', async () => {
    const active = await createStoreWithStream(battleStream(ACTIVE_REQUEST));
    const pikachuSet = createSetForSpecies('Pikachu', 'Electric');
    await mount(
      h(Battle, {
        battle: active.store.getSnapshot(),
        ownTeamSets: [pikachuSet],
      }),
    );
    const css = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    const zValue = /--z-tooltip:\s*(\d+);/.exec(css)?.[1];
    expect(Number(zValue)).toBeGreaterThan(2100);
    const hostRule = /\.tooltip-portal-host\s*\{[^}]*\}/s.exec(css)?.[0] ?? '';
    expect(hostRule).toContain('position: fixed');
    expect(hostRule).toContain('z-index: var(--z-tooltip)');
    expect(hostRule).toContain('pointer-events: none');

    const tooltipSelectors = [
      '.field-tooltip',
      '.mon-stats-tooltip',
      '.mon-status-tooltip',
      '.battle-team-tooltip',
      '.battle-spectators-tooltip',
      '.battle-timer-tooltip',
      '.battle-detail-tooltip',
      '.reference-card',
      '.type-matchup-card',
      '.ability-detail-card',
      '.item-detail-card',
      '.nature-detail-card',
    ];
    for (const selector of tooltipSelectors) {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rule = new RegExp(`${escaped}\\s*\\{[^}]*\\}`, 's').exec(css)?.[0] ?? '';
      expect(rule, selector).toContain('position: fixed');
      expect(rule, selector).toContain('z-index: var(--z-tooltip)');
    }

    // Field tooltips live in a body portal rather than inside their row.
    const weatherRow = container.querySelector('.field-row') as HTMLElement;
    await act(async () => {
      weatherRow.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const fieldTip = document.querySelector('.field-tooltip') as HTMLElement;
    expect(fieldTip).not.toBeNull();
    expect(fieldTip.closest('.tooltip-portal-host')).not.toBeNull();
    expect(weatherRow.contains(fieldTip)).toBe(false);
    expect(container.contains(fieldTip)).toBe(false);
    await act(async () => {
      weatherRow.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.tooltip-portal-host')).toBeNull();

    // Own-panel stats and type tooltips are portaled even inside backdrop-filtered panels.
    const selfPanel = container.querySelector('.mon-panel-self') as HTMLElement;
    const statsTrigger = selfPanel.querySelector('.mon-stats-trigger') as HTMLButtonElement;
    await act(async () => {
      statsTrigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const statsTip = document.querySelector('.mon-stats-tooltip') as HTMLElement;
    expect(statsTip).not.toBeNull();
    expect(statsTip.closest('.tooltip-portal-host')).not.toBeNull();
    expect(selfPanel.contains(statsTip)).toBe(false);

    const typeTrigger = selfPanel.querySelector(
      '.mon-type-row .type-matchup-trigger',
    ) as HTMLButtonElement;
    await act(async () => {
      typeTrigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const matchupCard = document.querySelector('.type-matchup-card') as HTMLElement;
    expect(matchupCard).not.toBeNull();
    expect(matchupCard.closest('.tooltip-portal-host')).not.toBeNull();
    expect(selfPanel.contains(matchupCard)).toBe(false);
  });

  it('shows own nicknames with the species in team preview lead selection', async () => {
    const preview = await createStoreWithStream(
      PREVIEW_STREAM.replace('"ident":"p1: Pikachu"', '"ident":"p1: Sparky"').replace(
        '"ident":"p1: Charizard"',
        '"ident":"p1: Blaze"',
      ),
    );
    await mount(h(Battle, { battle: preview.store.getSnapshot() }));
    const selfItems = [...container.querySelectorAll('.preview-team-self .team-preview-item')];
    expect(selfItems[0]?.querySelector('.preview-species')?.textContent).toBe('Sparky');
    expect(selfItems[0]?.querySelector('.preview-species-sub')?.textContent).toBe('Pikachu');
    expect(selfItems[1]?.querySelector('.preview-species')?.textContent).toBe('Blaze');
    expect(selfItems[1]?.querySelector('.preview-species-sub')?.textContent).toBe('Charizard');
    expect(selfItems[2]?.querySelector('.preview-species')?.textContent).toBe('Blastoise');
    expect(selfItems[2]?.querySelector('.preview-species-sub')).toBeNull();
    expect(container.querySelector('button[aria-label="Set Blaze as lead"]')).not.toBeNull();
    const opponentFirst = container.querySelector(
      '.preview-team-opponent .preview-species',
    )?.textContent;
    expect(opponentFirst).toBe('Gyarados');

    // Own saved team sets provide a fallback when the stream has no preview nickname.
    const plain = await createStoreWithStream(PREVIEW_STREAM);
    const pikachu = createSetForSpecies('Pikachu', 'Electric');
    await mount(
      h(Battle, {
        battle: plain.store.getSnapshot(),
        ownTeamSets: [{ ...pikachu, nickname: 'Pika' }],
      }),
    );
    const firstSelf = container.querySelector('.preview-team-self .team-preview-item');
    expect(firstSelf?.querySelector('.preview-species')?.textContent).toBe('Pika');
    expect(firstSelf?.querySelector('.preview-species-sub')?.textContent).toBe('Pikachu');
  });

  it('supports team preview lead selection/confirm, switches, forced replacement, and confirmed forfeit', async () => {
    const preview = await createStoreWithStream(PREVIEW_STREAM);
    await mount(
      h(Battle, {
        battle: preview.store.getSnapshot(),
        onChooseMove: async (index: number) => preview.store.chooseMove(index),
        onChooseSwitch: async (slot: number) => preview.store.chooseSwitch(slot),
        onSetPreviewLead: async (index: number) => preview.store.setPreviewLead(index),
        onConfirmPreview: async () => preview.store.confirmTeamPreview(),
        onRequestForfeit: () => preview.store.requestForfeit(),
        onConfirmForfeit: async () => preview.store.confirmForfeit(),
        onCancelForfeit: () => preview.store.cancelForfeit(),
        onQueueAgain: vi.fn(),
      }),
    );
    expect(container.textContent).toContain('Team preview');
    expect(container.textContent).toContain('Gyarados');
    expect(container.textContent).toContain('Keldeo');
    expect(container.querySelector('button[aria-label="Move Charizard earlier"]')).toBeNull();
    const leadItem = [...container.querySelectorAll('.preview-team-self .team-preview-item')].find(
      (item) => item.classList.contains('is-lead'),
    );
    expect(leadItem?.textContent).toContain('Pikachu');
    expect(leadItem?.textContent).toContain('Lead');
    const previewSprites = [
      ...container.querySelectorAll('.team-preview img.species-sprite'),
    ] as HTMLImageElement[];
    expect(previewSprites.length).toBeGreaterThan(0);
    for (const previewSprite of previewSprites) {
      expect(previewSprite.src).not.toContain('ani-back');
    }
    const setCharizardLead = container.querySelector(
      'button[aria-label="Set Charizard as lead"]',
    ) as HTMLButtonElement;
    expect(setCharizardLead).not.toBeNull();
    await act(async () => {
      setCharizardLead.click();
    });
    await flush();
    const confirm = [...container.querySelectorAll('button')].find((button) =>
      /confirm lead/i.test(button.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(confirm).not.toBeNull();
    await act(async () => {
      confirm.click();
    });
    await flush();
    expect(preview.sent).toContain('battle-gen9monotype-1234|/choose team 213456');

    const active = await createStoreWithStream(battleStream(ACTIVE_REQUEST));
    await mount(
      h(Battle, {
        battle: active.store.getSnapshot(),
        onChooseMove: async (index: number) => active.store.chooseMove(index),
        onChooseSwitch: async (slot: number) => active.store.chooseSwitch(slot),
        onMovePreview: async (index: number, direction: number) =>
          active.store.movePreview(index, direction as -1 | 1),
        onConfirmPreview: async () => active.store.confirmTeamPreview(),
        onRequestForfeit: () => active.store.requestForfeit(),
        onConfirmForfeit: async () => active.store.confirmForfeit(),
        onCancelForfeit: () => active.store.cancelForfeit(),
        onQueueAgain: vi.fn(),
      }),
    );
    expect(container.querySelector('.switch-controls')).toBeNull();
    expect(container.querySelectorAll('.switch-card')).toHaveLength(0);
    expect(container.textContent).not.toContain('Switch Pokémon');
    const switchButton = container.querySelector(
      'button[aria-label="Switch to Charizard"]',
    ) as HTMLButtonElement;
    expect(switchButton).not.toBeNull();
    await act(async () => {
      switchButton.click();
    });
    await flush();
    expect(active.sent).toContain('battle-gen9monotype-1234|/choose switch 2');

    const forced = await createStoreWithStream(
      battleStream(['|faint|p1a: Pikachu', FORCED_SWITCH_REQUEST].join('\n')),
    );
    await mount(
      h(Battle, {
        battle: forced.store.getSnapshot(),
        onChooseMove: async (index: number) => forced.store.chooseMove(index),
        onChooseSwitch: async (slot: number) => forced.store.chooseSwitch(slot),
        onMovePreview: async (index: number, direction: number) =>
          forced.store.movePreview(index, direction as -1 | 1),
        onConfirmPreview: async () => forced.store.confirmTeamPreview(),
        onRequestForfeit: () => forced.store.requestForfeit(),
        onConfirmForfeit: async () => forced.store.confirmForfeit(),
        onCancelForfeit: () => forced.store.cancelForfeit(),
        onQueueAgain: vi.fn(),
      }),
    );
    expect(container.textContent).toMatch(/replacement/i);
    expect(container.querySelector('.battle-force-switch')).not.toBeNull();
    expect(container.querySelector('.switch-controls')).toBeNull();
    expect(container.querySelectorAll('.switch-card')).toHaveLength(0);
    const replaceButton = container.querySelector(
      'button[aria-label="Switch to Charizard"]',
    ) as HTMLButtonElement;
    expect(replaceButton).not.toBeNull();
    await act(async () => {
      replaceButton.click();
    });
    await flush();
    expect(forced.sent).toContain('battle-gen9monotype-1234|/choose switch 2');

    // Forfeit requires a second, explicit confirmation click.
    const forfeit = await createStoreWithStream(battleStream(ACTIVE_REQUEST));
    const forfeitProps = {
      battle: forfeit.store.getSnapshot(),
      onChooseMove: async (index: number) => forfeit.store.chooseMove(index),
      onChooseSwitch: async (slot: number) => forfeit.store.chooseSwitch(slot),
      onMovePreview: async (index: number, direction: number) =>
        forfeit.store.movePreview(index, direction as -1 | 1),
      onConfirmPreview: async () => forfeit.store.confirmTeamPreview(),
      onRequestForfeit: () => forfeit.store.requestForfeit(),
      onConfirmForfeit: async () => forfeit.store.confirmForfeit(),
      onCancelForfeit: () => forfeit.store.cancelForfeit(),
      onQueueAgain: vi.fn(),
    };
    await mount(h(Battle, forfeitProps));
    const forfeitButton = [...container.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Forfeit',
    ) as HTMLButtonElement;
    expect(forfeitButton).not.toBeNull();
    expect(forfeitButton.querySelector('.battle-forfeit-icon')).not.toBeNull();
    expect(container.querySelector('.battle-arena-aside-forfeit .state-panel')).toBeNull();
    await act(async () => {
      forfeitButton.click();
    });
    await flush();
    expect(forfeit.sent).toEqual([]);
    // Re-render with updated store snapshot showing confirmation state.
    await mount(h(Battle, { ...forfeitProps, battle: forfeit.store.getSnapshot() }));
    const confirmForfeit = [...container.querySelectorAll('button')].find((button) =>
      /confirm forfeit/i.test(button.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(confirmForfeit).not.toBeNull();
    await act(async () => {
      confirmForfeit.click();
    });
    await flush();
    expect(forfeit.sent).toContain('battle-gen9monotype-1234|/forfeit');
  });

  it('shows Cancel move/switch controls while waiting and restores the choices after canceling', async () => {
    const request = ACTIVE_REQUEST.replace('|request|{', '|request|{"rqid":11,');
    const active = await createStoreWithStream(battleStream(request, 'battle-gen9monotype-7830'));
    const baseProps = {
      onChooseMove: async (index: number) => active.store.chooseMove(index),
      onChooseSwitch: async (slot: number) => active.store.chooseSwitch(slot),
      onCancelChoice: async () => active.store.cancelChoice(),
    };
    await mount(h(Battle, { battle: active.store.getSnapshot(), ...baseProps }));

    const thunderbolt = [...container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Thunderbolt'),
    ) as HTMLButtonElement;
    await act(async () => {
      thunderbolt.click();
    });
    await flush();
    await mount(h(Battle, { battle: active.store.getSnapshot(), ...baseProps }));
    await flush();
    expect(active.store.getSnapshot().pendingChoice).toEqual({
      kind: 'move',
      label: 'Thunderbolt',
      rqid: 11,
    });
    expect(container.textContent).toContain('Waiting for the server');
    expect(container.textContent).toContain('Selected move: Thunderbolt');
    const cancelMove = [...container.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Cancel move',
    ) as HTMLButtonElement;
    expect(cancelMove).not.toBeNull();
    const pending = container.querySelector('.battle-pending-choice') as HTMLElement;
    expect(pending).not.toBeNull();
    expect(pending.querySelector('.battle-pending-choice-label')?.textContent).toContain(
      'Selected move: Thunderbolt',
    );
    expect(pending.querySelector('.battle-cancel-choice-button')?.textContent?.trim()).toBe(
      'Cancel move',
    );
    const battleCss = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    expect(battleCss).toMatch(
      /\.battle-waiting\.has-pending-choice\s*\{[^}]*align-items:\s*center/s,
    );
    expect(battleCss).toMatch(
      /\.battle-pending-choice\s*\{[^}]*flex-direction:\s*row[^}]*align-items:\s*center/s,
    );
    expect(battleCss).toMatch(
      /\.battle-pending-choice \.battle-cancel-choice-button\s*\{[^}]*margin-left:\s*0/s,
    );
    await act(async () => {
      cancelMove.click();
    });
    await flush();
    expect(active.sent).toEqual([
      'battle-gen9monotype-7830|/choose move 1',
      'battle-gen9monotype-7830|/undo |11',
    ]);
    await mount(h(Battle, { battle: active.store.getSnapshot(), ...baseProps }));
    await flush();
    expect(container.querySelector('.battle-cancel-choice-button')).toBeNull();
    expect(container.textContent).toContain('Surf');

    const switchButton = container.querySelector(
      'button[aria-label="Switch to Charizard"]',
    ) as HTMLButtonElement;
    await act(async () => {
      switchButton.click();
    });
    await flush();
    await mount(h(Battle, { battle: active.store.getSnapshot(), ...baseProps }));
    await flush();
    expect(container.textContent).toContain('Selected switch: Charizard');
    const cancelSwitch = [...container.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Cancel switch',
    ) as HTMLButtonElement;
    expect(cancelSwitch).not.toBeNull();
    await act(async () => {
      cancelSwitch.click();
    });
    await flush();
    expect(active.sent[active.sent.length - 1]).toBe('battle-gen9monotype-7830|/undo |11');
    await mount(h(Battle, { battle: active.store.getSnapshot(), ...baseProps }));
    await flush();
    expect(container.textContent).toContain('Thunderbolt');
  });

  it('places the chosen-move summary below the move grid in singles', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-7836'),
    );
    const snapshot = active.store.getSnapshot();
    await mount(
      h(Battle, {
        battle: {
          ...snapshot,
          slotChoices: [{ slot: 0, kind: 'move', moveIndex: 1, label: 'Thunderbolt' }],
        },
      }),
    );
    const controls = container.querySelector('.move-controls') as HTMLElement;
    const summary = controls.querySelector('.battle-double-choice-summary') as HTMLElement;
    const grid = controls.querySelector('.move-grid') as HTMLElement;
    expect(summary).not.toBeNull();
    expect(summary.textContent).toContain('Chosen: Thunderbolt');
    expect([...controls.children].indexOf(summary)).toBeGreaterThan(
      [...controls.children].indexOf(grid),
    );
  });

  it('shows active Pokemon nicknames with the species in smaller text for both sides', async () => {
    const nickRequest = ACTIVE_REQUEST.replace(
      '"ident":"p1: Pikachu","details":"Pikachu, M"',
      '"ident":"p1: Sparky","details":"Pikachu, M"',
    ).replace(
      '"ident":"p1: Charizard","details":"Charizard, M"',
      '"ident":"p1: Blaze","details":"Charizard, M"',
    );
    const stream = battleStream(nickRequest)
      .replace('|switch|p1a: Pikachu|Pikachu, M|', '|switch|p1a: Sparky|Pikachu, M|')
      .replace('|switch|p2a: Gyarados|Gyarados, M|', '|switch|p2a: Gary|Gyarados, M|');
    const active = await createStoreWithStream(stream);
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const selfPanel = container.querySelector('[data-side="self"]') as HTMLElement;
    const opponentPanel = container.querySelector('[data-side="opponent"]') as HTMLElement;
    expect(selfPanel.querySelector('.mon-name')?.textContent).toBe('Sparky');
    expect(selfPanel.querySelector('.mon-species-sub')?.textContent).toBe('Pikachu');
    expect(opponentPanel.querySelector('.mon-name')?.textContent).toBe('Gary');
    expect(opponentPanel.querySelector('.mon-species-sub')?.textContent).toBe('Gyarados');
    const selfTitle = selfPanel.querySelector('.mon-title')?.textContent ?? '';
    expect(selfTitle.indexOf('Sparky')).toBeGreaterThanOrEqual(0);
    expect(selfTitle.indexOf('Pikachu')).toBeGreaterThan(selfTitle.indexOf('Sparky'));
    const opponentTitle = opponentPanel.querySelector('.mon-title')?.textContent ?? '';
    expect(opponentTitle.indexOf('Gary')).toBeGreaterThanOrEqual(0);
    expect(opponentTitle.indexOf('Gyarados')).toBeGreaterThan(opponentTitle.indexOf('Gary'));
    const blaze = container.querySelector(
      '.battle-team-strip-self button[aria-label="Switch to Blaze"]',
    ) as HTMLButtonElement;
    expect(blaze).not.toBeNull();
    await act(async () => {
      blaze.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const tip = document.querySelector('.battle-team-tooltip') as HTMLElement;
    expect(tip?.querySelector('strong')?.textContent).toBe('Blaze');
    expect(tip?.querySelector('.battle-team-tooltip-species')?.textContent).toBe('Charizard');

    // The saved own-team nickname is a fallback when the stream omits a nickname.
    const plain = await createStoreWithStream(battleStream(ACTIVE_REQUEST));
    const pikachu = createSetForSpecies('Pikachu', 'Electric');
    await mount(
      h(Battle, {
        battle: plain.store.getSnapshot(),
        ownTeamSets: [{ ...pikachu, nickname: 'Pika' }],
      }),
    );
    const fallbackSelf = container.querySelector('[data-side="self"]') as HTMLElement;
    expect(fallbackSelf.querySelector('.mon-name')?.textContent).toBe('Pika');
    expect(fallbackSelf.querySelector('.mon-species-sub')?.textContent).toBe('Pikachu');
  });

  it('shows combined type matchup tooltips when hovering or focusing active Pokemon types', async () => {
    const active = await createStoreWithStream(battleStream(ACTIVE_REQUEST));
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const opponentPanel = container.querySelector('[data-side="opponent"]') as HTMLElement;
    const opponentTrigger = opponentPanel.querySelector(
      '.mon-type-row .type-matchup-trigger',
    ) as HTMLButtonElement;
    expect(opponentTrigger).not.toBeNull();
    expect(opponentTrigger.getAttribute('aria-label')).toBe('Water / Flying type matchups');
    expect(opponentTrigger.querySelectorAll('.type-badge')).toHaveLength(2);

    await act(async () => {
      opponentTrigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const opponentTip = document.querySelector('#battle-type-tip-opponent') as HTMLElement;
    expect(opponentTip).not.toBeNull();
    expect(opponentTip.getAttribute('role')).toBe('tooltip');
    expect(opponentTrigger.getAttribute('aria-describedby')).toBe('battle-type-tip-opponent');
    expect(
      opponentTip
        .querySelector('[data-matchup="weak"] [data-type="Electric"]')
        ?.getAttribute('data-multiplier'),
    ).toBe('4');
    expect(
      opponentTip
        .querySelector('[data-matchup="weak"] [data-type="Rock"]')
        ?.getAttribute('data-multiplier'),
    ).toBe('2');
    expect(opponentTip.querySelector('[data-matchup="resist"]')?.textContent).toContain('Fire');
    expect(opponentTip.querySelector('[data-matchup="immune"]')?.textContent).toContain('Ground');
    expect(opponentTip.querySelector('[data-matchup="strong"]')?.textContent).toContain('Grass');
    expect(document.body.contains(opponentTip)).toBe(true);
    expect(opponentPanel.contains(opponentTip)).toBe(false);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(document.querySelector('#battle-type-tip-opponent')).toBeNull();

    const selfPanel = container.querySelector('[data-side="self"]') as HTMLElement;
    const selfTrigger = selfPanel.querySelector(
      '.mon-type-row .type-matchup-trigger',
    ) as HTMLButtonElement;
    expect(selfTrigger.getAttribute('aria-label')).toBe('Electric type matchups');
    await act(async () => {
      selfTrigger.focus();
    });
    await flush();
    const selfTip = document.querySelector('#battle-type-tip-self') as HTMLElement;
    expect(selfTip).not.toBeNull();
    expect(
      selfTip
        .querySelector('[data-matchup="weak"] [data-type="Ground"]')
        ?.getAttribute('data-multiplier'),
    ).toBe('2');
    expect(selfTip.querySelector('[data-matchup="resist"]')?.textContent).toContain('Flying');
    expect(selfTip.querySelector('[data-matchup="immune"]')?.textContent).toContain('None');
    expect(selfTip.querySelector('[data-matchup="strong"]')?.textContent).toContain('Water');
  });

  it('shows type matchup tooltips for team preview types', async () => {
    const preview = await createStoreWithStream(PREVIEW_STREAM);
    await mount(h(Battle, { battle: preview.store.getSnapshot() }));
    const trigger = container.querySelector(
      '.preview-types .type-matchup-trigger',
    ) as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    expect(trigger.getAttribute('aria-label')).toBe('Electric type matchups');
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const tip = document.querySelector('#battle-preview-type-tip-self-0') as HTMLElement;
    expect(tip).not.toBeNull();
    expect(tip.querySelector('[data-matchup="weak"]')?.textContent).toContain('Ground');
    expect(tip.querySelector('[data-matchup="strong"]')?.textContent).toContain('Water');
  });

  it('shows hover/focus tooltips for every field condition row', async () => {
    const { store } = await createStoreWithStream(
      battleStream(
        [
          ACTIVE_REQUEST,
          '|-weather|RainDance',
          '|-fieldstart|move: Electric Terrain',
          '|-fieldstart|move: Trick Room',
          '|-sidestart|p2: Bob|move: Stealth Rock',
          '|-sidestart|p1: Alice|move: Reflect',
          '|-sidestart|p1: Alice|move: Tailwind',
        ].join('\n'),
      ),
    );
    await mount(h(Battle, { battle: store.getSnapshot() }));
    const fieldPanel = container.querySelector('.field-bar') as HTMLElement;
    expect(fieldPanel.textContent).toContain('Your side');
    expect(fieldPanel.textContent).toContain("Opponent's side");
    expect(fieldPanel.textContent).not.toContain('Just you');
    expect(fieldPanel.textContent).not.toContain('Just opponent');

    const everyoneRows = [...fieldPanel.querySelectorAll('.field-group-everyone .field-row')];
    const selfRows = [...fieldPanel.querySelectorAll('.field-group-self .field-row')];
    const opponentRows = [...fieldPanel.querySelectorAll('.field-group-opponent .field-row')];
    expect(everyoneRows).toHaveLength(3);
    expect(selfRows).toHaveLength(3);
    expect(opponentRows).toHaveLength(2);
    expect(fieldPanel.querySelector('.field-group-opponent .field-tile-tailwind')).toBeNull();
    const cases: Array<{ row: Element; name: RegExp; description: RegExp }> = [
      { row: everyoneRows[0]!, name: /Rain/, description: /Water-type/ },
      { row: everyoneRows[1]!, name: /Electric Terrain/, description: /Electric-type/ },
      { row: everyoneRows[2]!, name: /Trick Room/, description: /slower/ },
      { row: selfRows[0]!, name: /Hazards/, description: /No entry hazards are set on this side/ },
      { row: selfRows[1]!, name: /Reflect/, description: /physical moves/ },
      { row: selfRows[2]!, name: /Tailwind/, description: /Speed/ },
      { row: opponentRows[0]!, name: /Stealth Rock/, description: /Rock-type/ },
      { row: opponentRows[1]!, name: /Screens/, description: /No screens are active on this side/ },
    ];
    for (const entry of cases) {
      await act(async () => {
        entry.row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      });
      await flush();
      const tooltip = document.querySelector('.field-tooltip') as HTMLElement;
      expect(tooltip).not.toBeNull();
      expect(tooltip.querySelector('.field-tooltip-title')?.textContent).toMatch(entry.name);
      expect(tooltip.querySelector('.field-tooltip-desc')?.textContent).toMatch(entry.description);
      await act(async () => {
        entry.row.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
      });
      await flush();
      expect(document.querySelector('.field-tooltip')).toBeNull();
    }

    const weatherRow = everyoneRows[0] as HTMLElement;
    await act(async () => {
      weatherRow.focus();
    });
    await flush();
    expect(document.querySelector('.field-tooltip')?.textContent).toMatch(/Water-type/);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.field-tooltip')).toBeNull();

    // Inactive optional field effects (Tailwind, Trick Room, other pseudo-weather) are hidden.
    const plain = await createStoreWithStream(battleStream(ACTIVE_REQUEST));
    await mount(h(Battle, { battle: plain.store.getSnapshot() }));
    const plainField = container.querySelector('.field-bar') as HTMLElement;
    expect(plainField.textContent).not.toContain('Tailwind');
    expect(plainField.textContent).not.toContain('Trick Room');
    expect(plainField.querySelector('.field-tile-tailwind')).toBeNull();
    expect(plainField.querySelector('.field-tile-wide')).toBeNull();
  });

  it('shows computed stats on hover/focus over your active Pokemon sprite only', async () => {
    let pikachu = createSetForSpecies('Pikachu', 'Electric');
    pikachu = updateEv(pikachu, 'spa', 252).set;
    pikachu = updateEv(pikachu, 'spd', 4).set;
    pikachu = updateEv(pikachu, 'spe', 252).set;
    pikachu = updateIv(pikachu, 'atk', 0).set;
    pikachu = updateNature(pikachu, 'Timid').set;

    const active = await createStoreWithStream(battleStream(ACTIVE_REQUEST));
    await mount(h(Battle, { battle: active.store.getSnapshot(), ownTeamSets: [pikachu] }));
    const selfPanel = container.querySelector('.mon-panel-self') as HTMLElement;
    const opponentPanel = container.querySelector('.mon-panel-opponent') as HTMLElement;
    expect(document.querySelector('.mon-stats-tooltip')).toBeNull();
    expect(document.querySelector('.mon-stats-tooltip')).toBeNull();
    const trigger = selfPanel.querySelector('.mon-stats-trigger') as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    expect(trigger.getAttribute('aria-label')).toContain('Attack 103');
    expect(trigger.getAttribute('aria-label')).not.toContain('Total');

    // Hovering the box outside the Pokemon sprite does not open the stats card.
    await act(async () => {
      selfPanel
        .querySelector('.mon-info')!
        .dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.mon-stats-tooltip')).toBeNull();

    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const tooltip = document.querySelector('.mon-stats-tooltip') as HTMLElement;
    expect(tooltip).not.toBeNull();
    expect(tooltip.getAttribute('role')).toBe('tooltip');
    const rows = [...tooltip.querySelectorAll('.mon-stats-tooltip-row')].map((row) => ({
      label: row.querySelector('.mon-stats-tooltip-label')?.textContent,
      value: row.querySelector('.mon-stats-tooltip-value')?.textContent,
    }));
    expect(rows).toEqual([
      { label: 'HP', value: '211' },
      { label: 'Attack', value: '103' },
      { label: 'Defense', value: '116' },
      { label: 'Sp. Atk', value: '199' },
      { label: 'Sp. Def', value: '137' },
      { label: 'Speed', value: '306' },
    ]);
    expect(tooltip.textContent).not.toContain('Total');
    expect(tooltip.textContent).not.toContain('1072');
    expect(tooltip.querySelector('[data-stat],[data-tone],[data-type],[data-nature]')).toBeNull();

    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.mon-stats-tooltip')).toBeNull();

    await act(async () => {
      opponentPanel.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.mon-stats-tooltip')).toBeNull();

    await act(async () => {
      trigger.focus();
    });
    await flush();
    expect(document.querySelector('.mon-stats-tooltip')?.textContent).toContain('306');
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.mon-stats-tooltip')).toBeNull();

    // Without the saved team sets there are no computed stats to show for your Pokemon.
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    expect(container.querySelector('.mon-panel-self .mon-stats-trigger')).toBeNull();
  });

  it('shows random-battle own moves on hover and opens own details from the right-click context menu', async () => {
    const randomRequest = ACTIVE_REQUEST.replace(
      '"ident":"p1: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":true',
      '"ident":"p1: Pikachu","details":"Pikachu, L80, M","condition":"135/160","moves":["thunderbolt","surf","quickattack","protect"],"stats":{"atk":103,"def":116,"spa":199,"spd":137,"spe":306},"ability":"static","baseAbility":"static","item":"lightball","teraType":"Electric","terastallized":"","active":true',
    );
    expect(randomRequest).not.toBe(ACTIVE_REQUEST);
    const active = await createStoreWithStream(
      battleStream(randomRequest, 'battle-gen9randombattle-8701'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();

    const selfPanel = () => container.querySelector('.mon-panel-self') as HTMLElement;
    const opponentPanel = () => container.querySelector('.mon-panel-opponent') as HTMLElement;
    const trigger = selfPanel().querySelector('.mon-stats-trigger') as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    expect(trigger.getAttribute('aria-label')).toContain('Attack 103');
    expect(trigger.getAttribute('aria-label')).toContain('Thunderbolt');
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const tooltip = document.querySelector('.mon-stats-tooltip') as HTMLElement;
    expect(tooltip).not.toBeNull();
    expect(tooltip.textContent).toContain('Moves');
    expect(tooltip.textContent).toContain('Thunderbolt');
    expect(tooltip.textContent).toContain('Surf');
    expect(tooltip.textContent).toContain('Quick Attack');
    expect(tooltip.textContent).toContain('Protect');
    expect(tooltip.textContent).toContain('306');

    await act(async () => {
      selfPanel().dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, clientX: 64, clientY: 72 }),
      );
    });
    await flush();
    const menu = container.querySelector('.battle-context-menu') as HTMLElement;
    expect(menu).not.toBeNull();
    expect(menu.getAttribute('role')).toBe('menu');
    const detailsItem = menu.querySelector('[role="menuitem"]') as HTMLButtonElement;
    expect(detailsItem?.textContent).toBe('Details');
    expect(document.activeElement).toBe(detailsItem);
    await act(async () => {
      detailsItem.click();
    });
    await flush();
    expect(container.querySelector('.battle-context-menu')).toBeNull();
    const dialog = container.querySelector('.own-pokemon-dialog') as HTMLElement;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.textContent).toContain('Pikachu');
    expect(dialog.textContent).toContain('Level 80');
    expect(dialog.textContent).toContain('Static');
    expect(dialog.textContent).toContain('Light Ball');
    expect(dialog.textContent).toContain('Electric');
    expect(dialog.textContent).toContain('Thunderbolt');
    expect(dialog.textContent).toContain('Surf');
    expect(dialog.textContent).toContain('Quick Attack');
    expect(dialog.textContent).toContain('Protect');
    expect(dialog.textContent).toContain('306');
    expect(dialog.querySelector('.own-pokemon-dialog-sprite .species-sprite')).not.toBeNull();
    expect(dialog.querySelector('.own-pokemon-dialog-vitals')?.textContent).toContain('HP');
    expect(dialog.querySelector('.own-pokemon-dialog-traits')?.textContent).toContain('Static');
    expect(dialog.querySelector('.own-pokemon-dialog-traits')?.textContent).toContain('Light Ball');
    expect(
      dialog.querySelectorAll('.own-pokemon-dialog-stats .own-pokemon-dialog-stat'),
    ).toHaveLength(6);
    expect(dialog.querySelectorAll('.own-pokemon-move-list .own-pokemon-move')).toHaveLength(4);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(container.querySelector('.own-pokemon-dialog')).toBeNull();

    // Opponent panels keep the normal browser context menu (no own-details menu).
    await act(async () => {
      opponentPanel().dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, clientX: 24, clientY: 24 }),
      );
    });
    await flush();
    expect(container.querySelector('.battle-context-menu')).toBeNull();

    // Own team-strip hover shows moves and right-click opens own details for bench Pokemon.
    const activeStripIcon = container.querySelector(
      '.battle-team-strip-self .battle-team-icon.is-active',
    ) as HTMLElement;
    await act(async () => {
      activeStripIcon.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const stripTooltip = document.querySelector('.battle-team-tooltip') as HTMLElement;
    expect(stripTooltip).not.toBeNull();
    expect(stripTooltip.textContent).toContain('Moves');
    expect(stripTooltip.textContent).toContain('Thunderbolt');

    const benchIcon = container.querySelector(
      '.battle-team-strip-self button[aria-label="Switch to Charizard"]',
    ) as HTMLButtonElement;
    await act(async () => {
      benchIcon.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, clientX: 32, clientY: 40 }),
      );
    });
    await flush();
    const benchMenu = container.querySelector('.battle-context-menu') as HTMLElement;
    expect(benchMenu).not.toBeNull();
    await act(async () => {
      (benchMenu.querySelector('[role="menuitem"]') as HTMLButtonElement).click();
    });
    await flush();
    const benchDialog = container.querySelector('.own-pokemon-dialog') as HTMLElement;
    expect(benchDialog).not.toBeNull();
    expect(benchDialog.textContent).toContain('Charizard');
    await act(async () => {
      (benchDialog.querySelector('.own-pokemon-dialog-close') as HTMLButtonElement).click();
    });
    await flush();
    expect(container.querySelector('.own-pokemon-dialog')).toBeNull();
  });

  it('shows Judgment as the holder Arceus forme type in the move card, hover, and details views', async () => {
    const battleId = 'battle-gen9randombattle-8710';
    const request =
      '|request|{"rqid":5,"side":{"id":"p1","name":"Alice","pokemon":[' +
      '{"ident":"p1: Arceus","details":"Arceus-Rock, L74","condition":"61/300","stats":{"atk":182,"def":221,"spa":221,"spd":221,"spe":221},"moves":["recover","earthpower","calmmind","judgment"],"ability":"multitype","baseAbility":"multitype","item":"stoneplate","teraType":"Dragon","terastallized":"","active":true}' +
      ']},"active":[{"moves":[' +
      '{"move":"Recover","id":"recover","pp":8,"maxpp":8,"disabled":false,"target":"self"},' +
      '{"move":"Earth Power","id":"earthpower","pp":16,"maxpp":16,"disabled":false,"target":"normal"},' +
      '{"move":"Calm Mind","id":"calmmind","pp":32,"maxpp":32,"disabled":false,"target":"self"},' +
      '{"move":"Judgment","id":"judgment","pp":10,"maxpp":10,"disabled":false,"target":"normal"}' +
      ']}]}';
    const stream = [
      `>${battleId}`,
      '|player|p1|Alice|1|',
      '|player|p2|Bob|2|',
      '|teamsize|p1|1|',
      '|teamsize|p2|1|',
      '|gametype|singles|',
      '|gen|9|',
      '|tier|[Gen 9] Random Battle|',
      '|clearpoke|',
      '|poke|p1|Arceus-Rock, M|',
      '|poke|p2|Cramorant, M|',
      '|start|',
      '|switch|p1a: Arceus|Arceus-Rock, L74|61/300',
      '|switch|p2a: Cramorant|Cramorant, M|100/100',
      '|turn|1',
      request,
    ].join('\n');
    const active = await createStoreWithStream(stream);
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    expect(active.store.getSnapshot().battle.state.ownTeam?.[0]).toMatchObject({
      species: 'Arceus-Rock',
      item: 'Stone Plate',
    });

    const judgmentButton = [...container.querySelectorAll('.battle-move-card')].find((button) =>
      (button.textContent ?? '').includes('Judgment'),
    ) as HTMLButtonElement;
    expect(judgmentButton).toBeDefined();
    expect(judgmentButton.getAttribute('data-type')).toBe('Rock');
    expect(judgmentButton.textContent).toContain('Rock');
    expect(judgmentButton.textContent).not.toContain('Normal');
    const effectiveness = judgmentButton.querySelector('.battle-move-effectiveness');
    expect(effectiveness?.textContent).toContain('2× vs Cramorant');
    expect(effectiveness?.getAttribute('title')).toContain('Super effective');

    const selfPanel = () => container.querySelector('.mon-panel-self') as HTMLElement;
    const trigger = selfPanel().querySelector('.mon-stats-trigger') as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    expect(trigger.getAttribute('aria-label')).toContain('Judgment');
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const judgmentHover = [...document.querySelectorAll('.mon-stats-tooltip-move')].find((row) =>
      (row.textContent ?? '').includes('Judgment'),
    ) as HTMLElement;
    expect(judgmentHover).toBeDefined();
    expect(judgmentHover.textContent).toContain('Rock');

    await act(async () => {
      selfPanel().dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, clientX: 40, clientY: 40 }),
      );
    });
    await flush();
    const detailsItem = container.querySelector(
      '.battle-context-menu [role="menuitem"]',
    ) as HTMLButtonElement;
    await act(async () => {
      detailsItem.click();
    });
    await flush();
    const dialog = container.querySelector('.own-pokemon-dialog') as HTMLElement;
    expect(dialog).not.toBeNull();
    const judgmentRow = [...dialog.querySelectorAll('.own-pokemon-move')].find((row) =>
      (row.textContent ?? '').includes('Judgment'),
    ) as HTMLElement;
    expect(judgmentRow).toBeDefined();
    expect(judgmentRow.getAttribute('data-type')).toBe('Rock');
    expect(judgmentRow.textContent).toContain('Rock');
  });

  it('shows the opponent speed range on hover/focus over the enemy sprite only', async () => {
    const active = await createStoreWithStream(battleStream(ACTIVE_REQUEST));
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const opponentPanel = container.querySelector('.mon-panel-opponent') as HTMLElement;
    const trigger = opponentPanel.querySelector('.mon-stats-trigger') as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    expect(trigger.getAttribute('aria-label')).toMatch(/speed range/i);
    expect(trigger.getAttribute('aria-label')).toContain('150 to 287');
    expect(document.querySelector('.mon-stats-tooltip')).toBeNull();

    await act(async () => {
      opponentPanel
        .querySelector('.mon-info')!
        .dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.mon-stats-tooltip')).toBeNull();

    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const tooltip = document.querySelector('.mon-stats-tooltip') as HTMLElement;
    expect(tooltip).not.toBeNull();
    expect(tooltip.getAttribute('role')).toBe('tooltip');
    expect(tooltip.querySelector('.mon-stats-tooltip-label')?.textContent).toBe('Speed range');
    expect(tooltip.querySelector('.mon-stats-tooltip-value')?.textContent).toBe('150-287');
    expect(tooltip.querySelector('.mon-stats-tooltip-total')).toBeNull();

    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.mon-stats-tooltip')).toBeNull();

    await act(async () => {
      trigger.focus();
    });
    await flush();
    expect(document.querySelector('.mon-stats-tooltip')?.textContent).toContain('150-287');
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.mon-stats-tooltip')).toBeNull();
  });

  it('shows ? placeholder sprites for unrevealed opponent team slots', async () => {
    const stream = battleStream(ACTIVE_REQUEST)
      .split('\n')
      .filter((line) => !line.startsWith('|poke|p2|'))
      .join('\n');
    const { store } = await createStoreWithStream(stream);
    await mount(h(Battle, { battle: store.getSnapshot() }));
    const opponentStrip = container.querySelector('.battle-team-strip-opponent') as HTMLElement;
    expect(opponentStrip).not.toBeNull();
    expect(opponentStrip.querySelectorAll('.battle-team-slot')).toHaveLength(6);
    const unknownIcons = [...opponentStrip.querySelectorAll('.battle-team-icon.is-unknown')];
    expect(unknownIcons).toHaveLength(5);
    for (const icon of unknownIcons) {
      expect(icon.textContent?.trim()).toBe('?');
      expect(icon.getAttribute('aria-label')).toContain('unknown Pokémon');
      expect(icon.querySelector('.battle-team-icon-unknown')?.textContent?.trim()).toBe('?');
      expect(icon.querySelector('.battle-team-hp.is-unknown')).not.toBeNull();
    }
    expect(opponentStrip.querySelector('[aria-label*="Gyarados"]')).not.toBeNull();
    await act(async () => {
      unknownIcons[0]!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      unknownIcons[0]!.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.battle-team-tooltip')).toBeNull();
  });

  it('shows exact HP only when the total is known and percentages otherwise', async () => {
    const request = ACTIVE_REQUEST.replace(
      '"ident":"p1: Pikachu","details":"Pikachu, M","condition":"100/100"',
      '"ident":"p1: Pikachu","details":"Pikachu, M","condition":"135/160"',
    );
    const active = await createStoreWithStream(battleStream(request));
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const selfPanel = () => container.querySelector('.mon-panel-self') as HTMLElement;
    const opponentPanel = () => container.querySelector('.mon-panel-opponent') as HTMLElement;
    expect(selfPanel().querySelector('.hp-text')?.textContent).toBe('HP 84% (135/160)');
    expect(opponentPanel().querySelector('.hp-text')?.textContent).toBe('HP 100%');

    // Revealed opponent bench health stays percentage-only because its total HP is unknown.
    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-1234',
        '|-damage|p2a: Gyarados|60/100',
        '|switch|p2a: Vaporeon|Vaporeon, M|100/100',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const opponentStrip = container.querySelector('.battle-team-strip-opponent') as HTMLElement;
    const gyarados = opponentStrip.querySelector('[aria-label*="Gyarados"]') as HTMLElement | null;
    expect(gyarados).not.toBeNull();
    await act(async () => {
      gyarados!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const tip = document.querySelector('.battle-team-tooltip') as HTMLElement;
    expect(tip).not.toBeNull();
    expect(tip.textContent).toContain('HP 60%');
    expect(tip.textContent).not.toContain('60/100');
  });

  it('shows team icon strips with hover info and click-to-switch for own bench Pokemon', async () => {
    const benchRequest = ACTIVE_REQUEST.replace(
      '"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100"',
      '"ident":"p1: Charizard","details":"Charizard, M","condition":"75/100 par"',
    );
    const active = await createStoreWithStream(battleStream(benchRequest));
    const onChooseSwitch = vi.fn(async () => {});
    await mount(
      h(Battle, {
        battle: active.store.getSnapshot(),
        onChooseMove: async (index: number) => active.store.chooseMove(index),
        onChooseSwitch,
        onConfirmPreview: async () => active.store.confirmTeamPreview(),
        onRequestForfeit: () => active.store.requestForfeit(),
        onConfirmForfeit: async () => active.store.confirmForfeit(),
        onCancelForfeit: () => active.store.cancelForfeit(),
        onQueueAgain: vi.fn(),
      }),
    );
    const arena = container.querySelector('.battle-actives') as HTMLElement;
    const arenaChildren = [...arena.children].map((child) => child.className);
    expect(arenaChildren[0]).toContain('battle-arena-stage');
    const stage = arena.children[0] as HTMLElement;
    const stageChildren = [...stage.children].map((child) => child.className);
    expect(stageChildren[0]).toContain('battle-arena-row-opponent');
    expect(stageChildren[1]).toContain('battle-arena-row-self');
    const opponentRow = opponentRowFrom(arena);
    const selfRow = selfRowFrom(arena);
    const opponentCombatant = opponentRow.children[0] as HTMLElement;
    const selfCombatant = selfRow.children[0] as HTMLElement;
    const opponentCombatantChildren = [...opponentCombatant.children].map(
      (child) => child.className,
    );
    expect(opponentCombatantChildren[0]).toContain('battle-bench-row-opponent');
    expect(opponentCombatantChildren[1]).toContain('mon-panel-opponent');
    const opponentBenchRow = opponentCombatant.children[0] as HTMLElement;
    expect(opponentBenchRow.querySelector('.battle-timer')).not.toBeNull();
    expect(opponentBenchRow.querySelector('.battle-team-strip-opponent')).not.toBeNull();
    expect(opponentBenchRow.children[1]?.className).toContain('battle-team-strip-opponent');
    expect(selfCombatant.children[0]?.className).toContain('mon-panel-self');
    expect(selfCombatant.children[1]?.className).toContain('battle-bench-row-self');
    const selfBenchRow = selfCombatant.children[1] as HTMLElement;
    expect(selfBenchRow.querySelector('.battle-team-strip-self')).not.toBeNull();
    expect(selfBenchRow.querySelector('.forfeit-section')).not.toBeNull();
    expect(selfBenchRow.children[1]?.className).toContain('battle-team-strip-self');
    expect(container.querySelector('.battle-meta-row')).toBeNull();
    const selfStrip = container.querySelector('.battle-team-strip-self') as HTMLElement;
    const opponentStrip = container.querySelector('.battle-team-strip-opponent') as HTMLElement;
    expect(selfStrip.querySelectorAll('.battle-team-slot')).toHaveLength(6);
    expect(opponentStrip.querySelectorAll('.battle-team-slot')).toHaveLength(6);
    expect(selfStrip.querySelector('button[aria-label="Switch to Pikachu"]')).toBeNull();
    const charizard = selfStrip.querySelector(
      'button[aria-label="Switch to Charizard"]',
    ) as HTMLButtonElement;
    expect(charizard).not.toBeNull();
    const charizardHp = charizard.querySelector('.battle-team-hp-fill') as HTMLElement;
    expect(charizardHp).not.toBeNull();
    expect(charizardHp.style.width).toBe('75%');
    expect(charizardHp.getAttribute('data-tone')).toBe('high');
    expect(charizard.querySelector('.battle-team-status')?.textContent).toBe('PAR');
    const activeIcon = selfStrip.querySelector('.battle-team-icon.is-active') as HTMLElement;
    expect(activeIcon.querySelector('.battle-team-hp-fill')?.getAttribute('style')).toContain(
      'width: 100%',
    );
    expect(activeIcon.querySelector('.battle-team-status')).toBeNull();
    const charizardArt = charizard.querySelector('.battle-team-icon-art') as HTMLElement;
    expect(charizardArt).not.toBeNull();
    expect(charizardArt.style.backgroundImage).toContain('pokemonicons-sheet.png');
    expect(charizardArt.style.backgroundPosition).toBe('-240px 0px');
    const activePikachuArt = selfStrip.querySelector(
      '.battle-team-icon.is-active .battle-team-icon-art',
    ) as HTMLElement;
    expect(activePikachuArt.style.backgroundPosition).toBe('-40px -60px');
    await act(async () => {
      charizard.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const selfTip = document.querySelector('.battle-team-tooltip') as HTMLElement;
    expect(selfTip).not.toBeNull();
    expect(selfTip.textContent).toContain('Charizard');
    expect(selfTip.textContent).toContain('Fire');
    expect(selfTip.textContent).toContain('HP 75% (75/100)');
    expect(selfTip.textContent).toContain('Status: Paralysis');
    expect(selfTip.textContent).toContain('Click to switch in');

    const vaporeon = [...opponentStrip.querySelectorAll('.battle-team-icon')].find((icon) =>
      (icon.getAttribute('aria-label') ?? '').includes('Vaporeon'),
    ) as HTMLElement;
    expect(vaporeon).not.toBeNull();
    expect(vaporeon.querySelector('.battle-team-hp.is-unknown')).not.toBeNull();
    expect(vaporeon.querySelector('.battle-team-hp-fill')).toBeNull();
    expect(vaporeon.querySelector('.battle-team-status')).toBeNull();
    await act(async () => {
      charizard.dispatchEvent(
        new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }),
      );
      vaporeon.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const opponentTip = document.querySelector('.battle-team-tooltip') as HTMLElement;
    expect(opponentTip).not.toBeNull();
    expect(opponentTip.textContent).toContain('Vaporeon');
    expect(opponentTip.textContent).toContain('HP not revealed');
    expect(opponentTip.textContent).not.toContain('Status:');

    await act(async () => {
      charizard.click();
    });
    await flush();
    expect(onChooseSwitch).toHaveBeenCalledWith(2);

    const fainted = await createStoreWithStream(
      battleStream([ACTIVE_REQUEST, '|faint|p1a: Pikachu', '|faint|p2a: Gyarados'].join('\n')),
    );
    await mount(h(Battle, { battle: fainted.store.getSnapshot() }));
    const faintedSelf = container.querySelector(
      '.battle-team-strip-self .battle-team-icon.is-fainted',
    ) as HTMLElement | null;
    expect(faintedSelf).not.toBeNull();
    expect(faintedSelf?.querySelector('.battle-team-status')?.textContent).toBe('FNT');
    expect(faintedSelf?.querySelector('.battle-team-icon-art')?.getAttribute('style')).toContain(
      'pokemonicons-sheet.png',
    );
    const faintedOpponent = container.querySelector(
      '.battle-team-strip-opponent .battle-team-icon.is-fainted',
    ) as HTMLElement | null;
    expect(faintedOpponent).not.toBeNull();
    expect(faintedOpponent?.getAttribute('aria-label')).toContain('Gyarados');
  });

  it('shows battle room chat in a collapsible floating widget and sends explicit chat messages', async () => {
    const active = await createStoreWithStream(
      battleStream(
        [
          ACTIVE_REQUEST,
          '|c|Bob|Good luck!',
          '|c:|1700000001|Alice|You too!',
          '|raw|<b>Server broadcast:</b> keep it clean.',
        ].join('\n'),
      ),
    );
    const onSendChat = vi.fn(async () => {});
    await mount(
      h(Battle, {
        battle: active.store.getSnapshot(),
        onChooseMove: async (index: number) => active.store.chooseMove(index),
        onChooseSwitch: async (slot: number) => active.store.chooseSwitch(slot),
        onConfirmPreview: async () => active.store.confirmTeamPreview(),
        onRequestForfeit: () => active.store.requestForfeit(),
        onConfirmForfeit: async () => active.store.confirmForfeit(),
        onCancelForfeit: () => active.store.cancelForfeit(),
        onQueueAgain: vi.fn(),
        onSendChat,
      }),
    );
    const chat = container.querySelector('.battle-chat') as HTMLElement;
    expect(chat).not.toBeNull();
    expect(chat.classList.contains('is-collapsed')).toBe(true);
    const chatToggle = chat.querySelector('.battle-chat-toggle') as HTMLButtonElement;
    expect(chatToggle).not.toBeNull();
    expect(chatToggle.getAttribute('aria-expanded')).toBe('false');
    expect(chatToggle.getAttribute('aria-label')).toBe('Expand battle chat');
    expect(chat.querySelector('.battle-chat-log')).toBeNull();
    const unread = chat.querySelector('.battle-chat-unread') as HTMLElement;
    expect(unread).not.toBeNull();
    expect(unread.getAttribute('role')).toBe('status');
    expect(unread.getAttribute('aria-label')).toBe('1 unread message');
    expect(unread.textContent).toBe('1');
    expect(chat.querySelector('.battle-chat-header')?.textContent).toContain('Battle chat');
    expect(chat.querySelector('.battle-chat-subtitle')?.textContent).toContain('Bob');
    await act(async () => {
      chatToggle.click();
    });
    await flush();
    expect(chat.classList.contains('is-open')).toBe(true);
    expect(chatToggle.getAttribute('aria-expanded')).toBe('true');
    expect(chatToggle.getAttribute('aria-label')).toBe('Collapse battle chat');
    expect(chat.querySelector('.battle-chat-unread')).toBeNull();
    const messages = [...chat.querySelectorAll('.battle-chat-message')] as HTMLElement[];
    expect(messages).toHaveLength(2);
    expect(messages[0]?.textContent).toContain('Bob:');
    expect(messages[0]?.textContent).toContain('Good luck!');
    expect(messages[0]?.classList.contains('is-self')).toBe(false);
    expect(messages[1]?.textContent).toContain('Alice:');
    expect(messages[1]?.textContent).toContain('You too!');
    expect(messages[1]?.classList.contains('is-self')).toBe(true);
    expect(chat.textContent).not.toContain('Server broadcast');

    const input = chat.querySelector('input[aria-label="Chat message"]') as HTMLInputElement;
    const form = chat.querySelector('form') as HTMLFormElement;
    expect(input).not.toBeNull();
    expect(form).not.toBeNull();
    await act(async () => {
      setInputValue(input, 'Nice team!');
    });
    await flush();
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();
    expect(onSendChat).toHaveBeenCalledWith('Nice team!');
    expect(input.value).toBe('');

    await act(async () => {
      setInputValue(input, '/forfeit');
    });
    await flush();
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();
    expect(onSendChat).toHaveBeenCalledTimes(1);
    expect(chat.querySelector('.battle-chat-error')?.textContent).toMatch(/slash/i);

    await mount(
      h(Battle, {
        battle: active.store.getSnapshot(),
        blocked: true,
        onSendChat,
      }),
    );
    const blockedChat = container.querySelector('.battle-chat') as HTMLElement;
    expect(blockedChat).not.toBeNull();
    const blockedToggle = blockedChat.querySelector('.battle-chat-toggle') as HTMLButtonElement;
    if (blockedToggle.getAttribute('aria-expanded') === 'false') {
      await act(async () => {
        blockedToggle.click();
      });
      await flush();
    }
    expect((blockedChat.querySelector('input') as HTMLInputElement).disabled).toBe(true);
    expect((blockedChat.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('shows a red unread notice for new chat messages while collapsed and clears it when expanded', async () => {
    const active = await createStoreWithStream(battleStream(ACTIVE_REQUEST));
    const chat = () => container.querySelector('.battle-chat') as HTMLElement;
    await mount(h(Battle, { battle: active.store.getSnapshot(), onSendChat: vi.fn() }));
    expect(chat().classList.contains('is-collapsed')).toBe(true);
    expect(chat().querySelector('.battle-chat-unread')).toBeNull();

    await active.store.ingestServerStream(
      ['>battle-gen9monotype-1234', '|c|Bob|Hello there'].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot(), onSendChat: vi.fn() }));
    const notice = chat().querySelector('.battle-chat-unread') as HTMLElement;
    expect(notice).not.toBeNull();
    expect(notice.textContent).toBe('1');
    expect(notice.getAttribute('aria-label')).toBe('1 unread message');
    expect(notice.getAttribute('title')).toBe('Bob: Hello there');

    let toggle = chat().querySelector('.battle-chat-toggle') as HTMLButtonElement;
    await act(async () => {
      toggle.click();
    });
    await flush();
    expect(chat().querySelector('.battle-chat-unread')).toBeNull();
    expect(chat().textContent).toContain('Hello there');

    toggle = chat().querySelector('.battle-chat-toggle') as HTMLButtonElement;
    await act(async () => {
      toggle.click();
    });
    await flush();
    expect(chat().querySelector('.battle-chat-unread')).toBeNull();

    await active.store.ingestServerStream(
      ['>battle-gen9monotype-1234', '|c|Bob|Second message', '|c|Alice|Self message'].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot(), onSendChat: vi.fn() }));
    const secondNotice = chat().querySelector('.battle-chat-unread') as HTMLElement;
    expect(secondNotice.textContent).toBe('1');
    expect(secondNotice.getAttribute('aria-label')).toBe('1 unread message');

    toggle = chat().querySelector('.battle-chat-toggle') as HTMLButtonElement;
    await act(async () => {
      toggle.click();
    });
    await flush();
    expect(chat().textContent).toContain('Second message');
    expect(chat().textContent).toContain('Self message');

    await active.store.ingestServerStream(
      ['>battle-gen9monotype-1234', '|c|Bob|While open'].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot(), onSendChat: vi.fn() }));
    toggle = chat().querySelector('.battle-chat-toggle') as HTMLButtonElement;
    await act(async () => {
      toggle.click();
    });
    await flush();
    expect(chat().classList.contains('is-collapsed')).toBe(true);
    expect(chat().querySelector('.battle-chat-unread')).toBeNull();
  });

  it('renders compact battle header info for the application top bar', async () => {
    const active = await createStoreWithStream(
      battleStream([ACTIVE_REQUEST, '|users|4,Alice,Bob,@Mod,+Fan'].join('\n')),
    );
    await mount(h(BattleHeaderInfo, { battle: active.store.getSnapshot(), compact: true }));
    const title = container.querySelector('.topbar-battle-info .topbar-battle-title');
    expect(title?.textContent).toContain('Monotype');
    expect(title?.textContent).not.toContain('Battle —');
    expect(container.querySelector('.topbar-battle-info .player-self')?.textContent).toContain(
      'Alice',
    );
    expect(container.querySelector('.topbar-battle-info .player-opponent')?.textContent).toContain(
      'Bob',
    );
    expect(container.querySelector('.topbar-battle-info .battle-turn-chip')?.textContent).toBe(
      'Turn 1',
    );
    expect(container.querySelector('.topbar-battle-info .battle-spectators')).not.toBeNull();
    const css = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    expect(css).toMatch(/\.app-topbar\.has-battle-info\s*\{[^}]*justify-content:\s*space-between/s);
    expect(css).toMatch(/\.topbar-battle-slot\s*\{[^}]*flex:\s*1 1 20rem/s);
    expect(css).toMatch(/\.topbar-battle-title\s*\{[^}]*font-size:\s*0\.95rem/s);
  });

  it('shows a spectator counter and name list on hover/focus when spectators are present', async () => {
    const active = await createStoreWithStream(
      battleStream([ACTIVE_REQUEST, '|users|4,Alice,Bob,@Mod,+Fan', '|j|NewFan'].join('\n')),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const spectators = container.querySelector('.battle-spectators') as HTMLElement;
    expect(spectators).not.toBeNull();
    const trigger = spectators.querySelector('.battle-spectators-trigger') as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    expect(trigger.textContent).toContain('Spectators');
    expect(spectators.querySelector('.battle-spectators-count')?.textContent).toBe('3');
    expect(document.querySelector('.battle-spectators-tooltip')).toBeNull();
    await act(async () => {
      trigger.focus();
    });
    await flush();
    const tip = document.querySelector('.battle-spectators-tooltip') as HTMLElement;
    expect(tip).not.toBeNull();
    expect(tip.textContent).toContain('3 spectators');
    expect(tip.textContent).toContain('Mod');
    expect(tip.textContent).toContain('Fan');
    expect(tip.textContent).toContain('NewFan');
    expect(tip.textContent).not.toContain('Alice');
    expect(tip.textContent).not.toContain('Bob');
    await act(async () => {
      trigger.blur();
    });
    await flush();
    expect(document.querySelector('.battle-spectators-tooltip')).toBeNull();

    const noSpectators = await createStoreWithStream(battleStream(ACTIVE_REQUEST));
    await mount(h(Battle, { battle: noSpectators.store.getSnapshot() }));
    expect(container.querySelector('.battle-spectators')).toBeNull();
  });

  it('plays lightweight CSS battle animations from new events and honors the toggle and reduced motion', async () => {
    const active = await createStoreWithStream(battleStream(ACTIVE_REQUEST));
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();

    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-1234',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|40/100',
        '|-status|p2a: Gyarados|par',
        '|-boost|p1a: Pikachu|spa|1',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    expect(container.querySelector('.battle-fx-lifecycle')).not.toBeNull();
    const selfPanel = container.querySelector('.mon-panel-self') as HTMLElement;
    const opponentPanel = container.querySelector('.mon-panel-opponent') as HTMLElement;
    expect(selfPanel.className).toMatch(/fx-lunge-up/);
    expect(opponentPanel.className).toMatch(/fx-hit/);
    const arenaStage = container.querySelector('.battle-actives > .battle-arena-stage');
    expect(arenaStage).not.toBeNull();
    expect(arenaStage?.querySelector('.battle-arena-row-opponent')).not.toBeNull();
    expect(arenaStage?.querySelector('.battle-arena-row-self')).not.toBeNull();
    expect(arenaStage?.querySelector('.battle-fx-layer')).not.toBeNull();
    expect(arenaStage?.querySelector('.battle-controls')).toBeNull();
    expect(container.querySelector('.battle-actives > .battle-controls')).not.toBeNull();
    const moveLabel = container.querySelector('.battle-fx-layer .battle-fx-move-label');
    expect(moveLabel?.textContent).toBe('Thunderbolt');
    expect(moveLabel?.getAttribute('data-type')).toBe('Electric');
    expect(moveLabel?.className).toContain('is-target-opponent');
    expect(selfPanel.querySelector('.battle-fx-move-label')).toBeNull();
    expect(opponentPanel.querySelector('.battle-fx-move-label')).toBeNull();
    const projectile = container.querySelector('.battle-fx-projectile') as HTMLElement;
    expect(projectile).not.toBeNull();
    expect(projectile.getAttribute('data-type')).toBe('Electric');
    expect(projectile.getAttribute('data-category')).toBe('Special');
    expect(container.querySelector('.battle-fx-impact')).not.toBeNull();
    expect(container.querySelector('.battle-fx-status-overlay')?.getAttribute('data-status')).toBe(
      'par',
    );
    expect(container.querySelector('.battle-fx-boost-label')?.textContent).toBe('Sp. Atk +1');

    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect(container.querySelector('.battle-fx-projectile')).toBeNull();
    expect((container.querySelector('.mon-panel-self') as HTMLElement).className).not.toMatch(
      /fx-lunge-up/,
    );
    expect((container.querySelector('.mon-panel-opponent') as HTMLElement).className).not.toMatch(
      /fx-hit/,
    );

    // Multiple moves in one turn animate one after another, advancing on animationend.
    const twoMoves = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-5555'),
    );
    await mount(h(Battle, { battle: twoMoves.store.getSnapshot() }));
    await twoMoves.store.ingestServerStream(
      [
        '>battle-gen9monotype-5555',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|40/100',
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
        '|-damage|p1a: Pikachu|50/100',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: twoMoves.store.getSnapshot() }));
    await flush();
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-type')).toBe(
      'Electric',
    );
    expect((container.querySelector('.mon-panel-self') as HTMLElement).className).toMatch(
      /fx-lunge-up/,
    );
    expect((container.querySelector('.mon-panel-opponent') as HTMLElement).className).toMatch(
      /fx-hit/,
    );
    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    expect(container.querySelector('.battle-fx-lifecycle')).not.toBeNull();
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-type')).toBe(
      'Water',
    );
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-category')).toBe(
      'Physical',
    );
    const moveLabel2 = container.querySelector('.battle-fx-layer .battle-fx-move-label');
    expect(moveLabel2?.textContent).toBe('Waterfall');
    expect(moveLabel2?.className).toContain('is-target-self');
    expect(container.querySelector('.mon-panel .battle-fx-move-label')).toBeNull();
    expect((container.querySelector('.mon-panel-self') as HTMLElement).className).toMatch(/fx-hit/);
    expect((container.querySelector('.mon-panel-opponent') as HTMLElement).className).toMatch(
      /fx-lunge-down/,
    );
    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect((container.querySelector('.mon-panel-self') as HTMLElement).className).not.toMatch(
      /fx-hit/,
    );
    expect((container.querySelector('.mon-panel-opponent') as HTMLElement).className).not.toMatch(
      /fx-lunge-down/,
    );

    // Disabled via Settings -> no animation cues are applied.
    const settings = createSettingsStore({
      async read() {
        return null;
      },
      async write() {},
    });
    await settings.load();
    await settings.update({ battleAnimations: false });
    const disabledBattle = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-2222'),
    );
    await mount(h(Battle, { battle: disabledBattle.store.getSnapshot(), settings }));
    await disabledBattle.store.ingestServerStream(
      '>battle-gen9monotype-2222\n|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
    );
    await mount(h(Battle, { battle: disabledBattle.store.getSnapshot(), settings }));
    await flush();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect(container.querySelector('.battle-fx-projectile')).toBeNull();

    // prefers-reduced-motion -> no animation cues are applied.
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false;
      },
    })) as typeof window.matchMedia;
    try {
      const reducedBattle = await createStoreWithStream(
        battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-3333'),
      );
      await mount(h(Battle, { battle: reducedBattle.store.getSnapshot() }));
      await reducedBattle.store.ingestServerStream(
        [
          '>battle-gen9monotype-3333',
          '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
          '|-damage|p2a: Gyarados|40/100',
        ].join('\n'),
      );
      await mount(h(Battle, { battle: reducedBattle.store.getSnapshot() }));
      await flush();
      expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
      expect(container.querySelector('.battle-fx-projectile')).toBeNull();
    } finally {
      if (originalMatchMedia === undefined) {
        delete (window as unknown as { matchMedia?: unknown }).matchMedia;
      } else {
        window.matchMedia = originalMatchMedia;
      }
    }
  });

  it('keeps move selection locked until queued animations finish', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-7835'),
    );
    const onChooseMove = vi.fn();
    await mount(h(Battle, { battle: active.store.getSnapshot(), onChooseMove }));
    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-7835',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|40/100',
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
        '|-damage|p1a: Pikachu|50/100',
        '|turn|2',
        ACTIVE_REQUEST.replace('|request|{', '|request|{"rqid":2,'),
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot(), onChooseMove }));
    await flush();
    expect(container.querySelector('.battle-fx-lifecycle')).not.toBeNull();
    const controls = container.querySelector('.battle-controls') as HTMLElement;
    expect(controls.getAttribute('aria-busy')).toBe('true');
    expect(controls.className).toContain('is-locked');
    const moveButton = () =>
      [...container.querySelectorAll('.battle-move-button')].find((button) =>
        /Thunderbolt/.test(button.textContent ?? ''),
      ) as HTMLButtonElement;
    expect(moveButton().disabled).toBe(true);
    await act(async () => {
      moveButton().click();
    });
    await flush();
    expect(onChooseMove).not.toHaveBeenCalled();

    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    expect(container.querySelector('.battle-fx-lifecycle')).not.toBeNull();
    expect(moveButton().disabled).toBe(true);

    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    const unlockedControls = container.querySelector('.battle-controls') as HTMLElement;
    expect(unlockedControls.getAttribute('aria-busy')).toBeNull();
    expect(unlockedControls.className).not.toContain('is-locked');
    expect(moveButton().disabled).toBe(false);
    await act(async () => {
      moveButton().click();
    });
    await flush();
    expect(onChooseMove).toHaveBeenCalledWith(1);
  });

  it('shows next tick damage in active status hover tooltips', async () => {
    const active = await createStoreWithStream(
      battleStream(
        [
          ACTIVE_REQUEST,
          '|-status|p1a: Pikachu|brn',
          '|-status|p2a: Gyarados|tox',
          '|-damage|p2a: Gyarados|94/100 tox|[from] psn',
          '|-damage|p2a: Gyarados|82/100 tox|[from] psn',
        ].join('\n'),
        'battle-gen9monotype-7780',
      ),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();

    const selfIcon = container.querySelector(
      '.mon-panel-self .mon-status-icon[data-status="brn"]',
    ) as HTMLButtonElement;
    expect(selfIcon).not.toBeNull();
    expect(selfIcon.getAttribute('aria-label')).toContain('Next tick: 6 HP (1/16 max HP)');
    await act(async () => {
      selfIcon.focus();
    });
    await flush();
    const selfTip = document.querySelector('#battle-status-tip-self-brn') as HTMLElement;
    expect(selfTip.querySelector('.mon-status-tick')?.textContent).toBe(
      'Next tick: 6 HP (1/16 max HP)',
    );

    const opponentIcon = container.querySelector(
      '.mon-panel-opponent .mon-status-icon[data-status="tox"]',
    ) as HTMLButtonElement;
    expect(opponentIcon).not.toBeNull();
    await act(async () => {
      opponentIcon.focus();
    });
    await flush();
    const opponentTip = document.querySelector('#battle-status-tip-opponent-tox') as HTMLElement;
    expect(opponentTip.querySelector('.mon-status-tick')?.textContent).toBe(
      'Next tick: 18 HP (3/16 max HP, toxic stage 3)',
    );
  });

  it('animates missed turns for sleep, paralysis, and confusion', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-7781'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const advance = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };
    const selfPanel = () => container.querySelector('.mon-panel-self') as HTMLElement;
    const opponentPanel = () => container.querySelector('.mon-panel-opponent') as HTMLElement;

    await active.store.ingestServerStream(
      ['>battle-gen9monotype-7781', '|cant|p1a: Pikachu|slp'].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    expect(selfPanel().className).toMatch(/fx-asleep/);
    const sleepOverlay = selfPanel().querySelector('.battle-fx-incap-overlay') as HTMLElement;
    expect(sleepOverlay).not.toBeNull();
    expect(sleepOverlay.getAttribute('data-kind')).toBe('slp');
    expect(sleepOverlay.textContent).toContain('Asleep');
    expect(sleepOverlay.textContent).toContain("Can't move");
    await advance();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect(container.querySelector('.battle-fx-incap-overlay')).toBeNull();

    await active.store.ingestServerStream(
      ['>battle-gen9monotype-7781', '|cant|p2a: Gyarados|par'].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    expect(opponentPanel().className).toMatch(/fx-paralyzed/);
    const parOverlay = opponentPanel().querySelector('.battle-fx-incap-overlay') as HTMLElement;
    expect(parOverlay.getAttribute('data-kind')).toBe('par');
    expect(parOverlay.textContent).toContain('Paralyzed');
    await advance();

    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-7781',
        '|-activate|p1a: Pikachu|confusion',
        '|-damage|p1a: Pikachu|75/100|[from] confusion',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    expect(selfPanel().className).toMatch(/fx-confused/);
    const confusionOverlay = selfPanel().querySelector('.battle-fx-incap-overlay') as HTMLElement;
    expect(confusionOverlay.getAttribute('data-kind')).toBe('confusion');
    expect(confusionOverlay.textContent).toContain('Confused');
    expect(confusionOverlay.textContent).toContain('Hurt itself in confusion');
    expect(selfPanel().querySelector('.hp-text')?.textContent).toBe('HP 100% (100/100)');
    await advance();
    expect(selfPanel().querySelector('.hp-text')?.textContent).toBe('HP 75% (75/100)');
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
  });

  it('animates a Pokemon switching out and its replacement switching in, preserving shiny sprites', async () => {
    const shinyStream = battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-7778').replace(
      '|switch|p1a: Pikachu|Pikachu, M|',
      '|switch|p1a: Pikachu|Pikachu, M, shiny|',
    );
    const active = await createStoreWithStream(shinyStream);
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await active.store.ingestServerStream(
      ['>battle-gen9monotype-7778', '|switch|p1a: Charizard|Charizard, M|100/100'].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    const selfPanel = container.querySelector('.mon-panel-self') as HTMLElement;
    expect(selfPanel.querySelector('.mon-name')?.textContent).toBe('Charizard');
    expect(selfPanel.className).toMatch(/fx-switch-in/);
    expect(selfPanel.querySelector('.battle-fx-switch-chip.is-out')?.textContent).toBe(
      'Pikachu switched out',
    );
    expect(selfPanel.querySelector('.battle-fx-switch-chip.is-in')?.textContent).toBe(
      'Charizard switched in',
    );
    const outgoing = selfPanel.querySelector('.battle-fx-switch-out img.mon-sprite') as HTMLElement;
    expect(outgoing).not.toBeNull();
    expect(outgoing.getAttribute('src')).toContain('pikachu');
    expect(outgoing.getAttribute('src')).toContain('ani-back-shiny');
    expect(container.querySelector('.battle-fx-projectile')).toBeNull();

    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect((container.querySelector('.mon-panel-self') as HTMLElement).className).not.toMatch(
      /fx-switch-in/,
    );
    expect(container.querySelector('.battle-fx-switch-overlay')).toBeNull();
  });

  it('repeats the move animation for each hit of a multihit move', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-7776'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const opponentHp = () => container.querySelector('.mon-panel-opponent .hp-text')?.textContent;
    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-7776',
        '|move|p1a: Pikachu|Dual Wingbeat|p2a: Gyarados',
        '|-damage|p2a: Gyarados|75/100',
        '|-damage|p2a: Gyarados|50/100',
        '|-hitcount|p2a: Gyarados|2',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    const advance = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-type')).toBe(
      'Flying',
    );
    expect(container.querySelector('.battle-fx-layer .battle-fx-move-label')?.textContent).toBe(
      'Dual Wingbeat',
    );
    expect(opponentHp()).toBe('HP 100%');
    await advance();
    expect(container.querySelector('.battle-fx-lifecycle')).not.toBeNull();
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-type')).toBe(
      'Flying',
    );
    expect(container.querySelector('.battle-fx-layer .battle-fx-move-label')?.textContent).toBe(
      'Dual Wingbeat',
    );
    expect(opponentHp()).toBe('HP 75%');
    await advance();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect(opponentHp()).toBe('HP 50%');
  });

  it('holds active HP until the move animation hit completes', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-7777'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const opponentHp = () => container.querySelector('.mon-panel-opponent .hp-text')?.textContent;
    expect(opponentHp()).toBe('HP 100%');

    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-7777',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|40/100',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    expect(container.querySelector('.battle-fx-lifecycle')).not.toBeNull();
    expect(opponentHp()).toBe('HP 100%');

    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    expect(opponentHp()).toBe('HP 40%');
  });

  it('shows the Substitute sprite, badge, and create/block/break animations', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-7820'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const selfPanel = () => container.querySelector('.mon-panel-self') as HTMLElement;
    const advance = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };

    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-7820',
        '|move|p1a: Pikachu|Substitute|p1a: Pikachu',
        '|-start|p1a: Pikachu|Substitute',
        '|-damage|p1a: Pikachu|75/100',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();

    expect(selfPanel().className).toMatch(/fx-substitute/);
    expect(selfPanel().querySelector('.mon-substitute-sprite')?.getAttribute('src')).toContain(
      'sprites/ani-back/substitute.gif',
    );
    expect(selfPanel().querySelector('.battle-fx-substitute-label')?.textContent).toBe(
      'Substitute in place',
    );
    expect(selfPanel().querySelector('.badge-substitute')).toBeNull();

    await advance();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect(selfPanel().querySelector('.mon-substitute-sprite')).not.toBeNull();
    expect(selfPanel().querySelector('.badge-substitute')?.textContent).toBe('Substitute');
    expect(selfPanel().querySelector('.badge-substitute')?.getAttribute('title')).toBe(
      'Substitute is in place',
    );

    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-7820',
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
        '|-activate|p1a: Pikachu|move: Substitute|[damage]',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    expect(selfPanel().className).toMatch(/fx-substitute-block/);
    expect(selfPanel().querySelector('.battle-fx-substitute-label')?.textContent).toBe(
      'Substitute took the hit',
    );
    expect(selfPanel().querySelector('.mon-substitute-sprite')).not.toBeNull();
    await advance();
    expect(selfPanel().querySelector('.mon-substitute-sprite')).not.toBeNull();

    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-7820',
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
        '|-end|p1a: Pikachu|Substitute',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    expect(selfPanel().className).toMatch(/fx-substitute-break/);
    expect(selfPanel().querySelector('.battle-fx-substitute-label')?.textContent).toBe(
      'Substitute broke',
    );
    expect(selfPanel().querySelector('.mon-substitute-sprite')).not.toBeNull();
    await advance();
    expect(selfPanel().querySelector('.mon-substitute-sprite')).toBeNull();
    expect(selfPanel().querySelector('.badge-substitute')).toBeNull();
  });

  it('plays damaging knockouts as hit/damage then faint, keeping the old active until the switch-in step', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-7801'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const opponent = () => container.querySelector('.mon-panel-opponent') as HTMLElement;
    const opponentName = () => opponent().querySelector('.mon-name')?.textContent;
    const opponentHp = () => opponent().querySelector('.hp-text')?.textContent;
    const advance = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };
    expect(opponentName()).toBe('Gyarados');
    expect(opponentHp()).toBe('HP 100%');

    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-7801',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|0 fnt',
        '|faint|p2a: Gyarados',
        '|upkeep',
        '|switch|p2a: Vaporeon|Vaporeon, M|100/100',
        '|turn|2',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();

    // Hit/damage animation first: the faint animation has not started yet and HP waits for the hit.
    expect(opponentName()).toBe('Gyarados');
    expect(opponent().className).toMatch(/fx-hit/);
    expect(opponent().className).not.toMatch(/fx-faint/);
    expect(opponentHp()).toBe('HP 100%');
    expect(container.querySelector('.battle-fx-projectile')).not.toBeNull();

    await advance();
    // Damage has landed and the Pok�mon is now fainted at 0 HP, then the faint animation plays.
    expect(opponentName()).toBe('Gyarados');
    expect(opponent().className).toMatch(/fx-faint/);
    expect(opponent().className).not.toMatch(/fx-hit/);
    expect(opponent().className).toContain('is-fainted');
    expect(opponentHp()).toBe('HP 0%');
    expect(container.querySelector('.battle-fx-projectile')).toBeNull();
    expect(opponent().querySelector('.mon-type-line .status-fainted')?.textContent).toBe(
      '✕ Fainted',
    );
    expect(opponent().querySelector('.mon-type-line > .status-fainted')).not.toBeNull();
    expect(opponent().querySelector('.mon-type-main .mon-type-row')).not.toBeNull();
    expect(opponent().querySelector('.mon-header-side .status-fainted')).toBeNull();
    const faintedSprite = opponent().querySelector('img.mon-sprite') as HTMLImageElement;
    expect(faintedSprite.getAttribute('src')).toContain('/sprites/gen5/gyarados.png');
    expect(faintedSprite.getAttribute('src')).not.toContain('.gif');

    await advance();
    // Only after fainting does the replacement switch in.
    expect(opponentName()).toBe('Vaporeon');
    expect(opponent().className).toMatch(/fx-switch-in/);
    expect(opponent().querySelector('.battle-fx-switch-chip.is-out')?.textContent).toBe(
      'Gyarados switched out',
    );
    expect(opponentHp()).toBe('HP 100%');

    await advance();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect(opponentName()).toBe('Vaporeon');
    expect(opponentHp()).toBe('HP 100%');
  });

  it('orders live multi-frame knockouts through move, faint, switch, and the next turn move', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-7802'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const opponent = () => container.querySelector('.mon-panel-opponent') as HTMLElement;
    const opponentName = () => opponent().querySelector('.mon-name')?.textContent;
    const opponentHp = () => opponent().querySelector('.hp-text')?.textContent;
    const ingest = async (line: string) => {
      await active.store.ingestServerStream(['>battle-gen9monotype-7802', line].join('\n'));
      await mount(h(Battle, { battle: active.store.getSnapshot() }));
      await flush();
    };
    const advance = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };

    await ingest('|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados');
    await ingest('|-damage|p2a: Gyarados|0 fnt');
    await ingest('|faint|p2a: Gyarados');
    await ingest('|upkeep');
    await ingest('|switch|p2a: Vaporeon|Vaporeon, M|100/100');
    await ingest('|turn|2');
    await ingest('|move|p1a: Pikachu|Thunderbolt|p2a: Vaporeon');
    await ingest('|-damage|p2a: Vaporeon|40/100');

    // Still the original target and move animation while the earlier frames are queued.
    expect(opponentName()).toBe('Gyarados');
    expect(opponentHp()).toBe('HP 100%');
    expect(opponent().className).toMatch(/fx-hit/);
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-type')).toBe(
      'Electric',
    );

    await advance();
    // Separate damage frame queues its own hit step before the faint.
    expect(opponentName()).toBe('Gyarados');
    expect(opponentHp()).toBe('HP 100%');
    expect(opponent().className).toMatch(/fx-hit/);
    expect(container.querySelector('.battle-fx-projectile')).toBeNull();

    await advance();
    expect(opponentName()).toBe('Gyarados');
    expect(opponentHp()).toBe('HP 0%');
    expect(opponent().className).toMatch(/fx-faint/);
    expect(opponent().className).toContain('is-fainted');

    await advance();
    // Only after the faint does the queued replacement switch in.
    expect(opponentName()).toBe('Vaporeon');
    expect(opponentHp()).toBe('HP 100%');
    expect(opponent().className).toMatch(/fx-switch-in/);

    await advance();
    // The next turn's move hits the replacement at its switch-in HP, after its switch animation.
    expect(opponentName()).toBe('Vaporeon');
    expect(opponentHp()).toBe('HP 100%');
    expect(opponent().className).toMatch(/fx-hit/);
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-type')).toBe(
      'Electric',
    );

    await advance();
    expect(opponentName()).toBe('Vaporeon');
    expect(opponentHp()).toBe('HP 100%');
    expect(opponent().className).toMatch(/fx-hit/);
    expect(container.querySelector('.battle-fx-projectile')).toBeNull();

    await advance();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect(opponentName()).toBe('Vaporeon');
    expect(opponentHp()).toBe('HP 40%');
  });

  it('applies status icons contextually with the move/effect animation that changed them', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-7790'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const opponentStatuses = () =>
      [...container.querySelectorAll('.mon-panel-opponent .mon-status-icon')].map(
        (icon) => icon.textContent,
      );
    expect(opponentStatuses()).toEqual([]);

    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-7790',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|40/100',
        '|move|p1a: Pikachu|Thunder Wave|p2a: Gyarados',
        '|-status|p2a: Gyarados|par',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    const advance = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };

    // The status belongs to the second move, so it is not shown during the first move.
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-type')).toBe(
      'Electric',
    );
    expect(container.querySelector('.battle-fx-status-overlay')).toBeNull();
    expect(opponentStatuses()).toEqual([]);
    await advance();

    // During the status move, the cue animates but the badge waits for the step to finish.
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-category')).toBe(
      'Status',
    );
    expect(container.querySelector('.battle-fx-status-overlay')?.getAttribute('data-status')).toBe(
      'par',
    );
    expect(opponentStatuses()).toEqual([]);
    await advance();

    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect(opponentStatuses()).toEqual(['PAR']);
  });

  it('shows a miss cue and a dodge animation instead of a hit when an attack misses', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-7791'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-7791',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados|[miss]',
        '|-miss|p1a: Pikachu|p2a: Gyarados',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    const selfPanel = container.querySelector('.mon-panel-self') as HTMLElement;
    const opponentPanel = container.querySelector('.mon-panel-opponent') as HTMLElement;
    const projectile = container.querySelector('.battle-fx-projectile') as HTMLElement;
    expect(projectile.className).toContain('is-missed');
    expect(container.querySelector('.battle-fx-impact')).toBeNull();
    expect(container.querySelector('.battle-fx-miss')).toBeNull();
    expect(selfPanel.className).toMatch(/fx-lunge-up/);
    const missedMoveLabel = container.querySelector('.battle-fx-move-label');
    expect(missedMoveLabel?.textContent).toBe('Thunderbolt: Miss');
    expect(missedMoveLabel?.className).toContain('is-outcome-miss');
    expect(container.querySelectorAll('.battle-fx-move-label')).toHaveLength(1);
    expect(selfPanel.querySelector('.battle-fx-move-label')).toBeNull();
    expect(opponentPanel.className).toMatch(/fx-dodge/);
    expect(opponentPanel.className).not.toMatch(/fx-hit/);

    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect(container.querySelector('.battle-fx-move-label')).toBeNull();
    expect((container.querySelector('.mon-panel-opponent') as HTMLElement).className).not.toMatch(
      /fx-dodge/,
    );
  });

  it('shows the miss animation for 0x immune moves', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-7792'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-7792',
        '|move|p1a: Pikachu|Earthquake|p2a: Gyarados',
        '|-immune|p2a: Gyarados',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    const opponentPanel = container.querySelector('.mon-panel-opponent') as HTMLElement;
    expect(container.querySelector('.battle-fx-projectile')?.className).toContain('is-missed');
    expect(container.querySelector('.battle-fx-impact')).toBeNull();
    expect(container.querySelector('.battle-fx-miss')).toBeNull();
    const immuneLabel = container.querySelector('.battle-fx-layer .battle-fx-move-label');
    expect(immuneLabel?.textContent).toBe('Earthquake: No effect');
    expect(immuneLabel?.className).toContain('is-outcome-no-effect');
    expect(container.querySelectorAll('.battle-fx-move-label')).toHaveLength(1);
    expect(opponentPanel.className).toMatch(/fx-dodge/);
    expect(opponentPanel.className).not.toMatch(/fx-hit/);
  });

  it('combines the move name and Critical Hit outcome in one label', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-7793'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-7793',
        '|move|p1a: Pikachu|Waterfall|p2a: Gyarados',
        '|-crit|p2a: Gyarados',
        '|-damage|p2a: Gyarados|20/100',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    const critLabel = container.querySelector('.battle-fx-layer .battle-fx-move-label');
    expect(critLabel?.textContent).toBe('Waterfall: Critical Hit');
    expect(critLabel?.className).toContain('is-outcome-critical');
    expect(container.querySelectorAll('.battle-fx-move-label')).toHaveLength(1);
    expect(container.querySelector('.battle-fx-impact')).not.toBeNull();
    expect((container.querySelector('.mon-panel-opponent') as HTMLElement).className).toMatch(
      /fx-hit/,
    );
  });

  it('updates the active item box and greys out consumed single-use or knocked-off items', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-8800'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const opponentItem = () =>
      container.querySelector('.mon-panel-opponent [data-field="item"]') as HTMLElement;
    const opponentTrigger = () =>
      opponentItem().querySelector('.mon-item-trigger') as HTMLButtonElement;
    const ingest = async (lines: string[]) => {
      await active.store.ingestServerStream(['>battle-gen9monotype-8800', ...lines].join('\n'));
      await mount(h(Battle, { battle: active.store.getSnapshot() }));
    };
    expect(opponentItem().textContent).toBe('Not revealed');

    await ingest(['|-heal|p2a: Gyarados|60/100|[from] item: Leftovers']);
    expect(opponentItem().textContent).toContain('Leftovers');
    expect(opponentItem().querySelector('.mon-item-icon')).not.toBeNull();
    expect(opponentItem().classList.contains('is-removed')).toBe(false);
    expect(opponentItem().getAttribute('data-item-removed')).toBeNull();

    await ingest(['|-enditem|p2a: Gyarados|Leftovers|[from] move: Knock Off|[of] p1a: Pikachu']);
    expect(opponentItem().textContent).toContain('Leftovers');
    expect(opponentItem().querySelector('.mon-item-icon')).not.toBeNull();
    expect(opponentItem().classList.contains('is-removed')).toBe(true);
    expect(opponentItem().getAttribute('data-item-removed')).toBe('true');
    expect(opponentTrigger().classList.contains('is-removed')).toBe(true);

    await ingest([
      '|-item|p2a: Gyarados|Sitrus Berry',
      '|-enditem|p2a: Gyarados|Sitrus Berry|[eat]',
      '|-heal|p2a: Gyarados|75/100|[from] item: Sitrus Berry',
    ]);
    expect(opponentItem().textContent).toContain('Sitrus Berry');
    expect(opponentItem().querySelector('.mon-item-icon')).not.toBeNull();
    expect(opponentItem().classList.contains('is-removed')).toBe(true);

    await ingest(['|-item|p2a: Gyarados|Air Balloon']);
    expect(opponentItem().textContent).toContain('Air Balloon');
    expect(opponentItem().classList.contains('is-removed')).toBe(false);
    expect(opponentTrigger().classList.contains('is-removed')).toBe(false);
    const css = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    expect(css).toMatch(
      /\.mon-item-trigger\.is-removed\s*\{[^}]*filter:\s*grayscale\(1\)[^}]*opacity:/s,
    );
  });

  it('plays item triggers and weather after both moves and applies their HP changes then', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-8888'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-8888',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|50/100',
        '|-enditem|p2a: Gyarados|Sitrus Berry|[eat]',
        '|-heal|p2a: Gyarados|75/100|[from] item: Sitrus Berry',
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
        '|-damage|p1a: Pikachu|50/100',
        '|',
        '|-weather|Sandstorm|[upkeep]',
        '|-damage|p1a: Pikachu|44/100|[from] Sandstorm',
        '|upkeep',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    const selfHp = () => container.querySelector('.mon-panel-self .hp-text')?.textContent;
    const opponentHp = () => container.querySelector('.mon-panel-opponent .hp-text')?.textContent;
    const advance = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };

    // Move 1: Thunderbolt. Nothing from items or residual weather appears yet.
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-type')).toBe(
      'Electric',
    );
    expect(container.querySelector('.battle-fx-item-overlay')).toBeNull();
    expect(container.querySelector('.battle-fx-weather')).toBeNull();
    expect(opponentHp()).toBe('HP 100%');
    await advance();

    // Move 2: Waterfall. Sitrus Berry and Sandstorm are still deferred.
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-type')).toBe(
      'Water',
    );
    expect(container.querySelector('.battle-fx-item-overlay')).toBeNull();
    expect(container.querySelector('.battle-fx-weather')).toBeNull();
    expect(opponentHp()).toBe('HP 50%');
    expect(selfHp()).toBe('HP 100% (100/100)');
    await advance();

    // Trailing item trigger: Sitrus Berry heals after both moves.
    const itemOverlay = container.querySelector('.battle-fx-item-overlay') as HTMLElement;
    expect(itemOverlay).not.toBeNull();
    expect(itemOverlay.textContent).toContain('Sitrus Berry');
    expect(itemOverlay.className).toContain('is-heal');
    expect(opponentHp()).toBe('HP 50%');
    expect(selfHp()).toBe('HP 50% (50/100)');
    await advance();
    expect(opponentHp()).toBe('HP 75%');

    // Trailing weather: Sandstorm damage applies after the animation step.
    const weather = container.querySelector('.battle-fx-weather') as HTMLElement;
    expect(weather).not.toBeNull();
    expect(weather.getAttribute('data-weather')).toBe('Sandstorm');
    expect(selfHp()).toBe('HP 50% (50/100)');
    await advance();
    expect(selfHp()).toBe('HP 44% (44/100)');
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
  });

  it('renders distinct status, protect, weather, and field animation layers', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-6666'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-6666',
        '|move|p1a: Pikachu|Protect|p1a: Pikachu',
        '|-singleturn|p1a: Pikachu|Protect',
        '|move|p1a: Pikachu|Rain Dance|p1a: Pikachu',
        '|-weather|RainDance',
        '|move|p1a: Pikachu|Stealth Rock|p2a: Gyarados',
        '|-sidestart|p2: Bob|move: Stealth Rock',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();

    // Status-category Protect move with shield overlay on the user.
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-category')).toBe(
      'Status',
    );
    expect(container.querySelector('.battle-fx-protect-label')?.textContent).toBe('Protect');
    expect(container.querySelector('.battle-fx-protect-overlay')).not.toBeNull();
    expect(container.querySelector('.battle-fx-move-label')).toBeNull();

    const advance = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };
    // Both moves play before the deferred weather effect.
    await advance();
    expect(container.querySelector('.battle-fx-weather')).toBeNull();
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-type')).toBe(
      'Water',
    );

    await advance();
    const field = container.querySelector('.battle-fx-field') as HTMLElement;
    expect(field).not.toBeNull();
    expect(field.getAttribute('data-kind')).toBe('hazard');
    expect(field.getAttribute('data-side')).toBe('opponent');
    expect(field.querySelector('.battle-fx-field-label')?.textContent).toBe('Stealth Rock');

    await advance();
    const weather = container.querySelector('.battle-fx-weather') as HTMLElement;
    expect(weather).not.toBeNull();
    expect(weather.getAttribute('data-weather')).toBe('RainDance');
    await advance();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
  });

  it('shows battle result with reason and queue-again action, plus modality/status symbols', async () => {
    const { store } = await createStoreWithStream(
      battleStream([ACTIVE_REQUEST, '|-message|Bob forfeited.', '|win|Alice'].join('\n')),
    );
    const onQueueAgain = vi.fn();
    await mount(
      h(Battle, {
        battle: store.getSnapshot(),
        onChooseMove: async (index: number) => store.chooseMove(index),
        onChooseSwitch: async (slot: number) => store.chooseSwitch(slot),
        onMovePreview: async (index: number, direction: number) =>
          store.movePreview(index, direction as -1 | 1),
        onConfirmPreview: async () => store.confirmTeamPreview(),
        onRequestForfeit: () => store.requestForfeit(),
        onConfirmForfeit: async () => store.confirmForfeit(),
        onCancelForfeit: () => store.cancelForfeit(),
        onQueueAgain,
      }),
    );
    const text = container.textContent ?? '';
    expect(text).toMatch(/victory|you won/i);
    expect(text).toContain('Bob forfeited.');
    expect(container.querySelector('.battle-notices')).toBeNull();
    expect(container.querySelector('.coach-card-notice')?.textContent).toContain('Bob forfeited.');
    const queueAgain = [...container.querySelectorAll('button')].find((button) =>
      /queue again/i.test(button.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(queueAgain).not.toBeNull();
    queueAgain.focus();
    expect(document.activeElement).toBe(queueAgain);
    await act(async () => {
      queueAgain.click();
    });
    await flush();
    expect(onQueueAgain).toHaveBeenCalledTimes(1);

    await mount(h(Battle, { battle: store.getSnapshot(), onQueueAgain, queueAgainBusy: true }));
    const busyButton = container.querySelector('.queue-again-button') as HTMLButtonElement;
    expect(busyButton.disabled).toBe(true);
    expect(busyButton.textContent).toContain('Queueing...');

    await mount(
      h(Battle, {
        battle: store.getSnapshot(),
        onQueueAgain,
        queued: true,
        queueAgainError: 'This team has not been accepted by the server validator.',
      }),
    );
    const queuedButton = container.querySelector('.queue-again-button') as HTMLButtonElement;
    expect(queuedButton.disabled).toBe(true);
    expect(queuedButton.textContent).toMatch(/queued/i);
    expect(container.querySelector('.battle-queue-error')?.textContent).toContain(
      'accepted by the server validator',
    );
  });

  it('keeps the battle active until the final knockout animations finish before showing the result', async () => {
    const active = await createStoreWithStream(
      battleStream(ACTIVE_REQUEST, 'battle-gen9monotype-7803'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    const opponent = () => container.querySelector('.mon-panel-opponent') as HTMLElement;
    const advance = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };

    await active.store.ingestServerStream(
      [
        '>battle-gen9monotype-7803',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|0 fnt',
        '|faint|p2a: Gyarados',
        '|win|Alice',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot(), onQueueAgain: vi.fn() }));
    await flush();

    // The store is already ended, but the final hit/faint animations are still queued.
    expect(active.store.getSnapshot().battle.status).toBe('ended');
    expect(container.querySelector('.battle-fx-lifecycle')).not.toBeNull();
    expect(container.querySelector('.battle-result')).toBeNull();
    expect(container.querySelector('.battle-forfeit-button')).toBeNull();
    expect(opponent().className).toMatch(/fx-hit/);

    await advance();
    // The faint step still plays before the result appears.
    expect(container.querySelector('.battle-fx-lifecycle')).not.toBeNull();
    expect(container.querySelector('.battle-result')).toBeNull();
    expect(opponent().className).toMatch(/fx-faint/);

    await advance();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect(container.querySelector('.battle-result')?.textContent).toMatch(/victory|you won/i);
    expect(container.querySelector('.queue-again-button')).not.toBeNull();

    // Once no animations are queued, remounting the ended snapshot still shows the result.
    await mount(h(Battle, { battle: active.store.getSnapshot(), onQueueAgain: vi.fn() }));
    expect(container.querySelector('.battle-result')).not.toBeNull();
  });

  it('offers an explicit rematch challenge to the opponent alongside queue again', async () => {
    const { store } = await createStoreWithStream(
      battleStream([ACTIVE_REQUEST, '|win|Alice'].join('\n')),
    );
    const onRematch = vi.fn(async () => {});
    const onQueueAgain = vi.fn();
    const mountEnded = (overrides: Record<string, unknown> = {}) =>
      mount(
        h(Battle, {
          battle: store.getSnapshot(),
          onQueueAgain,
          onRematch,
          ...overrides,
        }),
      );

    await mountEnded();
    const rematch = container.querySelector('.rematch-button') as HTMLButtonElement;
    expect(rematch).not.toBeNull();
    expect(rematch.textContent).toContain('Rematch');
    expect(container.querySelector('.queue-again-button')).not.toBeNull();
    rematch.focus();
    expect(document.activeElement).toBe(rematch);
    await act(async () => {
      rematch.click();
    });
    await flush();
    expect(onRematch).toHaveBeenCalledTimes(1);

    await mountEnded({ rematchBusy: true });
    const busyRematch = container.querySelector('.rematch-button') as HTMLButtonElement;
    expect(busyRematch.disabled).toBe(true);
    expect(busyRematch.textContent).toContain('Sending challenge...');

    await mountEnded({ rematchSent: true });
    const sentRematch = container.querySelector('.rematch-button') as HTMLButtonElement;
    expect(sentRematch.disabled).toBe(true);
    expect(sentRematch.textContent).toContain('Rematch sent');
    expect(container.querySelector('.battle-rematch-status')?.textContent).toContain('Bob');

    await mountEnded({ rematchError: 'The user Bob is not accepting challenges right now.' });
    expect(container.querySelector('.battle-rematch-error')?.textContent).toContain(
      'not accepting challenges',
    );
    expect((container.querySelector('.rematch-button') as HTMLButtonElement).disabled).toBe(false);
  });

  it('defines visible keyboard focus styles and floating chat widget positioning in the app stylesheet', () => {
    const css = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:/s);
    const chatRule = /\.battle-chat\s*\{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(chatRule).toContain('position: fixed');
    expect(chatRule).toMatch(/right:\s*1rem;/);
    expect(chatRule).toMatch(/bottom:\s*0;/);
    expect(chatRule).toContain('width: min(26rem, calc(100vw - 2rem))');
    expect(chatRule).toContain('border-radius: 0.25rem 0.25rem 0 0');
    const collapsedChatRule = /\.battle-chat\.is-collapsed\s*\{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(collapsedChatRule).toContain('width: min(26rem, calc(100vw - 2rem))');
    expect(css).toContain('html:has(.battle-layout)');
    expect(css).toMatch(
      /\.app-shell:has\(\.battle-layout\) \.battle-layout\s*\{[^}]*flex:\s*1 1 auto[^}]*min-height:\s*0[^}]*align-items:\s*stretch/s,
    );
    expect(css).toMatch(
      /\.battle-side-column \.coach-feed-scroll\s*\{[^}]*flex:\s*1 1 600px[^}]*min-height:\s*0/s,
    );
    expect(css).toMatch(/\.battle-side-column\s*\{[^}]*contain:\s*size[^}]*overflow:\s*hidden/s);
    expect(css).toMatch(
      /\.app-shell:has\(\.battle-layout\) \.battle-side-column\s*\{[^}]*padding-bottom:\s*3\.25rem/s,
    );
    expect(css).toMatch(
      /\.battle-arena-row:hover,\s*\.battle-arena-row:focus-within\s*\{[^}]*z-index:\s*12[^}]*\}/s,
    );
    expect(css).toMatch(/\.battle-arena-stage\s*\{[^}]*position:\s*relative[^}]*gap:\s*0\.6rem/s);
    expect(css).toMatch(/\.battle-fx-lifecycle\s*\{[^}]*animation:\s*fx-lifecycle 1140ms/s);
    expect(css).toMatch(
      /\.battle-fx-impact\.is-target-opponent\s*\{[^}]*animation:\s*fx-impact 600ms 336ms/s,
    );
    expect(css).toMatch(/\.battle-fx-move-label\s*\{[^}]*animation:\s*fx-move-name 720ms 384ms/s);
    expect(css).toMatch(/\.battle-fx-boost-overlay\s*\{[^}]*animation:\s*fx-boost 720ms 420ms/s);
    expect(css).toMatch(
      /\.mon-panel\.fx-lunge-up \.mon-sprite-wrap\s*\{[^}]*animation:\s*fx-lunge-up-a 780ms/s,
    );
    expect(css).toMatch(
      /\.mon-panel\.fx-switch-in\s*\{[^}]*animation:\s*fx-switch-panel-a 1080ms/s,
    );
    expect(css).toMatch(/\.battle-fx-item-overlay\s*\{[^}]*animation:\s*fx-item-pop 780ms/s);
    expect(css).toMatch(
      /\.battle-fx-layer\.is-doubles \.battle-fx-projectile\.is-actor-slot-0\s*\{[^}]*--fx-actor-x:\s*calc\(25% - 0\.1625rem\)/s,
    );
    expect(css).toMatch(
      /\.battle-fx-layer\.is-doubles \.battle-fx-impact\.is-target-slot-1,\s*\.battle-fx-layer\.is-doubles \.battle-fx-move-label\.is-target-slot-1\s*\{[^}]*left:\s*calc\(75% \+ 0\.1625rem\)/s,
    );
    expect(css).toMatch(/@keyframes fx-proj-up\s*\{[^}]*left:\s*var\(--fx-actor-x\)/s);
    expect(css).toContain('left: calc(var(--fx-target-x) - 26%);');
  });
});

const DOUBLES_UI_OWN_SIDE =
  '"side":{"id":"p1","name":"Alice","pokemon":[' +
  '{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":true},' +
  '{"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100","moves":[],"active":true},' +
  '{"ident":"p1: Blastoise","details":"Blastoise, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Venusaur","details":"Venusaur, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Snorlax","details":"Snorlax, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Dragonite","details":"Dragonite, M","condition":"100/100","moves":[],"active":false}]}';
const DOUBLES_UI_REQUEST =
  `|request|{"rqid":41,${DOUBLES_UI_OWN_SIDE},"active":[{"moves":[` +
  '{"move":"Thunderbolt","id":"thunderbolt","pp":24,"maxpp":24,"disabled":false,"target":"normal"}' +
  ']},{"moves":[' +
  '{"move":"Heat Wave","id":"heatwave","pp":10,"maxpp":10,"disabled":false,"target":"allAdjacentFoes"},' +
  '{"move":"Earthquake","id":"earthquake","pp":10,"maxpp":10,"disabled":false,"target":"allAdjacent"}' +
  ']}]}';

function doublesUiStream(body: string, battleId = 'battle-gen9doublesou-4321'): string {
  return [
    `>${battleId}`,
    '|player|p1|Alice|1|',
    '|player|p2|Bob|2|',
    '|teamsize|p1|6',
    '|teamsize|p2|6',
    '|gametype|doubles',
    '|gen|9',
    '|tier|[Gen 9] Doubles OU',
    '|clearpoke',
    '|poke|p1|Pikachu, M|',
    '|poke|p1|Charizard, M|',
    '|poke|p1|Blastoise, M|',
    '|poke|p1|Venusaur, M|',
    '|poke|p1|Snorlax, M|',
    '|poke|p1|Dragonite, M|',
    '|poke|p2|Gyarados, M|',
    '|poke|p2|Vaporeon, M|',
    '|poke|p2|Toxapex, M|',
    '|poke|p2|Ferrothorn, M|',
    '|poke|p2|Slowbro, M|',
    '|poke|p2|Keldeo, M|',
    '|start',
    '|switch|p1a: Pikachu|Pikachu, M|100/100',
    '|switch|p1b: Charizard|Charizard, M|100/100',
    '|switch|p2a: Gyarados|Gyarados, M|100/100',
    '|switch|p2b: Vaporeon|Vaporeon, M|100/100',
    '|turn|1',
    body,
  ].join('\n');
}

function doublesUiPreviewStream(): string {
  const request = `|request|{"teamPreview":true,"maxChosenTeamSize":4,${DOUBLES_UI_OWN_SIDE.replace(
    /"active":true/g,
    '"active":false',
  )}}`;
  return [
    '>battle-gen9doublesou-4321',
    '|player|p1|Alice|1|',
    '|player|p2|Bob|2|',
    '|teamsize|p1|6',
    '|teamsize|p2|6',
    '|gametype|doubles',
    '|gen|9',
    '|tier|[Gen 9] Doubles OU',
    '|clearpoke',
    '|poke|p1|Pikachu, M|',
    '|poke|p1|Charizard, M|',
    '|poke|p1|Blastoise, M|',
    '|poke|p1|Venusaur, M|',
    '|poke|p1|Snorlax, M|',
    '|poke|p1|Dragonite, M|',
    '|poke|p2|Gyarados, M|',
    '|poke|p2|Vaporeon, M|',
    '|poke|p2|Toxapex, M|',
    '|poke|p2|Ferrothorn, M|',
    '|poke|p2|Slowbro, M|',
    '|poke|p2|Keldeo, M|',
    '|teampreview',
    request,
  ].join('\n');
}

describe('doubles battle UI and team preview', () => {
  const mountBattle = async (store: BattleStore, sent: string[]) => {
    const props = {
      onChooseMove: async (index: number, slot?: number, target?: number) =>
        store.chooseMove(index, slot, target),
      onChooseSwitch: async (slot: number, activeSlot?: number) =>
        store.chooseSwitch(slot, activeSlot),
      onSetPreviewLead: async (index: number, leadIndex?: number) =>
        store.setPreviewLead(index, leadIndex),
      onClearSlotChoice: (slot?: number) => store.clearSlotChoice(slot),
      onConfirmPreview: async () => store.confirmTeamPreview(),
      onRequestForfeit: () => store.requestForfeit(),
      onConfirmForfeit: async () => store.confirmForfeit(),
      onCancelForfeit: () => store.cancelForfeit(),
      onQueueAgain: vi.fn(),
    };
    const renderBattle = () => mount(h(Battle, { battle: store.getSnapshot(), ...props }));
    await renderBattle();
    return { renderBattle, sent };
  };

  it('uses active-Pokemon tabs, shows three targets including the ally, and sends combined choices', async () => {
    const active = await createStoreWithStream(doublesUiStream(DOUBLES_UI_REQUEST));
    const { store, sent } = active;
    const { renderBattle } = await mountBattle(store, sent);
    expect(container.querySelectorAll('.mon-panel-opponent')).toHaveLength(2);
    expect(container.querySelectorAll('.mon-panel-self')).toHaveLength(2);
    expect(container.querySelectorAll('.battle-double-slot')).toHaveLength(1);
    expect(container.querySelectorAll('.battle-active-panels.is-doubles')).toHaveLength(2);

    expect(container.querySelectorAll('[role="tab"]')).toHaveLength(0);
    expect(container.querySelector('.battle-slot-tabs')).toBeNull();
    const selectedActor = container.querySelector(
      '.mon-panel-self.is-actor-selected',
    ) as HTMLElement;
    expect(selectedActor?.getAttribute('data-species')).toBe('Pikachu');
    expect(selectedActor?.querySelector('.mon-actor-badge')).toBeNull();
    const charizardPicker = container.querySelector(
      '.mon-panel-self .mon-actor-pick[aria-label="Choose moves for Charizard"]',
    ) as HTMLButtonElement | null;
    expect(charizardPicker).not.toBeNull();
    expect(charizardPicker?.getAttribute('title')).toBeNull();

    const controls = container.querySelector('.battle-controls') as HTMLElement;
    expect(container.querySelector('.battle-control-bench')).toBeNull();
    const selfBenchRow = container.querySelector('.battle-bench-row-self') as HTMLElement;
    expect(selfBenchRow.querySelector('.battle-team-strip-self')).not.toBeNull();
    expect(selfBenchRow.querySelector('.forfeit-section')).not.toBeNull();
    expect(container.querySelectorAll('.battle-team-strip-self')).toHaveLength(1);
    expect(controls.querySelector('.battle-team-strip-self')).toBeNull();
    expect(controls.textContent).not.toContain('Switch to Blastoise');
    const battleCss = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    expect(battleCss).toMatch(
      /\.battle-bench-row-self \.battle-team-strip\s*\{[^}]*justify-content:\s*flex-start/s,
    );
    expect(battleCss).toMatch(
      /\.battle-bench-row-self \.battle-arena-aside-forfeit\s*\{[^}]*margin-left:\s*auto/s,
    );
    expect(battleCss).toMatch(/\.battle-bench-row\s*\{[^}]*align-items:\s*center/s);

    const thunderbolt = [...container.querySelectorAll('button')].find(
      (button) => button.textContent?.includes('Thunderbolt') ?? false,
    ) as HTMLButtonElement;
    expect(thunderbolt).not.toBeUndefined();
    await act(async () => {
      thunderbolt.click();
    });
    await flush();
    expect(container.querySelector('.battle-target-prompt')).toBeNull();
    expect(container.textContent).not.toContain('Click a Pokémon on the field to target');
    expect(container.querySelectorAll('.mon-target-pick')).toHaveLength(3);
    expect(container.querySelectorAll('.mon-panel.is-targetable')).toHaveLength(3);
    const targetButtons = [
      ...container.querySelectorAll('.mon-target-pick'),
    ] as HTMLButtonElement[];
    expect(targetButtons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Target Gyarados',
      'Target Vaporeon',
      'Target Charizard',
    ]);
    expect(
      container.querySelector('.mon-actor-pick[aria-label="Cancel target for Pikachu"]'),
    ).not.toBeNull();
    expect(sent).toEqual([]);

    const target = targetButtons.find(
      (button) => button.getAttribute('aria-label') === 'Target Vaporeon',
    ) as HTMLButtonElement;
    await act(async () => {
      target.click();
    });
    await flush();
    expect(sent).toEqual([]);
    expect(store.getSnapshot().slotChoices[0]).toMatchObject({
      slot: 0,
      moveIndex: 1,
      targetLoc: 2,
      label: 'Thunderbolt',
    });
    await renderBattle();
    expect(container.textContent).toContain('Chosen: Thunderbolt');
    const doublesControls = container.querySelector('.move-controls-doubles') as HTMLElement;
    const doublesSummary = doublesControls.querySelector(
      '.battle-double-choice-summary',
    ) as HTMLElement;
    const doublesSlot = doublesControls.querySelector('.battle-double-slot') as HTMLElement;
    expect(doublesSummary).not.toBeNull();
    expect([...doublesControls.children].indexOf(doublesSummary)).toBeGreaterThan(
      [...doublesControls.children].indexOf(doublesSlot),
    );
    expect(
      container.querySelector('.mon-panel-self.is-actor-selected')?.getAttribute('data-species'),
    ).toBe('Charizard');
    expect(container.querySelector('.battle-double-slot')?.textContent).toContain('Heat Wave');
    expect(container.querySelector('.battle-double-slot')?.textContent).not.toContain(
      'Thunderbolt',
    );

    const heatWave = [...container.querySelectorAll('button')].find(
      (button) => button.textContent?.includes('Heat Wave') ?? false,
    ) as HTMLButtonElement;
    await act(async () => {
      heatWave.click();
    });
    await flush();
    expect(sent).toEqual(['battle-gen9doublesou-4321|/choose move 1 +2, move 1']);
    await renderBattle();
    expect(container.textContent).toContain('Selected move: Thunderbolt + Heat Wave');
  });

  it('selects the acting Pokemon by clicking its own panel and highlights spread-move targets on hover', async () => {
    const active = await createStoreWithStream(doublesUiStream(DOUBLES_UI_REQUEST));
    const { store, sent } = active;
    await mountBattle(store, sent);
    const charizardPicker = container.querySelector(
      '.mon-actor-pick[aria-label="Choose moves for Charizard"]',
    ) as HTMLButtonElement;
    expect(charizardPicker).not.toBeNull();
    await act(async () => {
      charizardPicker.click();
    });
    await flush();
    expect(
      container.querySelector('.mon-panel-self.is-actor-selected')?.getAttribute('data-species'),
    ).toBe('Charizard');
    expect(
      container.querySelector('.mon-actor-pick[aria-label="Choose moves for Pikachu"]'),
    ).not.toBeNull();
    const slot = container.querySelector('.battle-double-slot') as HTMLElement;
    expect(slot.textContent).toContain('Earthquake');
    expect(slot.textContent).not.toContain('Thunderbolt');

    const moveSlotOf = (name: string) =>
      [...container.querySelectorAll('.battle-move-slot')].find((element) =>
        element.textContent?.includes(name),
      ) as HTMLElement;
    const heatWaveSlot = moveSlotOf('Heat Wave');
    await act(async () => {
      heatWaveSlot.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    expect(container.querySelectorAll('.mon-panel-opponent.is-target-preview')).toHaveLength(2);
    expect(container.querySelectorAll('.mon-panel-self.is-target-preview')).toHaveLength(0);

    await act(async () => {
      heatWaveSlot.dispatchEvent(
        new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }),
      );
    });
    await flush();
    expect(container.querySelectorAll('.mon-panel.is-target-preview')).toHaveLength(0);

    const earthquakeSlot = moveSlotOf('Earthquake');
    await act(async () => {
      earthquakeSlot.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    // Earthquake hits both opponents and the acting Pokemon's ally, not itself.
    expect(container.querySelectorAll('.mon-panel-opponent.is-target-preview')).toHaveLength(2);
    const highlightedSelf = container.querySelectorAll('.mon-panel-self.is-target-preview');
    expect(highlightedSelf).toHaveLength(1);
    expect(highlightedSelf[0]?.getAttribute('data-species')).toBe('Pikachu');
  });

  it('switches from the team sprites under the active tabs', async () => {
    const active = await createStoreWithStream(doublesUiStream(DOUBLES_UI_REQUEST));
    const { store, sent } = active;
    const { renderBattle } = await mountBattle(store, sent);
    const benchSwitch = container.querySelector(
      '.battle-bench-row-self button[aria-label="Switch to Blastoise"]',
    ) as HTMLButtonElement;
    expect(benchSwitch).not.toBeNull();
    await act(async () => {
      benchSwitch.click();
    });
    await flush();
    expect(sent).toEqual([]);
    expect(store.getSnapshot().slotChoices).toEqual([
      { slot: 0, kind: 'switch', switchSlot: 3, label: 'Blastoise' },
    ]);
    await renderBattle();
    expect(
      container.querySelector('.mon-panel-self.is-actor-selected')?.getAttribute('data-species'),
    ).toBe('Charizard');
    const heatWave = [...container.querySelectorAll('button')].find(
      (button) => button.textContent?.includes('Heat Wave') ?? false,
    ) as HTMLButtonElement;
    await act(async () => {
      heatWave.click();
    });
    await flush();
    expect(sent).toEqual(['battle-gen9doublesou-4321|/choose switch 3, move 1']);
  });

  it('stages doubles HP and faint state per active slot instead of dropping HP before moves play', async () => {
    const active = await createStoreWithStream(doublesUiStream(DOUBLES_UI_REQUEST));
    const { store, sent } = active;
    const { renderBattle } = await mountBattle(store, sent);
    await flush();
    await store.ingestServerStream(
      [
        '>battle-gen9doublesou-4321',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|0 fnt',
        '|faint|p2a: Gyarados',
        '|move|p2b: Vaporeon|Surf|p1a: Pikachu',
        '|-damage|p1a: Pikachu|40/100',
        '|-damage|p1b: Charizard|30/100',
      ].join('\n'),
    );
    await renderBattle();
    await flush();
    const panels = (side: 'self' | 'opponent') =>
      [...container.querySelectorAll(`.mon-panel-${side}`)] as HTMLElement[];
    const hp = (side: 'self' | 'opponent', slot: number) =>
      panels(side)[slot]?.querySelector('.hp-text')?.textContent;
    const advanceFx = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };

    // Incoming damage/faints are staged: every panel starts at full HP.
    expect(hp('self', 0)).toBe('HP 100% (100/100)');
    expect(hp('self', 1)).toBe('HP 100% (100/100)');
    expect(hp('opponent', 0)).toBe('HP 100%');
    expect(hp('opponent', 1)).toBe('HP 100%');
    expect(container.querySelectorAll('.mon-panel.is-fainted')).toHaveLength(0);

    // Thunderbolt hits Gyarados; Pikachu and Charizard stay untouched and alive.
    await advanceFx();
    expect(hp('opponent', 0)).toBe('HP 0%');
    expect(hp('self', 0)).toBe('HP 100% (100/100)');
    expect(hp('self', 1)).toBe('HP 100% (100/100)');
    expect(panels('self').some((panel) => panel.className.includes('is-fainted'))).toBe(false);
    expect(panels('opponent')[0]?.className).toMatch(/fx-faint/);

    // Gyarados finishes fainting, then Surf resolves across both own slots one hit at a time.
    await advanceFx();
    expect(hp('self', 0)).toBe('HP 100% (100/100)');
    expect(hp('self', 1)).toBe('HP 100% (100/100)');
    await advanceFx();
    expect(hp('self', 0)).toBe('HP 40% (40/100)');
    expect(hp('self', 1)).toBe('HP 100% (100/100)');
    expect(panels('self').some((panel) => panel.className.includes('is-fainted'))).toBe(false);
    await advanceFx();
    expect(hp('self', 0)).toBe('HP 40% (40/100)');
    expect(hp('self', 1)).toBe('HP 30% (30/100)');
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect(panels('self').some((panel) => panel.className.includes('is-fainted'))).toBe(false);
  });

  it('applies doubles hit and lunge animations only to the targeted active slots', async () => {
    const active = await createStoreWithStream(doublesUiStream(DOUBLES_UI_REQUEST));
    const { store, sent } = active;
    const { renderBattle } = await mountBattle(store, sent);
    await flush();
    await store.ingestServerStream(
      [
        '>battle-gen9doublesou-4321',
        '|move|p1a: Pikachu|Thunderbolt|p2b: Vaporeon',
        '|-damage|p2b: Vaporeon|40/100',
      ].join('\n'),
    );
    await renderBattle();
    await flush();
    const selfPanels = [...container.querySelectorAll('.mon-panel-self')] as HTMLElement[];
    const opponentPanels = [...container.querySelectorAll('.mon-panel-opponent')] as HTMLElement[];
    expect(selfPanels[0]?.className).toMatch(/fx-lunge-up/);
    expect(selfPanels[1]?.className).not.toMatch(/fx-lunge|fx-hit/);
    expect(opponentPanels[1]?.className).toMatch(/fx-hit/);
    expect(opponentPanels[0]?.className).not.toMatch(/fx-hit|fx-lunge/);
    expect(container.querySelector('.battle-fx-layer')?.className).toContain('is-doubles');
    const projectile = container.querySelector('.battle-fx-projectile') as HTMLElement;
    expect(projectile.className).toContain('is-actor-slot-0');
    expect(projectile.className).toContain('is-target-slot-1');
    expect(projectile.className).not.toContain('is-target-slot-0');
    const impacts = [...container.querySelectorAll('.battle-fx-impact')] as HTMLElement[];
    expect(impacts).toHaveLength(1);
    expect(impacts[0]?.className).toContain('is-target-slot-1');
    expect(container.querySelector('.battle-fx-move-label')?.className).toContain(
      'is-target-slot-1',
    );
  });

  it('cleaves spread moves across both target slots instead of the middle', async () => {
    const active = await createStoreWithStream(doublesUiStream(DOUBLES_UI_REQUEST));
    const { store, sent } = active;
    const { renderBattle } = await mountBattle(store, sent);
    await flush();
    await store.ingestServerStream(
      [
        '>battle-gen9doublesou-4321',
        '|move|p1b: Charizard|Heat Wave|p2a: Gyarados',
        '|-damage|p2a: Gyarados|55/100',
        '|-damage|p2b: Vaporeon|45/100',
      ].join('\n'),
    );
    await renderBattle();
    await flush();
    const projectile = container.querySelector('.battle-fx-projectile') as HTMLElement;
    expect(projectile.className).toContain('is-cleave');
    expect(projectile.className).toContain('is-actor-slot-1');
    expect(projectile.className).not.toContain('is-target-slot-');
    const impacts = [...container.querySelectorAll('.battle-fx-impact')] as HTMLElement[];
    expect(impacts).toHaveLength(2);
    expect(impacts.map((impact) => impact.className).join(' ')).toContain('is-target-slot-0');
    expect(impacts.map((impact) => impact.className).join(' ')).toContain('is-target-slot-1');
    expect(container.querySelector('.battle-fx-move-label')?.className).not.toContain(
      'is-target-slot-',
    );
  });

  it('keeps both opponent doubles panels populated after a volatile form change', async () => {
    const active = await createStoreWithStream(doublesUiStream(DOUBLES_UI_REQUEST));
    const { store, sent } = active;
    const { renderBattle } = await mountBattle(store, sent);
    await flush();
    await store.ingestServerStream(
      [
        '>battle-gen9doublesou-4321',
        '|-formechange|p2a: Gyarados|Gyarados-Mega||[from] ability: Mold Breaker',
      ].join('\n'),
    );
    await renderBattle();
    await flush();
    const opponentPanels = [...container.querySelectorAll('.mon-panel-opponent')] as HTMLElement[];
    expect(opponentPanels).toHaveLength(2);
    expect(opponentPanels[0]?.textContent).toContain('Gyarados-Mega');
    expect(opponentPanels[1]?.textContent).toContain('Vaporeon');
    expect(container.textContent).not.toContain('No active Pokémon');
  });

  it('asks for only one replacement when both doubles actives fainted and one bench Pokémon remains', async () => {
    const side =
      '"side":{"id":"p1","name":"Alice","pokemon":[' +
      '{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"0 fnt","moves":[],"active":true,"fainted":true},' +
      '{"ident":"p1: Charizard","details":"Charizard, M","condition":"0 fnt","moves":[],"active":true,"fainted":true},' +
      '{"ident":"p1: Blastoise","details":"Blastoise, M","condition":"100/100","moves":[],"active":false},' +
      '{"ident":"p1: Venusaur","details":"Venusaur, M","condition":"0 fnt","moves":[],"active":false,"fainted":true},' +
      '{"ident":"p1: Snorlax","details":"Snorlax, M","condition":"0 fnt","moves":[],"active":false,"fainted":true},' +
      '{"ident":"p1: Dragonite","details":"Dragonite, M","condition":"0 fnt","moves":[],"active":false,"fainted":true}]}';
    const request = `|request|{"rqid":43,${side},"forceSwitch":[true,true]}`;
    const active = await createStoreWithStream(
      doublesUiStream(['|faint|p1a: Pikachu', '|faint|p1b: Charizard', request].join('\n')),
    );
    const { store, sent } = active;
    const { renderBattle } = await mountBattle(store, sent);
    await flush();
    expect(container.querySelector('.battle-force-switch')).not.toBeNull();
    expect(container.textContent).toContain('Replacement for Pikachu');
    expect(container.textContent).not.toContain('Replacement for Charizard');
    const benchButton = container.querySelector(
      '.battle-bench-row-self button[aria-label="Switch to Blastoise"]',
    ) as HTMLButtonElement;
    expect(benchButton).not.toBeNull();
    await act(async () => {
      benchButton.click();
    });
    await flush();
    expect(sent).toEqual(['battle-gen9doublesou-4321|/choose switch 3, pass']);
    expect(store.getSnapshot().request).toBeNull();
    await renderBattle();
    await flush();
    expect(container.querySelector('.battle-force-switch')).toBeNull();
  });

  it('hides fainted active Pokémon moves when only one living Pokémon remains', async () => {
    const deadCharizardSide =
      '"side":{"id":"p1","name":"Alice","pokemon":[' +
      '{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":true},' +
      '{"ident":"p1: Charizard","details":"Charizard, M","condition":"0 fnt","moves":[],"active":true,"fainted":true},' +
      '{"ident":"p1: Blastoise","details":"Blastoise, M","condition":"0 fnt","moves":[],"active":false,"fainted":true}]}';
    const request =
      `|request|{"rqid":42,${deadCharizardSide},"active":[{"moves":[` +
      '{"move":"Thunderbolt","id":"thunderbolt","pp":24,"maxpp":24,"disabled":false,"target":"normal"}' +
      ']},{"moves":[' +
      '{"move":"Heat Wave","id":"heatwave","pp":10,"maxpp":10,"disabled":false,"target":"allAdjacentFoes"}' +
      ']}]}';
    const active = await createStoreWithStream(doublesUiStream(request));
    const { store, sent } = active;
    expect(store.getSnapshot().request?.activeSlots?.map((slot) => slot.index)).toEqual([0]);
    await mountBattle(store, sent);
    expect(container.querySelectorAll('[role="tab"]')).toHaveLength(0);
    const selectedActor = container.querySelector(
      '.mon-panel-self.is-actor-selected',
    ) as HTMLElement;
    expect(selectedActor?.getAttribute('data-species')).toBe('Pikachu');
    expect(selectedActor?.querySelector('.mon-actor-badge')).toBeNull();
    const selfPanels = [...container.querySelectorAll('.mon-panel-self')] as HTMLElement[];
    const faintedCharizard = selfPanels.find(
      (panel) => panel.getAttribute('data-species') === 'Charizard',
    ) as HTMLElement;
    expect(faintedCharizard.className).toContain('is-fainted');
    expect(faintedCharizard.querySelector('img.mon-sprite')?.getAttribute('src')).toContain(
      '/sprites/gen5-back/charizard.png',
    );
    const livingPikachu = selfPanels.find(
      (panel) => panel.getAttribute('data-species') === 'Pikachu',
    ) as HTMLElement;
    expect(livingPikachu.querySelector('img.mon-sprite')?.getAttribute('src')).toContain(
      '/sprites/ani-back/pikachu.gif',
    );
    expect(
      container.querySelector('.mon-actor-pick[aria-label="Choose moves for Charizard"]'),
    ).toBeNull();
    const battleText = container.textContent ?? '';
    expect(battleText).toContain('Thunderbolt');
    expect(battleText).not.toContain('Heat Wave');
    // Fainted slot 1 is not an active target; living opponents remain targetable.
    const thunderbolt = [...container.querySelectorAll('button')].find(
      (button) => button.textContent?.includes('Thunderbolt') ?? false,
    ) as HTMLButtonElement;
    await act(async () => {
      thunderbolt.click();
    });
    await flush();
    const targetButtons = [
      ...container.querySelectorAll('.mon-target-pick'),
    ] as HTMLButtonElement[];
    expect(targetButtons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Target Gyarados',
      'Target Vaporeon',
    ]);
    const target = targetButtons.find(
      (button) => button.getAttribute('aria-label') === 'Target Gyarados',
    ) as HTMLButtonElement;
    await act(async () => {
      target.click();
    });
    await flush();
    expect(sent).toEqual(['battle-gen9doublesou-4321|/choose move 1 +1']);
  });

  it('shows two lead controls in doubles team preview and confirms the ordered leads', async () => {
    const preview = await createStoreWithStream(doublesUiPreviewStream());
    const { store, sent } = preview;
    await mount(
      h(Battle, {
        battle: store.getSnapshot(),
        onSetPreviewLead: async (index: number, leadIndex?: number) =>
          store.setPreviewLead(index, leadIndex),
        onConfirmPreview: async () => store.confirmTeamPreview(),
        onCancelChoice: async () => store.cancelChoice(),
        onRequestForfeit: () => store.requestForfeit(),
        onConfirmForfeit: async () => store.confirmForfeit(),
        onCancelForfeit: () => store.cancelForfeit(),
        onQueueAgain: vi.fn(),
      }),
    );
    expect(container.querySelectorAll('.preview-lead-badge')).toHaveLength(2);
    expect(container.textContent).toContain('Lead 1');
    expect(container.textContent).toContain('Lead 2');
    const blastoiseLead1 = container.querySelector(
      'button[aria-label="Set Blastoise as lead 1"]',
    ) as HTMLButtonElement;
    const snorlaxLead2 = container.querySelector(
      'button[aria-label="Set Snorlax as lead 2"]',
    ) as HTMLButtonElement;
    expect(blastoiseLead1).not.toBeNull();
    expect(snorlaxLead2).not.toBeNull();
    await act(async () => {
      blastoiseLead1.click();
    });
    await flush();
    await act(async () => {
      snorlaxLead2.click();
    });
    await flush();
    const confirm = [...container.querySelectorAll('button')].find((button) =>
      /confirm leads/i.test(button.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(confirm).not.toBeNull();
    await act(async () => {
      confirm.click();
    });
    await flush();
    expect(sent).toContain('battle-gen9doublesou-4321|/choose team 351246');
  });
});

describe('Tera activation', () => {
  it('toggles Terastallize by clicking the inline Tera control in singles and sends the suffix', async () => {
    const teraRequest = ACTIVE_REQUEST.replace(
      '"active":[{"moves":[',
      '"active":[{"canTerastallize":"Electric","moves":[',
    );
    const { store, sent } = await createStoreWithStream(
      battleStream(teraRequest, 'battle-gen9ou-1234'),
    );
    const props = {
      onChooseMove: async (index: number, slot?: number, target?: number) =>
        store.chooseMove(index, slot, target),
      onToggleTera: (slot?: number) => store.toggleTera(slot),
    };
    const renderBattle = () => mount(h(Battle, { battle: store.getSnapshot(), ...props }));
    await renderBattle();

    const toggle = container.querySelector(
      '.mon-panel-self .mon-tera-toggle[aria-label="Terastallize Pikachu into Electric"]',
    ) as HTMLButtonElement;
    expect(toggle).not.toBeNull();
    const teraInline = toggle.closest('.mon-tera-inline') as HTMLElement;
    expect(teraInline).not.toBeNull();
    expect(teraInline.classList.contains('is-tera-actionable')).toBe(true);
    expect(teraInline.classList.contains('is-unlit')).toBe(true);
    expect(teraInline.classList.contains('is-lit')).toBe(false);
    expect(teraInline.textContent).toContain('Electric');
    expect(container.querySelector('.mon-detail-row-tera')).toBeNull();
    await act(async () => {
      toggle.click();
    });
    await flush();
    expect(store.getSnapshot().teraSlots).toEqual([0]);

    await renderBattle();
    const plannedInline = container.querySelector(
      '.mon-panel-self .mon-tera-inline',
    ) as HTMLElement;
    expect(plannedInline.classList.contains('is-tera-planned')).toBe(true);
    expect(plannedInline.classList.contains('is-lit')).toBe(true);
    expect(plannedInline.classList.contains('is-unlit')).toBe(false);
    expect(plannedInline.getAttribute('data-tera-planned')).toBe('true');
    expect(
      container
        .querySelector('.mon-panel-self .mon-type-row')
        ?.classList.contains('is-tera-overridden'),
    ).toBe(true);
    const cancelToggle = plannedInline.querySelector('.mon-tera-toggle') as HTMLButtonElement;
    expect(cancelToggle.getAttribute('aria-pressed')).toBe('true');
    expect(cancelToggle.getAttribute('aria-label')).toBe('Cancel Terastallize Pikachu');

    const thunderbolt = [...container.querySelectorAll('button')].find(
      (button) => button.textContent?.includes('Thunderbolt') ?? false,
    ) as HTMLButtonElement;
    await act(async () => {
      thunderbolt.click();
    });
    await flush();
    expect(sent).toEqual(['battle-gen9ou-1234|/choose move 1 terastallize']);
  });

  it('toggles Terastallize by clicking the inline Tera control in doubles and marks only one slot', async () => {
    const doublesTeraRequest = DOUBLES_UI_REQUEST.replace(
      '"active":[{"moves":[',
      '"active":[{"canTerastallize":"Electric","moves":[',
    ).replace(
      '},{"moves":[{"move":"Heat Wave"',
      '},{"canTerastallize":"Fire","moves":[{"move":"Heat Wave"',
    );
    const { store, sent } = await createStoreWithStream(doublesUiStream(doublesTeraRequest));
    const props = {
      onChooseMove: async (index: number, slot?: number, target?: number) =>
        store.chooseMove(index, slot, target),
      onToggleTera: (slot?: number) => store.toggleTera(slot),
      onChooseSwitch: async (slot: number, activeSlot?: number) =>
        store.chooseSwitch(slot, activeSlot),
    };
    const renderBattle = () => mount(h(Battle, { battle: store.getSnapshot(), ...props }));
    await renderBattle();

    const charizardToggle = container.querySelector(
      '.mon-panel-self[data-species="Charizard"] .mon-tera-toggle[aria-label="Terastallize Charizard into Fire"]',
    ) as HTMLButtonElement;
    expect(charizardToggle).not.toBeNull();
    const charizardInline = charizardToggle.closest('.mon-tera-inline') as HTMLElement;
    expect(charizardInline.classList.contains('is-unlit')).toBe(true);
    expect(charizardInline.classList.contains('is-lit')).toBe(false);
    await act(async () => {
      charizardToggle.click();
    });
    await flush();
    expect(store.getSnapshot().teraSlots).toEqual([1]);

    await renderBattle();
    const charizardPanel = container.querySelector(
      '.mon-panel-self[data-species="Charizard"]',
    ) as HTMLElement;
    const plannedCharizardInline = charizardPanel.querySelector('.mon-tera-inline') as HTMLElement;
    expect(plannedCharizardInline.classList.contains('is-tera-planned')).toBe(true);
    expect(plannedCharizardInline.classList.contains('is-lit')).toBe(true);
    expect(plannedCharizardInline.classList.contains('is-unlit')).toBe(false);
    expect(container.querySelector('.mon-detail-row-tera')).toBeNull();
    const pikachuToggle = container.querySelector(
      '.mon-panel-self[data-species="Pikachu"] .mon-tera-toggle',
    ) as HTMLButtonElement;
    await act(async () => {
      pikachuToggle.click();
    });
    await flush();
    expect(store.getSnapshot().teraSlots).toEqual([0]);

    await renderBattle();
    const charizardToggleAgain = container.querySelector(
      '.mon-panel-self[data-species="Charizard"] .mon-tera-toggle',
    ) as HTMLButtonElement;
    await act(async () => {
      charizardToggleAgain.click();
    });
    await flush();
    expect(store.getSnapshot().teraSlots).toEqual([1]);

    await renderBattle();
    const heatWave = [...container.querySelectorAll('button')].find(
      (button) => button.textContent?.includes('Heat Wave') ?? false,
    ) as HTMLButtonElement;
    await act(async () => {
      heatWave.click();
    });
    await flush();
    expect(store.getSnapshot().slotChoices.find((choice) => choice.slot === 1)).toMatchObject({
      slot: 1,
      terastallize: true,
      label: 'Heat Wave',
    });

    await renderBattle();
    const thunderbolt = [...container.querySelectorAll('button')].find(
      (button) => button.textContent?.includes('Thunderbolt') ?? false,
    ) as HTMLButtonElement;
    await act(async () => {
      thunderbolt.click();
    });
    await flush();
    const target = container.querySelector(
      '.mon-target-pick[aria-label="Target Vaporeon"]',
    ) as HTMLButtonElement;
    await act(async () => {
      target.click();
    });
    await flush();
    expect(sent).toEqual(['battle-gen9doublesou-4321|/choose move 1 +2, move 1 terastallize']);
  });

  it('keeps own and opponent actives aligned when the first request reveals p2 after lead switches', async () => {
    const battleId = 'battle-gen9randombattle-9200';
    const active = await createStoreWithStream(
      [
        `>${battleId}`,
        '|player|p1|Bob|1|',
        '|player|p2|Alice|2|',
        '|teamsize|p1|2',
        '|teamsize|p2|2',
        '|gametype|singles',
        '|gen|9',
        '|tier|[Gen 9] Random Battle',
        '|clearpoke',
        '|poke|p1|Gyarados, M|',
        '|poke|p1|Vaporeon, M|',
        '|poke|p2|Pikachu, M|',
        '|poke|p2|Charizard, M|',
        '|start',
        '|switch|p1a: Gyarados|Gyarados, M|100/100',
        '|switch|p2a: Pikachu|Pikachu, M|100/100',
        '|turn|1',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await active.store.ingestServerStream(
      [
        `>${battleId}`,
        '|request|{"rqid":1,"side":{"id":"p2","name":"Alice","pokemon":[' +
          '{"ident":"p2: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":true},' +
          '{"ident":"p2: Charizard","details":"Charizard, M","condition":"100/100","moves":[],"active":false}' +
          ']},"active":[{"moves":[{"move":"Thunderbolt","id":"thunderbolt","pp":15,"maxpp":15}]}]}',
      ].join('\n'),
    );
    await mount(h(Battle, { battle: active.store.getSnapshot() }));
    await flush();
    expect(container.querySelector('.mon-panel-self .mon-name')?.textContent).toBe('Pikachu');
    expect(container.querySelector('.mon-panel-opponent .mon-name')?.textContent).toBe('Gyarados');
  });

  it('shows the full nickname on hover only when a doubles nickname is truncated', async () => {
    const longNickname = 'Extremely Long Nickname';
    const longOpponentName = 'Extremely Long Opponent';
    const stream = doublesUiStream(
      DOUBLES_UI_REQUEST.replace(
        '"ident":"p1: Pikachu","details":"Pikachu, M"',
        `"ident":"p1: ${longNickname}","details":"Pikachu, M"`,
      ),
    )
      .replace('|switch|p1a: Pikachu|', `|switch|p1a: ${longNickname}|`)
      .replace('|switch|p2a: Gyarados|', `|switch|p2a: ${longOpponentName}|`);
    const scrollDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
    const clientDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const originalScroll = scrollDescriptor?.get;
    const originalClient = clientDescriptor?.get;
    let truncate = true;
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      get(this: HTMLElement) {
        if (
          truncate &&
          this.classList?.contains('mon-name') &&
          (this.textContent ?? '').startsWith('Extremely')
        ) {
          return 240;
        }
        return originalScroll ? originalScroll.call(this) : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        if (this.classList?.contains('mon-name')) return 120;
        return originalClient ? originalClient.call(this) : 0;
      },
    });
    try {
      const active = await createStoreWithStream(stream);
      await mount(h(Battle, { battle: active.store.getSnapshot() }));
      await flush();
      const selfNames = [...container.querySelectorAll('.mon-panel-self .mon-name')];
      const opponentNames = [...container.querySelectorAll('.mon-panel-opponent .mon-name')];
      const longSelf = selfNames.find((node) => node.textContent === longNickname) as
        HTMLElement | undefined;
      const otherSelf = selfNames.find((node) => node.textContent === 'Charizard') as
        HTMLElement | undefined;
      const longOpponent = opponentNames.find((node) => node.textContent === longOpponentName) as
        HTMLElement | undefined;
      expect(longSelf).toBeDefined();
      expect(longOpponent).toBeDefined();
      expect(longSelf?.getAttribute('title')).toBe(longNickname);
      expect(longOpponent?.getAttribute('title')).toBe(longOpponentName);
      // Names that are not ellipsized do not get a redundant tooltip.
      expect(otherSelf?.getAttribute('title')).toBeNull();

      truncate = false;
      await act(async () => {
        window.dispatchEvent(new Event('resize'));
      });
      await flush();
      expect(longSelf?.getAttribute('title') ?? '').toBe('');
      expect(longOpponent?.getAttribute('title') ?? '').toBe('');
    } finally {
      if (scrollDescriptor) {
        Object.defineProperty(HTMLElement.prototype, 'scrollWidth', scrollDescriptor);
      } else {
        delete (HTMLElement.prototype as { scrollWidth?: unknown }).scrollWidth;
      }
      if (clientDescriptor) {
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientDescriptor);
      } else {
        delete (HTMLElement.prototype as { clientWidth?: unknown }).clientWidth;
      }
    }
  });
});

describe('Mega Evolution activation', () => {
  const megaBattleId = 'battle-gen9nationaldex-1234';

  function megaSingleStream(options: { item?: string; megaFlags?: string } = {}): string {
    const item = options.item ?? 'charizarditex';
    const megaFlags = options.megaFlags ?? '"canMegaEvo":true,';
    return [
      `>${megaBattleId}`,
      '|player|p1|Alice|1|',
      '|player|p2|Bob|2|',
      '|teamsize|p1|1|',
      '|teamsize|p2|1|',
      '|gametype|singles|',
      '|gen|9|',
      '|tier|[Gen 9] National Dex|',
      '|clearpoke|',
      '|poke|p1|Charizard, M|',
      '|poke|p2|Gyarados, M|',
      '|start|',
      '|switch|p1a: Charizard|Charizard, M|100/100',
      '|switch|p2a: Gyarados|Gyarados, M|100/100',
      '|turn|1',
      '|request|{"rqid":71,"side":{"id":"p1","name":"Alice","pokemon":[' +
        `{"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100","moves":["flamethrower"],"item":"${item}","ability":"blaze","baseAbility":"blaze","active":true}` +
        ']},"active":[{' +
        megaFlags +
        '"moves":[{"move":"Flamethrower","id":"flamethrower","pp":24,"maxpp":24,"disabled":false}]}]}',
    ].join('\n');
  }

  it('shows the Mega toggle at the top right of the own sprite only with a Mega Stone and request flag', async () => {
    const { store } = await createStoreWithStream(megaSingleStream());
    await mount(h(Battle, { battle: store.getSnapshot() }));
    await flush();

    const selfPanel = container.querySelector('.mon-panel-self') as HTMLElement;
    const toggle = selfPanel.querySelector(
      '.mon-sprite-wrap .mon-mega-toggle',
    ) as HTMLButtonElement | null;
    expect(toggle).not.toBeNull();
    expect(toggle!.querySelector('.mon-mega-icon')?.getAttribute('data-icon')).toBe('mega');
    expect(toggle!.getAttribute('aria-pressed')).toBe('false');
    expect(toggle!.getAttribute('aria-label')).toBe('Mega Evolve Charizard with Charizardite X');
    expect(toggle!.classList.contains('is-unlit')).toBe(true);
    expect(toggle!.classList.contains('is-lit')).toBe(false);
    expect(container.querySelector('.mon-panel-opponent .mon-mega-toggle')).toBeNull();

    const css = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    expect(css).toMatch(
      /\.mon-mega-toggle\s*\{[^}]*position:\s*absolute[^}]*top:\s*0\.2rem[^}]*right:\s*0\.2rem/s,
    );

    // Request flag present but the held item is not a Mega Stone: no toggle.
    const noStone = await createStoreWithStream(megaSingleStream({ item: 'lightball' }));
    await mount(h(Battle, { battle: noStone.store.getSnapshot() }));
    await flush();
    expect(container.querySelector('.mon-mega-toggle')).toBeNull();

    // Mega Stone held but the server request does not allow Mega Evolution: no toggle.
    const cannotMega = await createStoreWithStream(megaSingleStream({ megaFlags: '' }));
    await mount(h(Battle, { battle: cannotMega.store.getSnapshot() }));
    await flush();
    expect(container.querySelector('.mon-mega-toggle')).toBeNull();
  });

  it('toggles Mega Evolution on the sprite icon and sends the mega suffix with the chosen move', async () => {
    const battleId = megaBattleId;
    const { store, sent } = await createStoreWithStream(megaSingleStream());
    const props = {
      onChooseMove: async (index: number, slot?: number, target?: number) =>
        store.chooseMove(index, slot, target),
      onToggleMega: (slot?: number) => store.toggleMega(slot),
    };
    const renderBattle = () => mount(h(Battle, { battle: store.getSnapshot(), ...props }));
    await renderBattle();

    const toggle = container.querySelector('.mon-panel-self .mon-mega-toggle') as HTMLButtonElement;
    await act(async () => {
      toggle.click();
    });
    await flush();
    expect(store.getSnapshot().megaSlots).toEqual([0]);

    await renderBattle();
    const planned = container.querySelector('.mon-panel-self .mon-mega-toggle') as HTMLElement;
    expect(planned.classList.contains('is-mega-actionable')).toBe(true);
    expect(planned.classList.contains('is-lit')).toBe(true);
    expect(planned.classList.contains('is-planned')).toBe(true);
    expect(planned.classList.contains('is-unlit')).toBe(false);
    expect(planned.getAttribute('aria-pressed')).toBe('true');
    expect(planned.getAttribute('data-mega-planned')).toBe('true');
    expect(planned.getAttribute('aria-label')).toBe('Cancel Mega Evolution for Charizard');

    const flamethrower = [...container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Flamethrower'),
    ) as HTMLButtonElement;
    await act(async () => {
      flamethrower.click();
    });
    await flush();
    expect(sent).toEqual([`${battleId}|/choose move 1 mega`]);
  });

  it('places the Mega toggle on the correct doubles sprite and combines the mega slash choice', async () => {
    const doublesMegaRequest = DOUBLES_UI_REQUEST.replace(
      '{"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100","moves":[],"active":true}',
      '{"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100","moves":[],"item":"charizarditex","active":true}',
    ).replace(
      '},{"moves":[{"move":"Heat Wave"',
      '},{"canMegaEvo":true,"moves":[{"move":"Heat Wave"',
    );
    const { store, sent } = await createStoreWithStream(doublesUiStream(doublesMegaRequest));
    const props = {
      onChooseMove: async (index: number, slot?: number, target?: number) =>
        store.chooseMove(index, slot, target),
      onToggleMega: (slot?: number) => store.toggleMega(slot),
    };
    const renderBattle = () => mount(h(Battle, { battle: store.getSnapshot(), ...props }));
    await renderBattle();

    expect(
      container.querySelector('.mon-panel-self[data-species="Pikachu"] .mon-mega-toggle'),
    ).toBeNull();
    const charizardToggle = container.querySelector(
      '.mon-panel-self[data-species="Charizard"] .mon-sprite-wrap .mon-mega-toggle',
    ) as HTMLButtonElement | null;
    expect(charizardToggle).not.toBeNull();
    expect(charizardToggle!.getAttribute('aria-label')).toBe(
      'Mega Evolve Charizard with Charizardite X',
    );
    await act(async () => {
      charizardToggle!.click();
    });
    await flush();
    expect(store.getSnapshot().megaSlots).toEqual([1]);

    await renderBattle();
    const planned = container.querySelector(
      '.mon-panel-self[data-species="Charizard"] .mon-mega-toggle',
    ) as HTMLElement;
    expect(planned.getAttribute('aria-pressed')).toBe('true');

    const heatWave = [...container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Heat Wave'),
    ) as HTMLButtonElement;
    await act(async () => {
      heatWave.click();
    });
    await flush();
    await renderBattle();
    const thunderbolt = [...container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Thunderbolt'),
    ) as HTMLButtonElement;
    await act(async () => {
      thunderbolt.click();
    });
    await flush();
    const target = container.querySelector(
      '.mon-target-pick[aria-label="Target Vaporeon"]',
    ) as HTMLButtonElement;
    await act(async () => {
      target.click();
    });
    await flush();
    expect(sent).toEqual(['battle-gen9doublesou-4321|/choose move 1 +2, move 1 mega']);
  });
});

describe('status move immunity hints', () => {
  it('shows Immune where move effectiveness normally appears when the opponent blocks a status move', async () => {
    const statusRequest =
      `|request|{${OWN_POKEMON},"active":[{"moves":[` +
      '{"move":"Thunder Wave","id":"thunderwave","pp":20,"maxpp":20,"disabled":false},' +
      '{"move":"Will-O-Wisp","id":"willowisp","pp":15,"maxpp":15,"disabled":false},' +
      '{"move":"Toxic","id":"toxic","pp":10,"maxpp":10,"disabled":false},' +
      '{"move":"Morning Sun","id":"morningsun","pp":8,"maxpp":8,"disabled":false}' +
      ']}]}';
    const stream = battleStream(
      [statusRequest, '|-ability|p2a: Golem|Water Veil'].join('\n'),
    ).replace(/Gyarados/g, 'Golem');
    const { store } = await createStoreWithStream(stream);
    await mount(h(Battle, { battle: store.getSnapshot() }));
    await flush();

    const moveButton = (name: string) =>
      [...container.querySelectorAll('.battle-move-button')].find((button) =>
        (button.textContent ?? '').includes(name),
      ) as HTMLButtonElement;
    const thunderWave = moveButton('Thunder Wave');
    const thunderWaveHint = thunderWave.querySelector('.battle-move-effectiveness');
    expect(thunderWaveHint?.textContent).toBe('Immune vs Golem');
    expect(thunderWaveHint?.getAttribute('data-tone')).toBe('immune');
    expect(thunderWaveHint?.getAttribute('data-multiplier')).toBe('0');
    expect(thunderWaveHint?.getAttribute('title')).toContain('Immune');

    const willOWisp = moveButton('Will-O-Wisp');
    expect(willOWisp.querySelector('.battle-move-effectiveness')?.textContent).toBe(
      'Immune vs Golem',
    );

    expect(moveButton('Toxic').querySelector('.battle-move-effectiveness')).toBeNull();
    expect(moveButton('Morning Sun').querySelector('.battle-move-effectiveness')).toBeNull();
  });
});

describe('battle timer control', () => {
  it('starts and stops the timer through the timer trigger', async () => {
    const { store, sent } = await createStoreWithStream(battleStream(ACTIVE_REQUEST));
    const onToggleTimer = vi.fn(async () => {
      await store.toggleTimer();
    });
    const mountBattle = () => mount(h(Battle, { battle: store.getSnapshot(), onToggleTimer }));
    await mountBattle();
    await flush();

    const trigger = container.querySelector('.battle-timer-trigger') as HTMLButtonElement;
    expect(trigger.getAttribute('aria-label')).toBe(
      'Battle timer: not active. Click to start timer.',
    );
    await act(async () => {
      trigger.click();
    });
    await flush();
    expect(onToggleTimer).toHaveBeenCalledTimes(1);
    expect(sent).toEqual(['battle-gen9monotype-1234|/timer start']);

    await store.ingestServerStream(
      [
        '>battle-gen9monotype-1234',
        '|inactive|Time left: 120 sec this turn | 300 sec total | 60 sec grace',
      ].join('\n'),
    );
    await mountBattle();
    await flush();
    expect(container.querySelector('.battle-timer-value')?.textContent).toBe('120s');
    const activeTrigger = container.querySelector('.battle-timer-trigger') as HTMLButtonElement;
    expect(activeTrigger.getAttribute('aria-label')).toContain('Click to stop timer.');
    await act(async () => {
      activeTrigger.click();
    });
    await flush();
    expect(onToggleTimer).toHaveBeenCalledTimes(2);
    expect(sent[sent.length - 1]).toBe('battle-gen9monotype-1234|/timer stop');
  });
});

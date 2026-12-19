// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

import { Battle } from '../../app/src/screens/Battle';
import { Spectate, type SpectateProps } from '../../app/src/screens/Spectate';
import { BattleStore, type BattleHistoryStorage } from '../../app/src/state/battle';
import type { SpectateBattle } from '../../app/src/state/spectate';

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
    id: 'gen9ou',
    name: '[Gen 9] OU',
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
];

const BATTLES: SpectateBattle[] = [
  { id: 'battle-gen9monotype-1234', format: 'gen9monotype', p1: 'Alice', p2: 'Bob', minElo: 1500 },
  { id: 'battle-gen9ou-5678', format: 'gen9ou', p1: 'Carol', p2: 'Dave', minElo: 'tour' },
];

function memoryStorage(): BattleHistoryStorage & { files: Map<string, string>; writes: string[] } {
  const files = new Map<string, string>();
  const writes: string[] = [];
  return {
    files,
    writes,
    async read(path) {
      return files.get(path) ?? null;
    },
    async write(path, contents) {
      writes.push(path);
      files.set(path, contents);
    },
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

async function click(element: Element): Promise<void> {
  await act(async () => {
    (element as HTMLElement).click();
  });
  await flush();
}

function buttonByText(pattern: RegExp, root: ParentNode = container): HTMLButtonElement {
  const button = [...root.querySelectorAll('button')].find((candidate) =>
    pattern.test(candidate.textContent ?? ''),
  ) as HTMLButtonElement | undefined;
  if (!button) throw new Error(`button matching ${pattern} not found`);
  return button;
}

function setSelectValue(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function setInputValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function chooseFormat(value: string): Promise<void> {
  const input = container.querySelector('#spectate-format') as HTMLInputElement;
  await act(async () => {
    input.click();
  });
  await flush();
  const option = container.querySelector(
    `.format-picker-option[data-value="${value}"]`,
  ) as HTMLButtonElement | null;
  if (!option) throw new Error(`format option ${value || '(all)'} not found`);
  await click(option);
}

function spectateProps(overrides: Partial<SpectateProps> = {}): SpectateProps {
  return {
    connected: true,
    blocked: false,
    loading: false,
    battles: BATTLES,
    error: null,
    joiningRoomId: null,
    advertisedFormatIds: ['gen9monotype', 'gen9ou'],
    advertisedFormats: ADVERTISED_FORMATS,
    favoriteFormatIds: [],
    onToggleFavoriteFormat: vi.fn(),
    activeBattle: null,
    onRefresh: vi.fn(async () => ({ ok: true })),
    onSpectate: vi.fn(async () => ({ ok: true })),
    onOpenBattle: vi.fn(),
    ...overrides,
  };
}

describe('Spectate screen', () => {
  it('loads the battle list once when opened connected and renders rows with spectate actions', async () => {
    const onRefresh = vi.fn(async () => ({ ok: true }));
    const onSpectate = vi.fn(async () => ({ ok: true }));
    await mount(
      h(Spectate, spectateProps({ onRefresh, onSpectate, battles: null, loading: true })),
    );
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onRefresh).toHaveBeenCalledWith({ format: '', minElo: '', usernamePrefix: '' });
    expect(container.textContent).toMatch(/loading active battles/i);
    const refreshButton = buttonByText(/refresh/i);
    expect(refreshButton.querySelector('[data-icon="refresh"]')).not.toBeNull();
    expect(refreshButton.querySelector('[data-icon="eye"]')).toBeNull();

    await mount(h(Spectate, spectateProps({ onRefresh, onSpectate })));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    const items = [...container.querySelectorAll('.spectate-battle')];
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain('Alice');
    expect(items[0]?.textContent).toContain('Bob');
    expect(items[0]?.textContent).toContain('Gen 9 Monotype');
    expect(items[0]?.textContent).toContain('Rated 1500');
    expect(items[1]?.textContent).toContain('Tournament');
    expect(items[1]?.textContent).toContain('OU');
    expect(container.textContent).toContain('Showing 2 active battles');

    const spectateButton = items[0]?.querySelector('button') as HTMLButtonElement;
    await click(spectateButton);
    expect(onSpectate).toHaveBeenCalledWith('battle-gen9monotype-1234');
  });

  it('uses the grouped format picker with server sections, generations, favorites, and All formats', async () => {
    const onToggleFavoriteFormat = vi.fn();
    await mount(
      h(
        Spectate,
        spectateProps({
          favoriteFormatIds: ['gen9ou'],
          onToggleFavoriteFormat,
        }),
      ),
    );
    const input = container.querySelector('#spectate-format') as HTMLInputElement;
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.value).toBe('All formats');
    await act(async () => {
      input.click();
    });
    await flush();
    const menu = container.querySelector('.format-picker-menu') as HTMLElement;
    expect(menu).not.toBeNull();
    expect(menu.textContent).toContain('Swords Dance');
    const generationLabels = [...menu.querySelectorAll('.format-picker-gen-button')]
      .map((button) => button.textContent ?? '')
      .join(' ');
    expect(generationLabels).toContain('Gen 9');
    const allFormats = menu.querySelector(
      '.format-picker-option[data-value=""]',
    ) as HTMLButtonElement;
    expect(allFormats).not.toBeNull();
    // The synthetic All formats option does not get a favorite star.
    expect(menu.querySelector('button[aria-label*="All formats"]')).toBeNull();
    const favorites = menu.querySelector('.format-picker-favorites') as HTMLElement;
    expect(favorites).not.toBeNull();
    expect(favorites.textContent).toContain('Favorites');
    expect(favorites.querySelector('[data-value="gen9ou"]')).not.toBeNull();
    const addStar = menu.querySelector(
      'button[aria-label="Add Gen 9 Monotype to favorites"]',
    ) as HTMLButtonElement;
    expect(addStar).not.toBeNull();
    await act(async () => {
      addStar.click();
    });
    await flush();
    expect(onToggleFavoriteFormat).toHaveBeenCalledWith('gen9monotype');
    await click(container.querySelector('.format-picker-option[data-value="gen9ou"]')!);
    expect((container.querySelector('#spectate-format') as HTMLInputElement).value).toContain('OU');
    await chooseFormat('');
    expect((container.querySelector('#spectate-format') as HTMLInputElement).value).toBe(
      'All formats',
    );
  });

  it('submits filters and clears them, shows joining state, errors, empty results, and current spectate', async () => {
    const onRefresh = vi.fn(async () => ({ ok: true }));
    const onSpectate = vi.fn(async () => ({ ok: true }));
    await mount(h(Spectate, spectateProps({ onRefresh, onSpectate, battles: [] })));
    expect(container.querySelector('.state-empty')?.textContent).toContain('No active battles');

    await mount(h(Spectate, spectateProps({ onRefresh, onSpectate })));
    await chooseFormat('gen9ou');
    await act(async () => {
      setSelectValue(container.querySelector('#spectate-elo') as HTMLSelectElement, '1500');
      setInputValue(container.querySelector('#spectate-prefix') as HTMLInputElement, 'Ali,ce');
    });
    await flush();
    await click(buttonByText(/apply filters/i));
    expect(onRefresh).toHaveBeenLastCalledWith({
      format: 'gen9ou',
      minElo: '1500',
      usernamePrefix: 'Ali,ce',
    });

    await chooseFormat('');
    await act(async () => {
      setSelectValue(container.querySelector('#spectate-elo') as HTMLSelectElement, '');
      setInputValue(container.querySelector('#spectate-prefix') as HTMLInputElement, '');
    });
    await flush();

    await mount(
      h(
        Spectate,
        spectateProps({
          onRefresh,
          onSpectate,
          battles: BATTLES,
          joiningRoomId: 'battle-gen9monotype-1234',
        }),
      ),
    );
    expect(container.querySelector('.spectate-joining')?.textContent).toContain('Joining battle');
    const joiningButton = container.querySelector(
      '.spectate-battle[data-battle-id="battle-gen9monotype-1234"] button',
    ) as HTMLButtonElement;
    expect(joiningButton.disabled).toBe(true);
    expect(joiningButton.textContent).toContain('Joining...');

    const onWatch = vi.fn(async () => ({ ok: false, error: 'Could not join that battle room.' }));
    await mount(h(Spectate, spectateProps({ onSpectate: onWatch, battles: BATTLES })));
    const watchButton = container.querySelector(
      '.spectate-battle[data-battle-id="battle-gen9monotype-1234"] button',
    ) as HTMLButtonElement;
    await click(watchButton);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not join that battle room.',
    );

    await mount(h(Spectate, spectateProps({ battles: [], onRefresh })));
    const empty = container.querySelector('.state-empty') as HTMLElement;
    expect(empty.textContent).toContain('No active battles');

    // Filtered empty state offers Clear filters, which resets and refreshes.
    await mount(h(Spectate, spectateProps({ battles: BATTLES, onRefresh })));
    await chooseFormat('gen9ou');
    await act(async () => {
      setInputValue(container.querySelector('#spectate-prefix') as HTMLInputElement, 'Nobody');
    });
    await flush();
    await mount(h(Spectate, spectateProps({ battles: [], onRefresh })));
    expect(container.querySelector('.state-empty')?.textContent).toContain(
      'No battles match these filters',
    );
    await click(buttonByText(/clear filters/i));
    expect(onRefresh).toHaveBeenLastCalledWith({ format: '', minElo: '', usernamePrefix: '' });
  });

  it('shows disconnected notice without auto-loading and disables filters', async () => {
    const onRefresh = vi.fn(async () => ({ ok: true }));
    await mount(h(Spectate, spectateProps({ connected: false, battles: null, onRefresh })));
    expect(onRefresh).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Sign in and connect');
    expect((container.querySelector('#spectate-format') as HTMLInputElement).disabled).toBe(true);
    expect(buttonByText(/refresh/i).disabled).toBe(true);
  });

  it('shows the currently spectated battle card with return/open actions', async () => {
    const onOpenBattle = vi.fn();
    const storage = memoryStorage();
    const store = new BattleStore({
      send: async () => {},
      storage,
      battleId: 'battle-gen9monotype-7777',
      spectate: true,
    });
    await store.ingestServerStream(
      [
        '>battle-gen9monotype-7777',
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|gametype|singles',
        '|gen|9',
        '|tier|[Gen 9] Monotype',
        '|start',
        '|switch|p1a: Pikachu|Pikachu, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
      ].join('\n'),
    );
    await mount(
      h(
        Spectate,
        spectateProps({
          onOpenBattle,
          activeBattle: store.getSnapshot(),
        }),
      ),
    );
    const current = container.querySelector('.spectate-current') as HTMLElement;
    expect(current).not.toBeNull();
    expect(current.textContent).toContain('Currently watching');
    expect(current.textContent).toContain('Alice');
    expect(current.textContent).toContain('Turn 1');
    await click(buttonByText(/return to battle/i, current));
    expect(onOpenBattle).toHaveBeenCalledTimes(1);
  });
});

describe('Battle spectator mode', () => {
  it('renders watched battles without play controls or history writes and returns to Spectate from the result', async () => {
    const storage = memoryStorage();
    const send = vi.fn(async () => {});
    const store = new BattleStore({
      send,
      storage,
      battleId: 'battle-gen9monotype-9001',
      spectate: true,
    });
    await store.ingestServerStream(
      [
        '>battle-gen9monotype-9001',
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|gametype|singles',
        '|gen|9',
        '|tier|[Gen 9] Monotype',
        '|clearpoke',
        '|poke|p1|Pikachu, M|',
        '|poke|p2|Gyarados, M|',
        '|start',
        '|switch|p1a: Pikachu|Pikachu, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|0 fnt',
        '|faint|p2a: Gyarados',
        '|win|Alice',
      ].join('\n'),
    );
    const snapshot = store.getSnapshot();
    expect(snapshot.battle.spectating).toBe(true);
    expect(snapshot.battle.status).toBe('ended');
    expect(snapshot.battle.result).toBe('win');
    expect(snapshot.canQueueAgain).toBe(false);
    expect(storage.writes).toEqual([]);
    expect(storage.files.size).toBe(0);

    const onBackToSpectate = vi.fn();
    await mount(
      h(Battle, {
        battle: snapshot,
        connectionState: 'connected',
        viewerName: 'Viewer',
        onBackToSpectate,
        onRematch: vi.fn(),
      }),
    );
    expect(container.textContent).toContain('Spectating: Alice');
    expect(container.textContent).not.toContain('You:');
    expect(container.querySelector('.battle-forfeit-button')).toBeNull();
    expect(container.querySelector('.battle-controls')).toBeNull();
    expect(container.querySelector('.battle-result')?.textContent).toContain(
      'Alice won the battle',
    );
    expect(container.querySelector('.queue-again-button')).toBeNull();
    expect(container.querySelector('.rematch-button')).toBeNull();
    const back = [...container.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Back to Spectate',
    ) as HTMLButtonElement;
    expect(back).not.toBeNull();
    await click(back);
    expect(onBackToSpectate).toHaveBeenCalledTimes(1);
  });

  it('hides move/switch/forfeit controls and chat is labelled as spectator chat while a watched battle is live', async () => {
    const store = new BattleStore({
      send: async () => {},
      storage: memoryStorage(),
      battleId: 'battle-gen9ou-9002',
      spectate: true,
    });
    await store.ingestServerStream(
      [
        '>battle-gen9ou-9002',
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|gametype|singles',
        '|gen|9',
        '|tier|[Gen 9] OU',
        '|start',
        '|switch|p1a: Pikachu|Pikachu, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
      ].join('\n'),
    );
    await mount(
      h(Battle, {
        battle: store.getSnapshot(),
        connectionState: 'connected',
        viewerName: 'Viewer',
      }),
    );
    expect(container.querySelector('.battle-controls')).toBeNull();
    expect(container.querySelector('.battle-forfeit-button')).toBeNull();
    const teamStripButtons = [
      ...container.querySelectorAll('.battle-team-strip button'),
    ] as HTMLButtonElement[];
    for (const button of teamStripButtons) expect(button.disabled).toBe(true);
    const chat = container.querySelector('.battle-chat') as HTMLElement;
    expect(chat).not.toBeNull();
    await click(chat.querySelector('.battle-chat-toggle')!);
    expect(chat.querySelector('.battle-chat-subtitle')?.textContent).toBe('Spectate room chat');
  });
});

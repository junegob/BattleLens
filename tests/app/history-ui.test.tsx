import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

import { HistoryList } from '../../app/src/screens/HistoryList';
import { HistoryViewer } from '../../app/src/screens/HistoryViewer';
import { createSettingsStore } from '../../app/src/state/settings';
import { historyLogPath, type BattleHistoryEntry } from '../../app/src/state/history';
import { formatLabel } from '../../coach/src/dex';
import { explainBattle } from '../../coach/src/index';
import { basicBattle, withLeads } from '../coach/fixtures/logs';
import { buildStressLog } from '../coach/fixtures/stress';

const SAMPLE_LOG = basicBattle(
  [
    '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
    '|-damage|p1a: Pikachu|50/100',
    '|-ability|p2a: Gyarados|Intimidate|boost',
    '|-unboost|p1a: Pikachu|atk|1',
    '|upkeep',
    '|turn|2',
    '|move|p2a: Gyarados|Dual Wingbeat|p1a: Pikachu',
    '|-damage|p1a: Pikachu|35/100',
    '|-damage|p1a: Pikachu|20/100',
    '|-hitcount|p1a: Pikachu|2',
    '|totallyunknown|raw-unknown-line',
  ].join('\n'),
);

const DOUBLES_HISTORY_LOG = [
  '|gametype|doubles',
  '|player|p1|Alice|1|',
  '|player|p2|Bob|2|',
  '|gen|9',
  '|tier|[Gen 9] Random Doubles Battle',
  '|rated|',
  '|clearpoke',
  '|poke|p1|Pikachu, L80, M|',
  '|poke|p1|Charizard, L80, M|',
  '|poke|p1|Blastoise, L80, M|',
  '|poke|p2|Gyarados, L80, M|',
  '|poke|p2|Vaporeon, L80, M|',
  '|poke|p2|Toxapex, L80, M|',
  '|teampreview',
  '|start',
  '|switch|p1a: Pikachu|Pikachu, L80, M|100/100',
  '|switch|p1b: Charizard|Charizard, L80, M|100/100',
  '|switch|p2a: Gyarados|Gyarados, L80, M|100/100',
  '|switch|p2b: Vaporeon|Vaporeon, L80, M|100/100',
  '|turn|1',
  '|move|p1a: Pikachu|Thunderbolt|p2b: Vaporeon',
  '|-damage|p2b: Vaporeon|40/100',
  '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
  '|-damage|p1a: Pikachu|50/100',
  '|move|p1b: Charizard|Heat Wave|p2a: Gyarados',
  '|-damage|p2a: Gyarados|55/100',
  '|-damage|p2b: Vaporeon|25/100',
  '|upkeep',
  '|turn|2',
  '|move|p2b: Vaporeon|Surf|p1b: Charizard',
  '|-damage|p1b: Charizard|35/100',
  '|-damage|p1a: Pikachu|20/100',
  '|-damage|p2a: Gyarados|15/100',
  '|upkeep',
].join('\n');

const DEFAULT_TEAM_POKEMON = [
  { species: 'Pikachu', shiny: false },
  { species: 'Charizard', shiny: false },
  { species: 'Blastoise', shiny: false },
  { species: 'Venusaur', shiny: false },
  { species: 'Snorlax', shiny: false },
  { species: 'Dragonite', shiny: false },
];

function makeEntry(id: string, overrides: Partial<BattleHistoryEntry> = {}): BattleHistoryEntry {
  return {
    id,
    date: '2026-12-17T12:00:00.000Z',
    format: 'gen9monotype',
    opponent: 'Bob',
    result: 'win',
    reason: null,
    teamUsed: {
      id: 'team-1',
      name: 'Water Squad',
      pokemon: DEFAULT_TEAM_POKEMON.map((member) => ({ ...member })),
    },
    logPath: historyLogPath(id),
    ...overrides,
  };
}

function memoryStorage() {
  const files = new Map<string, string>();
  return {
    files,
    async read(path: string) {
      return files.get(path) ?? null;
    },
    async write(path: string, contents: string) {
      files.set(path, contents);
    },
  };
}

function expectedDate(iso: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
}

let container: HTMLElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  invokeMock.mockReset();
  listenMock.mockReset();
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

async function click(element: Element): Promise<void> {
  await act(async () => {
    (element as HTMLElement).click();
  });
  await flush();
}

function buttonByLabel(pattern: RegExp, root: ParentNode = container): HTMLButtonElement {
  const button = [...root.querySelectorAll('button')].find((candidate) =>
    pattern.test(candidate.getAttribute('aria-label') ?? ''),
  ) as HTMLButtonElement | undefined;
  if (!button) throw new Error(`button with label matching ${pattern} not found`);
  return button;
}

function buttonByText(pattern: RegExp, root: ParentNode = container): HTMLButtonElement {
  const button = [...root.querySelectorAll('button')].find((candidate) =>
    pattern.test(candidate.textContent ?? ''),
  ) as HTMLButtonElement | undefined;
  if (!button) throw new Error(`button matching ${pattern} not found`);
  return button;
}

describe('HistoryList screen (T075, T077, FR-039-FR-041, FR-045)', () => {
  it('renders loading, empty, error, and populated states', async () => {
    await mount(
      h(HistoryList, {
        entries: [],
        loading: true,
        onOpen: vi.fn(),
        onDelete: vi.fn(),
        onClearAll: vi.fn(),
      }),
    );
    expect(container.querySelector('[role="status"]')?.textContent).toMatch(
      /loading battle history/i,
    );

    await mount(
      h(HistoryList, {
        entries: [],
        onOpen: vi.fn(),
        onDelete: vi.fn(),
        onClearAll: vi.fn(),
      }),
    );
    expect(container.querySelector('.state-empty')?.textContent).toMatch(/no saved battles/i);

    const retry = vi.fn();
    await mount(
      h(HistoryList, {
        entries: [],
        error: 'Could not read saved battle history.',
        onOpen: vi.fn(),
        onDelete: vi.fn(),
        onClearAll: vi.fn(),
        onRefresh: retry,
      }),
    );
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not read saved battle history.',
    );
    await click(buttonByText(/try again/i));
    expect(retry).toHaveBeenCalledTimes(1);

    const entry = makeEntry('battle-gen9monotype-8001', {
      opponent: 'Carol',
      result: 'loss',
      reason: 'Carol won',
    });
    await mount(
      h(HistoryList, {
        entries: [entry],
        onOpen: vi.fn(),
        onDelete: vi.fn(),
        onClearAll: vi.fn(),
      }),
    );
    const text = container.textContent ?? '';
    expect(text).toContain('Battle history');
    expect(text).toContain(expectedDate(entry.date));
    expect(text).toContain(formatLabel(entry.format));
    expect(text).not.toContain(entry.format);
    expect(text).toContain('Carol');
    expect(text).not.toContain('Water Squad');
    expect(text).toContain('Carol won');
    expect(text).toMatch(/✕\s*Loss/);
    // Result appears only once in the middle metadata row: no left emblem and no header badge.
    expect(container.querySelector('.history-result-emblem')).toBeNull();
    expect(container.querySelector('.badge.history-result')).toBeNull();
    expect(container.querySelectorAll('.history-meta-result')).toHaveLength(1);
    expect(container.querySelector('.history-meta-result')?.textContent).toMatch(/✕\s*Loss/);
    // All six own-team sprites are shown and the team name is not.
    const sprites = [...container.querySelectorAll('.history-team-sprite')];
    expect(sprites).toHaveLength(6);
    expect(sprites.map((sprite) => sprite.getAttribute('data-species'))).toEqual(
      DEFAULT_TEAM_POKEMON.map((member) => member.species),
    );
    expect(container.querySelector('.history-team-sprites')?.textContent).not.toContain(
      'Water Squad',
    );
    // The three action buttons sit together to the right of the entry body.
    const main = container.querySelector('.history-entry-main') as HTMLElement;
    const body = main.querySelector(':scope > .history-entry-body') as HTMLElement;
    const actions = main.querySelector(':scope > .history-entry-actions') as HTMLElement;
    expect(body).not.toBeNull();
    expect(actions).not.toBeNull();
    expect(actions.querySelectorAll('button')).toHaveLength(3);
    expect([...main.children].indexOf(actions)).toBeGreaterThan([...main.children].indexOf(body));
  });

  it('lists entries chronologically (newest first) with locale date and text/symbol metadata', async () => {
    const older = makeEntry('battle-old', {
      date: '2026-12-16T08:30:00.000Z',
      opponent: 'Alice',
      result: 'tie',
      reason: null,
    });
    const newer = makeEntry('battle-new', {
      date: '2026-12-17T12:00:00.000Z',
      opponent: 'Bob',
      result: 'win',
    });
    const onOpen = vi.fn();
    const onExport = vi.fn();
    await mount(
      h(HistoryList, {
        entries: [older, newer],
        onOpen,
        onExport,
        onDelete: vi.fn(),
        onClearAll: vi.fn(),
      }),
    );

    const items = [...container.querySelectorAll('[data-entry-id]')];
    expect(items.map((item) => item.getAttribute('data-entry-id'))).toEqual([newer.id, older.id]);
    const newest = items[0] as HTMLElement;
    const oldest = items[1] as HTMLElement;
    expect(newest.textContent).toContain(expectedDate(newer.date));
    expect(newest.textContent).toContain(formatLabel(newer.format));
    expect(newest.textContent).not.toContain(newer.format);
    expect(newest.textContent).toContain('Bob');
    expect(newest.textContent).not.toContain('Water Squad');
    expect(newest.textContent).toMatch(/✓\s*Win/);
    expect((newest.textContent?.match(/Win/g) ?? []).length).toBe(1);
    expect(oldest.textContent).toMatch(/—\s*Tie/);
    expect(newest.querySelector('.history-result-emblem')).toBeNull();
    expect(newest.querySelector('.badge.history-result')).toBeNull();
    // The date is rendered in a semantic <time> element with the ISO value preserved.
    expect(newest.querySelector('time')?.getAttribute('datetime')).toBe(newer.date);

    await click(buttonByLabel(/^open$/i, oldest));
    expect(onOpen).toHaveBeenCalledWith(older.id);
    await click(buttonByLabel(/^export log$/i, oldest));
    expect(onExport).toHaveBeenCalledWith(older);
  });

  it('confirms per-entry delete and clear-all before calling actions', async () => {
    const entry = makeEntry('battle-gen9monotype-8101', { opponent: 'Bob' });
    const onDelete = vi.fn();
    const onClearAll = vi.fn();
    await mount(
      h(HistoryList, {
        entries: [entry],
        onOpen: vi.fn(),
        onDelete,
        onClearAll,
      }),
    );

    const entryEl = container.querySelector(`[data-entry-id="${entry.id}"]`)!;
    await click(buttonByLabel(/^delete$/i, entryEl));
    expect(onDelete).not.toHaveBeenCalled();
    const confirmDialog = container.querySelector('[role="alertdialog"]');
    expect(confirmDialog?.textContent).toMatch(/delete/i);
    expect(confirmDialog?.textContent).toContain('Bob');
    expect(confirmDialog?.getAttribute('aria-modal')).toBe('true');
    expect(container.querySelector('.history-modal-backdrop')).not.toBeNull();
    expect(container.querySelector('.history-confirm')).toBeNull();
    expect(container.querySelector('.history-entry')).not.toBeNull();

    await click(buttonByLabel(/^cancel delete$/i));
    expect(onDelete).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();

    await click(buttonByLabel(/^delete$/i, entryEl));
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();

    await click(buttonByLabel(/^delete$/i, entryEl));
    await click(buttonByLabel(/^confirm delete$/i));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledWith(entry.id);

    await click(buttonByLabel(/^clear all history$/i));
    expect(onClearAll).not.toHaveBeenCalled();
    const clearDialog = container.querySelector('[role="alertdialog"]');
    expect(clearDialog?.textContent).toMatch(/clear all/i);
    expect(clearDialog?.textContent).toMatch(/teams and settings/i);
    expect(container.querySelector('.history-modal-backdrop')).not.toBeNull();
    await click(buttonByLabel(/^cancel clear all$/i));
    expect(onClearAll).not.toHaveBeenCalled();

    await click(buttonByLabel(/^clear all history$/i));
    await click(buttonByLabel(/^confirm clear all$/i));
    expect(onClearAll).toHaveBeenCalledTimes(1);
  });

  it('searches and filters saved battles by opponent, team Pokemon, result, and format', async () => {
    const alice = makeEntry('battle-alice', {
      date: '2026-12-15T10:00:00.000Z',
      opponent: 'Alice',
      result: 'loss',
      format: 'gen9monotype',
    });
    const bob = makeEntry('battle-bob', {
      date: '2026-12-16T10:00:00.000Z',
      opponent: 'Bob',
      result: 'win',
      format: 'gen9monotype',
      teamUsed: {
        id: 'team-2',
        name: 'Fire Crew',
        pokemon: [{ species: 'Cinderace', shiny: false }, ...DEFAULT_TEAM_POKEMON.slice(1)],
      },
    });
    const carol = makeEntry('battle-carol', {
      date: '2026-12-17T10:00:00.000Z',
      opponent: 'Carol',
      result: 'tie',
      format: 'gen9ou',
    });
    await mount(
      h(HistoryList, {
        entries: [alice, bob, carol],
        onOpen: vi.fn(),
        onDelete: vi.fn(),
        onClearAll: vi.fn(),
      }),
    );
    const search = container.querySelector(
      'input[aria-label="Search battle history"]',
    ) as HTMLInputElement;
    const resultSelect = container.querySelector(
      'select[aria-label="Filter by result"]',
    ) as HTMLSelectElement;
    const formatSelect = container.querySelector(
      'select[aria-label="Filter by format"]',
    ) as HTMLSelectElement;
    const visibleIds = () =>
      [...container.querySelectorAll('[data-entry-id]')].map((item) =>
        item.getAttribute('data-entry-id'),
      );

    expect(search).not.toBeNull();
    expect([...formatSelect.options].map((option) => option.textContent)).toEqual([
      'All formats',
      'Gen 9 Monotype',
      'OU',
    ]);
    expect(visibleIds()).toEqual([carol.id, bob.id, alice.id]);

    await act(async () => {
      search.value = 'cinderace';
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    expect(visibleIds()).toEqual([bob.id]);
    expect(container.textContent).toContain('Showing 1 of 3 saved battles');

    await act(async () => {
      search.value = '';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      resultSelect.value = 'loss';
      resultSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(visibleIds()).toEqual([alice.id]);

    await act(async () => {
      resultSelect.value = 'all';
      resultSelect.dispatchEvent(new Event('change', { bubbles: true }));
      formatSelect.value = 'gen9ou';
      formatSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(visibleIds()).toEqual([carol.id]);

    await act(async () => {
      search.value = 'nobody';
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    expect(visibleIds()).toEqual([]);
    expect(container.querySelector('.state-empty')?.textContent).toMatch(
      /no battles match these filters/i,
    );
    await click(buttonByText(/clear filters/i));
    expect(visibleIds()).toEqual([carol.id, bob.id, alice.id]);
  });

  it('colour-codes the format badge by format family in the list and viewer header', async () => {
    const entries = [
      makeEntry('battle-mono', { format: 'gen9monotype', date: '2026-12-17T12:00:00.000Z' }),
      makeEntry('battle-ou', { format: 'gen9ou', date: '2026-12-16T12:00:00.000Z' }),
      makeEntry('battle-doubles', {
        format: 'gen9doublesou',
        date: '2026-12-15T12:00:00.000Z',
      }),
      makeEntry('battle-random', {
        format: 'gen9randombattle',
        date: '2026-12-14T12:00:00.000Z',
      }),
    ];
    await mount(
      h(HistoryList, {
        entries,
        onOpen: vi.fn(),
        onDelete: vi.fn(),
        onClearAll: vi.fn(),
      }),
    );
    const badges = [...container.querySelectorAll('.history-format-badge')] as HTMLElement[];
    expect(badges).toHaveLength(4);
    expect(
      Object.fromEntries(
        badges.map((badge) => [
          badge.closest('[data-entry-id]')?.getAttribute('data-entry-id'),
          badge.getAttribute('data-format-category'),
        ]),
      ),
    ).toEqual({
      'battle-mono': 'monotype',
      'battle-ou': 'singles',
      'battle-doubles': 'doubles',
      'battle-random': 'random',
    });
    expect(badges.map((badge) => badge.textContent?.trim())).toEqual([
      formatLabel('gen9monotype'),
      formatLabel('gen9ou'),
      formatLabel('gen9doublesou'),
      formatLabel('gen9randombattle'),
    ]);

    const css = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    expect(css).toMatch(/\.history-format-badge\s*\{[^}]*--format-color:/s);
    expect(css).toMatch(
      /\.history-entry-meta-grid\s*\{[^}]*grid-template-columns:\s*minmax\(8rem, 1\.1fr\)/s,
    );
    expect(css).not.toMatch(/\.history-entry-meta-grid\s*\{[^}]*auto-fit/s);
    expect(css).toMatch(
      /\.history-meta-item dd\s*\{[^}]*display:\s*flex[^}]*align-items:\s*center[^}]*min-height:/s,
    );
    expect(css).toMatch(
      /\.history-format-badge\s*\{[^}]*white-space:\s*nowrap[^}]*vertical-align:\s*middle/s,
    );
    expect(css).toMatch(
      /\.history-format-badge\[data-format-category='monotype'\]\s*\{[^}]*--format-color:/s,
    );
    expect(css).toMatch(
      /\.history-format-badge\[data-format-category='random'\]\s*\{[^}]*--format-color:/s,
    );
    expect(css).toMatch(
      /\.history-format-badge\[data-format-category='doubles'\]\s*\{[^}]*--format-color:/s,
    );

    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry: entries[0], log: SAMPLE_LOG, settings }));
    const viewerBadge = container.querySelector(
      '.history-viewer-header .history-format-badge',
    ) as HTMLElement;
    expect(viewerBadge).not.toBeNull();
    expect(viewerBadge.getAttribute('data-format-category')).toBe('monotype');
    expect(viewerBadge.textContent?.trim()).toBe(formatLabel('gen9monotype'));
  });

  it('styles the delete popup and keeps all action buttons right-aligned and inline with the entry text', () => {
    const css = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    expect(css).toMatch(/\.history-modal-backdrop\s*\{[^}]*position:\s*fixed/s);
    expect(css).toMatch(/\.history-modal-backdrop\s*\{[^}]*place-items:\s*center/s);
    expect(css).toMatch(/\.history-entry-main\s*\{[^}]*display:\s*flex/s);
    expect(css).toMatch(/\.history-entry-main\s*\{[^}]*align-items:\s*center/s);
    expect(css).toMatch(
      /\.history-entry-actions\s*\{[^}]*flex-wrap:\s*nowrap[^}]*margin-left:\s*auto/s,
    );
    expect(css).not.toMatch(/\.history-result-emblem\s*\{/);
    expect(css).not.toMatch(/\.badge\.history-result-/);
    expect(css).toMatch(/\.history-summary-row\s*\{[^}]*align-items:\s*center/s);
    expect(css).not.toMatch(/\.history-confirm\s*\{/);
    expect(css).toMatch(/\.history-entry-title\s*\{[^}]*font-size:\s*1\.2rem/s);
    expect(css).toMatch(/\.history-meta-item dt\s*\{[^}]*font-size:\s*0\.72rem/s);
    expect(css).toMatch(/\.history-meta-item dd\s*\{[^}]*font-size:\s*0\.95rem/s);
    expect(css).toMatch(/\.history-team-sprite\s*\{[^}]*width:\s*2\.6rem[^}]*height:\s*2\.6rem/s);
  });

  it('is keyboard operable with focusable controls, visible focus CSS, and text/symbol meaning', async () => {
    const entry = makeEntry('battle-gen9monotype-8201', {
      opponent: 'Bob',
      result: 'loss',
    });
    await mount(
      h(HistoryList, {
        entries: [entry],
        onOpen: vi.fn(),
        onDelete: vi.fn(),
        onClearAll: vi.fn(),
      }),
    );

    const focusable = [
      ...container.querySelectorAll('button, a, input, select, textarea, [tabindex]'),
    ];
    expect(focusable.length).toBeGreaterThan(2);
    for (const control of focusable) {
      expect((control as HTMLElement).tabIndex).toBeGreaterThanOrEqual(0);
    }
    const open = buttonByLabel(/^open$/i);
    open.focus();
    expect(document.activeElement).toBe(open);

    const text = container.textContent ?? '';
    expect(text).toMatch(/✕\s*Loss/);
    expect(text).toContain('Format:');
    expect(text).toContain('Opponent:');
    expect(text).not.toContain('Team used:');
    expect(container.querySelectorAll('.history-team-sprite')).toHaveLength(6);
  });

  it('omits the team-used section when no team snapshot is known', async () => {
    const entry = makeEntry('battle-unknown-team', {
      teamUsed: { id: 'team-1', name: 'Water Squad', pokemon: [] },
    });
    await mount(
      h(HistoryList, {
        entries: [entry],
        onOpen: vi.fn(),
        onDelete: vi.fn(),
        onClearAll: vi.fn(),
      }),
    );
    expect(container.querySelector('.history-meta-item-team')).toBeNull();
    expect(container.textContent).not.toContain('Team used');
    expect(container.textContent).not.toContain('Unknown');

    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log: SAMPLE_LOG, settings }));
    expect(container.querySelector('.history-viewer-team-used')).toBeNull();
    expect(container.textContent).not.toContain('Team used');
    expect(container.textContent).not.toContain('Unknown');
  });

  it('opens the Import replay modal, reads a replay file, submits pasted text, and reports status/errors', async () => {
    const onImportReplay = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, duplicate: false })
      .mockResolvedValueOnce({
        ok: false,
        error: 'Replay log is incomplete: missing |win| or |tie| result.',
      })
      .mockResolvedValueOnce({ ok: true, duplicate: true });
    await mount(
      h(HistoryList, {
        entries: [],
        onOpen: vi.fn(),
        onDelete: vi.fn(),
        onImportReplay,
        onClearAll: vi.fn(),
      }),
    );

    await click(buttonByText(/import replay/i));
    let modal = container.querySelector('.history-import-modal') as HTMLElement;
    expect(modal).not.toBeNull();
    expect(modal.getAttribute('role')).toBe('dialog');
    expect(modal.getAttribute('aria-label')).toBe('Import replay');
    const textarea = modal.querySelector('#history-import-text') as HTMLTextAreaElement;
    const submit = [...modal.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Import replay',
    ) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    const replayLog = basicBattle('|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados\n|win|PlayerA');
    await act(async () => {
      textarea.value = replayLog;
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    expect(submit.disabled).toBe(false);
    await click(submit);
    expect(onImportReplay).toHaveBeenCalledWith(replayLog);
    expect(container.querySelector('.history-import-modal')).toBeNull();
    expect(container.querySelector('.history-import-notice')?.textContent).toBe(
      'Replay imported into history.',
    );

    // Errors keep the modal open with the server/parser message.
    await click(buttonByText(/import replay/i));
    modal = container.querySelector('.history-import-modal') as HTMLElement;
    const errorTextarea = modal.querySelector('#history-import-text') as HTMLTextAreaElement;
    const errorSubmit = [...modal.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Import replay',
    ) as HTMLButtonElement;
    await act(async () => {
      errorTextarea.value = 'not a replay';
      errorTextarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    await click(errorSubmit);
    expect(container.querySelector('.history-import-modal')).not.toBeNull();
    expect(container.querySelector('.history-import-modal [role="alert"]')?.textContent).toContain(
      'missing |win| or |tie| result',
    );

    // Choosing a file loads its text into the textarea and displays the file name.
    const file = new File([replayLog], 'my-replay.log', { type: 'text/plain' });
    Object.defineProperty(file, 'text', { value: async () => replayLog });
    const fileInput = container.querySelector('#history-import-file') as HTMLInputElement;
    Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(errorTextarea.value).toBe(replayLog);
    expect(container.querySelector('.history-import-file-name')?.textContent).toBe('my-replay.log');

    await click(errorSubmit);
    expect(onImportReplay).toHaveBeenLastCalledWith(replayLog);
    expect(container.querySelector('.history-import-notice')?.textContent).toBe(
      'This replay is already saved in history.',
    );
  });
});

describe('HistoryViewer screen (T075, T078, FR-040, FR-041, FR-045)', () => {
  it('renders loading, empty, error, and populated states', async () => {
    await mount(
      h(HistoryViewer, {
        entry: null,
        log: null,
        loading: true,
        onBack: vi.fn(),
      }),
    );
    expect(container.querySelector('[role="status"]')?.textContent).toMatch(
      /loading saved battle log/i,
    );

    await mount(
      h(HistoryViewer, {
        entry: null,
        log: null,
        onBack: vi.fn(),
      }),
    );
    expect(container.querySelector('.state-empty')?.textContent).toMatch(/no battle selected/i);

    const entry = makeEntry('battle-gen9monotype-9001', {
      opponent: 'Carol',
      result: 'win',
    });
    await mount(
      h(HistoryViewer, {
        entry,
        log: null,
        onBack: vi.fn(),
      }),
    );
    expect(container.querySelector('.state-empty')?.textContent).toMatch(/no battle log saved/i);

    const retry = vi.fn();
    await mount(
      h(HistoryViewer, {
        entry,
        log: null,
        error: 'Could not load saved battle log.',
        onBack: vi.fn(),
        onRetry: retry,
      }),
    );
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not load saved battle log.',
    );
    await click(buttonByText(/try again/i));
    expect(retry).toHaveBeenCalledTimes(1);

    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    const onBack = vi.fn();
    await mount(
      h(HistoryViewer, {
        entry,
        log: SAMPLE_LOG,
        onBack,
        settings,
      }),
    );
    const text = container.textContent ?? '';
    expect(text).toContain('Carol');
    expect(text).toContain(expectedDate(entry.date));
    expect(text).toContain(formatLabel(entry.format));
    expect(text).not.toContain(entry.format);
    expect(text).not.toContain('Water Squad');
    expect(text).toMatch(/✓\s*Win/);
    expect(
      [...container.querySelectorAll('.history-viewer-header .history-team-sprite')].map((sprite) =>
        sprite.getAttribute('data-species'),
      ),
    ).toEqual(DEFAULT_TEAM_POKEMON.map((member) => member.species));
    expect(container.querySelector('.history-raw-log')).toBeNull();
    expect(container.querySelector('.history-raw-details')).toBeNull();
    expect(container.querySelector('.coach-feed')).not.toBeNull();
    expect(container.querySelector('.battle-layout')).not.toBeNull();
    expect(container.querySelector('.battle-main-column .battle-actives')).not.toBeNull();
    expect(container.querySelector('.mon-panel-self')).not.toBeNull();
    expect(container.querySelector('.mon-panel-opponent')).not.toBeNull();
    expect(container.querySelector('.battle-team-strip-self')).not.toBeNull();
    expect(container.querySelector('.battle-team-strip-opponent')).not.toBeNull();
    expect(container.querySelectorAll('.battle-team-strip-self .battle-team-slot')).toHaveLength(6);
    const ownBenchLabels = [
      ...container.querySelectorAll('.battle-team-strip-self .battle-team-icon'),
    ].map((icon) => icon.getAttribute('aria-label') ?? '');
    for (const member of DEFAULT_TEAM_POKEMON) {
      expect(ownBenchLabels.some((label) => label.includes(member.species))).toBe(true);
    }
    expect(container.querySelector('.battle-side-column .field-bar')).not.toBeNull();
    expect(container.querySelector('.battle-side-column .coach-feed')).not.toBeNull();
    expect(container.querySelector('.battle-controls')).toBeNull();
    expect(container.querySelector('.battle-chat')).toBeNull();
    expect(container.querySelector('.history-viewer-header .history-result-emblem')).toBeNull();
    const header = container.querySelector('.history-viewer-header') as HTMLElement;
    const backButton = buttonByLabel(/^back to history$/i);
    expect(header.contains(backButton)).toBe(true);
    expect(
      backButton.parentElement?.contains(container.querySelector('#history-viewer-heading')),
    ).toBe(true);
    expect(container.querySelector('.history-turn-controls')).not.toBeNull();
    await click(backButton);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('offline replay shows the same coach cards grouped by turn as explainBattle in the battle layout without moves, chat, or raw-log UI', async () => {
    const entry = makeEntry('battle-gen9monotype-9101', {
      opponent: 'Bob',
      format: 'gen9monotype',
    });
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    const expected = explainBattle({ log: SAMPLE_LOG, format: 'gen9monotype' });

    await mount(
      h(HistoryViewer, {
        entry,
        log: SAMPLE_LOG,
        settings,
      }),
    );

    const visibleExpectedCards = expected.cards.filter(
      (card) => !(card.category === 'turn' && /^Turn \d+$/.test(card.title)),
    );
    // Battle Log defaults to turn pages in the history viewer and follows the current turn.
    expect(container.querySelector('.coach-feed-paged')).not.toBeNull();
    expect(container.querySelector('.coach-feed-scroll')?.getAttribute('data-paged')).toBe('true');
    expect(container.querySelector('.coach-feed-page-status')?.textContent).toContain(
      `Start of battle - Page 1 of ${expected.turns.length}`,
    );
    expect(container.querySelector('.coach-turn-heading')?.textContent).toBe('Start of battle');
    expect(container.querySelectorAll('[data-card-id]').length).toBeLessThan(
      visibleExpectedCards.length,
    );

    // Switching to the scrollable view still shows every turn and card.
    const viewToggle = container.querySelector('.coach-feed-view-toggle') as HTMLButtonElement;
    expect(viewToggle.getAttribute('aria-label')).toBe('Scrollable view');
    await click(viewToggle);
    await flush();
    const renderedCards = [...container.querySelectorAll('[data-card-id]')];
    expect(renderedCards.map((card) => card.getAttribute('data-card-id'))).toEqual(
      visibleExpectedCards.map((card) => card.id),
    );
    expect(renderedCards).toHaveLength(visibleExpectedCards.length);
    expect(container.textContent).not.toContain('A new turn begins.');
    const headings = [...container.querySelectorAll('.coach-turn-heading')].map(
      (heading) => heading.textContent,
    );
    expect(headings).toEqual(
      expected.turns.map((group) => (group.turn === 0 ? 'Start of battle' : `Turn ${group.turn}`)),
    );
    for (const card of visibleExpectedCards) {
      const el = container.querySelector(`[data-card-id="${card.id}"]`)!;
      expect(el.querySelector('.coach-card-summary')?.textContent).toBe(card.summary);
      expect(el.querySelector('.coach-card-title')?.textContent).toBe(card.title);
    }

    // The saved battle board renders both active Pokémon and the field beside Battle Log.
    expect(container.querySelector('.mon-panel-self .mon-name')?.textContent).toBe('Pikachu');
    expect(container.querySelector('.mon-panel-opponent .mon-name')?.textContent).toBe('Gyarados');
    expect(container.querySelector('.field-bar')?.textContent).toContain('Weather');
    expect(container.querySelector('.battle-controls')).toBeNull();
    expect(container.querySelector('.battle-chat')).toBeNull();
    expect(container.querySelector('.history-raw-log')).toBeNull();
    expect(container.querySelector('button[aria-label="Export log"]')).toBeNull();
  });

  it('shows saved-battle own moves on hover and opens own details from the right-click menu', async () => {
    const entry = makeEntry('battle-gen9randombattle-9600', {
      opponent: 'Bob',
      format: 'gen9randombattle',
    });
    const log = basicBattle(
      [
        '|request|{"rqid":1,"side":{"id":"p1","name":"Alice","pokemon":[{"ident":"p1: Pikachu","details":"Pikachu, L80, M","condition":"135/160","stats":{"atk":103,"def":116,"spa":199,"spd":137,"spe":306},"moves":["thunderbolt","surf","quickattack","protect"],"ability":"static","baseAbility":"static","item":"lightball","teraType":"Electric","terastallized":"","active":true}]},"active":[{"moves":[{"move":"Thunderbolt","id":"thunderbolt","pp":15,"maxpp":15}]}]}',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|50/100',
      ].join('\n'),
      { p1: 'Alice', p2: 'Bob' },
    );
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    const next = buttonByText(/next turn/i);
    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 1\b/.test(container.textContent ?? '')) break;
      await click(next);
    }
    expect(container.textContent).toMatch(/Viewing turn 1\b/);
    const selfPanel = () => container.querySelector('.mon-panel-self') as HTMLElement;
    const trigger = selfPanel().querySelector('.mon-stats-trigger') as HTMLButtonElement;
    expect(trigger).not.toBeNull();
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

    await act(async () => {
      selfPanel().dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, clientX: 40, clientY: 50 }),
      );
    });
    await flush();
    const menu = container.querySelector('.battle-context-menu') as HTMLElement;
    expect(menu).not.toBeNull();
    await act(async () => {
      (menu.querySelector('[role="menuitem"]') as HTMLButtonElement).click();
    });
    await flush();
    const dialog = container.querySelector('.own-pokemon-dialog') as HTMLElement;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain('Pikachu');
    expect(dialog.textContent).toContain('Thunderbolt');
    expect(dialog.textContent).toContain('Surf');
    expect(dialog.textContent).toContain('Quick Attack');
    expect(dialog.textContent).toContain('Protect');
    expect(dialog.textContent).toContain('306');
  });

  it('renders and steps through both active slots in saved doubles battles', async () => {
    const entry = makeEntry('battle-gen9randomdoublesbattle-9601', {
      opponent: 'Bob',
      format: 'gen9randomdoublesbattle',
    });
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log: DOUBLES_HISTORY_LOG, settings }));
    const selfNames = () =>
      [...container.querySelectorAll('.mon-panel-self .mon-name')].map((node) => node.textContent);
    const opponentNames = () =>
      [...container.querySelectorAll('.mon-panel-opponent .mon-name')].map(
        (node) => node.textContent,
      );
    const hpFor = (side: 'self' | 'opponent', slotIndex: number) => {
      const panels = container.querySelectorAll(
        side === 'self' ? '.mon-panel-self' : '.mon-panel-opponent',
      );
      return panels[slotIndex]?.querySelector('.hp-text')?.textContent;
    };
    expect(container.querySelectorAll('.battle-active-panels.is-doubles')).toHaveLength(2);
    expect(selfNames()).toEqual(['Pikachu', 'Charizard']);
    expect(opponentNames()).toEqual(['Gyarados', 'Vaporeon']);
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect(container.querySelector('.battle-fx-switch-overlay')).toBeNull();
    expect(container.querySelectorAll('.mon-panel.fx-switch-in')).toHaveLength(0);

    const next = buttonByText(/next turn/i);
    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 1\b/.test(container.textContent ?? '')) break;
      await click(next);
    }
    expect(container.textContent).toMatch(/Viewing turn 1\b/);
    expect(hpFor('self', 0)).toBe('HP 100%');
    expect(hpFor('self', 1)).toBe('HP 100%');
    expect(hpFor('opponent', 0)).toBe('HP 100%');
    expect(hpFor('opponent', 1)).toBe('HP 100%');
    const advanceFx = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };

    // Thunderbolt targets Vaporeon's right slot, not the middle of the arena.
    expect(container.querySelector('.battle-fx-layer')?.className).toContain('is-doubles');
    expect(container.querySelector('.battle-fx-projectile')?.className).toContain(
      'is-target-slot-1',
    );
    expect(container.querySelector('.battle-fx-impact')?.className).toContain('is-target-slot-1');
    await advanceFx();
    expect(hpFor('opponent', 1)).toBe('HP 40%');
    expect(hpFor('self', 0)).toBe('HP 100%');
    await advanceFx();
    expect(hpFor('self', 0)).toBe('HP 50%');
    // Heat Wave cleaves both opposing slots.
    expect(container.querySelector('.battle-fx-projectile')?.className).toContain('is-cleave');
    expect(container.querySelectorAll('.battle-fx-impact')).toHaveLength(2);
    await advanceFx();
    expect(hpFor('opponent', 0)).toBe('HP 55%');
    expect(hpFor('opponent', 1)).toBe('HP 40%');
    await advanceFx();
    expect(hpFor('opponent', 1)).toBe('HP 25%');
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();

    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 2\b/.test(container.textContent ?? '')) break;
      await click(next);
    }
    expect(container.textContent).toMatch(/Viewing turn 2\b/);
    expect(hpFor('self', 0)).toBe('HP 50%');
    expect(hpFor('self', 1)).toBe('HP 100%');
    expect(hpFor('opponent', 0)).toBe('HP 55%');
    expect(hpFor('opponent', 1)).toBe('HP 25%');
    await advanceFx();
    expect(hpFor('self', 1)).toBe('HP 35%');
    expect(hpFor('self', 0)).toBe('HP 50%');
    expect(hpFor('opponent', 0)).toBe('HP 55%');
    await advanceFx();
    expect(hpFor('self', 0)).toBe('HP 20%');
    expect(hpFor('opponent', 0)).toBe('HP 15%');
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
  });

  it('stages post-upkeep doubles replacements in their own active slot', async () => {
    const entry = makeEntry('battle-gen9randomdoublesbattle-9602', {
      opponent: 'Bob',
      format: 'gen9randomdoublesbattle',
    });
    const log = [
      '|gametype|doubles',
      '|player|p1|Alice|1|',
      '|player|p2|Bob|2|',
      '|gen|9',
      '|tier|[Gen 9] Random Doubles Battle',
      '|rated|',
      '|clearpoke',
      '|poke|p1|Pikachu, L80, M|',
      '|poke|p1|Charizard, L80, M|',
      '|poke|p2|Gyarados, L80, M|',
      '|poke|p2|Vaporeon, L80, M|',
      '|poke|p2|Toxapex, L80, M|',
      '|teampreview',
      '|start',
      '|switch|p1a: Pikachu|Pikachu, L80, M|100/100',
      '|switch|p1b: Charizard|Charizard, L80, M|100/100',
      '|switch|p2a: Gyarados|Gyarados, L80, M|100/100',
      '|switch|p2b: Vaporeon|Vaporeon, L80, M|100/100',
      '|turn|1',
      '|move|p1a: Pikachu|Thunderbolt|p2b: Vaporeon',
      '|-damage|p2b: Vaporeon|0 fnt',
      '|faint|p2b: Vaporeon',
      '|upkeep',
      '|switch|p2b: Toxapex|Toxapex, L80, M|100/100',
      '|turn|2',
      '|move|p1a: Pikachu|Thunderbolt|p2b: Toxapex',
      '|-damage|p2b: Toxapex|60/100',
    ].join('\n');
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    const opponentNames = () =>
      [...container.querySelectorAll('.mon-panel-opponent .mon-name')].map(
        (node) => node.textContent,
      );
    const opponentHp = (slotIndex: number) => {
      const panels = container.querySelectorAll('.mon-panel-opponent');
      return panels[slotIndex]?.querySelector('.hp-text')?.textContent;
    };
    const next = buttonByText(/next turn/i);
    const advanceFx = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };
    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 1\b/.test(container.textContent ?? '')) break;
      await click(next);
    }
    expect(opponentNames()).toEqual(['Gyarados', 'Vaporeon']);
    expect(opponentHp(1)).toBe('HP 100%');
    await advanceFx();
    expect(opponentNames()).toEqual(['Gyarados', 'Vaporeon']);
    expect(opponentHp(1)).toBe('HP 0%');
    await advanceFx();
    expect(opponentNames()).toEqual(['Gyarados', 'Toxapex']);
    expect(container.querySelectorAll('.mon-panel-opponent')[1]?.className).toMatch(/fx-switch-in/);
    expect(opponentHp(1)).toBe('HP 100%');
    await advanceFx();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
  });

  it('starts a doubles turn with its original actives and switches each slot from its own occupant', async () => {
    const entry = makeEntry('battle-gen9randomdoublesbattle-9603', {
      opponent: 'Bob',
      format: 'gen9randomdoublesbattle',
    });
    const log = [
      '|gametype|doubles',
      '|player|p1|Alice|1|',
      '|player|p2|Bob|2|',
      '|gen|9',
      '|tier|[Gen 9] Random Doubles Battle',
      '|rated|',
      '|clearpoke',
      '|poke|p1|Deoxys, L79|',
      '|poke|p1|Azelf, L83|',
      '|poke|p1|Kingambit, L77, M|',
      '|poke|p1|Ariados, M|',
      '|poke|p2|Hypno, L95, M|',
      '|poke|p2|Galvantula, L85, F|',
      '|teampreview',
      '|start',
      '|switch|p1a: Deoxys|Deoxys, L79|100/100',
      '|switch|p1b: Azelf|Azelf, L83|100/100',
      '|switch|p2a: Hypno|Hypno, L95, M|100/100',
      '|switch|p2b: Galvantula|Galvantula, L85, F|100/100',
      '|turn|1',
      '|switch|p1a: Kingambit|Kingambit, L77, M|100/100',
      '|move|p1b: Azelf|U-turn|p2a: Hypno',
      '|-supereffective|p2a: Hypno',
      '|-damage|p2a: Hypno|193/315',
      '|switch|p1b: Ariados|Ariados, M|100/100|[from] U-turn',
      '|move|p2b: Galvantula|Bug Buzz|p1a: Kingambit',
      '|-damage|p1a: Kingambit|61/100',
      '|upkeep',
      '|turn|2',
      '|move|p1a: Kingambit|Sucker Punch|p2a: Hypno',
      '|-damage|p2a: Hypno|63/315',
    ].join('\n');
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    const selfNames = () =>
      [...container.querySelectorAll('.mon-panel-self .mon-name')].map((node) => node.textContent);
    const switchLabels = () =>
      [...container.querySelectorAll('.mon-panel-self .battle-fx-switch-chip')].map(
        (node) => node.textContent,
      );
    const next = buttonByText(/next turn/i);
    const advanceFx = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };
    expect(selfNames()).toEqual(['Deoxys', 'Azelf']);
    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 1\b/.test(container.textContent ?? '')) break;
      await click(next);
    }
    expect(container.textContent).toMatch(/Viewing turn 1\b/);

    // Slot a switches from Deoxys into Kingambit while slot b stays Azelf.
    expect(selfNames()).toEqual(['Kingambit', 'Azelf']);
    expect(switchLabels()).toEqual(['Deoxys switched out', 'Kingambit switched in']);
    await advanceFx();
    expect(selfNames()).toEqual(['Kingambit', 'Azelf']);

    // U-turn then switches slot b from Azelf into Ariados, without using Kingambit as outgoing.
    await advanceFx();
    expect(selfNames()).toEqual(['Kingambit', 'Ariados']);
    expect(switchLabels()).toEqual(['Azelf switched out', 'Ariados switched in']);
  });

  it('shows an opponent ability revealed by an immunity effect in the selected turn', async () => {
    const entry = makeEntry('battle-gen9monotype-9102', {
      opponent: 'Bob',
      format: 'gen9monotype',
    });
    const log = basicBattle(
      [
        '|move|p2a: Gyarados|Toxic|p1a: Pikachu',
        '|-immune|p1a: Pikachu|[from] ability: Immunity',
      ].join('\n'),
      { p1: 'Bob', p2: 'Alice' },
    );
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    const opponentAbility = () =>
      container.querySelector('.mon-panel-opponent [data-field="ability"]') as HTMLElement;
    expect(opponentAbility().textContent).toBe('Not revealed');

    await click(buttonByText(/next turn/i));
    expect(opponentAbility().textContent).toBe('Immunity');
  });

  it('plays a post-upkeep replacement switch at the end of its own turn', async () => {
    const entry = makeEntry('battle-gen9monotype-9403', {
      opponent: 'Bob',
      format: 'gen9monotype',
    });
    const log = basicBattle(
      [
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|0 fnt',
        '|faint|p2a: Gyarados',
        '|upkeep',
        '|switch|p2a: Vaporeon|Vaporeon, M|100/100',
        '|turn|2',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Vaporeon',
        '|-damage|p2a: Vaporeon|60/100',
      ].join('\n'),
      { p2Team: ['Gyarados, M', 'Vaporeon, M'] },
    );
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    const next = buttonByText(/next turn/i);
    const advance = async () => {
      await click(next);
    };
    const advanceFx = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };

    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 1\b/.test(container.textContent ?? '')) break;
      await advance();
    }
    expect(container.textContent).toMatch(/Viewing turn 1\b/);
    expect(container.querySelector('.mon-panel-opponent .mon-name')?.textContent).toBe('Gyarados');
    expect(container.querySelector('.battle-fx-switch-overlay')).toBeNull();

    // The damaging hit finishes, then the faint plays on Gyarados before the replacement switch.
    await advanceFx();
    const opponentPanel = () => container.querySelector('.mon-panel-opponent') as HTMLElement;
    expect(opponentPanel().querySelector('.mon-name')?.textContent).toBe('Gyarados');
    expect(opponentPanel().className).toMatch(/fx-faint/);
    expect(opponentPanel().querySelector('.hp-text')?.textContent).toBe('HP 0%');
    await advanceFx();
    expect(opponentPanel().querySelector('.mon-name')?.textContent).toBe('Vaporeon');
    expect(opponentPanel().className).toMatch(/fx-switch-in/);
    expect(opponentPanel().querySelector('.battle-fx-switch-chip.is-out')?.textContent).toBe(
      'Gyarados switched out',
    );
    expect(opponentPanel().querySelector('.battle-fx-switch-chip.is-in')?.textContent).toBe(
      'Vaporeon switched in',
    );
    expect(opponentPanel().querySelector('.battle-fx-switch-out img.mon-sprite')).not.toBeNull();
    await advanceFx();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
    expect(opponentPanel().querySelector('.mon-name')?.textContent).toBe('Vaporeon');

    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 2\b/.test(container.textContent ?? '')) break;
      await advance();
    }
    expect(container.textContent).toMatch(/Viewing turn 2\b/);
    expect(container.querySelector('.battle-fx-switch-overlay')).toBeNull();
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-type')).toBe(
      'Electric',
    );
  });

  it('keeps the selected turn on its own active Pokemon until post-upkeep switches', async () => {
    const entry = makeEntry('battle-gen9monotype-9400', {
      opponent: 'Bob',
      format: 'gen9monotype',
    });
    const log = basicBattle(
      [
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|0 fnt',
        '|faint|p2a: Gyarados',
        '|upkeep',
        '|switch|p2a: Vaporeon|Vaporeon, M|100/100',
        '|turn|2',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Vaporeon',
        '|-damage|p2a: Vaporeon|50/100',
      ].join('\n'),
      { p2Team: ['Gyarados, M', 'Vaporeon, M'] },
    );
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    const opponentName = () =>
      container.querySelector('.mon-panel-opponent .mon-name')?.textContent;
    const next = buttonByText(/next turn/i);
    expect(opponentName()).toBe('Gyarados');

    await click(next);
    expect(container.textContent).toMatch(/Viewing turn 1/);
    expect(opponentName()).toBe('Gyarados');

    await click(next);
    expect(container.textContent).toMatch(/Viewing turn 2/);
    expect(opponentName()).toBe('Vaporeon');
  });

  it('shows the board state for the selected turn instead of the final fainted state', async () => {
    const entry = makeEntry('battle-gen9monotype-9401', {
      opponent: 'Bob',
      format: 'gen9monotype',
    });
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(
      h(HistoryViewer, {
        entry,
        log: SAMPLE_LOG,
        settings,
      }),
    );
    const selfPanel = () => container.querySelector('.mon-panel-self') as HTMLElement;
    const next = buttonByText(/next turn/i);
    expect(selfPanel().querySelector('.mon-name')?.textContent).toBe('Pikachu');
    expect(selfPanel().querySelector('.hp-text')?.textContent).toBe('HP 100%');
    expect(container.textContent).toMatch(/Viewing turn 0/);

    await click(next);
    expect(container.textContent).toMatch(/Viewing turn 1/);
    // HP waits for the hit animation to finish before dropping.
    expect(selfPanel().querySelector('.hp-text')?.textContent).toBe('HP 100%');
    expect(selfPanel().querySelector('[data-field="boosts"]')?.textContent).toMatch(/Atk\s*-1/);
    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    expect(selfPanel().querySelector('.hp-text')?.textContent).toBe('HP 50%');

    await click(next);
    expect(container.textContent).toMatch(/Viewing turn 2/);
    expect(selfPanel().querySelector('.hp-text')?.textContent).toBe('HP 50%');
    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    // Dual Wingbeat plays once per hit, dropping HP after each hit.
    expect(selfPanel().querySelector('.hp-text')?.textContent).toBe('HP 35%');
    expect(container.querySelector('.battle-fx-lifecycle')).not.toBeNull();
    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    expect(selfPanel().querySelector('.hp-text')?.textContent).toBe('HP 20%');
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();

    // Opponent names identify the player's side even when the saved player was p2.
    const p2Entry = makeEntry('battle-gen9monotype-9402', {
      opponent: 'Bob',
      format: 'gen9monotype',
    });
    const p2Log = basicBattle(
      ['|move|p2a: Gyarados|Waterfall|p1a: Pikachu', '|-damage|p1a: Pikachu|50/100'].join('\n'),
      { p1: 'Bob', p2: 'Alice' },
    );
    await mount(
      h(HistoryViewer, {
        entry: p2Entry,
        log: p2Log,
        settings,
      }),
    );
    expect(container.querySelector('.mon-panel-self .mon-name')?.textContent).toBe('Gyarados');
    expect(container.querySelector('.mon-panel-opponent .mon-name')?.textContent).toBe('Pikachu');
  });

  it('resets displayed HP and status to the start of the turn when stepping backward', async () => {
    const entry = makeEntry('battle-gen9monotype-9404', {
      opponent: 'Bob',
      format: 'gen9monotype',
    });
    const log = basicBattle(
      [
        '|move|p2a: Gyarados|Thunder Wave|p1a: Pikachu',
        '|-status|p1a: Pikachu|par',
        '|upkeep',
        '|turn|2',
        '|move|p1a: Pikachu|Refresh|p1a: Pikachu',
        '|-curestatus|p1a: Pikachu|par|[msg]',
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
        '|-damage|p1a: Pikachu|50/100',
        '|upkeep',
      ].join('\n'),
    );
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    const next = buttonByText(/next turn/i);
    const previous = buttonByText(/previous turn/i);
    const panel = () => container.querySelector('.mon-panel-self') as HTMLElement;
    const hp = () => panel().querySelector('.hp-text')?.textContent;
    const status = () => panel().querySelector('.mon-status-icon')?.textContent ?? null;
    const advanceFx = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };

    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 1\b/.test(container.textContent ?? '')) break;
      await click(next);
    }
    expect(container.textContent).toMatch(/Viewing turn 1\b/);
    expect(hp()).toBe('HP 100%');
    expect(status()).toBeNull();
    while (container.querySelector('.battle-fx-lifecycle')) await advanceFx();
    expect(status()).toBe('PAR');

    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 2\b/.test(container.textContent ?? '')) break;
      await click(next);
    }
    expect(container.textContent).toMatch(/Viewing turn 2\b/);
    expect(hp()).toBe('HP 100%');
    expect(status()).toBe('PAR');
    await advanceFx();
    expect(status()).toBeNull();
    await advanceFx();
    expect(hp()).toBe('HP 50%');

    await click(previous);
    expect(container.textContent).toMatch(/Viewing turn 1\b/);
    // Back on turn 1, the stage is reset to before its animations: no paralysis yet,
    // full HP, and the paralysis cue starts fresh.
    expect(hp()).toBe('HP 100%');
    expect(status()).toBeNull();
    expect(container.querySelector('.battle-fx-status-overlay')?.getAttribute('data-status')).toBe(
      'par',
    );
    await advanceFx();
    expect(status()).toBe('PAR');
  });

  it('shows a switch-in Pokemon at its switch-in HP before its turn animations apply damage', async () => {
    const entry = makeEntry('battle-gen9monotype-9405', {
      opponent: 'Bob',
      format: 'gen9monotype',
    });
    const log = basicBattle(
      [
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|0 fnt',
        '|faint|p2a: Gyarados',
        '|upkeep',
        '|switch|p2a: Vaporeon|Vaporeon, M|100/100',
        '|turn|2',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Vaporeon',
        '|-damage|p2a: Vaporeon|50/100',
      ].join('\n'),
      { p2Team: ['Gyarados, M', 'Vaporeon, M'] },
    );
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    const next = buttonByText(/next turn/i);
    const opponentHp = () => container.querySelector('.mon-panel-opponent .hp-text')?.textContent;
    const advanceFx = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };
    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 1\b/.test(container.textContent ?? '')) break;
      await click(next);
    }
    expect(container.textContent).toMatch(/Viewing turn 1\b/);
    await advanceFx();
    expect(container.querySelector('.mon-panel-opponent .mon-name')?.textContent).toBe('Gyarados');
    expect(container.querySelector('.mon-panel-opponent .hp-text')?.textContent).toBe('HP 0%');
    await advanceFx();
    expect(container.querySelector('.mon-panel-opponent .mon-name')?.textContent).toBe('Vaporeon');
    expect(container.querySelector('.battle-fx-switch-overlay')).not.toBeNull();
    expect(opponentHp()).toBe('HP 100%');
    await advanceFx();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();

    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 2\b/.test(container.textContent ?? '')) break;
      await click(next);
    }
    expect(container.textContent).toMatch(/Viewing turn 2\b/);
    expect(opponentHp()).toBe('HP 100%');
    expect(container.querySelector('.battle-fx-projectile')?.getAttribute('data-type')).toBe(
      'Electric',
    );
    await advanceFx();
    expect(opponentHp()).toBe('HP 50%');
  });

  it('ends a turn with its post-upkeep switch for the logged faint without reviving the fainted Pokemon', async () => {
    const entry = makeEntry('battle-gen9monotype-9406', {
      opponent: 'junegob',
      format: 'gen9monotype',
    });
    const log = withLeads(
      ['|switch|p1a: Gligar|Gligar, M|100/100', '|switch|p2a: Amoonguss|Amoonguss, F|100/100'],
      [
        '|move|p2a: Amoonguss|Energy Ball|p1a: Gligar',
        '|-damage|p1a: Gligar|5/100',
        '|upkeep',
        '|turn|2',
        '|move|p1a: Gligar|Dual Wingbeat|p2a: Amoonguss',
        '|-supereffective|p2a: Amoonguss',
        '|-damage|p2a: Amoonguss|263/432',
        '|-supereffective|p2a: Amoonguss',
        '|-damage|p2a: Amoonguss|173/432',
        '|-hitcount|p2a: Amoonguss|2',
        '|move|p2a: Amoonguss|Energy Ball|p1a: Gligar',
        '|-damage|p1a: Gligar|0 fnt',
        '|faint|p1a: Gligar',
        '|',
        '|-heal|p2a: Amoonguss|200/432|[from] item: Leftovers',
        '|upkeep',
        '|',
        '|switch|p1a: Landorus|Landorus-Therian, M|100/100',
        '|-damage|p1a: Landorus|88/100|[from] Stealth Rock',
        '|-ability|p1a: Landorus|Intimidate|boost',
        '|-unboost|p2a: Amoonguss|atk|1',
      ].join('\n'),
      {
        p1Team: ['Gligar, M', 'Landorus-Therian, M'],
        p2Team: ['Amoonguss, F'],
      },
    );
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    const next = buttonByText(/next turn/i);
    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 2\b/.test(container.textContent ?? '')) break;
      await click(next);
    }
    expect(container.textContent).toMatch(/Viewing turn 2\b/);
    const panel = () => container.querySelector('.mon-panel-self') as HTMLElement;
    const board = () => ({
      name: panel().querySelector('.mon-name')?.textContent,
      hp: panel().querySelector('.hp-text')?.textContent,
      className: panel().className,
      lifecycle: container.querySelector('.battle-fx-lifecycle') !== null,
    });
    const seen: Array<{ name?: string; hp?: string; className: string; lifecycle: boolean }> = [];
    for (let step = 0; step < 12; step += 1) {
      const current = board();
      seen.push(current);
      if (!current.lifecycle) break;
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    }
    // While the turn plays out, Gligar never regains HP after fainting.
    let sawFaintedGligar = false;
    for (const step of seen) {
      if (step.name === 'Gligar' && step.hp === 'HP 0%') sawFaintedGligar = true;
      if (sawFaintedGligar && step.name === 'Gligar') {
        expect(step.hp).toBe('HP 0%');
      }
    }
    expect(sawFaintedGligar).toBe(true);
    expect(seen.some((step) => step.name === 'Landorus')).toBe(true);
    expect(
      seen.some((step) => step.name === 'Landorus' && step.className.includes('fx-switch-in')),
    ).toBe(true);
    const final = board();
    expect(final.name).toBe('Landorus');
    expect(final.hp).toBe('HP 88%');
    expect(container.querySelector('.mon-panel-opponent .hp-text')?.textContent).toBe(
      'HP 46% (200/432)',
    );
  });

  it('keeps a Terastallized own Pokemon alive when the opponent faints and a wait request arrives', async () => {
    const entry = makeEntry('battle-gen9randombattle-9410', {
      opponent: 'Arichiw',
      format: 'gen9randombattle',
    });
    const log = withLeads(
      [
        '|switch|p1a: Eiscue|Eiscue, L90, M|100/100',
        '|switch|p2a: Flapple|Flapple, L88, F|266/266',
      ],
      [
        '|request|{"side":{"id":"p2","name":"junegob","pokemon":[{"ident":"p2: Flapple","details":"Flapple, L88, F","condition":"266/266","moves":["terablast"],"active":true,"teraType":"Fire","terastallized":""}],"active":[{"moves":[{"move":"Tera Blast","id":"terablast","pp":16,"maxpp":16}]}]}}',
        '|-terastallize|p2a: Flapple|Fire',
        '|move|p1a: Eiscue|Ice Spinner|p2a: Flapple',
        '|-resisted|p2a: Flapple',
        '|-damage|p2a: Flapple|228/266',
        '|move|p2a: Flapple|Tera Blast|p1a: Eiscue|[anim] Tera Blast Fire',
        '|-supereffective|p1a: Eiscue',
        '|-damage|p1a: Eiscue|0 fnt',
        '|faint|p1a: Eiscue',
        '|upkeep',
        '|request|{"wait":true,"side":{"name":"junegob","id":"p2","pokemon":[{"ident":"p2: Flapple","details":"Flapple, L88, F","condition":"228/266","moves":["terablast"],"active":true,"teraType":"Fire","terastallized":"Fire"}]}}',
        '|switch|p1a: Vespiquen|Vespiquen, L99, F|100/100',
      ].join('\n'),
      {
        p1: 'Arichiw',
        p2: 'junegob',
        p1Team: ['Eiscue, M', 'Vespiquen, F'],
        p2Team: ['Flapple, F'],
      },
    );
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    const next = buttonByText(/next turn/i);
    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 1\b/.test(container.textContent ?? '')) break;
      await click(next);
    }
    expect(container.textContent).toMatch(/Viewing turn 1\b/);
    const selfPanel = () => container.querySelector('.mon-panel-self') as HTMLElement;
    const opponentPanel = () => container.querySelector('.mon-panel-opponent') as HTMLElement;
    let sawOpponentFaint = false;
    for (let step = 0; step < 12; step += 1) {
      if (opponentPanel().className.includes('fx-faint')) {
        sawOpponentFaint = true;
        expect(opponentPanel().querySelector('.mon-name')?.textContent).toBe('Eiscue');
        expect(selfPanel().querySelector('.mon-name')?.textContent).toBe('Flapple');
        expect(selfPanel().className).not.toMatch(/fx-faint/);
        expect(selfPanel().className).not.toContain('is-fainted');
      }
      const lifecycle = container.querySelector('.battle-fx-lifecycle');
      if (!lifecycle) break;
      await act(async () => {
        lifecycle.dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    }
    expect(sawOpponentFaint).toBe(true);
    expect(selfPanel().querySelector('.mon-name')?.textContent).toBe('Flapple');
    expect(selfPanel().querySelector('.hp-text')?.textContent).toBe('HP 86% (228/266)');
    expect(selfPanel().className).toContain('is-terastallized');
    expect(selfPanel().className).not.toContain('is-fainted');
    expect(selfPanel().className).not.toMatch(/fx-faint/);
    expect(opponentPanel().querySelector('.mon-name')?.textContent).toBe('Vespiquen');
  });

  it('applies status icons only when the turn animation step that changed them finishes', async () => {
    const entry = makeEntry('battle-gen9monotype-9461', {
      opponent: 'Bob',
      format: 'gen9monotype',
    });
    const log = basicBattle(
      ['|move|p2a: Gyarados|Thunder Wave|p1a: Pikachu', '|-status|p1a: Pikachu|par'].join('\n'),
    );
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    const selfPanel = () => container.querySelector('.mon-panel-self') as HTMLElement;
    expect(selfPanel().querySelector('.mon-status-icon')).toBeNull();

    await click(buttonByText(/next turn/i));
    expect(container.querySelector('.battle-fx-status-overlay')?.getAttribute('data-status')).toBe(
      'par',
    );
    expect(selfPanel().querySelector('.mon-status-icon')).toBeNull();

    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    expect(selfPanel().querySelector('.mon-status-icon')?.textContent).toBe('PAR');
  });

  it('shows next tick damage for the selected turn status in history', async () => {
    const entry = makeEntry('battle-gen9monotype-9461', {
      opponent: 'Bob',
      format: 'gen9monotype',
    });
    const log = basicBattle(
      [
        '|move|p2a: Gyarados|Toxic|p1a: Pikachu',
        '|-status|p1a: Pikachu|tox',
        '|-damage|p1a: Pikachu|94/100 tox|[from] psn',
        '|upkeep',
        '|turn|2',
        '|-damage|p1a: Pikachu|82/100 tox|[from] psn',
        '|upkeep',
      ].join('\n'),
    );
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    const next = buttonByText(/next turn/i);
    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 2\b/.test(container.textContent ?? '')) break;
      await click(next);
    }
    expect(container.textContent).toMatch(/Viewing turn 2\b/);
    // Finish any queued turn animations so the status icon is staged and interactive.
    for (let step = 0; step < 5 && container.querySelector('.battle-fx-lifecycle'); step += 1) {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    }
    const statusIcon = container.querySelector(
      '.mon-panel-self .mon-status-icon[data-status="tox"]',
    ) as HTMLButtonElement;
    expect(statusIcon).not.toBeNull();
    await act(async () => {
      statusIcon.focus();
    });
    await flush();
    expect(
      document.querySelector('#battle-status-tip-self-tox .mon-status-tick')?.textContent,
    ).toBe('Next tick: 18 HP (3/16 max HP, toxic stage 3)');
  });

  it('replays missed-turn sleep and confusion animations in history turns', async () => {
    const entry = makeEntry('battle-gen9monotype-9460', {
      opponent: 'Bob',
      format: 'gen9monotype',
    });
    const log = basicBattle(
      [
        '|cant|p2a: Gyarados|slp',
        '|upkeep',
        '|turn|2',
        '|-activate|p1a: Pikachu|confusion',
        '|-damage|p1a: Pikachu|75/100|[from] confusion',
      ].join('\n'),
    );
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    const next = buttonByText(/next turn/i);
    const advanceFx = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };
    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 1\b/.test(container.textContent ?? '')) break;
      await click(next);
    }
    expect(container.textContent).toMatch(/Viewing turn 1\b/);
    expect((container.querySelector('.mon-panel-opponent') as HTMLElement).className).toMatch(
      /fx-asleep/,
    );
    expect(
      container
        .querySelector('.mon-panel-opponent .battle-fx-incap-overlay')
        ?.getAttribute('data-kind'),
    ).toBe('slp');
    await advanceFx();
    expect(container.querySelector('.battle-fx-incap-overlay')).toBeNull();

    for (let step = 0; step < 6; step += 1) {
      if (/Viewing turn 2\b/.test(container.textContent ?? '')) break;
      await click(next);
    }
    expect(container.textContent).toMatch(/Viewing turn 2\b/);
    expect((container.querySelector('.mon-panel-self') as HTMLElement).className).toMatch(
      /fx-confused/,
    );
    expect(
      container
        .querySelector('.mon-panel-self .battle-fx-incap-overlay')
        ?.getAttribute('data-kind'),
    ).toBe('confusion');
    expect(container.querySelector('.mon-panel-self .hp-text')?.textContent).toBe('HP 100%');
    await advanceFx();
    expect(container.querySelector('.mon-panel-self .hp-text')?.textContent).toBe('HP 75%');
  });

  it('replays missed attacks with the miss cue and target dodge in history turns', async () => {
    const entry = makeEntry('battle-gen9monotype-9462', {
      opponent: 'Bob',
      format: 'gen9monotype',
    });
    const log = basicBattle(
      [
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu|[miss]',
        '|-miss|p2a: Gyarados|p1a: Pikachu',
      ].join('\n'),
    );
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    await click(buttonByText(/next turn/i));
    const selfPanel = container.querySelector('.mon-panel-self') as HTMLElement;
    const opponentPanel = container.querySelector('.mon-panel-opponent') as HTMLElement;
    expect((container.querySelector('.battle-fx-projectile') as HTMLElement).className).toContain(
      'is-missed',
    );
    expect(container.querySelector('.battle-fx-impact')).toBeNull();
    expect(container.querySelector('.battle-fx-miss')).toBeNull();
    expect(container.querySelector('.battle-fx-layer .battle-fx-move-label')?.textContent).toBe(
      'Waterfall: Miss',
    );
    expect(opponentPanel.className).toMatch(/fx-lunge-down/);
    expect(selfPanel.className).toMatch(/fx-dodge/);
    expect(selfPanel.className).not.toMatch(/fx-hit/);
  });

  it('animates field moves without a logged target toward the correct side', async () => {
    const entry = makeEntry('battle-gen9monotype-9463', {
      opponent: 'Bob',
      format: 'gen9monotype',
    });
    const log = basicBattle(
      [
        '|move|p2a: Gyarados|Spikes|p1a: Pikachu',
        '|-sidestart|p1: PlayerA|Spikes',
        '|move|p1a: Pikachu|Stealth Rock||[still]',
        '|-fail|p1a: Pikachu',
      ].join('\n'),
    );
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(h(HistoryViewer, { entry, log, settings }));
    await click(buttonByText(/next turn/i));
    const advance = async () => {
      await act(async () => {
        container
          .querySelector('.battle-fx-lifecycle')!
          .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
      });
      await flush();
    };

    const spikesField = container.querySelector('.battle-fx-field') as HTMLElement;
    expect(spikesField.getAttribute('data-kind')).toBe('hazard');
    expect(spikesField.getAttribute('data-side')).toBe('self');
    expect(spikesField.querySelector('.battle-fx-field-label')?.textContent).toBe('Spikes');
    await advance();

    expect(container.querySelector('.battle-fx-field')).toBeNull();
    const stealthRockLabel = container.querySelector('.battle-fx-layer .battle-fx-move-label');
    expect(stealthRockLabel?.textContent).toBe('Stealth Rock');
    expect(stealthRockLabel?.className).toContain('is-target-opponent');
    expect(container.querySelector('.battle-fx-projectile')?.className).toContain(
      'is-self-to-opponent',
    );
  });

  it('plays the selected turn animations when stepping through history turns', async () => {
    const entry = makeEntry('battle-gen9monotype-9451', {
      opponent: 'Bob',
      format: 'gen9monotype',
    });
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    await mount(
      h(HistoryViewer, {
        entry,
        log: SAMPLE_LOG,
        settings,
      }),
    );
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();

    await click(buttonByText(/next turn/i));
    expect(container.querySelector('.battle-fx-lifecycle')).not.toBeNull();
    const projectile = container.querySelector('.battle-fx-projectile') as HTMLElement;
    expect(projectile).not.toBeNull();
    expect(projectile.getAttribute('data-type')).toBe('Water');
    expect(projectile.getAttribute('data-category')).toBe('Physical');
    expect((container.querySelector('.mon-panel-opponent') as HTMLElement).className).toMatch(
      /fx-lunge-down/,
    );
    const historyMoveLabel = container.querySelector('.battle-fx-layer .battle-fx-move-label');
    expect(historyMoveLabel?.textContent).toBe('Waterfall');
    expect(historyMoveLabel?.className).toContain('is-target-self');
    expect((container.querySelector('.mon-panel-self') as HTMLElement).className).toMatch(/fx-hit/);
    expect(container.querySelector('.battle-fx-boost-label')?.textContent).toBe('Atk -1');

    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();

    await click(buttonByText(/next turn/i));
    expect(container.querySelector('.battle-fx-lifecycle')).not.toBeNull();
    expect(
      (container.querySelector('.battle-fx-projectile') as HTMLElement).getAttribute('data-type'),
    ).toBe('Flying');
    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    // The second hit of Dual Wingbeat plays its own animation step.
    expect(container.querySelector('.battle-fx-lifecycle')).not.toBeNull();
    expect(
      (container.querySelector('.battle-fx-projectile') as HTMLElement).getAttribute('data-type'),
    ).toBe('Flying');
    await act(async () => {
      container
        .querySelector('.battle-fx-lifecycle')!
        .dispatchEvent(new Event('AnimationEnd', { bubbles: true }));
    });
    await flush();
    expect(container.querySelector('.battle-fx-lifecycle')).toBeNull();
  });

  it('defaults the history Battle Log to turn pages even in long saved battles', async () => {
    const entry = makeEntry('battle-gen9monotype-9301');
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    const longLog = buildStressLog(80);
    await mount(
      h(HistoryViewer, {
        entry,
        log: longLog,
        settings,
      }),
    );
    const paged = container.querySelector('.coach-feed-paged');
    expect(paged).not.toBeNull();
    const pageScroller = container.querySelector('.coach-feed-page-scroll') as HTMLElement;
    expect(pageScroller).not.toBeNull();
    expect(pageScroller.getAttribute('data-paged')).toBe('true');
    expect(pageScroller.getAttribute('data-virtualized')).toBe('false');
    expect(container.querySelector('.coach-turn-heading')?.textContent).toBe('Start of battle');
    expect(container.querySelector('.coach-feed-page-status')?.textContent).toContain(
      'Start of battle - Page 1 of',
    );

    const next = buttonByText(/next turn/i);
    await click(next);
    expect(container.textContent).toMatch(/Viewing turn 1/);
    expect(container.querySelector('.coach-turn-heading')?.textContent).toBe('Turn 1');
    expect(container.querySelector('.coach-feed-page-status')?.textContent).toContain(
      'Turn 1 - Page 2 of',
    );

    // The continuous virtualized view remains available through the view toggle.
    const viewToggle = container.querySelector('.coach-feed-view-toggle') as HTMLButtonElement;
    await click(viewToggle);
    await flush();
    expect(container.querySelector('.coach-feed-paged')).toBeNull();
    expect(container.querySelector('.coach-feed-scroll')?.getAttribute('data-virtualized')).toBe(
      'true',
    );
  });

  it('steps through turns, scrolls to turn groups, and is keyboard accessible', async () => {
    const entry = makeEntry('battle-gen9monotype-9201');
    const settings = createSettingsStore(memoryStorage());
    await settings.load();
    const scrollMock = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: scrollMock,
    });

    try {
      await mount(
        h(HistoryViewer, {
          entry,
          log: SAMPLE_LOG,
          settings,
        }),
      );

      const previous = buttonByText(/previous turn/i);
      const next = buttonByText(/next turn/i);
      expect(previous.disabled).toBe(true);
      expect(next.disabled).toBe(false);
      expect(container.textContent).toMatch(/Viewing turn 0/);
      expect(container.querySelector('.coach-feed-paged')).not.toBeNull();
      expect(container.querySelector('.coach-turn-heading')?.textContent).toBe('Start of battle');

      next.focus();
      expect(document.activeElement).toBe(next);
      await click(next);
      expect(container.textContent).toMatch(/Viewing turn 1/);
      expect(container.querySelector('.coach-turn-heading')?.textContent).toBe('Turn 1');
      expect(container.querySelector('.coach-feed-page-status')?.textContent).toContain(
        'Turn 1 - Page 2 of',
      );
      expect(previous.disabled).toBe(false);

      const viewToggle = container.querySelector('.coach-feed-view-toggle') as HTMLButtonElement;
      await click(viewToggle);
      await flush();
      expect(container.querySelector('.coach-feed-paged')).toBeNull();
      expect(scrollMock).toHaveBeenCalled();

      await click(next);
      expect(container.textContent).toMatch(/Viewing turn 2/);
      expect(next.disabled).toBe(true);

      await click(previous);
      expect(container.textContent).toMatch(/Viewing turn 1/);

      const focusable = [
        ...container.querySelectorAll('button, a, input, select, textarea, [tabindex]'),
      ];
      for (const control of focusable) {
        expect((control as HTMLElement).tabIndex).toBeGreaterThanOrEqual(0);
      }
    } finally {
      Object.defineProperty(Element.prototype, 'scrollIntoView', {
        configurable: true,
        writable: true,
        value: originalScrollIntoView,
      });
    }
  });
});

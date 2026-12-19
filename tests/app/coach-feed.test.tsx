import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

import { CoachFeed } from '../../app/src/screens/CoachFeed';
import { ReferenceCard } from '../../app/src/components/ReferenceCard';
import { Tooltip } from '../../app/src/components/Tooltip';
import { createSettingsStore } from '../../app/src/state/settings';
import { getAbility, getMove } from '../../coach/src/dex';
import { buildReferenceEntry, explainBattle } from '../../coach/src/index';
import { replayFixture, countRuleFirings } from '../../coach/src/replay';
import { basicBattle } from '../coach/fixtures/logs';
import { buildStressLog } from '../coach/fixtures/stress';

const invokeMock = vi.fn();
const listenMock = vi.fn();

vi.mock('../../app/node_modules/@tauri-apps/api/core.js', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock('../../app/node_modules/@tauri-apps/api/event.js', () => ({
  listen: (...args: unknown[]) => listenMock(...args),
}));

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

const sampleResult = () => explainBattle({ log: SAMPLE_LOG, format: 'gen9monotype' });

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

describe('CoachFeed components and accessibility (FR-023-FR-028, FR-045)', () => {
  it('renders turn-grouped cards, summary-first with expandable detail and text badges', async () => {
    const result = sampleResult();
    const store = createSettingsStore(memoryStorage());
    await store.load();
    await mount(
      h(CoachFeed, {
        cards: result.cards,
        referenceEntries: result.referenceEntries,
        settings: store,
        defaultViewMode: 'scrollable',
      }),
    );

    const headings = [...container.querySelectorAll('.coach-turn-heading')].map(
      (el) => el.textContent,
    );
    expect(headings).toEqual(['Start of battle', 'Turn 1', 'Turn 2']);
    expect(container.querySelectorAll('.coach-turn-group')).toHaveLength(3);
    expect(container.textContent).not.toContain('A new turn begins.');
    expect(container.querySelectorAll('.coach-card')).toHaveLength(
      result.cards.filter((card) => !(card.category === 'turn' && /^Turn \d+$/.test(card.title)))
        .length,
    );

    const moveCard = result.cards.find((c) => c.category === 'move' && c.title === 'Waterfall')!;
    const cardEl = container.querySelector(`[data-card-id="${moveCard.id}"]`) as HTMLElement;
    expect(cardEl).not.toBeNull();
    // Summary is the leading plain-language sentence.
    const summaryEl = cardEl.querySelector('.coach-card-summary')!;
    expect(summaryEl.textContent).toBe(moveCard.summary);
    // Detail is secondary and collapsed by default.
    const details = cardEl.querySelector('details') as HTMLDetailsElement;
    expect(details).not.toBeNull();
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')!.textContent).toBe('Details');
    const detailRows = [...details.querySelectorAll('.coach-detail-row')];
    expect(detailRows.length).toBe(moveCard.detail.length);
    expect(detailRows.some((row) => row.getAttribute('data-kind') === 'number')).toBe(true);
    expect(detailRows.some((row) => row.getAttribute('data-kind') === 'text')).toBe(true);
    expect(detailRows.some((row) => row.getAttribute('data-kind') === 'formula')).toBe(true);
    // Non-colour-only meaning: visible text badges for side, category, grounding.
    expect(cardEl.querySelector('.badge-side')!.textContent).toBe('Opponent');
    expect(cardEl.querySelector('.badge-category')!.textContent).toBe('Move');
    expect(cardEl.querySelector('.badge-grounding')!.textContent!.length).toBeGreaterThan(0);
    expect(cardEl.textContent).toContain('Server');
    expect(cardEl.textContent).toContain('Dex');
    // Visible text values carry the meaning (effectiveness and stat labels), not colour alone.
    expect(cardEl.textContent).toContain('Neutral (1×)');
    expect(cardEl.textContent).toContain('Type effectiveness');
    // Raw server protocol lines are not shown in the Battle Log UI.
    expect(cardEl.textContent).not.toMatch(/\|move\|/);
    const wrappedClaim = [...cardEl.querySelectorAll('.coach-claim-detail')].find((detail) =>
      (detail.textContent ?? '').includes('|move|'),
    );
    expect(wrappedClaim).toBeUndefined();
    // The separate References section is gone; mentions are inline links with tooltips.
    expect(cardEl.querySelector('.coach-card-references')).toBeNull();
    expect(cardEl.textContent).not.toContain('References:');
    const titleTrigger = cardEl.querySelector(
      '.coach-card-title .reference-trigger',
    ) as HTMLButtonElement;
    expect(titleTrigger).not.toBeNull();
    expect(titleTrigger.textContent).toBe('Waterfall');
    const summaryTriggers = [
      ...cardEl.querySelectorAll('.coach-card-summary .reference-trigger'),
    ].map((trigger) => trigger.textContent);
    expect(summaryTriggers).toEqual(expect.arrayContaining(['Waterfall', 'Gyarados', 'Pikachu']));
    const gyaradosTrigger = [
      ...cardEl.querySelectorAll('.coach-card-summary .reference-trigger'),
    ].find((trigger) => trigger.textContent === 'Gyarados') as HTMLButtonElement;
    await act(async () => {
      gyaradosTrigger.focus();
    });
    await flush();
    const gyaradosTip = document.querySelector('[role="tooltip"]') as HTMLElement;
    expect(gyaradosTip).not.toBeNull();
    expect(gyaradosTip.textContent).toContain('Gyarados');
    expect(gyaradosTip.textContent).not.toContain('Base stat total');
    expect(gyaradosTip.textContent).not.toContain('540');
    expect(gyaradosTip.textContent).toContain('Possible abilities');
    expect(gyaradosTip.textContent).toContain('Intimidate');
    expect(gyaradosTip.textContent).toContain('Moxie (Hidden)');
    expect(gyaradosTip.querySelectorAll('.reference-ability-item')).toHaveLength(2);
    const intimidate = getAbility('Intimidate');
    expect(gyaradosTip.textContent).toContain(intimidate.shortDesc || intimidate.desc);
    const moxie = getAbility('Moxie');
    expect(gyaradosTip.textContent).toContain(moxie.shortDesc || moxie.desc);
    const typeBadges = [...gyaradosTip.querySelectorAll('.reference-type-badge')];
    expect(typeBadges.map((badge) => badge.getAttribute('data-type'))).toEqual(['Water', 'Flying']);
    const statRows = [...gyaradosTip.querySelectorAll('.reference-card-stat')];
    expect(statRows.map((row) => row.querySelector('dt')?.textContent)).toEqual([
      'HP',
      'Atk',
      'Def',
      'SpA',
      'SpD',
      'Spe',
    ]);
    expect(statRows[0]?.querySelector('.reference-stat-value')?.textContent).toBe('95');
    expect(statRows[1]?.getAttribute('title')).toBe('Attack: 125');
    expect(statRows[3]?.getAttribute('title')).toBe('Sp. Atk: 60');
    expect(statRows[0]?.querySelector('.reference-stat-fill')?.getAttribute('style')).toContain(
      'width:',
    );
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    // Links are also inline in detail values and claims.
    expect(details.querySelector('.coach-detail-row dd .reference-trigger')).not.toBeNull();
    expect(details.querySelector('.coach-claim-text .reference-trigger')).not.toBeNull();
  });

  it('links Pokemon and item mentions inline on item cards without a References list', async () => {
    const result = explainBattle({
      log: basicBattle('|-item|p2a: Gyarados|Leftovers'),
      format: 'gen9monotype',
    });
    const store = createSettingsStore(memoryStorage());
    await store.load();
    await mount(
      h(CoachFeed, {
        cards: result.cards,
        referenceEntries: result.referenceEntries,
        settings: store,
      }),
    );
    const itemCard = result.cards.find((card) => card.category === 'item')!;
    expect(itemCard).toBeDefined();
    const el = container.querySelector(`[data-card-id="${itemCard.id}"]`) as HTMLElement;
    expect(el).not.toBeNull();
    expect(el.querySelector('.coach-card-references')).toBeNull();
    expect(el.querySelector('.coach-card-title .reference-trigger')?.textContent).toBe('Leftovers');
    const summaryLabels = [...el.querySelectorAll('.coach-card-summary .reference-trigger')].map(
      (trigger) => trigger.textContent,
    );
    expect(summaryLabels).toEqual(expect.arrayContaining(['Gyarados', 'Leftovers']));
    const leftoversTrigger = el.querySelector(
      '.coach-card-title .reference-trigger',
    ) as HTMLButtonElement;
    await act(async () => {
      leftoversTrigger.click();
    });
    await flush();
    const tip = document.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tip).not.toBeNull();
    expect(tip.textContent).toContain('Leftovers');
    expect(tip.querySelector('.badge-reference-kind')?.textContent).toBe('Item');
    // Tooltip text inside a bold card title must not inherit the heading's bold weight,
    // and the fixed card must escape clipped scroll containers.
    const css = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    const referenceCardRule = /\.reference-card\s*\{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(referenceCardRule).toContain('font-weight: 400');
    expect(referenceCardRule).toContain('position: fixed');
    expect(referenceCardRule).toContain('z-index: var(--z-tooltip)');
    expect(referenceCardRule).toContain('overflow: visible');
    expect(referenceCardRule).not.toContain('overflow: auto');
    const typesRowRule = /\.reference-card-types-row\s*\{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(typesRowRule).toContain('grid-template-columns: auto minmax(0, 1fr)');
    expect(typesRowRule).toContain('gap: 0.3rem');
    expect(typesRowRule).toContain('align-items: center');
  });

  it('auto-appends new cards without interaction and shows a visible Inferred badge', async () => {
    const result = sampleResult();
    const store = createSettingsStore(memoryStorage());
    await store.load();
    await mount(
      h(CoachFeed, {
        cards: result.cards,
        referenceEntries: result.referenceEntries,
        settings: store,
      }),
    );
    expect(container.textContent).not.toContain('Newly appended card');

    const extra = {
      ...result.cards[0]!,
      id: 'card-extra-e999',
      turn: 2,
      title: 'Newly appended card',
      summary: 'A newly appended explanation card appeared.',
      inferred: true,
      claims: [
        {
          text: 'An inferred test claim',
          groundedIn: 'inferred' as const,
          sourceEventIds: ['e999'],
          detail: null,
        },
      ],
    };
    await mount(
      h(CoachFeed, {
        cards: [...result.cards, extra],
        referenceEntries: result.referenceEntries,
        settings: store,
      }),
    );
    const extraEl = container.querySelector('[data-card-id="card-extra-e999"]')!;
    expect(extraEl).not.toBeNull();
    expect(extraEl.textContent).toContain('Newly appended card');
    expect(extraEl.querySelector('.badge-inferred')!.textContent).toBe('Inferred');

    // The real multi-hit card likewise shows the text badge.
    const inferredCard = result.cards.find((c) => c.inferred)!;
    const inferredEl = container.querySelector(`[data-card-id="${inferredCard.id}"]`)!;
    expect(inferredEl.querySelector('.badge-inferred')!.textContent).toBe('Inferred');
  });

  it('renders a generic unknown card without showing the raw server line', async () => {
    const result = sampleResult();
    const store = createSettingsStore(memoryStorage());
    await store.load();
    await mount(
      h(CoachFeed, {
        cards: result.cards,
        referenceEntries: result.referenceEntries,
        settings: store,
      }),
    );
    const generic = result.cards.find((c) => c.category === 'generic')!;
    expect(generic.rawMessage).toBe('|totallyunknown|raw-unknown-line');
    const el = container.querySelector(`[data-card-id="${generic.id}"]`)!;
    expect(el).not.toBeNull();
    expect(el.querySelector('.coach-card-raw')).toBeNull();
    expect(el.textContent).not.toContain('|totallyunknown|raw-unknown-line');
    expect(el.querySelector('.badge-category')!.textContent).toBe('Unclassified');
    expect(el.textContent).toContain('Unrecognised event');
  });

  it('opens reference tooltips on keyboard focus/hover and dismisses them with Escape/blur', async () => {
    const result = sampleResult();
    const moveCard =
      result.cards.find((c) => c.category === 'move' && c.title === 'Thunderbolt') ??
      result.cards.find((c) => c.category === 'move')!;
    const entry = result.referenceEntries.find((e) => e.id === moveCard.references[0]!.entryId)!;
    await mount(h(Tooltip, { label: entry.name, entry }));

    const trigger = container.querySelector('.reference-trigger') as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[role="tooltip"]')).toBeNull();

    // Keyboard focus opens the reference card.
    await act(async () => {
      trigger.focus();
    });
    await flush();
    const tip = document.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tip).not.toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-describedby')).toBe(tip.id);
    expect(tip.textContent).toContain(entry.name);
    expect(tip.textContent).toContain(entry.description);
    expect(tip.querySelector('.badge-reference-kind')!.textContent).toBe('Move');
    expect(tip.textContent).not.toContain('Data version');
    expect(tip.querySelector('.reference-card-version')).toBeNull();
    expect(tip.style.left).toMatch(/px$/);
    expect(tip.style.top).toBe('6px');

    // Escape dismisses while focus stays on the trigger.
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    // Hover opens; leaving closes.
    const wrapper = container.querySelector('.reference-tooltip')!;
    await act(async () => {
      wrapper.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('[role="tooltip"]')).not.toBeNull();
    await act(async () => {
      wrapper.dispatchEvent(
        new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }),
      );
    });
    await flush();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();

    // Tab-away blur also closes + click toggles.
    await act(async () => {
      trigger.blur();
      trigger.focus();
    });
    await flush();
    expect(document.querySelector('[role="tooltip"]')).not.toBeNull();
    await act(async () => {
      trigger.blur();
    });
    await flush();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();

    await act(async () => {
      trigger.click();
    });
    await flush();
    expect(document.querySelector('[role="tooltip"]')).not.toBeNull();
  });

  it('renders reference cards standalone with kind, description, properties and data version', async () => {
    const entry = sampleResult().referenceEntries.find((e) => e.id === 'move:waterfall')!;
    await mount(h(ReferenceCard, { entry, id: 'standalone-tip' }));
    const tip = document.querySelector('[role="tooltip"]')!;
    expect(tip.id).toBe('standalone-tip');
    expect(tip.textContent).toContain('Waterfall');
    expect(tip.querySelector('.badge-reference-kind')!.textContent).toBe('Move');
    expect(tip.textContent).toContain(entry.description);
    expect(tip.textContent).toContain('Water');
    expect(tip.textContent).toContain('80');
    expect(tip.querySelector('.reference-type-badge')?.getAttribute('data-type')).toBe('Water');
    expect(tip.querySelector('.reference-category')?.textContent).toContain('Physical');
    expect(tip.querySelector('.reference-card-category-icon')).not.toBeNull();

    render(null, container);
    const morningSunDex = getMove('Morning Sun');
    const morningSun = buildReferenceEntry('move', 'Morning Sun')!;
    await mount(h(ReferenceCard, { entry: morningSun, id: 'morning-sun-tip' }));
    const morningSunTip = document.querySelector('[role="tooltip"]')!;
    const description = morningSunTip.querySelector('.reference-card-description')!.textContent;
    expect(description).toBe(morningSunDex.desc || morningSunDex.shortDesc);
    expect(description!.length).toBeGreaterThan(200);
    expect(description).toContain('2/3');
    expect(description).toContain('1/4');
  });

  it('shows a random-generation Pokedex flavor entry on Pokemon reference cards', async () => {
    const entry = buildReferenceEntry('species', 'Wooper-Paldea')!;
    expect(entry).not.toBeNull();
    const randomSpy = vi.spyOn(Math, 'random');
    try {
      randomSpy.mockReturnValue(0);
      await mount(h(ReferenceCard, { entry, id: 'wooper-tip' }));
      let tip = document.querySelector('[role="tooltip"]')!;
      expect(tip.querySelector('.reference-card-description')!.textContent).toBe(
        'A transparent mucous membrane covers its body. Touching it bare-handed will cause a tingling numbness.',
      );
      expect(tip.textContent).not.toContain('is a Poison/Ground-type');

      render(null, container);
      randomSpy.mockReturnValue(0.999);
      await mount(h(ReferenceCard, { entry, id: 'wooper-tip' }));
      tip = document.querySelector('[role="tooltip"]')!;
      expect(tip.querySelector('.reference-card-description')!.textContent).toBe(
        'When it walks around on land, it coats its body with a slimy, poisonous film.',
      );

      // Species without a flavor entry keep the generated fallback description.
      render(null, container);
      const fallback = {
        ...entry,
        id: 'species:unlistedmon',
        name: 'Unlistedmon',
        description: 'Unlistedmon is a Normal-type Pokemon.',
      };
      await mount(h(ReferenceCard, { entry: fallback, id: 'unlisted-tip' }));
      expect(document.querySelector('.reference-card-description')!.textContent).toBe(
        fallback.description,
      );
    } finally {
      randomSpy.mockRestore();
    }
  });

  it('hides and reopens the feed with the choice persisted through Settings (FR-027)', async () => {
    const result = sampleResult();
    const storage = memoryStorage();
    const store = createSettingsStore(storage);
    await store.load();

    await mount(
      h(CoachFeed, {
        cards: result.cards,
        referenceEntries: result.referenceEntries,
        settings: store,
      }),
    );
    let toggle = container.querySelector('.coach-feed-toggle') as HTMLButtonElement;
    expect(toggle.textContent).toBe('');
    expect(toggle.getAttribute('aria-label')).toBe('Hide battle log');
    expect(toggle.getAttribute('title')).toBe('Hide battle log');
    expect(toggle.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('eye');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('.coach-card')).not.toBeNull();

    await act(async () => {
      toggle.click();
    });
    await flush();
    toggle = container.querySelector('.coach-feed-toggle') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-label')).toBe('Show battle log');
    expect(toggle.getAttribute('title')).toBe('Show battle log');
    expect(toggle.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('eye-off');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('.coach-card')).toBeNull();
    expect(container.textContent).toContain('battle log is hidden');
    expect(JSON.parse(storage.files.get('settings.json')!).coachFeedVisible).toBe(false);
    expect(store.get().coachFeedVisible).toBe(false);

    // Remounting restores the persisted hidden state.
    render(null, container);
    await mount(
      h(CoachFeed, {
        cards: result.cards,
        referenceEntries: result.referenceEntries,
        settings: store,
      }),
    );
    toggle = container.querySelector('.coach-feed-toggle') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-label')).toBe('Show battle log');
    expect(toggle.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('eye-off');
    expect(container.querySelector('.coach-card')).toBeNull();

    await act(async () => {
      toggle.click();
    });
    await flush();
    toggle = container.querySelector('.coach-feed-toggle') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-label')).toBe('Hide battle log');
    expect(toggle.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('eye');
    expect(container.querySelector('.coach-card')).not.toBeNull();
    expect(JSON.parse(storage.files.get('settings.json')!).coachFeedVisible).toBe(true);
    expect(store.get().coachFeedVisible).toBe(true);
  });

  it('virtualizes a 300+ turn feed and reveals late cards when scrolled', async () => {
    const log = buildStressLog();
    const result = replayFixture(log);
    expect(result.turns.length).toBeGreaterThan(300);
    const store = createSettingsStore(memoryStorage());
    await store.load();
    await mount(
      h(CoachFeed, {
        cards: result.cards,
        referenceEntries: result.referenceEntries,
        settings: store,
        defaultViewMode: 'scrollable',
        autoFollow: false,
      }),
    );

    const scroller = container.querySelector('.coach-feed-scroll') as HTMLElement;
    expect(scroller).not.toBeNull();
    expect(scroller.getAttribute('data-virtualized')).toBe('true');
    const totalRows = Number(scroller.getAttribute('data-total-rows'));
    expect(totalRows).toBeGreaterThan(result.cards.length);
    const renderedCards = scroller.querySelectorAll('.coach-card');
    expect(renderedCards.length).toBeLessThan(30);
    expect(renderedCards.length).toBeLessThan(result.cards.length / 10);
    expect(renderedCards.length).toBeGreaterThan(0);
    // Early content is rendered at the top of the scroll window...
    expect(scroller.textContent).toContain('Start of battle');
    expect(scroller.textContent).toContain('Waterfall');
    // ...while late content is not rendered until scrolled.
    expect(scroller.textContent).not.toContain('Turn 320');
    expect(renderedCards[0]!.querySelector('.badge-side')).not.toBeNull();

    await act(async () => {
      scroller.scrollTop = 999999;
      scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    await flush();
    const lateCards = scroller.querySelectorAll('.coach-card');
    expect(lateCards.length).toBeLessThan(30);
    expect(scroller.textContent).toContain('Victory');
    expect(lateCards[lateCards.length - 1]!.textContent).toContain('You won the battle');
    const visibleHeadings = [...scroller.querySelectorAll('.coach-turn-heading')].map(
      (el) => el.textContent,
    );
    expect(visibleHeadings).toContain('Turn 320');

    // Early cards are still present in the underlying card list (not lost).
    const early = result.cards.find((c) => c.category === 'move' && c.title === 'Waterfall')!;
    expect(early.turn).toBe(1);
    expect(countRuleFirings(result.firings)['turn.start']).toBe(320);
  });

  it('canonicalizes regional names like Wooper Paldea and links the full form', async () => {
    const result = explainBattle({
      log: basicBattle(
        [
          '|switch|p1a: Wooper|Wooper Paldea, M|100/100',
          '|switch|p2a: Gyarados|Gyarados, M|100/100',
          '|turn|1',
          '|move|p1a: Wooper|Mud Shot|p2a: Gyarados',
          '|-damage|p2a: Gyarados|75/100',
        ].join('\n'),
      ),
      format: 'gen9monotype',
    });
    const store = createSettingsStore(memoryStorage());
    await store.load();
    await mount(
      h(CoachFeed, {
        cards: result.cards,
        referenceEntries: result.referenceEntries,
        settings: store,
      }),
    );
    const text = container.textContent ?? '';
    expect(text).toContain('Wooper-Paldea');
    expect(text).not.toContain('Wooper Paldea');
    const trigger = [...container.querySelectorAll('.coach-card-summary .reference-trigger')].find(
      (element) => element.textContent === 'Wooper-Paldea',
    ) as HTMLButtonElement | undefined;
    expect(trigger).toBeDefined();
    await act(async () => {
      trigger!.click();
    });
    await flush();
    const tip = document.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tip).not.toBeNull();
    expect(tip.textContent).toContain('Wooper-Paldea');
    expect(
      [...tip.querySelectorAll('.reference-type-badge')].map((badge) =>
        badge.getAttribute('data-type'),
      ),
    ).toEqual(['Poison', 'Ground']);
    expect(tip.querySelector('.reference-card-description')?.textContent).not.toContain(
      'is a Poison/Ground-type',
    );
  });

  it('pages the Battle Log by turn by default, follows new entries, and toggles to scrollable view', async () => {
    const result = sampleResult();
    const store = createSettingsStore(memoryStorage());
    await store.load();
    const baseProps = {
      referenceEntries: result.referenceEntries,
      settings: store,
    };
    await mount(h(CoachFeed, { cards: result.cards, ...baseProps }));
    const paged = container.querySelector('.coach-feed-paged') as HTMLElement;
    expect(paged).not.toBeNull();
    expect(container.querySelectorAll('.coach-turn-group')).toHaveLength(1);
    expect(container.querySelector('.coach-turn-heading')?.textContent).toBe('Turn 2');
    const pagedChildren = [...paged.children];
    const contentIndex = pagedChildren.findIndex((child) =>
      child.classList.contains('coach-feed-scroll'),
    );
    const pagerIndex = pagedChildren.findIndex((child) =>
      child.classList.contains('coach-feed-pager'),
    );
    expect(contentIndex).toBeGreaterThanOrEqual(0);
    expect(pagerIndex).toBeGreaterThan(contentIndex);
    const pageScroller = () => container.querySelector('.coach-feed-page-scroll') as HTMLElement;
    expect(pageScroller().style.height).toBe('600px');
    const status = () => container.querySelector('.coach-feed-page-status') as HTMLElement;
    expect(status().textContent).toContain('Turn 2');
    expect(status().textContent).toContain('Page 3 of 3');
    const first = container.querySelector('.coach-feed-page-first') as HTMLButtonElement;
    const prev = container.querySelector('.coach-feed-page-prev') as HTMLButtonElement;
    const next = container.querySelector('.coach-feed-page-next') as HTMLButtonElement;
    const last = container.querySelector('.coach-feed-page-last') as HTMLButtonElement;
    expect(first.textContent).toBe('');
    expect(first.getAttribute('aria-label')).toBe('First page');
    expect(first.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('first-page');
    expect(prev.textContent).toBe('');
    expect(prev.getAttribute('aria-label')).toBe('Previous page');
    expect(prev.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('arrow-left');
    expect(next.textContent).toBe('');
    expect(next.getAttribute('aria-label')).toBe('Next page');
    expect(next.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('arrow-right');
    expect(last.textContent).toBe('');
    expect(last.getAttribute('aria-label')).toBe('Last page');
    expect(last.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('last-page');
    expect(first.disabled).toBe(false);
    expect(prev.disabled).toBe(false);
    expect(next.disabled).toBe(true);
    expect(last.disabled).toBe(true);

    await act(async () => {
      first.click();
    });
    await flush();
    expect(status().textContent).toContain('Page 1 of 3');
    expect(pageScroller().style.height).toBe('600px');
    expect(first.disabled).toBe(true);
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);
    expect(last.disabled).toBe(false);

    await act(async () => {
      last.click();
    });
    await flush();
    expect(status().textContent).toContain('Turn 2');
    expect(status().textContent).toContain('Page 3 of 3');
    expect(last.disabled).toBe(true);

    await act(async () => {
      prev.click();
    });
    await flush();
    expect(status().textContent).toContain('Turn 1');
    expect(status().textContent).toContain('Page 2 of 3');
    expect(container.querySelector('.coach-turn-heading')?.textContent).toBe('Turn 1');
    expect(next.disabled).toBe(false);

    const newest = {
      ...result.cards[result.cards.length - 1]!,
      id: 'card-extra-newest',
      turn: 3,
      title: 'Newest entry',
      summary: 'A new entry arrived.',
      claims: [],
    };
    await mount(h(CoachFeed, { cards: [...result.cards, newest], ...baseProps }));
    expect(status().textContent).toContain('Turn 3');
    expect(status().textContent).toContain('Page 4 of 4');
    expect(container.querySelector('.coach-turn-heading')?.textContent).toBe('Turn 3');
    expect(container.textContent).toContain('Newest entry');

    const viewToggle = container.querySelector('.coach-feed-view-toggle') as HTMLButtonElement;
    expect(viewToggle.getAttribute('aria-pressed')).toBe('false');
    expect(viewToggle.getAttribute('aria-label')).toBe('Scrollable view');
    expect(viewToggle.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('arrow-down');
    await act(async () => {
      viewToggle.click();
    });
    await flush();
    expect(viewToggle.getAttribute('aria-pressed')).toBe('true');
    expect(viewToggle.getAttribute('aria-label')).toBe('Turn pages view');
    expect(viewToggle.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('book');
    expect(container.querySelector('.coach-feed-paged')).toBeNull();
    const scroller = container.querySelector('.coach-feed-scroll') as HTMLElement;
    expect(scroller).not.toBeNull();
    expect(scroller.style.height).toBe('600px');
    expect(scroller.getAttribute('data-virtualized')).toBe('false');
    expect(scroller.getAttribute('role')).toBe('region');
    expect(scroller.getAttribute('aria-label')).toBe('Battle Log entries');
    expect(container.querySelectorAll('.coach-turn-group')).toHaveLength(4);
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 777 });
    const secondNewest = {
      ...newest,
      id: 'card-extra-newest-2',
      title: 'Second new entry',
      summary: 'Another entry arrived.',
    };
    await mount(
      h(CoachFeed, {
        cards: [...result.cards, newest, secondNewest],
        ...baseProps,
      }),
    );
    expect((container.querySelector('.coach-feed-scroll') as HTMLElement).scrollTop).toBe(777);

    const toggleBack = container.querySelector('.coach-feed-view-toggle') as HTMLButtonElement;
    await act(async () => {
      toggleBack.click();
    });
    await flush();
    expect(container.querySelector('.coach-feed-paged')).not.toBeNull();
    expect(toggleBack.getAttribute('aria-label')).toBe('Scrollable view');
    expect(toggleBack.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('arrow-down');
    expect(status().textContent).toContain('Page 4 of 4');
  });

  it('shows loading, empty, and error states with retry', async () => {
    const store = createSettingsStore(memoryStorage());
    await store.load();
    await mount(h(CoachFeed, { cards: [], loading: true, settings: store }));
    expect(container.textContent).toContain('Loading battle log…');
    expect(container.querySelector('[role="status"]')).not.toBeNull();

    const retry = vi.fn();
    await mount(
      h(CoachFeed, {
        cards: [],
        error: 'Could not read the battle log.',
        onRetry: retry,
        settings: store,
      }),
    );
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      'Could not read the battle log.',
    );
    (container.querySelector('.state-error button.button') as HTMLButtonElement).click();
    expect(retry).toHaveBeenCalledTimes(1);

    await mount(h(CoachFeed, { cards: [], settings: store }));
    expect(container.textContent).toContain('No battle log entries yet');
    expect(container.querySelector('.state-empty')).not.toBeNull();
  });
});

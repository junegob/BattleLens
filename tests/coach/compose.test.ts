import { describe, expect, it } from 'vitest';

import { CardDraft, composeSummary, groupCardsByTurn } from '../../coach/src/cards/compose';
import { explainBattle, createCoachSession } from '../../coach/src/index';
import { CoachEngine } from '../../coach/src/rules/engine';
import { buildStressLog } from './fixtures/stress';
import { basicBattle } from './fixtures/logs';
import { replayFixture } from '../../coach/src/replay';

const CARD_KEYS = [
  'category',
  'claims',
  'detail',
  'eventIds',
  'id',
  'inferred',
  'rawMessage',
  'references',
  'side',
  'summary',
  'title',
  'turn',
].sort();

const RICH_LOG = basicBattle(
  [
    '|move|p2a: Gyarados|Thunder Wave|p1a: Pikachu',
    '|-status|p1a: Pikachu|par|[from] move: Thunder Wave',
    '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
    '|-supereffective|p2a: Gyarados',
    '|-damage|p2a: Gyarados|24/100',
    '|-ability|p2a: Gyarados|Intimidate|boost',
    '|-unboost|p1a: Pikachu|atk|1',
    '|-heal|p1a: Pikachu|80/100|[from] item: Leftovers',
    '|upkeep',
    '|-damage|p1a: Pikachu|74/100 par|[from] par',
    '|turn|2',
    '|move|p2a: Gyarados|Dual Wingbeat|p1a: Pikachu',
    '|-damage|p1a: Pikachu|62/100',
    '|-damage|p1a: Pikachu|50/100',
    '|-hitcount|p1a: Pikachu|2',
    '|totallyunknown|raw-unknown-line',
    '|win|PlayerA',
  ].join('\n'),
);

describe('summary-first card composition (FR-023, FR-024)', () => {
  it('composes one summary sentence and keeps numbers out of summaries', () => {
    expect(composeSummary('The move hit', ['it dealt damage', 'it was super effective.'])).toBe(
      'The move hit; it dealt damage; it was super effective.',
    );
    expect(composeSummary('The move hit.', [])).toBe('The move hit.');

    const result = replayFixture(RICH_LOG);
    expect(result.cards.length).toBeGreaterThan(5);
    for (const card of result.cards) {
      expect(card.summary.length).toBeGreaterThan(0);
      expect(card.summary).not.toContain('\n');
      expect(card.summary.endsWith('.')).toBe(true);
      const sentenceEnders = card.summary.match(/[.!?](\s|$)/g) ?? [];
      expect(sentenceEnders.length, card.summary).toBe(1);
      expect(card.summary).not.toMatch(/\d+\s*[%/×]|\b\d+\s*(HP|stage|stages|damage|hits?)\b/i);
      expect(Array.isArray(card.detail)).toBe(true);
      expect(card.rawMessage === null || typeof card.rawMessage === 'string').toBe(true);
      expect(card.rawMessage === null || card.category === 'generic').toBe(true);
    }
  });

  it('draft composer deduplicates repeated clauses and enforces schema-exact cards', () => {
    const draft = new CardDraft({
      id: 'card-test-e0',
      category: 'move',
      side: 'opponent',
      title: 'Test',
      summaryBase: 'The opposing X used Test',
      turn: 1,
      eventIds: ['e0'],
    });
    draft.addClause('it dealt damage');
    draft.addClause('it dealt damage');
    draft.addClause('it was super effective.');
    draft.addDetail({ label: 'Damage', value: '50%', kind: 'number' });
    draft.addClaim({
      text: 'Test dealt damage',
      groundedIn: 'server',
      sourceEventIds: ['e0'],
      detail: '50%',
    });
    draft.addRef({ kind: 'move', entryId: 'move:test', label: 'Test' });
    const card = draft.toCard();
    expect(card.summary).toBe('The opposing X used Test; it dealt damage; it was super effective.');
    expect(Object.keys(card).sort()).toEqual(CARD_KEYS);
    expect(draft.revision).toBeGreaterThan(0);
  });

  it('marks inferred claims and the card consistently (FR-024)', () => {
    const result = replayFixture(RICH_LOG);
    const multiHit = result.cards.find(
      (c) => c.category === 'move' && c.title === 'Dual Wingbeat',
    )!;
    expect(multiHit.inferred).toBe(true);
    expect(multiHit.claims.some((c) => c.groundedIn === 'inferred')).toBe(true);
    for (const card of result.cards) {
      const hasInferredClaim = card.claims.some((c) => c.groundedIn === 'inferred');
      expect(card.inferred).toBe(hasInferredClaim);
      for (const claim of card.claims) {
        expect(['server', 'dex', 'inferred']).toContain(claim.groundedIn);
        expect(claim.sourceEventIds.length).toBeGreaterThan(0);
        for (const id of claim.sourceEventIds) expect(card.eventIds).toContain(id);
        expect(claim.text).not.toMatch(/\d+\s*[%/×]|\b\d+\s*(HP|stage|stages|damage|hits?)\b/i);
      }
    }
  });

  it('produces deterministic output and stable ids (contract guarantee 1)', () => {
    const first = explainBattle({ log: RICH_LOG, format: 'gen9monotype' });
    const second = explainBattle({ log: RICH_LOG, format: 'gen9monotype' });
    expect(second).toEqual(first);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    const ids = first.cards.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id.startsWith('card-'))).toBe(true);
    const replayA = replayFixture(RICH_LOG);
    const replayB = replayFixture(RICH_LOG);
    expect(replayB.cards).toEqual(replayA.cards);
    expect(replayB.firings).toEqual(replayA.firings);
    expect(replayB.events).toEqual(replayA.events);
  });

  it('keeps session pushes incremental and equivalent to explainBattle', () => {
    const session = createCoachSession('gen9monotype');
    expect(typeof session.pushServerMessage).toBe('function');
    expect(typeof session.getProjection).toBe('function');
    expect(typeof session.getLog).toBe('function');

    const log = buildStressLog(12);
    const full = explainBattle({ log, format: 'gen9monotype' });
    const lines = log.split('\n').filter((l) => l.length > 0);
    const merged = new Map<string, (typeof full.cards)[number]>();
    for (const line of lines) {
      const updates = session.pushServerMessage(line);
      expect(Array.isArray(updates)).toBe(true);
      for (const card of updates) merged.set(card.id, card);
    }
    expect([...merged.values()]).toEqual(full.cards);
    expect(session.getLog()).toBe(log.replace(/\n$/, ''));
    expect(session.getProjection()).toEqual(full.battle);

    // Refinement: a later batch updating an already-emitted card re-emits it by stable id.
    const updateSession = createCoachSession('gen9monotype');
    const header = basicBattle('').split('\n').slice(0, 13);
    updateSession.pushServerMessage(header.join('\n'));
    const first = updateSession.pushServerMessage('|move|p2a: Gyarados|Waterfall|p1a: Pikachu');
    expect(first.some((c) => c.category === 'move')).toBe(true);
    const second = updateSession.pushServerMessage('|-damage|p1a: Pikachu|55/100');
    expect(second.length).toBeGreaterThan(0);
    expect(second.some((c) => c.category === 'move' && c.summary.includes('dealt damage'))).toBe(
      true,
    );
  });

  it('asserts enum domains on composed cards, detail items, and side references', () => {
    const result = replayFixture(RICH_LOG);
    const detailKinds = new Set(result.cards.flatMap((c) => c.detail.map((d) => d.kind)));
    expect([...detailKinds].every((k) => k === 'number' || k === 'text' || k === 'formula')).toBe(
      true,
    );
    expect(detailKinds.has('number')).toBe(true);
    expect(detailKinds.has('text')).toBe(true);
    expect(detailKinds.has('formula')).toBe(true);
    const sides = new Set(result.cards.map((c) => c.side));
    expect([...sides].every((s) => s === 'self' || s === 'opponent' || s === 'field')).toBe(true);
    expect(sides.has('self')).toBe(true);
    expect(sides.has('opponent')).toBe(true);
    for (const card of result.cards) {
      expect(
        card.claims.every((c) => Array.isArray(c.sourceEventIds) && c.sourceEventIds.length > 0),
      ).toBe(true);
    }
    expect(result.turns.flatMap((g) => g.cards)).toEqual(result.cards);
    expect(groupCardsByTurn(result.cards)).toEqual(result.turns);
    expect(result.referenceEntries.length).toBeGreaterThan(0);
  });

  it('keeps unknown events as generic cards with the raw message (FR-028)', () => {
    const result = replayFixture(RICH_LOG);
    const generic = result.cards.find((c) => c.category === 'generic')!;
    expect(generic).toBeDefined();
    expect(generic.rawMessage).toBe('|totallyunknown|raw-unknown-line');
    expect(generic.summary).toBe('The server reported an event the coach does not classify yet.');
    expect(result.cards.some((c) => c.category === 'end')).toBe(true);
    expect(result.turns.map((g) => g.turn)).toEqual([0, 1, 2]);
  });

  it('explains a typical message batch in under 100 ms per batch (SC-004)', () => {
    const batch = [
      '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
      '|-damage|p1a: Pikachu|60/100',
      '|-ability|p2a: Gyarados|Intimidate|boost',
      '|-unboost|p1a: Pikachu|atk|1',
      '|-heal|p1a: Pikachu|66/100|[from] item: Leftovers',
      '|upkeep',
    ].join('\n');
    const times: number[] = [];
    for (let i = 0; i < 25; i += 1) {
      const engine = new CoachEngine('gen9monotype');
      engine.pushLog(basicBattle('').split('\n').slice(0, 13).join('\n'));
      const start = performance.now();
      const cards = engine.pushServerMessage(batch);
      const elapsed = performance.now() - start;
      times.push(elapsed);
      expect(cards.length).toBeGreaterThan(0);
    }
    const max = Math.max(...times);
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    expect(avg).toBeLessThan(100);
    expect(max).toBeLessThan(100);
  });

  it('explains the 320-turn stress battle deterministically with >= 95% specific cards', () => {
    const log = buildStressLog();
    const start = performance.now();
    const result = replayFixture(log);
    const elapsed = performance.now() - start;
    const generic = result.cards.filter((c) => c.category === 'generic').length;
    const specificRatio = 1 - generic / result.cards.length;
    expect(result.cards.length).toBeGreaterThan(900);
    expect(specificRatio).toBeGreaterThanOrEqual(0.95);
    expect(result.cards[0]!.category).toBe('switch');
    expect(result.cards.some((c) => c.category === 'move' && c.title === 'Waterfall')).toBe(true);
    expect(result.battle.result).toBe('win');
    expect(result.turns.some((g) => g.turn === 320)).toBe(true);
    expect(elapsed).toBeLessThan(2000);
    expect(replayFixture(log).cards).toEqual(result.cards);
  });
});

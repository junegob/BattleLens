import { describe, expect, it } from 'vitest';

import { RULE_IDS, RULES } from '../../../coach/src/rules/registry';
import { countRuleFirings, replayFixture } from '../../../coach/src/replay';
import { RULE_FIXTURES } from './fixtures';

// Canonical manifest copied from contracts/coach-api.md "Rule-id manifest".
const CANONICAL_RULE_IDS = [
  'move.damage',
  'move.status',
  'move.boost',
  'move.fail',
  'move.immune',
  'move.miss',
  'move.protect',
  'ability.trigger',
  'item.trigger',
  'boost.change',
  'field.weather',
  'field.terrain',
  'field.hazard',
  'field.screen',
  'field.tailwind',
  'status.change',
  'residual.endturn',
  'switch.in',
  'faint',
  'turn.start',
  'battle.end',
  'generic.fallback',
];

describe('rule-id manifest and registry coverage (Constitution V)', () => {
  it('exports RULE_IDS exactly matching the canonical manifest in contract order', () => {
    expect([...RULE_IDS]).toEqual(CANONICAL_RULE_IDS);
    expect(new Set(RULE_IDS).size).toBe(RULE_IDS.length);
  });

  it('registers exactly one rule definition per canonical rule id', () => {
    expect(Object.keys(RULES).sort()).toEqual([...CANONICAL_RULE_IDS].sort());
    for (const id of RULE_IDS) {
      const rule = RULES[id];
      expect(rule, `missing definition for ${id}`).toBeDefined();
      expect(rule.id).toBe(id);
      expect(typeof rule.matches).toBe('function');
      expect(typeof rule.apply).toBe('function');
      expect(rule.description.length).toBeGreaterThan(0);
    }
  });

  it('has fixture entries for every canonical rule id and no stray ids', () => {
    expect(Object.keys(RULE_FIXTURES).sort()).toEqual([...CANONICAL_RULE_IDS].sort());
  });

  for (const id of CANONICAL_RULE_IDS as Array<keyof typeof RULE_FIXTURES>) {
    it(`${id}: fires on positive fixtures and does not fire on negative fixtures`, () => {
      const fixtures = RULE_FIXTURES[id];
      expect(fixtures, `RULE_FIXTURES is missing ${id}`).toBeDefined();
      expect(fixtures.positive.length, `${id} needs at least one positive fixture`).toBeGreaterThan(
        0,
      );
      expect(fixtures.negative.length, `${id} needs at least one negative fixture`).toBeGreaterThan(
        0,
      );

      for (const fixture of fixtures.positive) {
        const result = replayFixture(fixture.log);
        const counts = countRuleFirings(result.firings);
        expect(
          counts[id] ?? 0,
          `${id} should fire on positive fixture "${fixture.name}"`,
        ).toBeGreaterThan(0);
        expect(result.cards.length).toBeGreaterThan(0);
      }
      for (const fixture of fixtures.negative) {
        const result = replayFixture(fixture.log);
        const counts = countRuleFirings(result.firings);
        expect(counts[id] ?? 0, `${id} must not fire on negative fixture "${fixture.name}"`).toBe(
          0,
        );
      }
    });
  }
});

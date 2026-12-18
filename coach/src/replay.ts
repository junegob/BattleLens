// Headless fixture replay helper used by the coach test suite and quickstart Scenario 1.

import type { CoachResult } from './cards/types';
import type { BattleEvent } from './protocol/types';
import { CoachEngine } from './rules/engine';
import type { RuleFiring } from './rules/types';

export interface ReplayResult extends CoachResult {
  /** Every rule firing in server order (id, event id, turn, created card ids). */
  firings: RuleFiring[];
  /** Normalized battle events (id, turn, raw line, effects) in server order. */
  events: BattleEvent[];
}

/** Replay one raw battle log through the deterministic coach pipeline. */
export function replayFixture(
  log: string,
  format: string = 'gen9monotype',
  player: 'p1' | 'p2' = 'p1',
): ReplayResult {
  const engine = new CoachEngine(format, player);
  engine.pushLog(log);
  return {
    ...engine.toResult(),
    firings: engine.getFirings(),
    events: engine.getEvents(),
  };
}

export function countRuleFirings(firings: readonly RuleFiring[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const firing of firings) {
    counts[firing.ruleId] = (counts[firing.ruleId] ?? 0) + 1;
  }
  return counts;
}

// Ordered rule registry (contracts/coach-api.md "Rule-id manifest").
// RULE_IDS is the canonical manifest; every id has exactly one RuleDefinition. The engine
// dispatches parsed battle lines to these rules in server order (manifest order within a line).

import { ABILITY_RULES } from './ability';
import { BOOST_RULES } from './boost';
import { END_RULES } from './end';
import { FAINT_RULES } from './faint';
import { FIELD_RULES } from './field';
import { GENERIC_RULES } from './generic';
import { ITEM_RULES } from './item';
import { MOVE_RULES } from './move';
import { RESIDUAL_RULES } from './residual';
import { STATUS_RULES } from './status';
import { SWITCH_RULES } from './switch';
import { TURN_RULES } from './turn';
import type { RuleDefinition, RuleId } from './types';

export {
  parseIdent,
  parseLine,
  parseHpCondition,
  parseEffectPrefix,
  effectArgName,
} from './normalize';
export type { RuleContext, RuleDefinition, RuleFiring, RuleId, LineData } from './types';

/** Canonical rule-id manifest from contracts/coach-api.md. */
export const RULE_IDS: readonly RuleId[] = Object.freeze([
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
] as const);

const ALL_RULES: RuleDefinition[] = [
  ...MOVE_RULES,
  ...ABILITY_RULES,
  ...ITEM_RULES,
  ...BOOST_RULES,
  ...FIELD_RULES,
  ...STATUS_RULES,
  ...RESIDUAL_RULES,
  ...SWITCH_RULES,
  ...FAINT_RULES,
  ...TURN_RULES,
  ...END_RULES,
  ...GENERIC_RULES,
];

function buildRegistry(): Record<RuleId, RuleDefinition> {
  const byId = new Map<RuleId, RuleDefinition>();
  for (const rule of ALL_RULES) {
    if (byId.has(rule.id)) {
      throw new Error(`Duplicate rule registration for ${rule.id}`);
    }
    byId.set(rule.id, rule);
  }
  for (const id of RULE_IDS) {
    if (!byId.has(id)) {
      throw new Error(`Rule id ${id} in RULE_IDS has no registered rule`);
    }
  }
  for (const id of byId.keys()) {
    if (!RULE_IDS.includes(id)) {
      throw new Error(`Rule ${id} is registered but missing from RULE_IDS`);
    }
  }
  const registry = {} as Record<RuleId, RuleDefinition>;
  for (const id of RULE_IDS) {
    registry[id] = byId.get(id)!;
  }
  return registry;
}

/** One registered rule per canonical rule id, in manifest order. */
export const RULES: Readonly<Record<RuleId, RuleDefinition>> = Object.freeze(buildRegistry());

export function getRule(id: RuleId): RuleDefinition {
  return RULES[id];
}

export function ruleIds(): RuleId[] {
  return [...RULE_IDS];
}

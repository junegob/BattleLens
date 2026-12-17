// Coach package entry point: deterministic retrospective explanation pipeline and session API
// (contracts/coach-api.md).

import { CoachEngine } from './rules/engine';
import type { CoachCard, CoachInput, CoachResult } from './cards/types';

export function explainBattle(input: CoachInput): CoachResult {
  if (!input || typeof input.log !== 'string') {
    throw new Error('explainBattle requires a raw battle log string');
  }
  const engine = new CoachEngine(input.format ?? 'gen9monotype');
  engine.pushLog(input.log);
  return engine.toResult();
}

export interface CoachSession {
  pushServerMessage(rawMessage: string): CoachCard[];
  getProjection(): CoachResult['battle'];
  getLog(): string;
}

/** Incremental API used during a live battle. Only processes new server messages. */
export function createCoachSession(_format: 'gen9monotype'): CoachSession {
  const engine = new CoachEngine(_format);
  return {
    pushServerMessage: (rawMessage: string) => engine.pushServerMessage(rawMessage),
    getProjection: () => engine.getProjection(),
    getLog: () => engine.getLog(),
  };
}

export { CoachEngine } from './rules/engine';
export { RULE_IDS, RULES, getRule, ruleIds, parseLine, parseIdent } from './rules/registry';
export type { RuleFiring, RuleId, RuleDefinition } from './rules/types';
export {
  buildReferenceEntry,
  buildReferenceEntries,
  getReferenceEntryById,
  referenceRef,
} from './reference/entries';
export type {
  CardCategory,
  CardClaim,
  ClaimGrounding,
  CoachCard,
  CoachInput,
  CoachResult,
  ReferenceEntry,
  TurnGroup,
} from './cards/types';
export type {
  ActivePokemon,
  BattleEvent,
  BattleProjection,
  BattleStateProjection,
  DataVersion,
  DetailItem,
  ParsedEventPayload,
  ReferenceEntryKind,
  ReferenceEntryRef,
  ReportedEffect,
  SideRef,
  Stat,
  TimerState,
} from './protocol/types';

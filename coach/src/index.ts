// Coach package entry point: deterministic retrospective explanation pipeline and session API
// (contracts/coach-api.md).

import { CoachEngine } from './rules/engine';
import type { CoachCard, CoachInput, CoachResult, ReferenceEntry } from './cards/types';
import type { BattleEvent } from './protocol/types';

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
  getEvents(): BattleEvent[];
  getCards(): CoachCard[];
  getReferenceEntries(): ReferenceEntry[];
}

/** Incremental API used during a live battle. Only processes new server messages. */
export function createCoachSession(
  format: string = 'gen9monotype',
  player: 'p1' | 'p2' = 'p1',
  playerName?: string,
): CoachSession {
  const engine = new CoachEngine(format, player, playerName);
  return {
    pushServerMessage: (rawMessage: string) => engine.pushServerMessage(rawMessage),
    getProjection: () => engine.getProjection(),
    getLog: () => engine.getLog(),
    getEvents: () => engine.getEvents(),
    getCards: () => engine.getCards(),
    getReferenceEntries: () => engine.getReferenceEntries(),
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
export { computeTeamStudy } from './study/team-study';
export type {
  TeamStudyDefensiveEntry,
  TeamStudyLabel,
  TeamStudyMemberInput,
  TeamStudyOffensiveEntry,
  TeamStudyOffensiveHit,
  TeamStudyTeamInput,
  TeamStudyView,
} from './study/team-study';
export type {
  ActivePokemon,
  BattleEvent,
  OwnPokemonDetails,
  BattleProjection,
  BattleStateProjection,
  DataVersion,
  DetailItem,
  ParsedEventPayload,
  PartyPokemon,
  ReferenceEntryKind,
  ReferenceEntryRef,
  ReportedEffect,
  SideRef,
  Stat,
  TimerState,
} from './protocol/types';

// Internal rule-engine contracts shared by the registry, rule families, and engine.

import type { CardDraft, CardSide, Contribution } from '../cards/compose';
import type { CardCategory } from '../cards/types';
import type { BattleEvent, BattleProjection, SideRef } from '../protocol/types';

/** Canonical rule ids (contracts/coach-api.md "Rule-id manifest"). */
export type RuleId =
  | 'move.damage'
  | 'move.status'
  | 'move.boost'
  | 'move.fail'
  | 'move.immune'
  | 'move.miss'
  | 'move.protect'
  | 'ability.trigger'
  | 'item.trigger'
  | 'boost.change'
  | 'field.weather'
  | 'field.terrain'
  | 'field.hazard'
  | 'field.screen'
  | 'field.tailwind'
  | 'status.change'
  | 'residual.endturn'
  | 'switch.in'
  | 'faint'
  | 'turn.start'
  | 'battle.end'
  | 'generic.fallback';

export type SideId = 'p1' | 'p2';

export interface LineData {
  raw: string;
  /** Empty for non-protocol lines. */
  cmd: string;
  /** Arguments after the command (protocol args[1..]). */
  args: string[];
  kw: Record<string, unknown>;
  from: string | null;
  of: string | null;
}

export interface MoveActionInfo {
  kind: 'move';
  draft: CardDraft;
  actorIdent: string;
  moveName: string;
  moveId: string;
  /** Actual move type resolved at use time (accounts for weather/forme/anim/type changes). */
  moveType: string;
  targetIdent: string | null;
}

export interface SwitchActionInfo {
  kind: 'switch' | 'drag' | 'replace';
  draft: CardDraft;
  ident: string;
}

export interface CantActionInfo {
  kind: 'cant';
  draft: CardDraft;
  ident: string;
}

export type ActionInfo = MoveActionInfo | SwitchActionInfo | CantActionInfo;

export interface TriggerInfo {
  kind: 'ability' | 'item';
  sideId: SideId;
  nameId: string;
  name: string;
  draft: CardDraft;
}

export interface CardSpec {
  ruleId: RuleId | null;
  /** Optional id key when ruleId is null or to distinguish multiple cards on one event. */
  key?: string;
  category: CardCategory;
  side: CardSide;
  title: string;
  summaryBase: string;
  eventIds?: string[];
  rawMessage?: string | null;
}

export interface HpChange {
  ident: string;
  kind: 'damage' | 'heal' | 'sethp';
  before: number;
  after: number;
  max: number;
  amount: number;
  percentAfter: number;
}

export interface RuleContext {
  readonly ruleId: RuleId;
  readonly event: BattleEvent;
  readonly line: LineData;
  readonly turn: number;
  readonly selfSide: SideId;
  readonly players: { p1: string | null; p2: string | null };
  readonly projection: BattleProjection;
  readonly residual: boolean;
  readonly action: ActionInfo | null;
  readonly trigger: TriggerInfo | null;
  readonly hpChange: HpChange | null;
  /** Server `-message` text pending for the next battle end (forfeit/timeout/etc.), if any. */
  readonly pendingReason: string | null;

  sideOf(ident: string): SideRef | null;
  sideIdOf(ident: string): SideId | null;
  /** Current defending types for an active slot, tracking Protean/type changes and Roost. */
  typesOf(ident: string): string[];
  displayName(ident: string): string;
  subject(ident: string): string;
  subjectRef(ref: SideRef): string;
  hpState(ident: string): { hp: number; hpMax: number; percent: number } | null;
  stage(stat: string, ident: string): number;
  lastMoveName(): string | null;
  lastKnockoutCause(ident: string): string | null;

  createCard(spec: CardSpec): CardDraft;
  setAction(action: ActionInfo): void;
  beginTrigger(info: TriggerInfo): void;
  contributeAction(contribution: Contribution): void;
  contributeTrigger(contribution: Contribution): void;
  contributeBoth(contribution: Contribution): void;
  consume(): void;
  wasConsumed(): boolean;
  generateCardId(ruleIdOrKey: string): string;
}

export interface RuleDefinition {
  id: RuleId;
  /** Plain-language trigger description matching the canonical manifest. */
  description: string;
  matches(ctx: RuleContext): boolean;
  apply(ctx: RuleContext): void;
}

export interface RuleFiring {
  ruleId: RuleId;
  eventId: string;
  turn: number;
  cardIds: string[];
}

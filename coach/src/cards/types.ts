// Coach Card, claim, and reference entry types matching data-model.md.

import type {
  DataVersion,
  DetailItem,
  ReferenceEntryKind,
  ReferenceEntryRef,
} from '../protocol/types';

export type CardCategory =
  | 'move'
  | 'ability'
  | 'item'
  | 'field'
  | 'status'
  | 'boost'
  | 'switch'
  | 'faint'
  | 'turn'
  | 'end'
  | 'notice'
  | 'generic';

export type ClaimGrounding = 'server' | 'dex' | 'inferred';

export interface CardClaim {
  text: string;
  groundedIn: ClaimGrounding;
  sourceEventIds: string[];
  detail: string | null;
}

export interface CoachCard {
  id: string;
  eventIds: string[];
  turn: number;
  title: string;
  summary: string;
  detail: DetailItem[];
  claims: CardClaim[];
  inferred: boolean;
  references: ReferenceEntryRef[];
  category: CardCategory;
  rawMessage: string | null;
  side: 'self' | 'opponent' | 'field';
}

export interface ReferenceEntry {
  id: string;
  kind: ReferenceEntryKind;
  name: string;
  description: string;
  properties: Record<string, string | number>;
  dataVersion: DataVersion;
}

export interface TurnGroup {
  turn: number;
  cards: CoachCard[];
}

export interface CoachInput {
  /** Full or incremental raw battle log text as sent by the server for this player's session. */
  log: string;
  /** Showdown format id (for example gen9ou or gen9monotype); the coach rules are format-generic. */
  format: string;
}

export interface CoachResult {
  battle: import('../protocol/types').BattleProjection;
  cards: CoachCard[];
  turns: TurnGroup[];
  referenceEntries: ReferenceEntry[];
}

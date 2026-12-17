// Summary-first card composer: drafts accumulate ordered contributions and finalize into
// schema-exact CoachCard objects (data-model.md CoachCard / CardClaim).

import type { DetailItem, ReferenceEntryRef } from '../protocol/types';
import type { CardCategory, CardClaim, CoachCard, TurnGroup } from './types';

export type CardSide = 'self' | 'opponent' | 'field';

export interface CardDraftInit {
  /** Deterministic id; engine supplies `card-<rule-or-kind>-<first-event-id>`. */
  id: string;
  category: CardCategory;
  side: CardSide;
  title: string;
  /** Leading summary clause without trailing punctuation. */
  summaryBase: string;
  turn: number;
  eventIds: string[];
  rawMessage?: string | null;
}

export interface Contribution {
  /** Clause appended to the summary sentence after a semicolon (no trailing period). */
  clause?: string | null;
  detail?: DetailItem[];
  claims?: CardClaim[];
  refs?: Array<ReferenceEntryRef | null>;
  inferred?: boolean;
  eventId?: string;
}

function stripTrailingPunctuation(text: string): string {
  return text.trim().replace(/[.;,\s]+$/g, '');
}

/** Compose the single summary sentence: base clause + appended clauses, one final period. */
export function composeSummary(summaryBase: string, clauses: readonly string[]): string {
  const base = stripTrailingPunctuation(summaryBase);
  const parts = clauses.map(stripTrailingPunctuation).filter((clause) => clause.length > 0);
  if (parts.length === 0) return `${base}.`;
  return `${base}; ${parts.join('; ')}.`;
}

/**
 * Mutable draft used while folding a server line/cluster into one card. Every mutation is
 * deterministic and order-preserving; `toCard()` returns a schema-exact snapshot.
 */
export class CardDraft {
  readonly id: string;
  readonly category: CardCategory;
  readonly side: CardSide;
  readonly title: string;
  readonly turn: number;
  readonly summaryBase: string;
  rawMessage: string | null;
  inferred = false;
  revision = 0;

  private readonly clauses: string[] = [];
  private readonly detailItems: DetailItem[] = [];
  private readonly cardClaims: CardClaim[] = [];
  private readonly refs: ReferenceEntryRef[] = [];
  private readonly eventIdList: string[] = [];

  constructor(init: CardDraftInit) {
    this.id = init.id;
    this.category = init.category;
    this.side = init.side;
    this.title = init.title;
    this.turn = init.turn;
    this.summaryBase = init.summaryBase;
    this.rawMessage = init.rawMessage ?? null;
    for (const id of init.eventIds) this.addEventId(id);
  }

  get summary(): string {
    return composeSummary(this.summaryBase, this.clauses);
  }

  get eventIds(): string[] {
    return [...this.eventIdList];
  }

  getDetail(): DetailItem[] {
    return this.detailItems.map((item) => ({ ...item }));
  }

  getClaims(): CardClaim[] {
    return this.cardClaims.map((claim) => ({
      ...claim,
      sourceEventIds: [...claim.sourceEventIds],
    }));
  }

  getRefs(): ReferenceEntryRef[] {
    return this.refs.map((ref) => ({ ...ref }));
  }

  addClause(clause: string | null | undefined): void {
    if (!clause) return;
    const clean = stripTrailingPunctuation(clause);
    if (!clean) return;
    const existing = this.clauses[this.clauses.length - 1];
    if (existing === clean) return;
    this.clauses.push(clean);
    this.touch();
  }

  addDetail(...items: DetailItem[]): void {
    for (const item of items) {
      this.detailItems.push({ ...item });
    }
    if (items.length > 0) this.touch();
  }

  addClaim(claim: CardClaim): void {
    const sourceEventIds =
      claim.sourceEventIds.length > 0 ? [...claim.sourceEventIds] : [...this.eventIdList];
    const duplicate = this.cardClaims.some(
      (existing) =>
        existing.text === claim.text &&
        existing.groundedIn === claim.groundedIn &&
        existing.detail === claim.detail,
    );
    if (duplicate) return;
    if (claim.groundedIn === 'inferred') this.inferred = true;
    this.cardClaims.push({
      text: claim.text,
      groundedIn: claim.groundedIn,
      sourceEventIds,
      detail: claim.detail,
    });
    this.touch();
  }

  addRef(ref: ReferenceEntryRef | null | undefined): void {
    if (!ref) return;
    if (this.refs.some((existing) => existing.entryId === ref.entryId)) return;
    this.refs.push({ ...ref });
    this.touch();
  }

  addEventId(eventId: string | null | undefined): void {
    if (!eventId) return;
    if (this.eventIdList.includes(eventId)) return;
    this.eventIdList.push(eventId);
    this.touch();
  }

  markInferred(): void {
    if (!this.inferred) {
      this.inferred = true;
      this.touch();
    }
  }

  apply(contribution: Contribution): void {
    if (contribution.eventId) this.addEventId(contribution.eventId);
    if (contribution.clause) this.addClause(contribution.clause);
    if (contribution.detail && contribution.detail.length > 0) {
      this.addDetail(...contribution.detail);
    }
    if (contribution.claims) {
      for (const claim of contribution.claims) this.addClaim(claim);
    }
    if (contribution.refs) {
      for (const ref of contribution.refs) this.addRef(ref ?? undefined);
    }
    if (contribution.inferred) this.markInferred();
  }

  toCard(): CoachCard {
    return {
      id: this.id,
      eventIds: this.eventIds,
      turn: this.turn,
      title: this.title,
      summary: this.summary,
      detail: this.getDetail(),
      claims: this.getClaims(),
      inferred: this.inferred || this.cardClaims.some((c) => c.groundedIn === 'inferred'),
      references: this.getRefs(),
      category: this.category,
      rawMessage: this.rawMessage,
      side: this.side,
    };
  }

  private touch(): void {
    this.revision += 1;
  }
}

/** Group cards by turn in first-appearance order, preserving card order inside each turn. */
export function groupCardsByTurn(cards: readonly CoachCard[]): TurnGroup[] {
  const groups = new Map<number, CoachCard[]>();
  for (const card of cards) {
    const existing = groups.get(card.turn);
    if (existing) existing.push(card);
    else groups.set(card.turn, [card]);
  }
  return [...groups.entries()].map(([turn, turnCards]) => ({ turn, cards: turnCards }));
}

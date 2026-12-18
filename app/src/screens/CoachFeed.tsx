import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import type {
  CardCategory,
  CardClaim,
  CoachCard,
  ReferenceEntry,
} from '../../../coach/src/cards/types';
import { InlineReferenceText } from '../components/InlineReferenceText';
import { ReferenceCard } from '../components/ReferenceCard';
import { settingsStore, type SettingsStore } from '../state/settings';

export interface CoachFeedProps {
  cards: CoachCard[];
  referenceEntries?: ReferenceEntry[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  /** Injectable settings store (defaults to the shared app settings store). */
  settings?: SettingsStore;
  /** Optional turn to scroll to (works for both plain and virtualized feeds). */
  scrollToTurn?: number | null;
}

const SIDE_LABEL: Record<CoachCard['side'], string> = {
  self: 'You',
  opponent: 'Opponent',
  field: 'Field',
};

const CATEGORY_LABEL: Record<CardCategory, string> = {
  move: 'Move',
  ability: 'Ability',
  item: 'Item',
  field: 'Field',
  status: 'Status',
  boost: 'Stat stage',
  switch: 'Switch',
  faint: 'Faint',
  turn: 'Turn',
  end: 'Battle end',
  generic: 'Unclassified',
};

const GROUNDING_LABEL: Record<CardClaim['groundedIn'], string> = {
  server: 'Server',
  dex: 'Dex',
  inferred: 'Inferred',
};

const TURN_ROW_HEIGHT = 40;
const CARD_ROW_HEIGHT = 148;
const VIRTUAL_THRESHOLD_ROWS = 60;
const VIEWPORT_HEIGHT = 600;
const OVERSCAN_ROWS = 3;

export type FeedRow =
  { kind: 'turn'; turn: number; key: string } | { kind: 'card'; card: CoachCard; key: string };

/** Flatten cards into turn-heading rows and card rows, grouped by turn in feed order. */
export function buildFeedRows(cards: readonly CoachCard[]): FeedRow[] {
  const rows: FeedRow[] = [];
  let currentTurn: number | null = null;
  for (const card of cards) {
    if (card.turn !== currentTurn) {
      currentTurn = card.turn;
      rows.push({ kind: 'turn', turn: card.turn, key: `turn-${card.turn}` });
    }
    rows.push({ kind: 'card', card, key: `card-${card.id}` });
  }
  return rows;
}

export function turnHeading(turn: number): string {
  return turn === 0 ? 'Start of battle' : `Turn ${turn}`;
}

function rowHeight(row: FeedRow): number {
  return row.kind === 'turn' ? TURN_ROW_HEIGHT : CARD_ROW_HEIGHT;
}

interface CoachCardViewProps {
  card: CoachCard;
  entriesById: Map<string, ReferenceEntry>;
}

function isRawServerLine(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.trim().startsWith('|');
}

export function CoachCardView({ card, entriesById }: CoachCardViewProps) {
  const detailItems = card.detail.filter(
    (item) => item.label !== 'Server message' && !isRawServerLine(item.value),
  );
  const hasSecondary = detailItems.length > 0 || card.claims.length > 0;
  const titleId = `${card.id}-title`;
  const inlineRefProps = {
    references: card.references,
    entriesById,
  };
  return (
    <article
      class={`coach-card coach-card-${card.category}${card.inferred ? ' is-inferred' : ''}`}
      data-card-id={card.id}
      data-category={card.category}
      data-side={card.side}
      aria-labelledby={titleId}
    >
      <header class="coach-card-header">
        <h4 class="coach-card-title" id={titleId}>
          <InlineReferenceText
            text={card.title}
            idPrefix={`${card.id}-title`}
            {...inlineRefProps}
          />
        </h4>
        <span class="coach-card-badges">
          <span class="badge badge-side">{SIDE_LABEL[card.side]}</span>
          <span class="badge badge-category">{CATEGORY_LABEL[card.category]}</span>
          {card.inferred && <span class="badge badge-inferred">Inferred</span>}
        </span>
      </header>
      <p class="coach-card-summary">
        <InlineReferenceText
          text={card.summary}
          idPrefix={`${card.id}-summary`}
          {...inlineRefProps}
        />
      </p>
      {hasSecondary && (
        <details class="coach-card-details">
          <summary>Details</summary>
          {detailItems.length > 0 && (
            <dl class="coach-card-detail-list">
              {detailItems.map((item, index) => (
                <div class="coach-detail-row" data-kind={item.kind} key={`${item.label}-${index}`}>
                  <dt>{item.label}</dt>
                  <dd>
                    <InlineReferenceText
                      text={item.value}
                      idPrefix={`${card.id}-detail-${index}`}
                      {...inlineRefProps}
                    />
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {card.claims.length > 0 && (
            <ul class="coach-card-claims">
              {card.claims.map((claim, index) => (
                <li
                  class="coach-claim"
                  data-grounding={claim.groundedIn}
                  key={`${claim.text}-${index}`}
                >
                  <span class={`badge badge-grounding badge-${claim.groundedIn}`}>
                    {GROUNDING_LABEL[claim.groundedIn]}
                  </span>{' '}
                  <span class="coach-claim-text">
                    <InlineReferenceText
                      text={claim.text}
                      idPrefix={`${card.id}-claim-${index}`}
                      {...inlineRefProps}
                    />
                  </span>
                  {claim.detail && !isRawServerLine(claim.detail) && (
                    <span class="coach-claim-detail">
                      {' — '}
                      <InlineReferenceText
                        text={claim.detail}
                        idPrefix={`${card.id}-claim-detail-${index}`}
                        {...inlineRefProps}
                      />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
    </article>
  );
}

interface FeedRowsViewProps {
  rows: FeedRow[];
  entriesById: Map<string, ReferenceEntry>;
  scrollToTurn?: number | null;
}

function FeedRowsView({ rows, entriesById, scrollToTurn = null }: FeedRowsViewProps) {
  const virtualize = rows.length > VIRTUAL_THRESHOLD_ROWS;
  const [scrollTop, setScrollTop] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  const { offsets, totalHeight } = useMemo(() => {
    const nextOffsets: number[] = [];
    let running = 0;
    for (const row of rows) {
      nextOffsets.push(running);
      running += rowHeight(row);
    }
    return { offsets: nextOffsets, totalHeight: running };
  }, [rows]);

  useEffect(() => {
    if (scrollToTurn === null || scrollToTurn === undefined) return;
    if (virtualize) {
      const rowIndex = rows.findIndex((row) => row.kind === 'turn' && row.turn === scrollToTurn);
      if (rowIndex < 0) return;
      const maxScroll = Math.max(0, totalHeight - VIEWPORT_HEIGHT);
      const targetTop = Math.min(offsets[rowIndex] ?? 0, maxScroll);
      setScrollTop(targetTop);
      if (scrollRef.current) scrollRef.current.scrollTop = targetTop;
      return;
    }
    const target = scrollRef.current?.querySelector(`[data-turn="${scrollToTurn}"]`);
    if (target && typeof (target as HTMLElement).scrollIntoView === 'function') {
      (target as HTMLElement).scrollIntoView({ block: 'start' });
    }
  }, [scrollToTurn, virtualize, rows, offsets, totalHeight]);

  if (!virtualize) {
    const groups: Array<{ turn: number; cards: CoachCard[] }> = [];
    for (const row of rows) {
      if (row.kind === 'turn') {
        groups.push({ turn: row.turn, cards: [] });
      } else if (groups.length > 0) {
        groups[groups.length - 1]!.cards.push(row.card);
      }
    }
    return (
      <div class="coach-feed-list" data-virtualized="false" ref={scrollRef}>
        {groups.map((group) => (
          <section
            class="coach-turn-group"
            data-turn={group.turn}
            aria-labelledby={`coach-turn-${group.turn}`}
            key={group.turn}
          >
            <h3 class="coach-turn-heading" id={`coach-turn-${group.turn}`}>
              {turnHeading(group.turn)}
            </h3>
            <ol class="coach-card-list">
              {group.cards.map((card) => (
                <li class="coach-card-item" key={card.id}>
                  <CoachCardView card={card} entriesById={entriesById} />
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    );
  }

  const maxScroll = Math.max(0, totalHeight - VIEWPORT_HEIGHT);
  const windowTop = Math.min(Math.max(0, scrollTop), maxScroll);
  const foundStart = offsets.findIndex(
    (offset, index) => offset + rowHeight(rows[index]!) > windowTop,
  );
  const start = foundStart === -1 ? Math.max(0, rows.length - 1) : foundStart;
  let end = rows.length;
  for (let index = start; index < rows.length; index += 1) {
    if (offsets[index]! > windowTop + VIEWPORT_HEIGHT) {
      end = index;
      break;
    }
  }
  const visibleStart = Math.max(0, start - OVERSCAN_ROWS);
  const visibleEnd = Math.min(rows.length, end + OVERSCAN_ROWS);

  return (
    <div
      class="coach-feed-scroll"
      data-virtualized="true"
      data-total-rows={rows.length}
      role="region"
      aria-label="Battle Log entries"
      ref={scrollRef}
      tabIndex={0}
      style={{ maxHeight: `${VIEWPORT_HEIGHT}px`, overflowY: 'auto', position: 'relative' }}
      onScroll={(event) => {
        setScrollTop((event.currentTarget as HTMLElement).scrollTop);
      }}
    >
      <div class="coach-feed-spacer" style={{ height: `${totalHeight}px`, position: 'relative' }}>
        {rows.slice(visibleStart, visibleEnd).map((row, index) => {
          const rowIndex = visibleStart + index;
          const top = offsets[rowIndex] ?? 0;
          const height = rowHeight(row);
          return (
            <div
              class="coach-virtual-row"
              key={row.key}
              data-row-kind={row.kind}
              style={{
                position: 'absolute',
                top: `${top}px`,
                left: 0,
                right: 0,
                minHeight: `${height}px`,
              }}
            >
              {row.kind === 'turn' ? (
                <h3 class="coach-turn-heading">{turnHeading(row.turn)}</h3>
              ) : (
                <CoachCardView card={row.card} entriesById={entriesById} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Coach feed UI (FR-023-FR-028, FR-045):
 * turn-grouped auto-appended cards, summary-first with expandable detail, visible
 * "Inferred"/"Estimated" badge, reference tooltips, hide/reopen persisted via Settings,
 * and virtualized rendering for 300+ turn battles.
 */
export function CoachFeed({
  cards,
  referenceEntries = [],
  loading = false,
  error = null,
  onRetry,
  settings = settingsStore,
  scrollToTurn = null,
}: CoachFeedProps) {
  const [visible, setVisible] = useState<boolean>(() => settings.get().coachFeedVisible);

  useEffect(() => {
    setVisible(settings.get().coachFeedVisible);
    return settings.subscribe((next) => setVisible(next.coachFeedVisible));
  }, [settings]);

  const entriesById = useMemo(() => {
    const map = new Map<string, ReferenceEntry>();
    for (const entry of referenceEntries) map.set(entry.id, entry);
    return map;
  }, [referenceEntries]);

  const rows = useMemo(() => buildFeedRows(cards), [cards]);

  const toggleVisible = () => {
    const next = !visible;
    setVisible(next);
    void settings.update({ coachFeedVisible: next }).catch(() => {
      // Keep the optimistic local state if persistence is unavailable in a preview context.
    });
  };

  return (
    <section class="coach-feed" aria-label="Battle Log">
      <header class="coach-feed-header">
        <h3 class="coach-feed-heading">Battle Log</h3>
        <button
          type="button"
          class="button coach-feed-toggle"
          aria-expanded={visible}
          aria-controls="coach-feed-body"
          onClick={toggleVisible}
        >
          {visible ? 'Hide battle log' : 'Show battle log'}
        </button>
      </header>

      {loading ? (
        <section class="state-panel state-loading" role="status" aria-live="polite">
          <p class="state-indicator" aria-hidden="true">
            ◌
          </p>
          <p>Loading battle log…</p>
        </section>
      ) : error ? (
        <section class="state-panel state-error" role="alert">
          <h3>Battle log unavailable</h3>
          <p>{error}</p>
          {onRetry && (
            <button type="button" class="button" onClick={onRetry}>
              Try again
            </button>
          )}
        </section>
      ) : !visible ? (
        <p class="coach-feed-hidden-note">
          The battle log is hidden. Use “Show battle log” to reopen it; explanations are still being
          recorded.
        </p>
      ) : (
        <div id="coach-feed-body" class="coach-feed-body">
          {rows.length === 0 ? (
            <section class="state-panel state-empty">
              <h3>No battle log entries yet</h3>
              <p>Explanations will appear here automatically as the battle progresses.</p>
            </section>
          ) : (
            <FeedRowsView rows={rows} entriesById={entriesById} scrollToTurn={scrollToTurn} />
          )}
        </div>
      )}
    </section>
  );
}

export { ReferenceCard };

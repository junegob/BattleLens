import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import type {
  CardCategory,
  CardClaim,
  CoachCard,
  ReferenceEntry,
} from '../../../coach/src/cards/types';
import { Icon } from '../components/Icon';
import { InlineReferenceText } from '../components/InlineReferenceText';
import { ReferenceCard } from '../components/ReferenceCard';
import { settingsStore, type SettingsStore } from '../state/settings';

export type CoachFeedViewMode = 'paged' | 'scrollable';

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
  /** Default layout: one turn per page, or a single scrollable list. */
  defaultViewMode?: CoachFeedViewMode;
  /** Follow new entries by moving to the last page or scrolling to the bottom. */
  autoFollow?: boolean;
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
  notice: 'Notice',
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

interface TurnCardGroup {
  turn: number;
  cards: CoachCard[];
}

function groupCardsByTurn(cards: readonly CoachCard[]): TurnCardGroup[] {
  const groups: TurnCardGroup[] = [];
  for (const card of cards) {
    const last = groups[groups.length - 1];
    if (!last || last.turn !== card.turn) {
      groups.push({ turn: card.turn, cards: [card] });
    } else {
      last.cards.push(card);
    }
  }
  return groups;
}

function isTurnStartCard(card: CoachCard): boolean {
  return card.category === 'turn' && /^Turn \d+$/.test(card.title);
}

function visibleBattleLogCards(cards: readonly CoachCard[]): CoachCard[] {
  return cards.filter((card) => !isTurnStartCard(card));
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
  const noticeText =
    card.category === 'notice'
      ? (card.claims.find((claim) => claim.groundedIn === 'server' && claim.detail)?.detail ??
        card.summary)
      : card.summary;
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
          text={noticeText}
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
  autoFollow: boolean;
  followKey: string;
}

function FeedRowsView({
  rows,
  entriesById,
  scrollToTurn = null,
  autoFollow,
  followKey,
}: FeedRowsViewProps) {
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
    if (!autoFollow) return;
    if (virtualize) {
      const maxScroll = Math.max(0, totalHeight - VIEWPORT_HEIGHT);
      setScrollTop(maxScroll);
      if (scrollRef.current) scrollRef.current.scrollTop = maxScroll;
      return;
    }
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [autoFollow, followKey, virtualize, totalHeight]);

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
    const groups: TurnCardGroup[] = [];
    for (const row of rows) {
      if (row.kind === 'turn') {
        groups.push({ turn: row.turn, cards: [] });
      } else if (groups.length > 0) {
        groups[groups.length - 1]!.cards.push(row.card);
      }
    }
    return (
      <div
        class="coach-feed-scroll"
        data-virtualized="false"
        role="region"
        aria-label="Battle Log entries"
        ref={scrollRef}
        tabIndex={0}
        style={{ height: `${VIEWPORT_HEIGHT}px`, overflowY: 'auto' }}
      >
        <div class="coach-feed-list">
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
      style={{ height: `${VIEWPORT_HEIGHT}px`, overflowY: 'auto', position: 'relative' }}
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
  defaultViewMode = 'paged',
  autoFollow = true,
}: CoachFeedProps) {
  const [visible, setVisible] = useState<boolean>(() => settings.get().coachFeedVisible);
  const displayCards = useMemo(() => visibleBattleLogCards(cards), [cards]);
  const groups = useMemo(() => groupCardsByTurn(displayCards), [displayCards]);
  const [viewMode, setViewMode] = useState<CoachFeedViewMode>(defaultViewMode);
  const [pageIndex, setPageIndex] = useState(() => Math.max(0, groups.length - 1));
  const pagedScrollRef = useRef<HTMLDivElement>(null);
  const followScrollRef = useRef(false);
  const latestSignature =
    displayCards.length > 0
      ? `${displayCards.length}:${displayCards[displayCards.length - 1]!.id}:${displayCards[displayCards.length - 1]!.turn}`
      : '';

  useEffect(() => {
    setVisible(settings.get().coachFeedVisible);
    return settings.subscribe((next) => setVisible(next.coachFeedVisible));
  }, [settings]);

  useEffect(() => {
    if (!autoFollow || groups.length === 0) return;
    followScrollRef.current = true;
    if (viewMode === 'paged') {
      setPageIndex(groups.length - 1);
    }
  }, [autoFollow, groups.length, latestSignature, viewMode]);

  useEffect(() => {
    if (viewMode !== 'paged' || !followScrollRef.current) return;
    followScrollRef.current = false;
    const scroller = pagedScrollRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [pageIndex, latestSignature, viewMode]);

  useEffect(() => {
    if (scrollToTurn === null || scrollToTurn === undefined) return;
    if (viewMode !== 'paged') return;
    const index = groups.findIndex((group) => group.turn === scrollToTurn);
    if (index >= 0) setPageIndex(index);
  }, [scrollToTurn, viewMode, groups]);

  const entriesById = useMemo(() => {
    const map = new Map<string, ReferenceEntry>();
    for (const entry of referenceEntries) map.set(entry.id, entry);
    return map;
  }, [referenceEntries]);

  const rows = useMemo(() => buildFeedRows(displayCards), [displayCards]);

  const toggleVisible = () => {
    const next = !visible;
    setVisible(next);
    void settings.update({ coachFeedVisible: next }).catch(() => {
      // Keep the optimistic local state if persistence is unavailable in a preview context.
    });
  };

  const toggleViewMode = () => {
    const next: CoachFeedViewMode = viewMode === 'paged' ? 'scrollable' : 'paged';
    setViewMode(next);
    if (next === 'paged') {
      if (autoFollow || scrollToTurn === null || scrollToTurn === undefined) {
        followScrollRef.current = autoFollow;
        setPageIndex(Math.max(0, groups.length - 1));
      }
    }
  };

  const safePageIndex = Math.min(pageIndex, Math.max(0, groups.length - 1));
  const activeGroup = groups[safePageIndex] ?? null;

  return (
    <section class="coach-feed" aria-label="Battle Log">
      <header class="coach-feed-header">
        <h3 class="coach-feed-heading">Battle Log</h3>
        <div class="coach-feed-actions">
          {visible && !loading && !error && rows.length > 0 && (
            <button
              type="button"
              class="button button-small coach-feed-icon-button coach-feed-view-toggle"
              aria-pressed={viewMode === 'scrollable'}
              aria-label={viewMode === 'scrollable' ? 'Turn pages view' : 'Scrollable view'}
              title={viewMode === 'scrollable' ? 'Turn pages view' : 'Scrollable view'}
              onClick={toggleViewMode}
            >
              <Icon
                name={viewMode === 'scrollable' ? 'book' : 'arrow-down'}
                class="coach-feed-control-icon"
              />
            </button>
          )}
          <button
            type="button"
            class="button button-small coach-feed-icon-button coach-feed-toggle"
            aria-label={visible ? 'Hide battle log' : 'Show battle log'}
            title={visible ? 'Hide battle log' : 'Show battle log'}
            aria-expanded={visible}
            aria-controls="coach-feed-body"
            onClick={toggleVisible}
          >
            <Icon name={visible ? 'eye' : 'eye-off'} class="coach-feed-control-icon" />
          </button>
        </div>
      </header>

      {loading ? (
        <section class="state-panel state-loading" role="status" aria-live="polite">
          <p class="state-indicator" aria-hidden="true">
            ?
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
          The battle log is hidden. Use "Show battle log" to reopen it; explanations are still being
          recorded.
        </p>
      ) : (
        <div id="coach-feed-body" class="coach-feed-body">
          {rows.length === 0 ? (
            <section class="state-panel state-empty">
              <h3>No battle log entries yet</h3>
              <p>Explanations will appear here automatically as the battle progresses.</p>
            </section>
          ) : viewMode === 'paged' ? (
            <div class="coach-feed-paged" data-view="paged">
              {activeGroup && (
                <div
                  class="coach-feed-scroll coach-feed-page-scroll"
                  data-virtualized="false"
                  data-paged="true"
                  role="region"
                  aria-label="Battle Log entries"
                  ref={pagedScrollRef}
                  tabIndex={0}
                  style={{ height: `${VIEWPORT_HEIGHT}px`, overflowY: 'auto' }}
                >
                  <section
                    class="coach-turn-group"
                    data-turn={activeGroup.turn}
                    aria-labelledby={`coach-turn-${activeGroup.turn}`}
                    key={activeGroup.turn}
                  >
                    <h3 class="coach-turn-heading" id={`coach-turn-${activeGroup.turn}`}>
                      {turnHeading(activeGroup.turn)}
                    </h3>
                    <ol class="coach-card-list">
                      {activeGroup.cards.map((card) => (
                        <li class="coach-card-item" key={card.id}>
                          <CoachCardView card={card} entriesById={entriesById} />
                        </li>
                      ))}
                    </ol>
                  </section>
                </div>
              )}
              <div class="coach-feed-pager" role="group" aria-label="Battle Log pages">
                <span class="coach-feed-page-status" role="status" aria-live="polite">
                  {activeGroup
                    ? `${turnHeading(activeGroup.turn)} - Page ${safePageIndex + 1} of ${groups.length}`
                    : ''}
                </span>
                <div class="coach-feed-pager-buttons">
                  <button
                    type="button"
                    class="button button-small coach-feed-icon-button coach-feed-page-first"
                    aria-label="First page"
                    title="First page"
                    disabled={safePageIndex <= 0}
                    onClick={() => setPageIndex(0)}
                  >
                    <Icon name="first-page" class="coach-feed-control-icon" />
                  </button>
                  <button
                    type="button"
                    class="button button-small coach-feed-icon-button coach-feed-page-prev"
                    aria-label="Previous page"
                    title="Previous page"
                    disabled={safePageIndex <= 0}
                    onClick={() => setPageIndex((value) => Math.max(0, value - 1))}
                  >
                    <Icon name="arrow-left" class="coach-feed-control-icon" />
                  </button>
                  <button
                    type="button"
                    class="button button-small coach-feed-icon-button coach-feed-page-next"
                    aria-label="Next page"
                    title="Next page"
                    disabled={safePageIndex >= groups.length - 1}
                    onClick={() => setPageIndex((value) => Math.min(groups.length - 1, value + 1))}
                  >
                    <Icon name="arrow-right" class="coach-feed-control-icon" />
                  </button>
                  <button
                    type="button"
                    class="button button-small coach-feed-icon-button coach-feed-page-last"
                    aria-label="Last page"
                    title="Last page"
                    disabled={safePageIndex >= groups.length - 1}
                    onClick={() => setPageIndex(Math.max(0, groups.length - 1))}
                  >
                    <Icon name="last-page" class="coach-feed-control-icon" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <FeedRowsView
              rows={rows}
              entriesById={entriesById}
              scrollToTurn={scrollToTurn}
              autoFollow={autoFollow}
              followKey={latestSignature}
            />
          )}
        </div>
      )}
    </section>
  );
}

export { ReferenceCard };

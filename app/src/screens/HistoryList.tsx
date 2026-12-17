import { useState } from 'preact/hooks';

import { EmptyState, ErrorState, LoadingState } from '../components/States';
import type { BattleHistoryEntry } from '../state/history';

export interface HistoryListProps {
  entries: BattleHistoryEntry[];
  loading?: boolean;
  error?: string | null;
  onOpen: (entryId: string) => void;
  onDelete: (entryId: string) => void | Promise<void>;
  onClearAll: () => void | Promise<void>;
  onRefresh?: () => void | Promise<void>;
  formatDate?: (isoDate: string) => string;
}

export const HISTORY_RESULT_META: Record<
  BattleHistoryEntry['result'],
  { label: string; symbol: string }
> = {
  win: { label: 'Win', symbol: '✓' },
  loss: { label: 'Loss', symbol: '✕' },
  tie: { label: 'Tie', symbol: '—' },
};

/** Format a battle date using the host/Windows locale through Intl.DateTimeFormat defaults. */
export function formatHistoryDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function sortNewestFirst(entries: readonly BattleHistoryEntry[]): BattleHistoryEntry[] {
  return [...entries].sort((left, right) => {
    const leftTime = Date.parse(left.date);
    const rightTime = Date.parse(right.date);
    if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
      return rightTime - leftTime;
    }
    if (left.date !== right.date) return left.date < right.date ? 1 : -1;
    return left.id.localeCompare(right.id);
  });
}

function run(action: (() => void | Promise<void>) | undefined): void {
  if (!action) return;
  try {
    const result = action();
    if (result && typeof (result as Promise<void>).catch === 'function') {
      void (result as Promise<void>).catch(() => {});
    }
  } catch {
    // Errors remain represented in screen state / store error surfaces.
  }
}

/**
 * Battle history list (T077, FR-039-FR-041): chronological newest-first list showing Windows-locale
 * date, format, opponent, result, and team used, with confirmed per-entry delete and clear-all.
 */
export function HistoryList({
  entries,
  loading = false,
  error = null,
  onOpen,
  onDelete,
  onClearAll,
  onRefresh,
  formatDate = formatHistoryDate,
}: HistoryListProps) {
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  if (loading) {
    return <LoadingState label="Loading battle history." />;
  }
  if (error) {
    return (
      <ErrorState
        title="Could not load battle history"
        message={error}
        onRetry={onRefresh ? () => void Promise.resolve(onRefresh()).catch(() => {}) : undefined}
      />
    );
  }

  const sorted = sortNewestFirst(entries);

  return (
    <section class="screen-section history-list-screen" aria-labelledby="history-list-heading">
      <div class="history-list-toolbar">
        <h3 id="history-list-heading" class="section-heading">
          Battle history
        </h3>
        {sorted.length > 0 && !confirmClear && (
          <button
            type="button"
            class="button button-danger"
            onClick={() => {
              setPendingDeleteId(null);
              setConfirmClear(true);
            }}
          >
            Clear all history
          </button>
        )}
      </div>

      {confirmClear && (
        <section
          class="state-panel history-confirm"
          role="alertdialog"
          aria-label="Confirm clear all history"
        >
          <p>
            Clear all history? Every saved battle and its log will be removed. Your teams and
            settings are not changed.
          </p>
          <div class="inline-actions">
            <button
              type="button"
              class="button button-danger"
              onClick={() => {
                setConfirmClear(false);
                run(onClearAll);
              }}
            >
              Confirm clear all
            </button>
            <button type="button" class="button" onClick={() => setConfirmClear(false)}>
              Cancel clear all
            </button>
          </div>
        </section>
      )}

      {sorted.length === 0 ? (
        <EmptyState
          title="No saved battles"
          description="Completed battles are saved locally with their raw log so you can review them offline."
        />
      ) : (
        <ul class="history-list">
          {sorted.map((entry) => {
            const resultMeta = HISTORY_RESULT_META[entry.result];
            const isDeleting = pendingDeleteId === entry.id;
            return (
              <li key={entry.id} class="history-entry" data-entry-id={entry.id}>
                <div class="history-entry-header">
                  <h4 class="history-entry-title">
                    Battle vs {entry.opponent || 'Unknown opponent'}
                  </h4>
                  <span
                    class={`badge history-result history-result-${entry.result}`}
                    data-result={entry.result}
                  >
                    <span aria-hidden="true">{resultMeta.symbol}</span> {resultMeta.label}
                  </span>
                </div>
                <p class="history-entry-meta">
                  <span>
                    Date: <time dateTime={entry.date}>{formatDate(entry.date)}</time>
                  </span>{' '}
                  ·{' '}
                  <span>
                    Format: <strong>{entry.format}</strong>
                  </span>{' '}
                  ·{' '}
                  <span>
                    Opponent: <strong>{entry.opponent || 'Unknown'}</strong>
                  </span>{' '}
                  ·{' '}
                  <span>
                    Result:{' '}
                    <strong>
                      <span aria-hidden="true">{resultMeta.symbol}</span> {resultMeta.label}
                    </strong>
                  </span>{' '}
                  ·{' '}
                  <span>
                    Team used:{' '}
                    <strong>{entry.teamUsed.name || entry.teamUsed.id || 'Unknown'}</strong>
                  </span>
                </p>
                {entry.reason && <p class="history-entry-reason">Reason: {entry.reason}</p>}

                <div class="history-entry-actions">
                  <button type="button" class="button" onClick={() => onOpen(entry.id)}>
                    Open
                  </button>
                  {!isDeleting && (
                    <button
                      type="button"
                      class="button button-danger"
                      onClick={() => {
                        setConfirmClear(false);
                        setPendingDeleteId(entry.id);
                      }}
                    >
                      Delete
                    </button>
                  )}
                </div>

                {isDeleting && (
                  <section
                    class="state-panel history-confirm"
                    role="alertdialog"
                    aria-label={`Confirm delete battle against ${entry.opponent || 'Unknown'}`}
                  >
                    <p>
                      Delete this saved battle against {entry.opponent || 'Unknown opponent'} and
                      its log? Teams and settings are not changed.
                    </p>
                    <div class="inline-actions">
                      <button
                        type="button"
                        class="button button-danger"
                        onClick={() => {
                          setPendingDeleteId(null);
                          run(() => onDelete(entry.id));
                        }}
                      >
                        Confirm delete
                      </button>
                      <button type="button" class="button" onClick={() => setPendingDeleteId(null)}>
                        Cancel delete
                      </button>
                    </div>
                  </section>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

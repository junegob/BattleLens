import { useState } from 'preact/hooks';

import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { Icon } from '../components/Icon';
import type { BattleHistoryEntry } from '../state/history';

export interface HistoryListProps {
  entries: BattleHistoryEntry[];
  loading?: boolean;
  error?: string | null;
  onOpen: (entryId: string) => void;
  onDelete: (entryId: string) => void | Promise<void>;
  onExport?: (entry: BattleHistoryEntry) => void | Promise<void>;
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
  onExport,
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
  const wins = sorted.filter((entry) => entry.result === 'win').length;
  const losses = sorted.filter((entry) => entry.result === 'loss').length;
  const ties = sorted.filter((entry) => entry.result === 'tie').length;

  return (
    <section class="screen-section history-list-screen" aria-labelledby="history-list-heading">
      <header class="page-heading-row">
        <div>
          <h3 id="history-list-heading" class="section-heading">
            Battle history
          </h3>
        </div>
        <div class="page-actions">
          {sorted.length > 0 && !confirmClear && (
            <button
              type="button"
              class="button button-danger-ghost button-small button-icon-only"
              aria-label="Clear all history"
              title="Clear all history"
              onClick={() => {
                setPendingDeleteId(null);
                setConfirmClear(true);
              }}
            >
              <Icon name="trash" class="button-icon" />
            </button>
          )}
        </div>
      </header>

      {sorted.length > 0 && (
        <ul class="history-summary-strip" aria-label="Saved battle totals">
          <li class="history-summary-chip">
            <span class="history-summary-value">{sorted.length}</span>
            <span class="history-summary-label">Saved battles</span>
          </li>
          <li class="history-summary-chip history-summary-win">
            <span class="history-summary-value">{wins}</span>
            <span class="history-summary-label">Wins</span>
          </li>
          <li class="history-summary-chip history-summary-loss">
            <span class="history-summary-value">{losses}</span>
            <span class="history-summary-label">Losses</span>
          </li>
          <li class="history-summary-chip history-summary-tie">
            <span class="history-summary-value">{ties}</span>
            <span class="history-summary-label">Ties</span>
          </li>
        </ul>
      )}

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
              class="button button-danger button-icon-only"
              aria-label="Confirm clear all"
              title="Confirm clear all"
              onClick={() => {
                setConfirmClear(false);
                run(onClearAll);
              }}
            >
              <Icon name="trash" class="button-icon" />
            </button>
            <button
              type="button"
              class="button button-icon-only"
              aria-label="Cancel clear all"
              title="Cancel clear all"
              onClick={() => setConfirmClear(false)}
            >
              <Icon name="close" class="button-icon" />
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
              <li
                key={entry.id}
                class={`history-entry history-result-${entry.result}`}
                data-entry-id={entry.id}
                data-result={entry.result}
              >
                <div class="history-entry-main">
                  <span class="history-result-emblem" aria-hidden="true">
                    {resultMeta.symbol}
                  </span>
                  <div class="history-entry-body">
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
                    <dl class="history-entry-meta-grid">
                      <div class="history-meta-item">
                        <dt>Date:</dt>
                        <dd>
                          <time dateTime={entry.date}>{formatDate(entry.date)}</time>
                        </dd>
                      </div>
                      <div class="history-meta-item">
                        <dt>Format:</dt>
                        <dd>
                          <strong>{entry.format}</strong>
                        </dd>
                      </div>
                      <div class="history-meta-item">
                        <dt>Opponent:</dt>
                        <dd>
                          <strong>{entry.opponent || 'Unknown'}</strong>
                        </dd>
                      </div>
                      <div class="history-meta-item">
                        <dt>Result:</dt>
                        <dd>
                          <strong>
                            <span aria-hidden="true">{resultMeta.symbol}</span> {resultMeta.label}
                          </strong>
                        </dd>
                      </div>
                      <div class="history-meta-item">
                        <dt>Team used:</dt>
                        <dd>
                          <strong>{entry.teamUsed.name || entry.teamUsed.id || 'Unknown'}</strong>
                        </dd>
                      </div>
                    </dl>
                    {entry.reason && <p class="history-entry-reason">Reason: {entry.reason}</p>}

                    <div class="history-entry-actions">
                      <button
                        type="button"
                        class="button button-primary-soft button-small button-icon-only"
                        aria-label="Open"
                        title="Open"
                        onClick={() => onOpen(entry.id)}
                      >
                        <Icon name="viewer" class="button-icon" />
                      </button>
                      <button
                        type="button"
                        class="button button-small button-icon-only"
                        aria-label="Export log"
                        title="Export log"
                        onClick={() => run(() => onExport?.(entry))}
                      >
                        <Icon name="import" class="button-icon" />
                      </button>
                      {!isDeleting && (
                        <button
                          type="button"
                          class="button button-danger-ghost button-small button-icon-only"
                          aria-label="Delete"
                          title="Delete"
                          onClick={() => {
                            setConfirmClear(false);
                            setPendingDeleteId(entry.id);
                          }}
                        >
                          <Icon name="trash" class="button-icon" />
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
                          Delete this saved battle against {entry.opponent || 'Unknown opponent'}{' '}
                          and its log? Teams and settings are not changed.
                        </p>
                        <div class="inline-actions">
                          <button
                            type="button"
                            class="button button-danger button-icon-only"
                            aria-label="Confirm delete"
                            title="Confirm delete"
                            onClick={() => {
                              setPendingDeleteId(null);
                              run(() => onDelete(entry.id));
                            }}
                          >
                            <Icon name="trash" class="button-icon" />
                          </button>
                          <button
                            type="button"
                            class="button button-icon-only"
                            aria-label="Cancel delete"
                            title="Cancel delete"
                            onClick={() => setPendingDeleteId(null)}
                          >
                            <Icon name="close" class="button-icon" />
                          </button>
                        </div>
                      </section>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

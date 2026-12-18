import { useEffect, useState } from 'preact/hooks';

import { formatLabel, getGameFormat } from '../../../coach/src/dex';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { HistoryTeamSprites } from '../components/HistoryTeamSprites';
import { Icon } from '../components/Icon';
import type { BattleHistoryEntry } from '../state/history';

export interface HistoryListProps {
  entries: BattleHistoryEntry[];
  loading?: boolean;
  error?: string | null;
  onOpen: (entryId: string) => void;
  onDelete: (entryId: string) => void | Promise<void>;
  onExport?: (entry: BattleHistoryEntry) => void | Promise<void>;
  onImportReplay?: (text: string) => Promise<{ ok: boolean; error?: string; duplicate?: boolean }>;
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

export type HistoryFormatCategory = 'monotype' | 'random' | 'doubles' | 'singles' | 'other';

/** Classify a saved battle format for colour-coded History badges. */
export function historyFormatCategory(format: string): HistoryFormatCategory {
  const id = String(format ?? '').toLowerCase();
  const label = formatLabel(id).toLowerCase();
  const text = `${id} ${label}`;
  const info = getGameFormat(id);
  if (/monotype/.test(text)) return 'monotype';
  if (info?.teamMode === 'random' || /\brandom\b|factory/.test(text)) return 'random';
  if (info?.gameType === 'doubles' || /doubles|vgc|2v2/.test(text)) return 'doubles';
  if (
    /\b1v1\b|anything goes|national dex|free-for-all|hackmons|pet mod|metagame|shared power|godly gift|chimera|inverse|custom game/.test(
      text,
    ) ||
    (info && info.category === 'Other Metagames') ||
    (info && info.gameType !== 'singles' && info.gameType !== 'doubles')
  ) {
    return 'other';
  }
  return 'singles';
}

/** Format a battle date using the host/system locale through Intl.DateTimeFormat defaults. */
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

function readReplayFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') {
      reject(new Error('file_reader_unavailable'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('file_read_failed'));
    reader.readAsText(file);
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
 * Battle history list (T077, FR-039-FR-041): chronological newest-first list showing system-locale
 * date, format, opponent, result, and team used, with confirmed per-entry delete and clear-all.
 */
export function HistoryList({
  entries,
  loading = false,
  error = null,
  onOpen,
  onDelete,
  onExport,
  onImportReplay,
  onClearAll,
  onRefresh,
  formatDate = formatHistoryDate,
}: HistoryListProps) {
  const [confirmAction, setConfirmAction] = useState<
    { kind: 'clear' } | { kind: 'delete'; entry: BattleHistoryEntry } | null
  >(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importFileName, setImportFileName] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [resultFilter, setResultFilter] = useState<'all' | BattleHistoryEntry['result']>('all');
  const [formatFilter, setFormatFilter] = useState('all');

  useEffect(() => {
    if (!confirmAction && !importOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (confirmAction) {
          setConfirmAction(null);
        } else if (!importBusy) {
          setImportOpen(false);
          setImportError(null);
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [confirmAction, importOpen, importBusy]);

  const closeImport = (): void => {
    if (importBusy) return;
    setImportOpen(false);
    setImportError(null);
  };

  const handleImportFile = async (event: Event): Promise<void> => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const text = await readReplayFileText(file);
      setImportText(text);
      setImportFileName(file.name);
    } catch {
      setImportError('Could not read the selected replay file.');
    } finally {
      input.value = '';
    }
  };

  const submitImport = async (): Promise<void> => {
    if (!onImportReplay || importBusy) return;
    if (!importText.trim()) {
      setImportError('Paste a Showdown replay log or choose a replay file.');
      return;
    }
    setImportBusy(true);
    setImportError(null);
    try {
      const result = await onImportReplay(importText);
      if (!result.ok) {
        setImportError(result.error ?? 'Could not import the replay.');
        return;
      }
      setImportNotice(
        result.duplicate
          ? 'This replay is already saved in history.'
          : 'Replay imported into history.',
      );
      setImportOpen(false);
      setImportText('');
      setImportFileName(null);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'Could not import the replay.');
    } finally {
      setImportBusy(false);
    }
  };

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
  const formatOptions = [...new Set(sorted.map((entry) => entry.format))].sort(
    (left, right) =>
      formatLabel(left).localeCompare(formatLabel(right)) || left.localeCompare(right),
  );
  const normalizedQuery = query.trim().toLowerCase();
  const hasActiveFilters =
    normalizedQuery.length > 0 || resultFilter !== 'all' || formatFilter !== 'all';
  const visibleEntries = sorted.filter((entry) => {
    if (resultFilter !== 'all' && entry.result !== resultFilter) return false;
    if (formatFilter !== 'all' && entry.format !== formatFilter) return false;
    if (!normalizedQuery) return true;
    const resultMeta = HISTORY_RESULT_META[entry.result];
    const searchable = [
      entry.opponent,
      entry.format,
      formatLabel(entry.format),
      ...entry.teamUsed.pokemon.flatMap((member) => [member.species, member.nickname ?? '']),
      entry.reason ?? '',
      formatDate(entry.date),
      resultMeta.label,
      resultMeta.symbol,
    ]
      .join(' ')
      .toLowerCase();
    return searchable.includes(normalizedQuery);
  });
  const clearFilters = (): void => {
    setQuery('');
    setResultFilter('all');
    setFormatFilter('all');
  };
  const clearConfirmAction = confirmAction?.kind === 'clear' ? confirmAction : null;
  const deleteConfirmAction = confirmAction?.kind === 'delete' ? confirmAction : null;

  return (
    <section class="screen-section history-list-screen" aria-labelledby="history-list-heading">
      <header class="page-heading-row">
        <div>
          <h3 id="history-list-heading" class="section-heading">
            Battle history
          </h3>
        </div>
        {onImportReplay && (
          <button
            type="button"
            class="button"
            onClick={() => {
              setImportError(null);
              setImportOpen(true);
            }}
          >
            <Icon name="import" class="button-icon" /> Import replay
          </button>
        )}
      </header>

      {importNotice && (
        <p class="history-import-notice" role="status" aria-live="polite">
          {importNotice}
        </p>
      )}

      {sorted.length > 0 && (
        <>
          <div class="history-toolbar" role="search" aria-label="Search and filter battle history">
            <label class="history-toolbar-search">
              <span class="sr-only">Search battle history</span>
              <input
                type="search"
                value={query}
                placeholder="Search opponents, Pokémon, formats..."
                aria-label="Search battle history"
                onInput={(event) => setQuery(event.currentTarget.value)}
              />
            </label>
            <select
              aria-label="Filter by result"
              value={resultFilter}
              onChange={(event) =>
                setResultFilter(event.currentTarget.value as 'all' | BattleHistoryEntry['result'])
              }
            >
              <option value="all">All results</option>
              <option value="win">Wins</option>
              <option value="loss">Losses</option>
              <option value="tie">Ties</option>
            </select>
            <select
              aria-label="Filter by format"
              value={formatFilter}
              onChange={(event) => setFormatFilter(event.currentTarget.value)}
            >
              <option value="all">All formats</option>
              {formatOptions.map((format) => (
                <option key={format} value={format}>
                  {formatLabel(format)}
                </option>
              ))}
            </select>
            {hasActiveFilters && (
              <button type="button" class="button button-small" onClick={clearFilters}>
                Clear filters
              </button>
            )}
          </div>

          {hasActiveFilters && (
            <p class="history-filter-count" role="status">
              Showing {visibleEntries.length} of {sorted.length} saved battles
            </p>
          )}

          <div class="history-summary-row">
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
            <button
              type="button"
              class="button button-danger-ghost button-small button-icon-only history-clear-all-button"
              aria-label="Clear all history"
              title="Clear all history"
              onClick={() => setConfirmAction({ kind: 'clear' })}
            >
              <Icon name="trash" class="button-icon" />
            </button>
          </div>
        </>
      )}

      {sorted.length === 0 ? (
        <EmptyState
          title="No saved battles"
          description="Completed battles are saved locally with their raw log so you can review them offline."
        />
      ) : visibleEntries.length === 0 ? (
        <EmptyState
          title="No battles match these filters"
          description="Try a different search or clear the active filters."
        >
          <button type="button" class="button button-small" onClick={clearFilters}>
            Clear filters
          </button>
        </EmptyState>
      ) : (
        <ul class="history-list">
          {visibleEntries.map((entry) => {
            const resultMeta = HISTORY_RESULT_META[entry.result];
            return (
              <li
                key={entry.id}
                class="history-entry"
                data-entry-id={entry.id}
                data-result={entry.result}
              >
                <div class="history-entry-main">
                  <div class="history-entry-body">
                    <h4 class="history-entry-title">
                      Battle vs {entry.opponent || 'Unknown opponent'}
                    </h4>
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
                          <strong
                            class="history-format-badge"
                            data-format-category={historyFormatCategory(entry.format)}
                          >
                            <span class="history-format-name">{formatLabel(entry.format)}</span>
                          </strong>
                        </dd>
                      </div>
                      <div class="history-meta-item">
                        <dt>Opponent:</dt>
                        <dd>
                          <strong>{entry.opponent || 'Unknown'}</strong>
                        </dd>
                      </div>
                      <div class="history-meta-item history-meta-result" data-result={entry.result}>
                        <dt>Result:</dt>
                        <dd>
                          <strong>
                            <span aria-hidden="true">{resultMeta.symbol}</span> {resultMeta.label}
                          </strong>
                        </dd>
                      </div>
                      {entry.teamUsed.pokemon.some(
                        (member) => member.species.trim().length > 0,
                      ) && (
                        <div class="history-meta-item history-meta-item-team">
                          <dd>
                            <HistoryTeamSprites members={entry.teamUsed.pokemon} />
                          </dd>
                        </div>
                      )}
                    </dl>
                    {entry.reason && <p class="history-entry-reason">Reason: {entry.reason}</p>}
                  </div>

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
                    <button
                      type="button"
                      class="button button-danger-ghost button-small button-icon-only history-delete-button"
                      aria-label="Delete"
                      title="Delete"
                      onClick={() => setConfirmAction({ kind: 'delete', entry })}
                    >
                      <Icon name="trash" class="button-icon" />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {importOpen && onImportReplay && (
        <div class="history-modal-backdrop">
          <button
            type="button"
            class="history-modal-dismiss"
            aria-label="Close import replay"
            disabled={importBusy}
            onClick={closeImport}
          />
          <section
            class="state-panel history-modal history-import-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Import replay"
          >
            <div class="history-modal-head">
              <span class="history-modal-icon history-import-icon" aria-hidden="true">
                <Icon name="import" />
              </span>
              <div class="history-modal-copy">
                <h4 class="history-modal-title">Import replay</h4>
                <p>
                  Paste a Showdown replay log or choose a .log or .txt file. Replays stay local.
                  Your signed-in username is detected when present in the log; otherwise Player 1 is
                  treated as you.
                </p>
              </div>
            </div>
            <div class="history-import-file-row">
              <label class="button button-small" for="history-import-file">
                Choose replay file
              </label>
              <input
                id="history-import-file"
                class="sr-only"
                type="file"
                accept=".log,.txt,text/plain"
                disabled={importBusy}
                onChange={(event) => {
                  void handleImportFile(event);
                }}
              />
              <span class="history-import-file-name">{importFileName ?? 'No file selected'}</span>
            </div>
            <label class="sr-only" for="history-import-text">
              Showdown replay log text
            </label>
            <textarea
              id="history-import-text"
              class="history-import-textarea"
              value={importText}
              placeholder="|player|p1|Alice|1|&#10;|player|p2|Bob|2|&#10;|tier|[Gen 9] Monotype"
              spellcheck={false}
              disabled={importBusy}
              onInput={(event) => {
                setImportText(event.currentTarget.value);
                setImportFileName(null);
                if (importError) setImportError(null);
              }}
            />
            {importError && (
              <p class="field-error" role="alert">
                {importError}
              </p>
            )}
            <div class="history-modal-actions">
              <button type="button" class="button" disabled={importBusy} onClick={closeImport}>
                Cancel
              </button>
              <button
                type="button"
                class="button button-primary"
                disabled={importBusy || !importText.trim()}
                onClick={() => void submitImport()}
              >
                {importBusy ? 'Importing...' : 'Import replay'}
              </button>
            </div>
          </section>
        </div>
      )}

      {confirmAction && (
        <div class="history-modal-backdrop">
          <button
            type="button"
            class="history-modal-dismiss"
            aria-label="Close confirmation"
            onClick={() => setConfirmAction(null)}
          />
          <section
            class="state-panel history-modal"
            role="alertdialog"
            aria-modal="true"
            aria-label={
              clearConfirmAction
                ? 'Confirm clear all history'
                : `Confirm delete battle against ${deleteConfirmAction?.entry.opponent || 'Unknown'}`
            }
          >
            <div class="history-modal-head">
              <span class="history-modal-icon" aria-hidden="true">
                <Icon name="trash" />
              </span>
              <div class="history-modal-copy">
                <h4 class="history-modal-title">
                  {clearConfirmAction
                    ? 'Clear all history?'
                    : `Delete battle against ${deleteConfirmAction?.entry.opponent || 'Unknown opponent'}?`}
                </h4>
                <p>
                  {clearConfirmAction
                    ? 'Every saved battle and its log will be removed. Your teams and settings are not changed.'
                    : `Delete this saved battle against ${deleteConfirmAction?.entry.opponent || 'Unknown opponent'} and its log? Teams and settings are not changed.`}
                </p>
              </div>
            </div>
            <div class="history-modal-actions">
              <button
                type="button"
                class="button"
                aria-label={clearConfirmAction ? 'Cancel clear all' : 'Cancel delete'}
                onClick={() => setConfirmAction(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                class="button button-danger"
                aria-label={clearConfirmAction ? 'Confirm clear all' : 'Confirm delete'}
                onClick={() => {
                  const action = confirmAction;
                  setConfirmAction(null);
                  if (action.kind === 'clear') {
                    run(onClearAll);
                  } else {
                    run(() => onDelete(action.entry.id));
                  }
                }}
              >
                {clearConfirmAction ? 'Clear all' : 'Delete battle'}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

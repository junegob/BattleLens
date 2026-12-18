import { useEffect, useMemo, useState } from 'preact/hooks';

import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { explainBattle } from '../../../coach/src/index';
import type { BattleHistoryEntry } from '../state/history';
import type { SettingsStore } from '../state/settings';
import { Icon } from '../components/Icon';
import { CoachFeed } from './CoachFeed';
import { HISTORY_RESULT_META, formatHistoryDate } from './HistoryList';

export interface HistoryViewerProps {
  entry: BattleHistoryEntry | null;
  log?: string | null;
  loading?: boolean;
  error?: string | null;
  onBack?: () => void;
  onRetry?: () => void;
  onExport?: (entry: BattleHistoryEntry, logText: string) => void | Promise<void>;
  settings?: SettingsStore;
}

function runAction(action: (() => void | Promise<void>) | undefined): void {
  if (!action) return;
  try {
    const result = action();
    if (result && typeof (result as Promise<void>).catch === 'function') {
      void (result as Promise<void>).catch(() => {});
    }
  } catch {
    // Export errors stay local; the viewer remains usable.
  }
}

/**
 * Offline battle history viewer (T078, FR-040, FR-041): replays the stored raw log through the
 * deterministic coach pipeline into the same turn-grouped CoachFeed, steps/scolls by turn,
 * exports standard Showdown log text, and shows the faithful raw log.
 */
export function HistoryViewer({
  entry,
  log = null,
  loading = false,
  error = null,
  onBack,
  onRetry,
  onExport,
  settings,
}: HistoryViewerProps) {
  const [turnIndex, setTurnIndex] = useState(0);

  const replay = useMemo(() => {
    if (!entry || typeof log !== 'string' || log.trim() === '') {
      return { result: null, error: null as string | null };
    }
    try {
      return {
        result: explainBattle({ log, format: entry.format }),
        error: null as string | null,
      };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }, [entry, log]);

  const turnNumbers = useMemo(
    () =>
      replay.result
        ? [...new Set(replay.result.cards.map((card) => card.turn))].sort((a, b) => a - b)
        : [],
    [replay],
  );

  useEffect(() => {
    setTurnIndex(0);
  }, [entry?.id, log]);

  if (loading) {
    return <LoadingState label="Loading saved battle log." />;
  }
  if (error) {
    return (
      <ErrorState
        title="Could not load saved battle"
        message={error}
        onRetry={onRetry ? () => void Promise.resolve(onRetry()).catch(() => {}) : undefined}
      />
    );
  }
  if (!entry) {
    return (
      <EmptyState
        title="No battle selected"
        description="Open a saved battle from History to revisit its battle log entries and raw log offline."
      />
    );
  }
  if (typeof log !== 'string' || log.trim() === '') {
    return (
      <EmptyState
        title="No battle log saved"
        description="This history entry does not have a readable raw battle log yet."
      />
    );
  }
  if (replay.error || !replay.result) {
    return (
      <ErrorState
        title="Could not replay saved battle log"
        message={replay.error ?? 'The saved battle log could not be replayed.'}
        onRetry={onRetry ? () => void Promise.resolve(onRetry()).catch(() => {}) : undefined}
      />
    );
  }

  const result = replay.result;
  const resultMeta = HISTORY_RESULT_META[entry.result];
  const currentTurn = turnNumbers[turnIndex] ?? 0;
  const progress = turnNumbers.length > 0 ? ((turnIndex + 1) / turnNumbers.length) * 100 : 0;

  const goToTurn = (nextIndex: number): void => {
    if (nextIndex < 0 || nextIndex >= turnNumbers.length) return;
    setTurnIndex(nextIndex);
  };

  const handleExport = (): void => {
    if (!onExport) return;
    runAction(() => onExport(entry, log));
  };

  return (
    <section class="screen-section history-viewer-screen" aria-labelledby="history-viewer-heading">
      <header class="history-viewer-header state-panel">
        <div class="history-entry-main">
          <span
            class={`history-result-emblem history-result-${entry.result}`}
            data-result={entry.result}
            aria-hidden="true"
          >
            {resultMeta.symbol}
          </span>
          <div class="history-entry-body">
            <h3 id="history-viewer-heading" class="section-heading">
              Saved battle vs {entry.opponent || 'Unknown opponent'}
            </h3>
            <p class="history-entry-meta">
              <span>
                Date: <time dateTime={entry.date}>{formatHistoryDate(entry.date)}</time>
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
                Team used: <strong>{entry.teamUsed.name || entry.teamUsed.id || 'Unknown'}</strong>
              </span>
            </p>
            {entry.reason && <p class="history-entry-reason">Reason: {entry.reason}</p>}
            <div class="history-viewer-actions">
              {onBack && (
                <button
                  type="button"
                  class="button button-small button-icon-only"
                  aria-label="Back to history"
                  title="Back to history"
                  onClick={onBack}
                >
                  <Icon name="arrow-left" class="button-icon" />
                </button>
              )}
              <button
                type="button"
                class="button button-primary button-small button-icon-only"
                aria-label="Export log"
                title="Export log"
                onClick={handleExport}
              >
                <Icon name="import" class="button-icon" />
              </button>
            </div>
          </div>
        </div>
      </header>

      <section class="history-turn-controls" aria-label="Turn stepping">
        <button
          type="button"
          class="button button-small"
          disabled={turnNumbers.length === 0 || turnIndex <= 0}
          onClick={() => goToTurn(turnIndex - 1)}
        >
          Previous turn
        </button>
        <div class="history-turn-progress">
          <p class="history-turn-status" role="status" aria-live="polite">
            {turnNumbers.length > 0
              ? `Viewing turn ${currentTurn} — ${turnIndex + 1} of ${turnNumbers.length}`
              : 'No battle log turns to step through'}
          </p>
          <div class="history-progress-track" aria-hidden="true">
            <div class="history-progress-fill" style={{ width: `${progress}%` }} />
          </div>
        </div>
        <button
          type="button"
          class="button button-small"
          disabled={turnNumbers.length === 0 || turnIndex >= turnNumbers.length - 1}
          onClick={() => goToTurn(turnIndex + 1)}
        >
          Next turn
        </button>
      </section>

      <div class="history-viewer-grid">
        <div id="history-viewer-feed" class="history-viewer-feed">
          <CoachFeed
            cards={result.cards}
            referenceEntries={result.referenceEntries}
            settings={settings}
            scrollToTurn={currentTurn}
            defaultViewMode="scrollable"
            autoFollow={false}
          />
        </div>

        <details class="history-raw-details state-panel">
          <summary>
            <span class="raw-details-title">Raw battle log</span>
            <span class="raw-details-hint">Showdown protocol text</span>
          </summary>
          <pre class="history-raw-log battle-log" tabIndex={0} aria-label="Saved battle log">
            {log}
          </pre>
        </details>
      </div>
    </section>
  );
}

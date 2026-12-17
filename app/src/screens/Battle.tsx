import type { SettingsStore } from '../state/settings';
import type { BattleSnapshot } from '../state/battle';
import { FieldBar } from '../components/FieldBar';
import { MonPanel } from '../components/MonPanel';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { CoachFeed } from './CoachFeed';
import type { ConnectionState } from '../state/session';

export interface BattleProps {
  battle: BattleSnapshot | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  connectionState?: ConnectionState;
  moderationNotice?: string | null;
  blocked?: boolean;
  onChooseMove?: (moveIndex: number) => Promise<void> | void;
  onChooseSwitch?: (slot: number) => Promise<void> | void;
  onMovePreview?: (index: number, direction: -1 | 1) => Promise<void> | void;
  onConfirmPreview?: () => Promise<void> | void;
  onRequestForfeit?: () => void;
  onConfirmForfeit?: () => Promise<void> | void;
  onCancelForfeit?: () => void;
  onQueueAgain?: () => Promise<void> | void;
  onReconnect?: () => Promise<void> | void;
  settings?: SettingsStore;
  onRetryCoach?: () => void;
}

function resultHeading(result: 'win' | 'loss' | 'tie' | null): string {
  if (result === 'win') return 'Victory — you won the battle';
  if (result === 'loss') return 'Defeat — you lost the battle';
  if (result === 'tie') return 'Tie — the battle ended even';
  return 'Battle ended';
}

/** Safely dispatch a user-action callback without unhandled promise rejections. */
function invoke(action: (() => Promise<void> | void) | undefined): void {
  if (!action) return;
  try {
    const result = action();
    if (result && typeof (result as Promise<void>).catch === 'function') {
      void (result as Promise<void>).catch(() => {});
    }
  } catch {
    // Unavailable controls never surface as unhandled errors.
  }
}

/**
 * Battle screen and controls (FR-008-FR-012, FR-015, FR-045, FR-051): both actives, field, team
 * preview ordering/confirm, move/switch/forced replacement controls, timer display, plain-language
 * server messages, confirmed forfeit, result/queue-again, faithful log/messages, and integrated
 * retrospective-only CoachFeed. No timer or background code ever sends a game action.
 */
export function Battle({
  battle,
  loading = false,
  error = null,
  onRetry,
  connectionState,
  moderationNotice = null,
  blocked = false,
  onChooseMove,
  onChooseSwitch,
  onMovePreview,
  onConfirmPreview,
  onRequestForfeit,
  onConfirmForfeit,
  onCancelForfeit,
  onQueueAgain,
  onReconnect,
  settings,
  onRetryCoach,
}: BattleProps) {
  if (loading) {
    return <LoadingState label="Loading battle…" />;
  }
  if (error) {
    return <ErrorState title="Battle unavailable" message={error} onRetry={onRetry} />;
  }
  if (!battle) {
    return (
      <EmptyState
        title="No battle in progress"
        description="Join the Gen 9 Monotype queue from the Lobby when you are ready to play."
      />
    );
  }

  const { battle: fight, request, teamPreview } = battle;
  const blockedByModeration = blocked || Boolean(moderationNotice);
  const status = fight.status;
  const orderedSelf =
    teamPreview.order.length > 0
      ? teamPreview.order
          .map((slot) => teamPreview.self[slot - 1])
          .filter((species): species is string => Boolean(species))
      : teamPreview.self;

  return (
    <section class="battle-screen" aria-labelledby="battle-heading">
      <header class="battle-header">
        <h3 id="battle-heading" class="section-heading">
          Battle — {fight.format}
        </h3>
        <p class="battle-players">
          You: {fight.players.self.name || 'Unknown'} vs Opponent:{' '}
          {fight.players.opponent.name || 'Unknown'}
        </p>
        {connectionState && (
          <p class="connection-state" data-connection-state={connectionState}>
            Connection:{' '}
            {connectionState === 'connected'
              ? '● Connected'
              : connectionState === 'reconnecting'
                ? '◌ Reconnecting…'
                : '○ Disconnected'}
          </p>
        )}
        {connectionState === 'disconnected' && onReconnect && (
          <section class="state-panel recovery-panel" aria-label="Connection recovery">
            <p>The connection closed. Reconnect only when you choose to.</p>
            <button
              type="button"
              class="button"
              disabled={blockedByModeration}
              onClick={() => invoke(onReconnect)}
            >
              Reconnect
            </button>
          </section>
        )}
      </header>

      {moderationNotice && (
        <section
          class="state-panel state-error notice-panel"
          role="alert"
          aria-label="Moderation notice"
        >
          <p>{moderationNotice}</p>
        </section>
      )}

      {status === 'preview' && (
        <section class="team-preview state-panel" aria-label="Team preview">
          <h4>Team preview</h4>
          <p>Arrange your order and lead, then confirm before the battle begins.</p>
          <div class="team-preview-columns">
            <div>
              <h5>Your team (order)</h5>
              <ol class="team-preview-list">
                {orderedSelf.map((species, position) => (
                  <li key={`${species}-${position}`} class="team-preview-item">
                    <span>{species}</span>
                    <span class="team-preview-controls">
                      <button
                        type="button"
                        class="button"
                        aria-label={`Move ${species} earlier`}
                        disabled={position === 0 || blockedByModeration}
                        onClick={() => invoke(() => onMovePreview?.(position, -1))}
                      >
                        ↑ Earlier
                      </button>
                      <button
                        type="button"
                        class="button"
                        aria-label={`Move ${species} later`}
                        disabled={position === orderedSelf.length - 1 || blockedByModeration}
                        onClick={() => invoke(() => onMovePreview?.(position, 1))}
                      >
                        ↓ Later
                      </button>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
            <div>
              <h5>Opponent team</h5>
              <ul class="team-preview-list opponent-preview-list">
                {teamPreview.opponent.map((species, index) => (
                  <li key={`${species}-${index}`}>{species}</li>
                ))}
              </ul>
            </div>
          </div>
          <button
            type="button"
            class="button button-primary confirm-preview-button"
            disabled={blockedByModeration}
            onClick={() => invoke(onConfirmPreview)}
          >
            Confirm team order
          </button>
        </section>
      )}

      {status !== 'preview' && (
        <div class="battle-layout">
          <div class="battle-main-column">
            <div class="battle-actives">
              <MonPanel side="self" pokemon={fight.state.actives.self} />
              <MonPanel side="opponent" pokemon={fight.state.actives.opponent} />
            </div>
            <FieldBar
              field={fight.state.field}
              turn={fight.turn}
              remaining={fight.state.remaining}
            />

            <section class="battle-timer state-panel" aria-label="Turn timer">
              <h4>Timer</h4>
              {fight.timer ? (
                <p>
                  Turn timer: {fight.timer.turnSecondsLeft ?? '—'}s | Total time:{' '}
                  {fight.timer.totalSecondsLeft ?? '—'}s | Grace period:{' '}
                  {fight.timer.inGrace ? 'Yes' : 'No'}
                </p>
              ) : (
                <p>Timer: not active</p>
              )}
            </section>

            {status === 'active' && !request?.teamPreview && (
              <section class="battle-controls state-panel" aria-label="Battle controls">
                {request?.wait ? (
                  <p>Waiting for the server…</p>
                ) : request && request.moves.length > 0 ? (
                  <div class="move-controls">
                    <h4>Your moves</h4>
                    <div class="button-row">
                      {request.moves.map((move, index) => (
                        <button
                          type="button"
                          class="button battle-move-button"
                          key={`${move.id}-${index}`}
                          disabled={move.disabled || blockedByModeration}
                          onClick={() => invoke(() => onChooseMove?.(index + 1))}
                        >
                          {move.name} (PP {move.pp}/{move.maxpp})
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {request &&
                  request.switches.length > 0 &&
                  (request.forceSwitch || request.moves.length > 0) && (
                    <div class="switch-controls">
                      <h4>
                        {request.forceSwitch ? 'Choose a replacement Pokémon' : 'Switch Pokémon'}
                      </h4>
                      <div class="button-row">
                        {request.switches.map((option) => (
                          <button
                            type="button"
                            class="button battle-switch-button"
                            key={`${option.slot}-${option.species}`}
                            disabled={blockedByModeration}
                            onClick={() => invoke(() => onChooseSwitch?.(option.slot))}
                          >
                            Switch to {option.species}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                {!request && <p>Waiting for the server…</p>}
              </section>
            )}

            {status !== 'ended' && (
              <section class="forfeit-section state-panel" aria-label="Forfeit">
                {!battle.pendingForfeit ? (
                  <button
                    type="button"
                    class="button"
                    disabled={blockedByModeration}
                    onClick={() => onRequestForfeit?.()}
                  >
                    Forfeit
                  </button>
                ) : (
                  <div class="forfeit-confirm" role="alertdialog" aria-label="Confirm forfeit">
                    <p>Forfeit this battle? Your opponent will be awarded the win.</p>
                    <button
                      type="button"
                      class="button button-danger"
                      disabled={blockedByModeration}
                      onClick={() => invoke(onConfirmForfeit)}
                    >
                      Confirm forfeit
                    </button>
                    <button type="button" class="button" onClick={() => onCancelForfeit?.()}>
                      Cancel
                    </button>
                  </div>
                )}
              </section>
            )}

            {status === 'ended' && (
              <section class="battle-result state-panel" role="status" aria-label="Battle result">
                <h4>{resultHeading(fight.result)}</h4>
                {fight.resultReason && (
                  <p class="battle-result-reason">Reason: {fight.resultReason}</p>
                )}
                <button
                  type="button"
                  class="button button-primary queue-again-button"
                  onClick={() => invoke(onQueueAgain)}
                >
                  Queue again
                </button>
              </section>
            )}

            {battle.rejectionMessages.length > 0 && (
              <section
                class="state-panel state-error battle-rejections"
                role="alert"
                aria-label="Server rejections"
              >
                <h4>Server response</h4>
                <ul>
                  {battle.rejectionMessages.map((message, index) => (
                    <li key={`${message}-${index}`}>{message}</li>
                  ))}
                </ul>
              </section>
            )}

            {battle.notices.length > 0 && (
              <section class="state-panel battle-notices" aria-label="Server notices">
                <h4>Server notices</h4>
                <ul>
                  {battle.notices.map((notice, index) => (
                    <li key={`${notice}-${index}`}>{notice}</li>
                  ))}
                </ul>
              </section>
            )}

            {battle.serverMessages.length > 0 && (
              <section class="state-panel battle-server-messages" aria-label="Battle room messages">
                <h4>Battle room messages</h4>
                <ul>
                  {battle.serverMessages.map((message, index) => (
                    <li key={`${message}-${index}`}>
                      <pre class="server-message-raw">{message}</pre>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section class="battle-log-section" aria-label="Complete battle log">
              <h4>Complete battle log</h4>
              <pre class="battle-log scroll" tabIndex={0} aria-label="Complete battle log">
                {fight.log}
              </pre>
            </section>
          </div>

          <aside class="battle-coach-column" aria-label="Coach explanations">
            <CoachFeed
              cards={battle.cards}
              referenceEntries={battle.referenceEntries}
              onRetry={onRetryCoach}
              settings={settings}
            />
          </aside>
        </div>
      )}
    </section>
  );
}

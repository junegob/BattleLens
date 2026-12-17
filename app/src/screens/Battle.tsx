import type { SettingsStore } from '../state/settings';
import type { BattleSnapshot } from '../state/battle';
import { formatLabel, getMove } from '../../../coach/src/dex';
import { getSpeciesTypes } from '../../../teambuilder/src/monotype';
import { FieldBar } from '../components/FieldBar';
import { MonPanel } from '../components/MonPanel';
import { Icon } from '../components/Icon';
import { SpeciesSprite } from '../components/SpeciesSprite';
import { TypeBadge, TypeLabel } from '../components/TypeIcon';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { CoachFeed } from './CoachFeed';
import type { ConnectionState } from '../state/session';

function safeTypes(species: string): string[] {
  try {
    return getSpeciesTypes(species);
  } catch {
    return [];
  }
}

function safeMoveType(moveName: string): string {
  try {
    const move = getMove(moveName);
    return move.exists ? move.type : 'Normal';
  } catch {
    return 'Normal';
  }
}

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
        description="Join a queue from the Lobby when you are ready to play."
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
  const orderedSelfShiny =
    teamPreview.order.length > 0
      ? teamPreview.order.map((slot) => teamPreview.selfShiny?.[slot - 1] === true)
      : (teamPreview.selfShiny ?? []);

  return (
    <section class="battle-screen" aria-labelledby="battle-heading">
      <header class="battle-header state-panel">
        <div class="battle-header-main">
          <h3 id="battle-heading" class="section-heading" data-format={fight.format}>
            Battle — {formatLabel(fight.format)}
          </h3>
          <p class="battle-players">
            <span class="player-chip player-self">
              <Icon name="user" class="player-chip-icon" />
              You: {fight.players.self.name || 'Unknown'}
            </span>
            <span class="versus" aria-hidden="true">
              vs
            </span>
            <span class="player-chip player-opponent">
              Opponent: {fight.players.opponent.name || 'Unknown'}
            </span>
          </p>
        </div>
        <div class="battle-header-side">
          {status !== 'ended' && (
            <span class="battle-turn-chip">
              {status === 'preview' ? 'Team preview' : `Turn ${fight.turn}`}
            </span>
          )}
          {connectionState && (
            <p class="connection-state status-pill" data-connection-state={connectionState}>
              <span class="status-dot" aria-hidden="true" />
              Connection:{' '}
              {connectionState === 'connected'
                ? '● Connected'
                : connectionState === 'reconnecting'
                  ? '◌ Reconnecting…'
                  : '○ Disconnected'}
            </p>
          )}
        </div>
      </header>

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
          <header class="section-intro">
            <div>
              <h4>Team preview</h4>
              <p>Arrange your order and lead, then confirm before the battle begins.</p>
            </div>
          </header>
          <div class="team-preview-columns">
            <div class="preview-team-card preview-team-self">
              <h5>Your team (order)</h5>
              <ol class="team-preview-list">
                {orderedSelf.map((species, position) => (
                  <li
                    key={`${species}-${position}`}
                    class="team-preview-item"
                    data-type={safeTypes(species)[0] ?? 'Normal'}
                    data-type2={safeTypes(species)[1] ?? undefined}
                  >
                    <span class="preview-slot">{position + 1}</span>
                    <SpeciesSprite
                      species={species}
                      shiny={orderedSelfShiny[position] === true}
                      class="preview-sprite"
                    />
                    <span class="preview-species">{species}</span>
                    <span class="preview-types">
                      {safeTypes(species).map((type) => (
                        <TypeBadge type={type} class="mon-type-chip" key={type} />
                      ))}
                    </span>
                    <span class="team-preview-controls">
                      <button
                        type="button"
                        class="button button-small"
                        aria-label={`Move ${species} earlier`}
                        disabled={position === 0 || blockedByModeration}
                        onClick={() => invoke(() => onMovePreview?.(position, -1))}
                      >
                        ↑ Earlier
                      </button>
                      <button
                        type="button"
                        class="button button-small"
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
            <div class="preview-team-card preview-team-opponent">
              <h5>Opponent team</h5>
              <ul class="team-preview-list opponent-preview-list">
                {teamPreview.opponent.map((species, index) => (
                  <li
                    key={`${species}-${index}`}
                    class="team-preview-item"
                    data-type={safeTypes(species)[0] ?? 'Normal'}
                    data-type2={safeTypes(species)[1] ?? undefined}
                  >
                    <span class="preview-slot">{index + 1}</span>
                    <SpeciesSprite
                      species={species}
                      shiny={teamPreview.opponentShiny?.[index] === true}
                      class="preview-sprite"
                    />
                    <span class="preview-species">{species}</span>
                    <span class="preview-types">
                      {safeTypes(species).map((type) => (
                        <TypeBadge type={type} class="mon-type-chip" key={type} />
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <button
            type="button"
            class="button button-primary button-large confirm-preview-button"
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
            <div
              class="battle-actives"
              data-weather={fight.state.field.weather ?? 'None'}
              data-terrain={fight.state.field.terrain ?? 'None'}
            >
              <MonPanel side="opponent" pokemon={fight.state.actives.opponent} />
              <MonPanel side="self" pokemon={fight.state.actives.self} />
            </div>
            <FieldBar
              field={fight.state.field}
              turn={fight.turn}
              remaining={fight.state.remaining}
              remainingShiny={fight.state.remainingShiny}
            />

            {status === 'active' && !request?.teamPreview && (
              <section class="battle-controls state-panel" aria-label="Battle controls">
                {request?.wait ? (
                  <div class="battle-waiting">
                    <span class="waiting-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                    <p>Waiting for the server…</p>
                  </div>
                ) : request && request.moves.length > 0 ? (
                  <div class="move-controls">
                    <h4>Your moves</h4>
                    <div class="button-row move-grid">
                      {request.moves.map((move, index) => {
                        const moveType = safeMoveType(move.name);
                        return (
                          <button
                            type="button"
                            class="button battle-move-button move-card"
                            key={`${move.id}-${index}`}
                            data-type={moveType}
                            disabled={move.disabled || blockedByModeration}
                            onClick={() => invoke(() => onChooseMove?.(index + 1))}
                          >
                            <span class="move-card-name">{move.name}</span>
                            <span class="move-card-meta">
                              <span class="move-type-tag" data-type={moveType}>
                                <TypeLabel type={moveType}>{moveType}</TypeLabel>
                              </span>
                              <span class="move-card-pp">
                                PP {move.pp}/{move.maxpp}
                              </span>
                            </span>
                          </button>
                        );
                      })}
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
                      <div class="button-row switch-grid">
                        {request.switches.map((option) => {
                          const types = safeTypes(option.species);
                          return (
                            <button
                              type="button"
                              class="button battle-switch-button switch-card"
                              key={`${option.slot}-${option.species}`}
                              data-type={types[0] ?? 'Normal'}
                              data-type2={types[1] ?? undefined}
                              disabled={blockedByModeration}
                              onClick={() => invoke(() => onChooseSwitch?.(option.slot))}
                            >
                              <SpeciesSprite
                                species={option.species}
                                shiny={option.shiny}
                                class="switch-card-sprite"
                              />
                              <span class="switch-card-label">Switch to {option.species}</span>
                              <span class="switch-card-types">
                                {types.map((type) => (
                                  <TypeBadge type={type} class="mon-type-chip" key={type} />
                                ))}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {!request && (
                  <div class="battle-waiting">
                    <span class="waiting-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                    <p>Waiting for the server…</p>
                  </div>
                )}
              </section>
            )}

            {status === 'ended' && (
              <section
                class="battle-result state-panel"
                role="status"
                aria-label="Battle result"
                data-result={fight.result ?? 'none'}
              >
                <span class="battle-result-icon" aria-hidden="true">
                  <Icon name={fight.result === 'win' ? 'shield' : 'info'} />
                </span>
                <div class="battle-result-body">
                  <h4>{resultHeading(fight.result)}</h4>
                  {fight.resultReason && (
                    <p class="battle-result-reason">Reason: {fight.resultReason}</p>
                  )}
                </div>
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

            <div class="battle-meta-row">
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

              {status !== 'ended' && (
                <section class="forfeit-section state-panel" aria-label="Forfeit">
                  {!battle.pendingForfeit ? (
                    <button
                      type="button"
                      class="button button-danger-ghost"
                      disabled={blockedByModeration}
                      onClick={() => onRequestForfeit?.()}
                    >
                      Forfeit
                    </button>
                  ) : (
                    <div class="forfeit-confirm" role="alertdialog" aria-label="Confirm forfeit">
                      <p>Forfeit this battle? Your opponent will be awarded the win.</p>
                      <div class="inline-actions">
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
                    </div>
                  )}
                </section>
              )}
            </div>

            <details class="battle-raw-details state-panel">
              <summary>
                <span class="raw-details-title">Battle log and room messages</span>
                <span class="raw-details-hint">
                  {battle.serverMessages.length} room{' '}
                  {battle.serverMessages.length === 1 ? 'message' : 'messages'} · full Showdown log
                </span>
              </summary>
              <div class="battle-raw-body">
                {battle.serverMessages.length > 0 && (
                  <section class="battle-server-messages" aria-label="Battle room messages">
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
            </details>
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

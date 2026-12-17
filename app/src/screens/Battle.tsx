import { useEffect, useRef, useState } from 'preact/hooks';

import { settingsStore, type SettingsStore } from '../state/settings';
import {
  deriveBattleFx,
  panelFxClass,
  prefersReducedMotion,
  type BattleFxState,
} from '../state/battle-animations';
import type { BattleSnapshot } from '../state/battle';
import { formatLabel, getMove } from '../../../coach/src/dex';
import { getSpeciesTypes } from '../../../teambuilder/src/monotype';
import { BattleChat } from '../components/BattleChat';
import { BattleSpectators } from '../components/BattleSpectators';
import { BattleTimer } from '../components/BattleTimer';
import { BattleTeamStrip } from '../components/BattleTeamStrip';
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

function speciesKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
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
  onSetPreviewLead?: (index: number) => Promise<void> | void;
  onConfirmPreview?: () => Promise<void> | void;
  onRequestForfeit?: () => void;
  onConfirmForfeit?: () => Promise<void> | void;
  onCancelForfeit?: () => void;
  onQueueAgain?: () => Promise<void> | void;
  onReconnect?: () => Promise<void> | void;
  onSendChat?: (text: string) => Promise<void> | void;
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
  onSetPreviewLead,
  onConfirmPreview,
  onRequestForfeit,
  onConfirmForfeit,
  onCancelForfeit,
  onQueueAgain,
  onReconnect,
  onSendChat,
  settings,
  onRetryCoach,
}: BattleProps) {
  const fxSettings = settings ?? settingsStore;
  const [animationsEnabled, setAnimationsEnabled] = useState<boolean>(
    () => fxSettings.get().battleAnimations !== false,
  );
  const [fx, setFx] = useState<BattleFxState | null>(null);
  const processedSeqRef = useRef<number | null>(null);
  const battleIdRef = useRef<string | null>(null);
  const fxTokenRef = useRef(0);

  useEffect(() => {
    setAnimationsEnabled(fxSettings.get().battleAnimations !== false);
    return fxSettings.subscribe((next) => setAnimationsEnabled(next.battleAnimations !== false));
  }, [fxSettings]);

  useEffect(() => {
    if (!animationsEnabled) {
      setFx(null);
      return;
    }
    const events = battle?.battle.events ?? [];
    const battleId = battle?.battle.id ?? null;
    const lastSeq = events.length > 0 ? events[events.length - 1]!.seq : -1;
    if (battleIdRef.current !== battleId) {
      battleIdRef.current = battleId;
      processedSeqRef.current = lastSeq;
      setFx(null);
      return;
    }
    if (processedSeqRef.current === null) {
      processedSeqRef.current = lastSeq;
      return;
    }
    const fresh = events.filter((event) => event.seq > (processedSeqRef.current as number));
    if (fresh.length === 0) return;
    processedSeqRef.current = fresh[fresh.length - 1]!.seq;
    if (battle?.battle.status === 'preview' || prefersReducedMotion()) return;
    const token = fxTokenRef.current + 1;
    const derived = deriveBattleFx(fresh, token);
    if (derived) {
      fxTokenRef.current = token;
      setFx(derived);
    }
  }, [battle?.battle.events, battle?.battle.status, battle?.battle.id, animationsEnabled]);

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
  const leadSlot = teamPreview.order[0] ?? 1;
  const activeSelf = fight.state.actives.self;
  const activeOpponent = fight.state.actives.opponent;
  const ownParty =
    fight.state.party.self.length > 0
      ? fight.state.party.self
      : teamPreview.self.map((species, index) => ({
          species,
          shiny: teamPreview.selfShiny[index] === true,
          hp: null,
          hpMax: null,
          hpPercent: null,
          status: null,
          fainted: false,
          active: Boolean(activeSelf && speciesKey(activeSelf.species) === speciesKey(species)),
          healthKnown: false,
        }));
  const opponentParty =
    fight.state.party.opponent.length > 0
      ? fight.state.party.opponent
      : teamPreview.opponent.map((species, index) => ({
          species,
          shiny: teamPreview.opponentShiny[index] === true,
          hp: null,
          hpMax: null,
          hpPercent: null,
          status: null,
          fainted: false,
          active: Boolean(
            activeOpponent && speciesKey(activeOpponent.species) === speciesKey(species),
          ),
          healthKnown: false,
        }));
  const partyHpLabel = (member: (typeof ownParty)[number]): string | null =>
    member.healthKnown && member.hpPercent !== null && member.hp !== null && member.hpMax !== null
      ? `HP ${member.hpPercent}% (${member.hp}/${member.hpMax})`
      : null;
  const ownMembers = ownParty.map((member) => {
    const key = speciesKey(member.species);
    const option = request?.switches.find((entry) => speciesKey(entry.species) === key);
    return {
      species: member.species,
      shiny: member.shiny || option?.shiny === true,
      active: member.active,
      fainted: member.fainted,
      hpLabel: partyHpLabel(member),
      hpPercent: member.healthKnown ? member.hpPercent : null,
      status: member.healthKnown ? member.status : null,
      healthKnown: member.healthKnown,
      switchSlot: !member.active && !member.fainted && option ? option.slot : null,
    };
  });
  const opponentMembers = opponentParty.map((member) => ({
    species: member.species,
    shiny: member.shiny,
    active: member.active,
    fainted: member.fainted,
    hpLabel: partyHpLabel(member) ?? (member.healthKnown ? null : 'HP not revealed'),
    hpPercent: member.healthKnown ? member.hpPercent : null,
    status: member.healthKnown ? member.status : null,
    healthKnown: member.healthKnown,
    switchSlot: null,
  }));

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
          <BattleSpectators names={battle.spectators} />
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
              <p>Choose which Pokémon leads, then confirm before the battle begins.</p>
            </div>
          </header>
          <div class="team-preview-columns">
            <div class="preview-team-card preview-team-self">
              <h5>Your team</h5>
              <ol class="team-preview-list">
                {teamPreview.self.map((species, index) => {
                  const isLead = index + 1 === leadSlot;
                  return (
                    <li
                      key={`${species}-${index}`}
                      class={`team-preview-item${isLead ? ' is-lead' : ''}`}
                      data-type={safeTypes(species)[0] ?? 'Normal'}
                      data-type2={safeTypes(species)[1] ?? undefined}
                    >
                      <span class="preview-slot">{index + 1}</span>
                      <SpeciesSprite
                        species={species}
                        shiny={teamPreview.selfShiny?.[index] === true}
                        class="preview-sprite"
                      />
                      <span class="preview-species">{species}</span>
                      <span class="preview-types">
                        {safeTypes(species).map((type) => (
                          <TypeBadge type={type} class="mon-type-chip" key={type} />
                        ))}
                      </span>
                      <span class="team-preview-controls">
                        {isLead ? (
                          <span class="preview-lead-badge">
                            <Icon name="check" class="preview-lead-icon" />
                            Lead
                          </span>
                        ) : (
                          <button
                            type="button"
                            class="button button-small preview-lead-button"
                            aria-label={`Set ${species} as lead`}
                            disabled={blockedByModeration}
                            onClick={() => invoke(() => onSetPreviewLead?.(index))}
                          >
                            Set as lead
                          </button>
                        )}
                      </span>
                    </li>
                  );
                })}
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
            Confirm lead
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
              <div class="battle-arena-row battle-arena-row-opponent">
                <div class="battle-arena-combatant battle-arena-combatant-opponent">
                  <div class="battle-bench-row battle-bench-row-opponent">
                    <div class="battle-arena-aside battle-arena-aside-timer">
                      <BattleTimer timer={fight.timer} />
                    </div>
                    {opponentMembers.length > 0 && (
                      <BattleTeamStrip side="opponent" members={opponentMembers} />
                    )}
                    <span class="battle-bench-spacer" aria-hidden="true" />
                  </div>
                  <MonPanel
                    side="opponent"
                    pokemon={fight.state.actives.opponent}
                    fxClass={panelFxClass(fx, 'opponent')}
                    fxToken={fx?.token ?? 0}
                    fxStatus={fx?.opponent.status ?? null}
                    fxBoost={fx?.opponent.boost ?? null}
                  />
                </div>
              </div>
              <div class="battle-arena-row battle-arena-row-self">
                <div class="battle-arena-combatant battle-arena-combatant-self">
                  <MonPanel
                    side="self"
                    pokemon={fight.state.actives.self}
                    fxClass={panelFxClass(fx, 'self')}
                    fxToken={fx?.token ?? 0}
                    fxStatus={fx?.self.status ?? null}
                    fxBoost={fx?.self.boost ?? null}
                  />
                  <div class="battle-bench-row battle-bench-row-self">
                    <span class="battle-bench-spacer" aria-hidden="true" />
                    {ownMembers.length > 0 && (
                      <BattleTeamStrip
                        side="self"
                        members={ownMembers}
                        disabled={blockedByModeration}
                        onChooseSwitch={(slot) => invoke(() => onChooseSwitch?.(slot))}
                      />
                    )}
                    <div class="battle-arena-aside battle-arena-aside-forfeit">
                      {status !== 'ended' && (
                        <section class="forfeit-section" aria-label="Forfeit">
                          {!battle.pendingForfeit ? (
                            <button
                              type="button"
                              class="battle-forfeit-button"
                              disabled={blockedByModeration}
                              onClick={() => onRequestForfeit?.()}
                            >
                              <Icon name="flag" class="battle-forfeit-icon" />
                              Forfeit
                            </button>
                          ) : (
                            <div
                              class="forfeit-confirm"
                              role="alertdialog"
                              aria-label="Confirm forfeit"
                            >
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
                                <button
                                  type="button"
                                  class="button"
                                  onClick={() => onCancelForfeit?.()}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}
                        </section>
                      )}
                    </div>
                  </div>
                </div>
              </div>
              {fx && (
                <>
                  <span
                    key={`fx-lifecycle-${fx.token}`}
                    class="battle-fx-lifecycle"
                    aria-hidden="true"
                    onAnimationEnd={() => {
                      setFx((current) => (current?.token === fx.token ? null : current));
                    }}
                  />
                  {fx.projectile && (
                    <div class="battle-fx-layer" aria-hidden="true">
                      <span
                        key={`fx-projectile-${fx.token}`}
                        class={`battle-fx-projectile ${
                          fx.projectile.sameSide
                            ? `is-same-side is-target-${fx.projectile.targetSide}`
                            : fx.projectile.actorSide === 'self'
                              ? 'is-self-to-opponent'
                              : 'is-opponent-to-self'
                        }`}
                        data-type={fx.projectile.moveType}
                        data-category={fx.projectile.category}
                      />
                      <span
                        key={`fx-impact-${fx.token}`}
                        class={`battle-fx-impact is-target-${fx.projectile.targetSide}`}
                        data-type={fx.projectile.moveType}
                        data-category={fx.projectile.category}
                      />
                    </div>
                  )}
                </>
              )}
            </div>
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

            <BattleChat
              serverMessages={battle.serverMessages}
              selfName={fight.players.self.name}
              opponentName={fight.players.opponent.name}
              disabled={
                status === 'ended' ||
                blockedByModeration ||
                (connectionState !== undefined && connectionState !== 'connected')
              }
              onSendChat={onSendChat}
            />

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
          </div>

          <aside class="battle-side-column" aria-label="Battle field and coach explanations">
            <FieldBar field={fight.state.field} turn={fight.turn} />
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

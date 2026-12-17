import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { Icon } from '../components/Icon';
import { SpeciesSprite } from '../components/SpeciesSprite';
import {
  isFormatAvailable,
  isLocalPreviewAccepted,
  isTeamQueueable,
  validationLabel,
  type LobbyTeam,
} from '../state/lobby';
import type { AccountSession } from '../state/session';

export interface LobbyProps {
  session: AccountSession;
  teams: LobbyTeam[];
  advertisedFormatIds: readonly string[];
  selectedTeamId: string | null;
  queued: boolean;
  loading?: boolean;
  error?: string | null;
  onSelectTeam: (teamId: string) => void;
  onJoinQueue: (teamId: string) => Promise<void> | void;
  onCancelQueue: () => Promise<void> | void;
  onReconnect: () => Promise<void> | void;
}

const CONNECTION_TEXT: Record<AccountSession['connectionState'], string> = {
  connected: 'Connected',
  reconnecting: 'Reconnecting…',
  disconnected: 'Disconnected',
};

type CheckState = 'ready' | 'blocked' | 'pending';

/**
 * Lobby screen (FR-004, FR-007, FR-014, FR-034, FR-045): saved-team selection, server-sourced
 * queue gate, server-advertised format availability, queue/cancel, recovery, and moderation
 * notices. No automatic queueing or reconnect happens here.
 */
export function Lobby({
  session,
  teams,
  advertisedFormatIds,
  selectedTeamId,
  queued,
  loading = false,
  error = null,
  onSelectTeam,
  onJoinQueue,
  onCancelQueue,
  onReconnect,
}: LobbyProps) {
  const selectedTeam = teams.find((team) => team.id === selectedTeamId) ?? null;
  const formatAvailable = isFormatAvailable(advertisedFormatIds, 'gen9monotype');
  const connected = session.connectionState === 'connected';
  const moderationBlocked = session.moderationBlocked || Boolean(session.moderationNotice);
  const canJoin =
    !loading &&
    !error &&
    connected &&
    !moderationBlocked &&
    formatAvailable &&
    !queued &&
    Boolean(selectedTeam) &&
    isTeamQueueable(selectedTeam?.validation);

  const notice = session.moderationNotice;
  const formatState: CheckState =
    advertisedFormatIds.length === 0 ? 'pending' : formatAvailable ? 'ready' : 'blocked';
  const agentReady = connected && Boolean(session.username) && !moderationBlocked;
  const selectedQueueable = Boolean(selectedTeam) && isTeamQueueable(selectedTeam?.validation);

  const readiness: Array<{ id: string; label: string; detail: string; state: CheckState }> = [
    {
      id: 'account',
      label: 'Account',
      detail: session.username ? `Signed in as ${session.username}` : 'Not signed in',
      state: connected && Boolean(session.username) && !moderationBlocked ? 'ready' : 'blocked',
    },
    {
      id: 'connection',
      label: 'Connection',
      detail: CONNECTION_TEXT[session.connectionState],
      state: connected ? 'ready' : 'blocked',
    },
    {
      id: 'format',
      label: 'Format',
      detail:
        advertisedFormatIds.length === 0
          ? 'Waiting for the server format list…'
          : formatAvailable
            ? 'Gen 9 Monotype advertised'
            : 'Gen 9 Monotype unavailable',
      state: formatState,
    },
    {
      id: 'team',
      label: 'Team',
      detail: selectedTeam
        ? `${selectedTeam.name} — ${
            selectedQueueable ? 'validated by the server' : 'not validated by the server'
          }`
        : 'No team selected',
      state: selectedQueueable ? 'ready' : 'blocked',
    },
  ];

  const readinessIcon = (state: CheckState) =>
    state === 'ready' ? 'check' : state === 'pending' ? 'dot' : 'alert';

  return (
    <section class="screen-section lobby-screen" aria-labelledby="lobby-heading">
      <header class="page-heading-row">
        <div>
          <h3 id="lobby-heading" class="section-heading">
            Queue for Gen 9 Monotype
          </h3>
        </div>
      </header>

      {session.conflictNotice && (
        <section class="state-panel state-error notice-panel" role="alert">
          <p>{session.conflictNotice}</p>
        </section>
      )}
      {notice && (
        <section
          class="state-panel state-error notice-panel"
          role="alert"
          aria-label="Moderation notice"
        >
          <p>{notice}</p>
        </section>
      )}

      {session.connectionState === 'disconnected' && (
        <section class="state-panel recovery-panel" aria-label="Connection recovery">
          <p>The connection is closed. Reconnecting only happens when you choose it.</p>
          <button
            type="button"
            class="button"
            disabled={moderationBlocked}
            onClick={() => {
              void Promise.resolve(onReconnect()).catch(() => {});
            }}
          >
            Reconnect
          </button>
        </section>
      )}

      {loading ? (
        <LoadingState label="Loading your saved teams…" />
      ) : error ? (
        <ErrorState title="Could not load the lobby" message={error} />
      ) : (
        <div class="lobby-layout">
          <div class="lobby-main">
            {advertisedFormatIds.length === 0 ? (
              <p class="state-panel format-status format-pending">
                <Icon name="dot" class="format-status-icon" />
                Waiting for the server format list…
              </p>
            ) : !formatAvailable ? (
              <section class="state-panel state-error format-unavailable" role="alert">
                <p>
                  Gen 9 Monotype is not available on this server. Queueing is disabled and no other
                  format will be queued.
                </p>
              </section>
            ) : (
              <p class="state-panel format-status format-ready">
                <Icon name="check" class="format-status-icon" />
                Server advertises Gen 9 Monotype
              </p>
            )}

            {teams.length === 0 ? (
              <EmptyState
                title="No saved teams"
                description="Create a team in the team builder and validate it with the server before queueing."
              />
            ) : (
              <fieldset class="team-picker" aria-label="Saved teams">
                <legend>Select a saved team</legend>
                <ul class="team-list">
                  {teams.map((team) => {
                    const queueable = isTeamQueueable(team.validation);
                    const previewOnly = isLocalPreviewAccepted(team.validation);
                    const selected = team.id === selectedTeamId;
                    const teamType = team.sharedType;
                    return (
                      <li
                        class={`team-option${selected ? ' is-selected' : ''}${
                          queueable ? ' is-queueable' : ' is-not-queueable'
                        }`}
                        key={team.id}
                        data-selected={selected ? 'true' : 'false'}
                        data-type={teamType}
                      >
                        <label class="team-option-label">
                          <input
                            type="radio"
                            name="lobby-team"
                            value={team.id}
                            checked={selected}
                            onClick={() => onSelectTeam(team.id)}
                            onChange={() => onSelectTeam(team.id)}
                          />
                          {teamType && (
                            <span
                              class="type-emblem type-emblem-small"
                              data-type={teamType}
                              aria-hidden="true"
                            >
                              {team.leadSpecies ? (
                                <SpeciesSprite
                                  species={team.leadSpecies}
                                  class="team-lead-sprite"
                                />
                              ) : (
                                teamType.charAt(0).toUpperCase()
                              )}
                            </span>
                          )}
                          <span class="team-option-text">
                            <span class="team-option-name">
                              {team.name}
                              {teamType && (
                                <span class="type-badge mon-type-chip" data-type={teamType}>
                                  {teamType}
                                </span>
                              )}
                            </span>
                            <span class="team-option-hint">
                              {queueable
                                ? 'Ready for matchmaking'
                                : previewOnly
                                  ? 'Preview only — validate with the server to queue'
                                  : 'Not validated yet'}
                            </span>
                          </span>
                        </label>
                        <span
                          class="badge team-validation-badge"
                          data-source={team.validation.source}
                          data-verdict={team.validation.verdict}
                        >
                          {queueable ? '✓ ' : previewOnly ? '◌ ' : '× '}
                          {validationLabel(team.validation)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            )}
          </div>

          <aside class="lobby-summary state-panel" aria-label="Match readiness">
            <h4>Queue checklist</h4>
            <ul class="readiness-list">
              {readiness.map((item) => (
                <li class={`readiness-item is-${item.state}`} key={item.id} data-check={item.id}>
                  <span class="readiness-icon" aria-hidden="true">
                    <Icon name={readinessIcon(item.state)} />
                  </span>
                  <span class="readiness-text">
                    <strong>{item.label}</strong>
                    <span>{item.detail}</span>
                  </span>
                </li>
              ))}
            </ul>

            {selectedTeam && !selectedQueueable && (
              <p class="queue-gate-note">
                Preview (not final): only a team accepted by the server validator can join the
                queue.
              </p>
            )}

            {queued ? (
              <section class="state-panel queued-panel" role="status" aria-live="polite">
                <span class="queued-pulse" aria-hidden="true" />
                <p>Queued — searching for a Gen 9 Monotype opponent…</p>
                <button
                  type="button"
                  class="button button-block"
                  disabled={moderationBlocked || !connected}
                  onClick={() => {
                    void onCancelQueue();
                  }}
                >
                  Cancel queue
                </button>
              </section>
            ) : (
              <>
                <button
                  type="button"
                  class="button button-primary button-block button-large join-queue-button"
                  disabled={!canJoin}
                  onClick={() => {
                    if (selectedTeam) void onJoinQueue(selectedTeam.id);
                  }}
                >
                  Join Gen 9 Monotype queue
                </button>
                {!canJoin && (
                  <p class="queue-gate-note">
                    {agentReady
                      ? 'Finish the remaining checklist items to enable the queue.'
                      : 'Sign in, connect, and resolve any notices to enable the queue.'}
                  </p>
                )}
              </>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}

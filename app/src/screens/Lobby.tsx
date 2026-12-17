import { EmptyState, ErrorState, LoadingState } from '../components/States';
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

const CONNECTION_LABEL: Record<AccountSession['connectionState'], string> = {
  connected: '● Connected',
  reconnecting: '◌ Reconnecting…',
  disconnected: '○ Disconnected',
};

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

  return (
    <section class="screen-section lobby-screen" aria-labelledby="lobby-heading">
      <h3 id="lobby-heading" class="section-heading">
        Queue for Gen 9 Monotype
      </h3>
      <p class="connection-state" data-connection-state={session.connectionState}>
        Connection: {CONNECTION_LABEL[session.connectionState]}
      </p>
      {session.username && <p>Signed in as {session.username}</p>}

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
        <>
          {advertisedFormatIds.length === 0 ? (
            <p class="state-panel format-status">Waiting for the server format list…</p>
          ) : !formatAvailable ? (
            <section class="state-panel state-error format-unavailable" role="alert">
              <p>
                Gen 9 Monotype is not available on this server. Queueing is disabled and no other
                format will be queued.
              </p>
            </section>
          ) : (
            <p class="format-status">Server advertises Gen 9 Monotype</p>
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
                  return (
                    <li class="team-option" key={team.id}>
                      <label class="team-option-label">
                        <input
                          type="radio"
                          name="lobby-team"
                          value={team.id}
                          checked={selected}
                          onClick={() => onSelectTeam(team.id)}
                          onChange={() => onSelectTeam(team.id)}
                        />
                        <span class="team-option-name">{team.name}</span>
                      </label>
                      <span
                        class="badge team-validation-badge"
                        data-source={team.validation.source}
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

          {selectedTeam && !isTeamQueueable(selectedTeam.validation) && (
            <p class="queue-gate-note">
              Preview (not final): only a team accepted by the server validator can join the queue.
            </p>
          )}

          {queued && (
            <section class="state-panel queued-panel" role="status" aria-live="polite">
              <p>Queued — searching for a Gen 9 Monotype opponent…</p>
              <button
                type="button"
                class="button"
                disabled={moderationBlocked || !connected}
                onClick={() => {
                  void onCancelQueue();
                }}
              >
                Cancel queue
              </button>
            </section>
          )}

          {!queued && (
            <button
              type="button"
              class="button button-primary join-queue-button"
              disabled={!canJoin}
              onClick={() => {
                if (selectedTeam) void onJoinQueue(selectedTeam.id);
              }}
            >
              Join Gen 9 Monotype queue
            </button>
          )}
        </>
      )}
    </section>
  );
}

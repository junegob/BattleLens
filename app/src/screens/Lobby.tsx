import { useEffect, useState } from 'preact/hooks';

import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { Icon } from '../components/Icon';
import { SearchableSelect } from '../components/SearchableSelect';
import { SpeciesSprite } from '../components/SpeciesSprite';
import { TypeBadge } from '../components/TypeIcon';
import { formatLabel, getGameFormat, listGameFormats } from '../../../coach/src/dex';
import { getSpeciesTypes } from '../../../teambuilder/src/monotype';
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
  selectedFormatId?: string;
  selectedTeamId: string | null;
  queued: boolean;
  loading?: boolean;
  error?: string | null;
  onSelectTeam: (teamId: string) => void;
  onSelectFormat?: (formatId: string) => void;
  onJoinQueue: (teamId: string | null) => Promise<void> | void;
  onCancelQueue: () => Promise<void> | void;
  onReconnect: () => Promise<void> | void;
  onEditTeam?: (teamId: string) => void;
  editLocked?: boolean;
}

/**
 * Lobby screen (FR-004, FR-007, FR-014, FR-034, FR-045): saved-team selection, server-sourced
 * queue gate, server-advertised format availability, queue/cancel, recovery, and moderation
 * notices. No automatic queueing or reconnect happens here.
 */
export function Lobby({
  session,
  teams,
  advertisedFormatIds,
  selectedFormatId,
  selectedTeamId,
  queued,
  loading = false,
  error = null,
  onSelectTeam,
  onSelectFormat,
  onJoinQueue,
  onCancelQueue,
  onReconnect,
  onEditTeam,
  editLocked = false,
}: LobbyProps) {
  const [localFormatId, setLocalFormatId] = useState(selectedFormatId ?? 'gen9monotype');
  useEffect(() => {
    if (selectedFormatId) setLocalFormatId(selectedFormatId);
  }, [selectedFormatId]);

  const activeFormatId = selectedFormatId ?? localFormatId;
  const activeFormat = getGameFormat(activeFormatId);
  const isRandomFormat = activeFormat?.teamMode === 'random';
  const queueName = formatLabel(activeFormatId);
  const formatAvailable = isFormatAvailable(advertisedFormatIds, activeFormatId);
  const advertisedFormats = listGameFormats().filter((format) =>
    advertisedFormatIds.includes(format.id),
  );
  const matchingTeams = isRandomFormat
    ? []
    : teams.filter((team) => (team.format ?? 'gen9monotype') === activeFormatId);
  const selectedTeam = matchingTeams.find((team) => team.id === selectedTeamId) ?? null;
  const connected = session.connectionState === 'connected';
  const moderationBlocked = session.moderationBlocked || Boolean(session.moderationNotice);
  const canJoin =
    !loading &&
    !error &&
    connected &&
    !moderationBlocked &&
    formatAvailable &&
    !queued &&
    (isRandomFormat || (Boolean(selectedTeam) && isTeamQueueable(selectedTeam?.validation)));

  const notice = session.moderationNotice;
  const selectedQueueable = Boolean(selectedTeam) && isTeamQueueable(selectedTeam?.validation);

  const chooseFormat = (formatId: string) => {
    setLocalFormatId(formatId);
    onSelectFormat?.(formatId);
  };

  return (
    <section class="screen-section lobby-screen" aria-labelledby="lobby-heading">
      <header class="page-heading-row">
        <div>
          <h3 id="lobby-heading" class="section-heading">
            Queue for {queueName}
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
            ) : (
              <>
                {advertisedFormats.length > 0 && (
                  <div class="state-panel format-selector">
                    <SearchableSelect
                      id="lobby-format"
                      ariaLabel="Game format"
                      value={activeFormatId}
                      options={[
                        ...advertisedFormats.map((format) => ({
                          value: format.id,
                          label: format.label,
                        })),
                        ...(!advertisedFormats.some((format) => format.id === activeFormatId)
                          ? [{ value: activeFormatId, label: queueName }]
                          : []),
                      ]}
                      placeholder="Select format"
                      disabled={queued || advertisedFormats.length <= 1}
                      onChange={chooseFormat}
                    />
                  </div>
                )}
                {!formatAvailable ? (
                  <section class="state-panel state-error format-unavailable" role="alert">
                    <p>
                      {queueName} is not available on this server. Queueing is disabled; pick
                      another advertised format that supports team play.
                    </p>
                  </section>
                ) : (
                  <p class="state-panel format-status format-ready">
                    <Icon name="check" class="format-status-icon" />
                    Server advertises {queueName}
                  </p>
                )}
              </>
            )}

            {isRandomFormat ? (
              <p class="state-panel format-note">
                Random format: the server generates your team. No saved team is needed.
              </p>
            ) : matchingTeams.length === 0 ? (
              <EmptyState
                title="No saved teams"
                description={`Create a ${queueName} team in the team builder and validate it with the server before queueing.`}
              />
            ) : (
              <fieldset class="team-picker" aria-label="Saved teams">
                <legend>Select a saved team</legend>
                <ul class="team-list">
                  {matchingTeams.map((team) => {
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
                          {team.members && team.members.length > 0 ? (
                            <span
                              class="team-option-sprites"
                              role="img"
                              aria-label={`Team members: ${team.members
                                .map((member) => member.species)
                                .join(', ')}`}
                            >
                              {team.members.slice(0, 6).map((member, index) => {
                                const types = getSpeciesTypes(member.species);
                                return (
                                  <span
                                    class="team-option-sprite"
                                    key={`${member.species}-${index}`}
                                    data-type={types[0] ?? teamType}
                                    data-type2={types[1] ?? undefined}
                                    aria-hidden="true"
                                  >
                                    <SpeciesSprite
                                      species={member.species}
                                      shiny={member.shiny}
                                      class="team-option-sprite-img"
                                    />
                                  </span>
                                );
                              })}
                            </span>
                          ) : (
                            teamType && (
                              <span
                                class="type-emblem type-emblem-small"
                                data-type={teamType}
                                aria-hidden="true"
                              >
                                {team.leadSpecies ? (
                                  <SpeciesSprite
                                    species={team.leadSpecies}
                                    shiny={team.leadShiny}
                                    class="team-lead-sprite"
                                  />
                                ) : (
                                  teamType.charAt(0).toUpperCase()
                                )}
                              </span>
                            )
                          )}
                          {(!team.members || team.members.length === 0) &&
                            !teamType &&
                            team.leadSpecies && (
                              <span class="type-emblem type-emblem-small" aria-hidden="true">
                                <SpeciesSprite
                                  species={team.leadSpecies}
                                  shiny={team.leadShiny}
                                  class="team-lead-sprite"
                                />
                              </span>
                            )}
                          <span class="team-option-text">
                            <span class="team-option-name">
                              {team.name}
                              {teamType && <TypeBadge type={teamType} class="mon-type-chip" />}
                            </span>
                            <span class="team-option-hint">
                              {queueable
                                ? 'Ready for matchmaking'
                                : previewOnly
                                  ? 'Preview only - validate with the server to queue'
                                  : 'Not validated yet'}
                            </span>
                          </span>
                        </label>
                        <span class="team-option-actions">
                          <span
                            class="badge team-validation-badge"
                            data-source={team.validation.source}
                            data-verdict={team.validation.verdict}
                          >
                            {queueable ? '✓ ' : previewOnly ? '◌ ' : '× '}
                            {validationLabel(team.validation)}
                          </span>
                          {onEditTeam && (
                            <button
                              type="button"
                              class="button button-small button-icon-only lobby-edit-team"
                              aria-label={`Edit ${team.name}`}
                              title={
                                queued || editLocked
                                  ? 'Editing is disabled while queued or in battle.'
                                  : `Edit ${team.name}`
                              }
                              disabled={queued || editLocked}
                              onClick={() => onEditTeam(team.id)}
                            >
                              <Icon name="editor" class="button-icon" />
                            </button>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            )}
            <div class="lobby-action-bar">
              {queued ? (
                <>
                  <section
                    class="state-panel queued-panel lobby-queued-panel"
                    role="status"
                    aria-live="polite"
                  >
                    <span class="queued-pulse" aria-hidden="true" />
                    <p>Queued - searching for a {queueName} opponent.</p>
                  </section>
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
                </>
              ) : (
                <>
                  <div class="lobby-action-note">
                    {!isRandomFormat && selectedTeam && !selectedQueueable ? (
                      <p class="queue-gate-note">
                        Preview (not final): only a team accepted by the server validator can start
                        the queue.
                      </p>
                    ) : !canJoin ? (
                      <p class="queue-gate-note">
                        {connected && Boolean(session.username) && !moderationBlocked
                          ? 'Select a server-validated team and make sure this format is available to start the queue.'
                          : 'Sign in, connect, and resolve any notices to start the queue.'}
                      </p>
                    ) : (
                      <p class="queue-ready-note">Ready to search for a {queueName} opponent.</p>
                    )}
                  </div>
                  <button
                    type="button"
                    class="button button-primary button-large join-queue-button"
                    disabled={!canJoin}
                    onClick={() => {
                      if (isRandomFormat) void onJoinQueue(null);
                      else if (selectedTeam) void onJoinQueue(selectedTeam.id);
                    }}
                  >
                    Start queue
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

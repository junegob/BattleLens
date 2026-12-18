import { useEffect, useState } from 'preact/hooks';

import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { Icon } from '../components/Icon';
import { SearchableSelect } from '../components/SearchableSelect';
import { SpeciesSprite } from '../components/SpeciesSprite';
import { TypeMatchupBadges } from '../components/TypeMatchupBadges';
import { FriendChallenges, type FriendChallengesProps } from '../components/FriendChallenges';
import { LobbyRooms, type LobbyRoomsProps } from '../components/LobbyRooms';
import { formatLabel } from '../../../coach/src/dex';
import type { AdvertisedFormat } from '../../../coach/src/protocol/stream';
import { advertisedFormatOptions, resolveFormatInfo } from '../state/format-options';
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
  advertisedFormats?: readonly AdvertisedFormat[];
  selectedFormatId?: string;
  favoriteFormatIds?: readonly string[];
  onToggleFavoriteFormat?: (formatId: string) => void;
  selectedTeamId: string | null;
  queued: boolean;
  loading?: boolean;
  error?: string | null;
  onSelectTeam: (teamId: string) => void;
  onSelectFormat?: (formatId: string) => void;
  onJoinQueue: (teamId: string | null) => Promise<void> | void;
  onCancelQueue: () => Promise<void> | void;
  onEditTeam?: (teamId: string) => void;
  editLocked?: boolean;
  challenges?: FriendChallengesProps;
  rooms?: LobbyRoomsProps;
}

/**
 * Lobby screen (FR-004, FR-007, FR-014, FR-034, FR-045): saved-team selection, server-sourced
 * queue gate, server-advertised format availability, queue/cancel, and moderation
 * notices. No automatic queueing or reconnect happens here.
 */
export function Lobby({
  session,
  teams,
  advertisedFormatIds,
  advertisedFormats = [],
  selectedFormatId,
  favoriteFormatIds = [],
  onToggleFavoriteFormat,
  selectedTeamId,
  queued,
  loading = false,
  error = null,
  onSelectTeam,
  onSelectFormat,
  onJoinQueue,
  onCancelQueue,
  onEditTeam,
  editLocked = false,
  challenges,
  rooms,
}: LobbyProps) {
  const [localFormatId, setLocalFormatId] = useState(selectedFormatId ?? 'gen9monotype');
  useEffect(() => {
    if (selectedFormatId) setLocalFormatId(selectedFormatId);
  }, [selectedFormatId]);

  const activeFormatId = selectedFormatId ?? localFormatId;
  const activeFormat = resolveFormatInfo(activeFormatId, advertisedFormats);
  const isRandomFormat = activeFormat?.teamMode === 'random';
  const queueName = activeFormat?.label ?? formatLabel(activeFormatId);
  const formatAvailable = isFormatAvailable(advertisedFormatIds, activeFormatId);
  const advertisedOptions = advertisedFormatOptions(advertisedFormats, advertisedFormatIds);
  const pickerOptions = advertisedOptions.some((option) => option.value === activeFormatId)
    ? advertisedOptions
    : [
        ...advertisedOptions,
        {
          value: activeFormatId,
          label: queueName,
          section: activeFormat?.category ?? 'Other Formats',
          column: 1,
          generation: activeFormat?.generation ?? null,
          searchText: `${formatLabel(activeFormatId)} ${activeFormat?.name ?? ''}`,
        },
      ];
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
                {advertisedOptions.length > 0 && (
                  <div class="state-panel format-selector">
                    <SearchableSelect
                      id="lobby-format"
                      ariaLabel="Game format"
                      value={activeFormatId}
                      options={pickerOptions}
                      favoriteValues={favoriteFormatIds}
                      onToggleFavorite={onToggleFavoriteFormat}
                      placeholder="Select format"
                      disabled={queued || advertisedOptions.length <= 1}
                      onChange={chooseFormat}
                    />
                  </div>
                )}
                {advertisedOptions.length === 0 && (
                  <p class="state-panel format-note">
                    This server is not advertising any searchable battle formats.
                  </p>
                )}
                {!formatAvailable && (
                  <section class="state-panel state-error format-unavailable" role="alert">
                    <p>
                      {queueName} is not available on this server. Queueing is disabled; pick
                      another advertised format that supports team play.
                    </p>
                  </section>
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
                              {teamType && (
                                <TypeMatchupBadges
                                  types={[teamType]}
                                  badgeClass="mon-type-chip"
                                  id={`lobby-team-type-tip-${team.id}`}
                                  interactive={false}
                                />
                              )}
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
            {challenges && <FriendChallenges {...challenges} />}
            {rooms && <LobbyRooms {...rooms} />}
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
                  {!canJoin && !(connected && Boolean(session.username) && !moderationBlocked) ? (
                    <div class="lobby-action-note">
                      <p class="queue-gate-note">
                        Sign in, connect, and resolve any notices to start the queue.
                      </p>
                    </div>
                  ) : null}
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

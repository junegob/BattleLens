import { useEffect, useMemo, useState } from 'preact/hooks';

import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { Icon } from '../components/Icon';
import { SearchableSelect, type SearchableSelectOption } from '../components/SearchableSelect';
import { SearchFilterInput } from '../components/SearchFilterInput';
import { SpeciesSprite } from '../components/SpeciesSprite';
import { TypeLabel } from '../components/TypeIcon';
import { TypeMatchupBadges } from '../components/TypeMatchupBadges';
import { formatLabel } from '../../../coach/src/dex';
import { teamFormatOptionsWith } from '../state/format-options';
import {
  matchesTeamFilter,
  parseTeamFilterQuery,
  suggestTeamFilters,
  teamFilterQueryIsEmpty,
} from '../state/team-filters';
import { getSpeciesTypes } from '../../../teambuilder/src/monotype';
import { validationLabel } from '../../../teambuilder/src/validation';
import type { Team } from '../../../teambuilder/src/types';

function typesForSpecies(species: string): string[] {
  if (!species) return [];
  try {
    return getSpeciesTypes(species);
  } catch {
    return [];
  }
}

export interface TeamListProps {
  teams: Team[];
  loading?: boolean;
  error?: string | null;
  formatFilter?: string | null;
  additionalFormats?: readonly SearchableSelectOption[];
  favoriteFormatIds?: readonly string[];
  onToggleFavoriteFormat?: (formatId: string) => void;
  onClearFormatFilter?: () => void;
  editLocked?: boolean;
  lockReason?: string | null;
  onOpen: (teamId: string) => void;
  onCreate: (format?: string) => void | Promise<void>;
  onDuplicate: (teamId: string) => void | Promise<void>;
  onRename: (teamId: string, name: string) => void | Promise<void>;
  onDelete: (teamId: string) => void | Promise<void>;
  onStudy?: (teamId: string) => void;
  onRefresh?: () => void | Promise<void>;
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

function TeamNameInput({
  team,
  editLocked,
  onRename,
}: {
  team: Team;
  editLocked: boolean;
  onRename: (teamId: string, name: string) => void | Promise<void>;
}) {
  const [value, setValue] = useState(team.name);
  useEffect(() => {
    setValue(team.name);
  }, [team.id, team.name]);
  const commit = () => {
    if (editLocked) return;
    const next = value.trim();
    if (!next) {
      setValue(team.name);
      return;
    }
    if (next !== team.name) {
      run(() => onRename(team.id, next));
    } else if (value !== team.name) {
      setValue(team.name);
    }
  };
  return (
    <input
      class="team-name-input"
      aria-label="Team name"
      type="text"
      value={value}
      disabled={editLocked}
      placeholder="Team name"
      onInput={(event) => setValue(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          setValue(team.name);
        }
      }}
    />
  );
}

export function TeamList({
  teams,
  loading = false,
  error = null,
  formatFilter = null,
  additionalFormats,
  favoriteFormatIds = [],
  onToggleFavoriteFormat,
  onClearFormatFilter,
  editLocked = false,
  lockReason = null,
  onOpen,
  onCreate,
  onDuplicate,
  onRename,
  onDelete,
  onStudy,
  onRefresh,
}: TeamListProps) {
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const formatOptions = useMemo(
    () => teamFormatOptionsWith(additionalFormats),
    [additionalFormats],
  );
  const activeFormat = formatFilter
    ? (formatOptions.find((format) => format.value === formatFilter) ?? null)
    : null;
  const [newTeamFormat, setNewTeamFormat] = useState(activeFormat?.value ?? 'gen9monotype');

  useEffect(() => {
    if (activeFormat && activeFormat.value !== newTeamFormat) {
      setNewTeamFormat(activeFormat.value);
    }
  }, [activeFormat?.value]);

  useEffect(() => {
    if (pendingDeleteId && !teams.some((team) => team.id === pendingDeleteId)) {
      setPendingDeleteId(null);
    }
  }, [teams, pendingDeleteId]);

  const parsedFilter = useMemo(() => parseTeamFilterQuery(filterQuery), [filterQuery]);
  const inlineFiltersActive = !teamFilterQueryIsEmpty(parsedFilter);
  const teamSpeciesOptions = useMemo(() => {
    const names = new Map<string, string>();
    for (const team of teams) {
      for (const set of team.sets) {
        const name = set.species.trim();
        if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
      }
    }
    return [...names.values()].sort((left, right) => left.localeCompare(right));
  }, [teams]);
  const teamFormatChoices = useMemo(() => {
    const choices = new Map<string, string>();
    for (const team of teams) {
      const value = (team.format || 'gen9monotype').toLowerCase();
      if (choices.has(value)) continue;
      const known = formatOptions.find((option) => option.value.toLowerCase() === value);
      choices.set(value, known?.label ?? formatLabel(value));
    }
    return [...choices.entries()]
      .map(([value, label]) => ({ value, label }))
      .sort((left, right) => left.label.localeCompare(right.label));
  }, [teams, formatOptions]);
  const queryFilteredTeams = useMemo(() => {
    if (!inlineFiltersActive) return teams;
    return teams.filter((team) =>
      matchesTeamFilter(team, parsedFilter, {
        formats: teamFormatChoices,
        species: teamSpeciesOptions,
      }),
    );
  }, [teams, inlineFiltersActive, parsedFilter, teamFormatChoices, teamSpeciesOptions]);

  if (loading) {
    return <LoadingState label="Loading your saved teams." />;
  }
  if (error) {
    return (
      <ErrorState
        title="Could not load saved teams"
        message={error}
        onRetry={onRefresh ? () => void Promise.resolve(onRefresh()).catch(() => {}) : undefined}
      />
    );
  }

  const visibleTeams = activeFormat
    ? queryFilteredTeams.filter((team) => (team.format || 'gen9monotype') === activeFormat.value)
    : queryFilteredTeams;
  const hasFilters = inlineFiltersActive || Boolean(activeFormat);
  const showInlineEmptyState = teams.length > 0 && inlineFiltersActive;

  return (
    <section class="screen-section team-list-screen" aria-labelledby="team-list-heading">
      <header class="page-heading-row">
        <div>
          <h3 id="team-list-heading" class="section-heading">
            {activeFormat ? `${activeFormat.label} Teams` : 'Saved teams'}
          </h3>
        </div>
        <div class="page-actions team-create-actions">
          <SearchableSelect
            id="new-team-format"
            ariaLabel="New team format"
            value={newTeamFormat}
            options={formatOptions}
            favoriteValues={favoriteFormatIds}
            onToggleFavorite={onToggleFavoriteFormat}
            placeholder="Select format"
            disabled={editLocked}
            class="team-create-format"
            onChange={setNewTeamFormat}
          />
          <button
            type="button"
            class="button button-primary"
            disabled={editLocked}
            onClick={() => run(() => onCreate(newTeamFormat))}
          >
            <Icon name="editor" class="button-icon" />
            Create team
          </button>
        </div>
      </header>

      {editLocked && (
        <section class="state-panel edit-lock-notice" role="status" aria-live="polite">
          <p>Editing is disabled while queued or in battle. {lockReason ? lockReason : ''}</p>
        </section>
      )}

      {teams.length > 0 && (
        <div class="team-filter-toolbar" role="search" aria-label="Filter saved teams">
          <SearchFilterInput
            id="team-list-filter"
            ariaLabel="Filter saved teams"
            value={filterQuery}
            placeholder="Filter teams — pokemon:pikachu pokemon:gyarados format:gen9monotype validity:valid"
            suggest={(value, cursor) =>
              suggestTeamFilters(value, cursor, {
                formats: teamFormatChoices,
                species: teamSpeciesOptions,
              })
            }
            onValueChange={setFilterQuery}
          />
          {(inlineFiltersActive || filterQuery.trim().length > 0) && (
            <button type="button" class="button button-small" onClick={() => setFilterQuery('')}>
              Clear filters
            </button>
          )}
        </div>
      )}

      {hasFilters && teams.length > 0 && (
        <p class="team-filter-count" role="status">
          Showing {visibleTeams.length} of {teams.length} saved teams
        </p>
      )}

      {activeFormat && (
        <section class="state-panel format-filter-notice" role="status">
          <p>
            Showing <strong>{activeFormat.label}</strong> teams only.
          </p>
          {onClearFormatFilter && (
            <button type="button" class="button button-small" onClick={onClearFormatFilter}>
              Show all teams
            </button>
          )}
        </section>
      )}

      {visibleTeams.length === 0 ? (
        showInlineEmptyState ? (
          <EmptyState
            title="No teams match these filters"
            description="Try a different search or clear the active filters."
          >
            <button type="button" class="button button-small" onClick={() => setFilterQuery('')}>
              Clear filters
            </button>
          </EmptyState>
        ) : (
          <EmptyState
            title={activeFormat ? `No ${activeFormat.label} teams` : 'No saved teams'}
            description={
              activeFormat
                ? `Create a ${activeFormat.label} team to start building offline.`
                : 'Create a team to start building offline.'
            }
          />
        )
      ) : (
        <ul class="team-card-list">
          {visibleTeams.map((team) => {
            const label = validationLabel(team.validation);
            const isPreview = team.validation.source === 'local-preview';
            const isDeleting = pendingDeleteId === team.id;
            const initial = team.sharedType
              ? team.sharedType.charAt(0).toUpperCase()
              : formatLabel(team.format).charAt(0).toUpperCase();
            return (
              <li
                key={team.id}
                class={`team-card${team.draft ? ' has-draft' : ''}${
                  isDeleting ? ' is-confirming-delete' : ''
                }`}
                data-team-id={team.id}
                data-type={team.sharedType}
              >
                <div class="team-card-main">
                  <span
                    class="type-emblem"
                    data-type={team.sharedType || undefined}
                    aria-hidden="true"
                  >
                    {team.sharedType ? (
                      <TypeLabel type={team.sharedType}>{initial}</TypeLabel>
                    ) : (
                      initial
                    )}
                  </span>
                  <div class="team-card-body">
                    <div class="team-card-header">
                      <h4 class="team-card-name sr-only">{team.name}</h4>
                      <TeamNameInput team={team} editLocked={editLocked} onRename={onRename} />
                      <div class="team-card-badges">
                        <span class="badge team-format-badge">{formatLabel(team.format)}</span>
                        {team.sharedType && (
                          <TypeMatchupBadges
                            types={[team.sharedType]}
                            id={`team-shared-type-tip-${team.id}`}
                          />
                        )}
                        <span
                          class="badge team-validation-badge"
                          data-source={team.validation.source}
                          data-verdict={team.validation.verdict}
                        >
                          {label}
                        </span>
                        {team.draft && (
                          <span class="badge team-draft-badge">Draft (unsaved edits)</span>
                        )}
                        {isPreview && team.validation.verdict === 'accepted' && (
                          <span class="badge badge-muted">Not usable for queueing</span>
                        )}
                      </div>
                    </div>
                    <p class="team-card-meta">
                      {team.sets.length} {team.sets.length === 1 ? 'Pokémon' : 'Pokémon'} ·{' '}
                      {formatLabel(team.format)}
                    </p>
                    <ul class="team-roster-preview" aria-label={`${team.name} Pokémon`}>
                      {team.sets.map((set, index) => {
                        const types = typesForSpecies(set.species);
                        return (
                          <li
                            class="roster-chip"
                            key={`${team.id}-${index}-${set.species}`}
                            data-type={types[0] ?? team.sharedType}
                            data-type2={types[1] ?? undefined}
                          >
                            <SpeciesSprite
                              species={set.species}
                              shiny={set.shiny}
                              class="roster-sprite"
                            />
                            <span class="roster-chip-name">{set.species}</span>
                          </li>
                        );
                      })}
                    </ul>

                    <div class="team-card-actions">
                      <button
                        type="button"
                        class="button button-primary-soft button-small button-icon-only"
                        aria-label="Open"
                        title="Open"
                        onClick={() => onOpen(team.id)}
                      >
                        <Icon name="editor" class="button-icon" />
                      </button>
                      {onStudy && (
                        <button
                          type="button"
                          class="button button-small button-icon-only"
                          aria-label="Analyze"
                          title="Analyze"
                          disabled={editLocked}
                          onClick={() => onStudy(team.id)}
                        >
                          <Icon name="study" class="button-icon" />
                        </button>
                      )}
                      <button
                        type="button"
                        class="button button-small button-icon-only"
                        aria-label="Duplicate"
                        title="Duplicate"
                        disabled={editLocked}
                        onClick={() => run(() => onDuplicate(team.id))}
                      >
                        <Icon name="copy" class="button-icon" />
                      </button>
                      {isDeleting ? (
                        <>
                          <button
                            type="button"
                            class="button button-danger button-small button-icon-only"
                            aria-label="Confirm delete"
                            title="Confirm delete"
                            disabled={editLocked}
                            onClick={() => {
                              setPendingDeleteId(null);
                              run(() => onDelete(team.id));
                            }}
                          >
                            <Icon name="trash" class="button-icon" />
                          </button>
                          <button
                            type="button"
                            class="button button-small button-icon-only"
                            aria-label="Cancel delete"
                            title="Cancel delete"
                            onClick={() => setPendingDeleteId(null)}
                          >
                            <Icon name="close" class="button-icon" />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          class="button button-danger-ghost button-small button-icon-only"
                          aria-label="Delete"
                          title="Delete"
                          disabled={editLocked}
                          onClick={() => setPendingDeleteId(team.id)}
                        >
                          <Icon name="trash" class="button-icon" />
                        </button>
                      )}
                    </div>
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

import { useEffect, useState } from 'preact/hooks';
import { Sprites } from '@pkmn/img';

import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { Icon } from '../components/Icon';
import { getSpeciesTypes } from '../../../teambuilder/src/monotype';
import { validationLabel } from '../../../teambuilder/src/validation';
import type { Team } from '../../../teambuilder/src/types';

function spriteForSpecies(species: string) {
  if (!species) return null;
  try {
    return Sprites.getPokemon(species, { gen: 9, side: 'p1' });
  } catch {
    return null;
  }
}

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
  editLocked?: boolean;
  lockReason?: string | null;
  onOpen: (teamId: string) => void;
  onCreate: () => void | Promise<void>;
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

export function TeamList({
  teams,
  loading = false,
  error = null,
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
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (renamingId && !teams.some((team) => team.id === renamingId)) {
      setRenamingId(null);
    }
    if (pendingDeleteId && !teams.some((team) => team.id === pendingDeleteId)) {
      setPendingDeleteId(null);
    }
  }, [teams, renamingId, pendingDeleteId]);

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

  return (
    <section class="screen-section team-list-screen" aria-labelledby="team-list-heading">
      <header class="page-heading-row">
        <div>
          <h3 id="team-list-heading" class="section-heading">
            Saved teams
          </h3>
        </div>
        <div class="page-actions">
          <button
            type="button"
            class="button button-primary"
            disabled={editLocked}
            onClick={() => run(onCreate)}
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

      {teams.length === 0 ? (
        <EmptyState
          title="No saved teams"
          description="Create a team to start building a Gen 9 Monotype team offline."
        />
      ) : (
        <ul class="team-card-list">
          {teams.map((team) => {
            const label = validationLabel(team.validation);
            const isPreview = team.validation.source === 'local-preview';
            const isRenaming = renamingId === team.id;
            const isDeleting = pendingDeleteId === team.id;
            const initial = team.sharedType.charAt(0).toUpperCase();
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
                  <span class="type-emblem" data-type={team.sharedType} aria-hidden="true">
                    {initial}
                  </span>
                  <div class="team-card-body">
                    <div class="team-card-header">
                      <h4 class="team-card-name">{team.name}</h4>
                      <div class="team-card-badges">
                        <span class="badge type-badge" data-type={team.sharedType}>
                          {team.sharedType}
                        </span>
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
                      {team.format}
                    </p>
                    <ul class="team-roster-preview" aria-label={`${team.name} Pokémon`}>
                      {team.sets.map((set, index) => {
                        const sprite = spriteForSpecies(set.species);
                        const types = typesForSpecies(set.species);
                        return (
                          <li
                            class="roster-chip"
                            key={`${team.id}-${index}-${set.species}`}
                            data-type={types[0] ?? team.sharedType}
                          >
                            {sprite && (
                              <img
                                class="roster-sprite"
                                src={sprite.url}
                                width={sprite.w}
                                height={sprite.h}
                                alt=""
                                aria-hidden="true"
                                loading="lazy"
                              />
                            )}
                            <span class="roster-chip-name">{set.species}</span>
                          </li>
                        );
                      })}
                    </ul>

                    {isRenaming ? (
                      <div class="inline-form rename-form">
                        <label for={`rename-${team.id}`}>Team name</label>
                        <input
                          id={`rename-${team.id}`}
                          aria-label="Team name"
                          type="text"
                          value={renameValue}
                          onInput={(event) => setRenameValue(event.currentTarget.value)}
                        />
                        <button
                          type="button"
                          class="button button-primary button-small"
                          disabled={editLocked || renameValue.trim() === ''}
                          onClick={() => {
                            const next = renameValue.trim();
                            if (!next) return;
                            setRenamingId(null);
                            run(() => onRename(team.id, next));
                          }}
                        >
                          Save name
                        </button>
                        <button
                          type="button"
                          class="button button-small"
                          onClick={() => setRenamingId(null)}
                        >
                          Cancel rename
                        </button>
                      </div>
                    ) : (
                      <div class="team-card-actions">
                        <button
                          type="button"
                          class="button button-primary-soft button-small"
                          onClick={() => onOpen(team.id)}
                        >
                          Open
                        </button>
                        {onStudy && (
                          <button
                            type="button"
                            class="button button-small"
                            disabled={editLocked}
                            onClick={() => onStudy(team.id)}
                          >
                            Study
                          </button>
                        )}
                        <button
                          type="button"
                          class="button button-small"
                          disabled={editLocked}
                          onClick={() => run(() => onDuplicate(team.id))}
                        >
                          Duplicate
                        </button>
                        <button
                          type="button"
                          class="button button-small"
                          disabled={editLocked}
                          onClick={() => {
                            setPendingDeleteId(null);
                            setRenameValue(team.name);
                            setRenamingId(team.id);
                          }}
                        >
                          Rename
                        </button>
                        {isDeleting ? (
                          <>
                            <button
                              type="button"
                              class="button button-danger button-small"
                              disabled={editLocked}
                              onClick={() => {
                                setPendingDeleteId(null);
                                run(() => onDelete(team.id));
                              }}
                            >
                              Confirm delete
                            </button>
                            <button
                              type="button"
                              class="button button-small"
                              onClick={() => setPendingDeleteId(null)}
                            >
                              Cancel delete
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            class="button button-danger-ghost button-small"
                            disabled={editLocked}
                            onClick={() => setPendingDeleteId(team.id)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    )}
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

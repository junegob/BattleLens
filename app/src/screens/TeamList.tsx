import { useEffect, useState } from 'preact/hooks';

import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { validationLabel } from '../../../teambuilder/src/validation';
import type { Team } from '../../../teambuilder/src/types';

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
      <div class="team-list-toolbar">
        <h3 id="team-list-heading" class="section-heading">
          Saved teams
        </h3>
        <button
          type="button"
          class="button button-primary"
          disabled={editLocked}
          onClick={() => run(onCreate)}
        >
          Create team
        </button>
      </div>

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
            return (
              <li key={team.id} class="team-card" data-team-id={team.id}>
                <div class="team-card-header">
                  <h4 class="team-card-name">{team.name}</h4>
                  <div class="team-card-badges">
                    <span class="badge team-type-badge">{team.sharedType}</span>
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
                      <span class="badge">Not usable for queueing</span>
                    )}
                  </div>
                </div>
                <p class="team-card-meta">
                  {team.sets.length} {team.sets.length === 1 ? 'Pokémon' : 'Pokémon'} ·{' '}
                  {team.format}
                </p>

                {isRenaming ? (
                  <div class="inline-form">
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
                      class="button"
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
                    <button type="button" class="button" onClick={() => setRenamingId(null)}>
                      Cancel rename
                    </button>
                  </div>
                ) : (
                  <div class="team-card-actions">
                    <button type="button" class="button" onClick={() => onOpen(team.id)}>
                      Open
                    </button>
                    {onStudy && (
                      <button
                        type="button"
                        class="button"
                        disabled={editLocked}
                        onClick={() => onStudy(team.id)}
                      >
                        Study
                      </button>
                    )}
                    <button
                      type="button"
                      class="button"
                      disabled={editLocked}
                      onClick={() => run(() => onDuplicate(team.id))}
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      class="button"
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
                          class="button button-danger"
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
                          class="button"
                          onClick={() => setPendingDeleteId(null)}
                        >
                          Cancel delete
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        class="button"
                        disabled={editLocked}
                        onClick={() => setPendingDeleteId(team.id)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

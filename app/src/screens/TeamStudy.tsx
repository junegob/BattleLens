import { useMemo } from 'preact/hooks';

import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { Icon } from '../components/Icon';
import { SpeciesSprite } from '../components/SpeciesSprite';
import { TypeBadge, TypeLabel } from '../components/TypeIcon';
import { formatLabel } from '../../../coach/src/dex';
import { getSpeciesTypes } from '../../../teambuilder/src/monotype';
import {
  computeTeamStudy,
  type TeamStudyLabel,
  type TeamStudyView,
} from '../../../coach/src/study/team-study';
import type { Team } from '../../../teambuilder/src/types';

export interface TeamStudyProps {
  team: Team | null;
  study?: TeamStudyView | null;
  loading?: boolean;
  error?: string | null;
  blocked?: boolean;
  blockedMessage?: string;
  /** Render only the analysis content for embedding in a tab of the team editor panel. */
  embedded?: boolean;
  onBack?: () => void;
  onRetry?: () => void;
}

const LABEL_META: Record<TeamStudyLabel, { text: string; symbol: string }> = {
  'super-effective': { text: 'Super effective', symbol: '▲' },
  resisted: { text: 'Resisted', symbol: '▼' },
  ineffective: { text: 'Ineffective', symbol: '✕' },
  neutral: { text: 'Neutral', symbol: '●' },
};

const LABEL_ORDER: readonly TeamStudyLabel[] = [
  'super-effective',
  'resisted',
  'ineffective',
  'neutral',
];

export function TeamStudy({
  team,
  study = null,
  loading = false,
  error = null,
  blocked = false,
  blockedMessage = 'Team analysis is unavailable while a match is active. Open a saved team from your teams list or editor when no match is active.',
  embedded = false,
  onBack,
  onRetry,
}: TeamStudyProps) {
  const computed = useMemo(() => (team ? computeTeamStudy(team) : null), [team]);
  const view = study ?? computed;

  if (loading) {
    return <LoadingState label="Loading team analysis." />;
  }
  if (error) {
    return (
      <ErrorState
        title="Could not load team analysis"
        message={error}
        onRetry={onRetry ? () => void Promise.resolve(onRetry()).catch(() => {}) : undefined}
      />
    );
  }
  if (blocked) {
    return <EmptyState title="Team analysis is unavailable" description={blockedMessage} />;
  }
  if (!team || !view) {
    return (
      <EmptyState
        title="No team selected"
        description="Open a saved team from your teams list or editor to view its static type analysis."
      />
    );
  }
  if (!Array.isArray(team.sets) || team.sets.length === 0) {
    return (
      <EmptyState
        title="No Pokémon sets yet"
        description="Add a Pokémon to this team to view its static type analysis."
      />
    );
  }

  const defensiveGroups = LABEL_ORDER.map((label) => ({
    label,
    meta: LABEL_META[label],
    entries: Object.entries(view.defensive).filter(([, entry]) => entry.label === label),
  }));
  const offensiveEntries = Object.entries(view.offensive);
  const memberLookup = new Map<string, { species: string; shiny: boolean }>();
  for (const set of team.sets) {
    const species = String(set.species ?? '').trim();
    if (!species) continue;
    const entry = { species, shiny: Boolean(set.shiny) };
    memberLookup.set(species, entry);
    const nickname = String(set.nickname ?? '').trim();
    if (nickname) memberLookup.set(nickname, entry);
  }

  return (
    <section
      class={embedded ? 'team-study-embedded' : 'screen-section team-study-screen'}
      aria-labelledby={embedded ? undefined : 'team-study-heading'}
    >
      {!embedded && (
        <header class="team-study-header state-panel">
          {onBack && (
            <button
              type="button"
              class="button team-editor-back"
              aria-label="Back to teams"
              title="Back to teams"
              onClick={onBack}
            >
              <Icon name="arrow-left" />
            </button>
          )}
          <div class="team-editor-title">
            <span class="type-emblem" data-type={team.sharedType || undefined} aria-hidden="true">
              {team.sharedType ? (
                <TypeLabel type={team.sharedType}>
                  {team.sharedType.charAt(0).toUpperCase()}
                </TypeLabel>
              ) : (
                formatLabel(team.format).charAt(0).toUpperCase()
              )}
            </span>
            <div>
              <h3 id="team-study-heading" class="section-heading">
                {team.name}
              </h3>
              <p class="team-study-meta">
                <span class="badge team-format-badge">{formatLabel(team.format)}</span>
                {team.sharedType && <TypeBadge type={team.sharedType} />}
                <span>
                  {team.sharedType ? (
                    <>
                      Shared type: <strong>{team.sharedType}</strong> ·{' '}
                    </>
                  ) : null}
                  Static type analysis
                </span>
              </p>
              <div class="study-party-strip" role="group" aria-label="Team members">
                {team.sets.map((set, index) => (
                  <span
                    class="study-party-slot"
                    key={`${set.species}-${index}`}
                    data-type={getSpeciesTypes(set.species)[0] ?? team.sharedType}
                    data-type2={getSpeciesTypes(set.species)[1] ?? undefined}
                  >
                    <SpeciesSprite
                      species={set.species}
                      shiny={set.shiny}
                      class="study-party-sprite"
                    />
                  </span>
                ))}
              </div>
            </div>
          </div>
        </header>
      )}

      <div class="study-grid">
        <section
          class="team-study-section state-panel"
          aria-labelledby="team-study-defensive-heading"
        >
          <div class="panel-heading">
            <h4 id="team-study-defensive-heading">Defensive type summary</h4>
            <p class="team-study-intro">
              Attacking types grouped by how they affect this team's Pokémon types.
            </p>
          </div>
          <div class="study-category-grid">
            {defensiveGroups.map(({ label, meta, entries }) => (
              <section
                key={label}
                class={`study-category study-category-${label}`}
                aria-labelledby={`study-category-${label}`}
              >
                <h5 id={`study-category-${label}`} class="study-category-heading">
                  <span class="study-symbol" aria-hidden="true">
                    {meta.symbol}
                  </span>{' '}
                  {meta.text}
                  <span class="study-category-count">{entries.length}</span>
                </h5>
                {entries.length === 0 ? (
                  <p class="study-empty-note">No attacking types in this category.</p>
                ) : (
                  <ul class="study-defensive-list">
                    {entries.map(([attacking, entry]) => (
                      <li
                        key={attacking}
                        class="study-defensive-entry"
                        data-type={attacking}
                        data-label={entry.label}
                      >
                        <span class="study-symbol" aria-hidden="true">
                          {meta.symbol}
                        </span>{' '}
                        <TypeBadge type={attacking} class="study-type-chip">
                          <strong>{attacking}</strong>
                        </TypeBadge>{' '}
                        <span class="study-label">
                          {meta.text} ({entry.multiplier}×)
                        </span>{' '}
                        <span class="study-members">
                          Members:{' '}
                          {entry.members.length > 0
                            ? entry.members.map((member, index) => {
                                const resolved = memberLookup.get(member);
                                return (
                                  <span class="study-member" key={member}>
                                    {index > 0 ? ', ' : ''}
                                    <SpeciesSprite
                                      species={resolved?.species ?? member}
                                      shiny={resolved?.shiny ?? false}
                                      class="study-member-sprite"
                                    />
                                    <span title={resolved?.species ?? member}>{member}</span>
                                  </span>
                                );
                              })
                            : 'None'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </section>

        <section
          class="team-study-section state-panel"
          aria-labelledby="team-study-offensive-heading"
        >
          <div class="panel-heading">
            <h4 id="team-study-offensive-heading">Offensive type summary</h4>
            <p class="team-study-intro">
              Team attack types against each defending type, with super-effective coverage.
            </p>
          </div>
          <ul class="study-defender-list">
            {offensiveEntries.map(([defending, entry]) => (
              <li key={defending} class="study-defender" data-defender={defending}>
                <div class="study-defender-head">
                  <TypeBadge type={defending} class="study-type-chip">
                    <h5 class="study-defender-name">{defending}</h5>
                  </TypeBadge>
                </div>
                <p class="study-coverage">
                  Coverage: {entry.coverage.length > 0 ? entry.coverage.join(', ') : 'None'}
                </p>
                {entry.hitBy.length === 0 ? (
                  <p class="study-empty-note">No team attack types available.</p>
                ) : (
                  <ul class="study-hitby-list">
                    {entry.hitBy.map((hit) => (
                      <li key={hit.type} data-type={hit.type} data-label={hit.label}>
                        <span class="study-symbol" aria-hidden="true">
                          {LABEL_META[hit.label].symbol}
                        </span>{' '}
                        <span>
                          {hit.type}: {LABEL_META[hit.label].text} ({hit.multiplier}×)
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </section>
  );
}

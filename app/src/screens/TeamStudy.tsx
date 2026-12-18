import { useMemo } from 'preact/hooks';

import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { Icon } from '../components/Icon';
import { SpeciesSprite } from '../components/SpeciesSprite';
import { TypeBadge, TypeLabel } from '../components/TypeIcon';
import { TypeMatchupBadges } from '../components/TypeMatchupBadges';
import { formatLabel, getTypeChart } from '../../../coach/src/dex';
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

interface TypeHit {
  type: string;
  multiplier: number;
}

const LABEL_META: Record<TeamStudyLabel, { text: string; symbol: string }> = {
  'super-effective': { text: 'Super effective', symbol: '▲' },
  resisted: { text: 'Resisted', symbol: '▼' },
  ineffective: { text: 'Ineffective', symbol: '✕' },
  neutral: { text: 'Neutral', symbol: '●' },
};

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

  const defensiveEntries = Object.entries(view.defensive);
  const offensiveEntries = Object.entries(view.offensive);
  const typeOrder = defensiveEntries.map(([type]) => type);
  const typeRank = new Map(typeOrder.map((type, index) => [type, index]));
  const chart = getTypeChart();

  const sortByType = (a: TypeHit, b: TypeHit) =>
    (typeRank.get(a.type) ?? 0) - (typeRank.get(b.type) ?? 0);

  // Team weaknesses put the most widely shared/most severe attacking types first.
  const weaknesses = defensiveEntries
    .filter(([, entry]) => entry.label === 'super-effective')
    .sort(
      ([typeA, a], [typeB, b]) =>
        b.members.length - a.members.length ||
        b.multiplier - a.multiplier ||
        (typeRank.get(typeA) ?? 0) - (typeRank.get(typeB) ?? 0),
    );
  const resistances = defensiveEntries
    .filter(([, entry]) => entry.label === 'resisted')
    .sort(
      ([typeA, a], [typeB, b]) =>
        a.multiplier - b.multiplier || (typeRank.get(typeA) ?? 0) - (typeRank.get(typeB) ?? 0),
    );
  const immunities = defensiveEntries.filter(([, entry]) => entry.label === 'ineffective');
  const neutralCount = defensiveEntries.filter(([, entry]) => entry.label === 'neutral').length;

  const teamAttackTypes = offensiveEntries[0]?.[1].hitBy.map((hit) => hit.type) ?? [];
  const coverageRows = teamAttackTypes.map((type) => ({
    type,
    targets: offensiveEntries
      .filter(([, entry]) => entry.coverage.includes(type))
      .map(([defending]) => defending),
  }));

  const memberLookup = new Map<string, { species: string; shiny: boolean }>();
  for (const set of team.sets) {
    const species = String(set.species ?? '').trim();
    if (!species) continue;
    const entry = { species, shiny: Boolean(set.shiny) };
    memberLookup.set(species, entry);
    const nickname = String(set.nickname ?? '').trim();
    if (nickname) memberLookup.set(nickname, entry);
  }

  const renderMember = (member: string, key: string) => {
    const resolved = memberLookup.get(member);
    return (
      <span class="study-member" key={key}>
        <SpeciesSprite
          species={resolved?.species ?? member}
          shiny={resolved?.shiny ?? false}
          class="study-member-sprite"
        />
        <span title={resolved?.species ?? member}>{member}</span>
      </span>
    );
  };

  const renderMiniEntries = (
    entries: [string, { multiplier: number; label: TeamStudyLabel }][],
    emptyText: string,
  ) =>
    entries.length === 0 ? (
      <p class="study-empty-inline">{emptyText}</p>
    ) : (
      <ul class="study-mini-list">
        {entries.map(([attacking, entry]) => (
          <li
            key={attacking}
            class="study-mini-entry"
            data-type={attacking}
            data-label={entry.label}
          >
            <span class="sr-only">
              {LABEL_META[entry.label].text} ({entry.multiplier}×){' '}
            </span>
            <TypeBadge type={attacking} class="study-type-chip" />
            <span class="study-mini-multiplier">{entry.multiplier}×</span>
          </li>
        ))}
      </ul>
    );

  const renderProfileChips = (hits: TypeHit[], label: TeamStudyLabel) => (
    <ul class="study-profile-chips">
      {hits.map((hit) => (
        <li key={hit.type} class="study-profile-chip" data-type={hit.type} data-label={label}>
          <span class="sr-only">
            {LABEL_META[label].text} ({hit.multiplier}×){' '}
          </span>
          <TypeBadge type={hit.type} class="study-chip-badge" />
          <span class="study-profile-multiplier">{hit.multiplier}×</span>
        </li>
      ))}
    </ul>
  );

  const memberProfiles = team.sets.map((set, index) => {
    const species = String(set.species ?? '').trim();
    const nickname = String(set.nickname ?? '').trim();
    const displayName = nickname || species || `Slot ${index + 1}`;
    const speciesTypes = species ? getSpeciesTypes(species) : [];
    const defenseTypes =
      speciesTypes.length > 0 ? speciesTypes : team.sharedType ? [team.sharedType] : [];
    const profile = typeOrder.map((attacking) => {
      let multiplier = 1;
      for (const defending of defenseTypes) {
        const value = chart[attacking]?.[defending];
        multiplier *= typeof value === 'number' ? value : 1;
      }
      return { type: attacking, multiplier };
    });
    return {
      key: `${species}-${index}`,
      displayName,
      species,
      nickname,
      shiny: Boolean(set.shiny),
      types: defenseTypes,
      weaknesses: profile
        .filter((hit) => hit.multiplier > 1)
        .sort((a, b) => b.multiplier - a.multiplier || sortByType(a, b)),
      resistances: profile
        .filter((hit) => hit.multiplier > 0 && hit.multiplier < 1)
        .sort((a, b) => a.multiplier - b.multiplier || sortByType(a, b)),
      immunities: profile.filter((hit) => hit.multiplier === 0).sort(sortByType),
    };
  });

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
                {team.sharedType && (
                  <TypeMatchupBadges types={[team.sharedType]} id="study-shared-type-tip" />
                )}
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

      <div class="study-sections">
        <section
          class="team-study-section study-team-overall state-panel"
          aria-labelledby="team-study-overall-heading"
        >
          <div class="panel-heading">
            <h4 id="team-study-overall-heading">Team overall</h4>
            <p class="team-study-intro">
              Shared defensive weaknesses and attack coverage across the whole team.
            </p>
          </div>

          <section class="study-subsection" aria-labelledby="team-study-defensive-heading">
            <div class="study-subhead">
              <h5 id="team-study-defensive-heading">Defensive type summary</h5>
              <p class="study-subhead-note">
                Incoming attack types and the worst result they get against any team member.
              </p>
            </div>
            <div class="study-overview-cards">
              <section
                class="study-overview-card is-super-effective"
                aria-labelledby="study-overview-weaknesses"
              >
                <h6 id="study-overview-weaknesses" class="study-card-title">
                  <span class="study-symbol" aria-hidden="true">
                    {LABEL_META['super-effective'].symbol}
                  </span>
                  Weaknesses
                  <span class="study-category-count">{weaknesses.length}</span>
                </h6>
                <p class="study-card-caption">
                  Super effective attacks that hit at least one team member.
                </p>
                {weaknesses.length === 0 ? (
                  <p class="study-empty-inline">No super-effective attacking types.</p>
                ) : (
                  <ul class="study-weakness-list">
                    {weaknesses.map(([attacking, entry]) => (
                      <li
                        key={attacking}
                        class="study-weakness-row"
                        data-type={attacking}
                        data-label={entry.label}
                      >
                        <div class="study-weakness-head">
                          <span class="sr-only">
                            {LABEL_META[entry.label].text} ({entry.multiplier}×){' '}
                          </span>
                          <TypeBadge type={attacking} class="study-type-chip" />
                          <span class="study-multiplier">{entry.multiplier}×</span>
                          <span class="study-weakness-count">
                            {entry.members.length === 1
                              ? '1 member'
                              : `${entry.members.length} members`}
                          </span>
                        </div>
                        <div class="study-members">
                          {entry.members.length > 0
                            ? entry.members.map((member, index) =>
                                renderMember(member, `${attacking}-${index}`),
                              )
                            : 'None'}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <div class="study-other-strip">
                <section
                  class="study-other-group is-resisted"
                  aria-labelledby="study-overview-resisted"
                >
                  <h6 id="study-overview-resisted" class="study-other-title">
                    <span class="study-symbol" aria-hidden="true">
                      {LABEL_META.resisted.symbol}
                    </span>
                    Resisted by all
                    <span class="study-category-count">{resistances.length}</span>
                  </h6>
                  {renderMiniEntries(resistances, 'None')}
                </section>
                <section
                  class="study-other-group is-ineffective"
                  aria-labelledby="study-overview-ineffective"
                >
                  <h6 id="study-overview-ineffective" class="study-other-title">
                    <span class="study-symbol" aria-hidden="true">
                      {LABEL_META.ineffective.symbol}
                    </span>
                    Ineffective against all
                    <span class="study-category-count">{immunities.length}</span>
                  </h6>
                  {renderMiniEntries(immunities, 'None')}
                </section>
                <section
                  class="study-other-group is-neutral"
                  aria-labelledby="study-overview-neutral"
                >
                  <h6 id="study-overview-neutral" class="study-other-title">
                    <span class="study-symbol" aria-hidden="true">
                      {LABEL_META.neutral.symbol}
                    </span>
                    Neutral
                  </h6>
                  <p class="study-neutral-count">{neutralCount} attacking types</p>
                  <span class="sr-only study-neutral-note">
                    {LABEL_META.neutral.text}: {neutralCount} attacking types
                  </span>
                </section>
              </div>
            </div>
            <p class="study-wide-note">
              “Resisted by all” and “Ineffective against all” apply only when every team member
              shares that result; individual profiles are listed under By Pokémon.
            </p>
          </section>

          <section class="study-subsection" aria-labelledby="team-study-offensive-heading">
            <div class="study-subhead">
              <h5 id="team-study-offensive-heading">Offensive type summary</h5>
              <p class="study-subhead-note">
                Coverage: what each of the team's attack types hits for super effective damage.
              </p>
            </div>
            {coverageRows.length === 0 ? (
              <p class="study-empty-inline">No team attack types available.</p>
            ) : (
              <ul class="study-coverage-list">
                {coverageRows.map(({ type, targets }) => (
                  <li key={type} class="study-coverage-row" data-type={type}>
                    <TypeBadge type={type} class="study-type-chip" />
                    <div class="study-coverage-targets">
                      {targets.length > 0 ? (
                        <>
                          <span class="study-coverage-prefix">Super effective vs</span>
                          <span class="study-target-list">
                            {targets.map((target) => (
                              <TypeBadge key={target} type={target} class="study-target-chip" />
                            ))}
                          </span>
                        </>
                      ) : (
                        <span class="study-empty-inline">No super-effective coverage</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </section>

        <section
          class="team-study-section study-pokemon-section state-panel"
          aria-labelledby="team-study-pokemon-heading"
        >
          <div class="panel-heading">
            <h4 id="team-study-pokemon-heading">By Pokémon</h4>
            <p class="team-study-intro">
              Each team member's type weaknesses, resistances and immunities.
            </p>
          </div>
          <div class="study-pokemon-grid">
            {memberProfiles.map((profile) => (
              <article
                class="study-pokemon-card"
                key={profile.key}
                data-type={profile.types[0] ?? team.sharedType}
                data-type2={profile.types[1] ?? undefined}
                aria-label={`${profile.displayName} type profile`}
              >
                <header class="study-pokemon-head">
                  <span class="study-pokemon-portrait" aria-hidden="true">
                    <SpeciesSprite
                      species={profile.species}
                      shiny={profile.shiny}
                      class="study-pokemon-sprite"
                    />
                  </span>
                  <div class="study-pokemon-identity">
                    <h5 class="study-pokemon-name">{profile.displayName}</h5>
                    {profile.nickname && profile.species && (
                      <span class="study-pokemon-species">{profile.species}</span>
                    )}
                    <TypeMatchupBadges
                      types={profile.types}
                      class="study-pokemon-types"
                      badgeClass="study-pokemon-type"
                      id={`study-pokemon-type-tip-${profile.key}`}
                    />
                  </div>
                </header>
                <div class="study-profile-rows">
                  <div class="study-profile-row is-super-effective">
                    <span class="study-profile-label">
                      <span class="study-symbol" aria-hidden="true">
                        {LABEL_META['super-effective'].symbol}
                      </span>
                      Weak to
                    </span>
                    {profile.weaknesses.length > 0 ? (
                      renderProfileChips(profile.weaknesses, 'super-effective')
                    ) : (
                      <span class="study-empty-inline">None</span>
                    )}
                  </div>
                  <div class="study-profile-row is-resisted">
                    <span class="study-profile-label">
                      <span class="study-symbol" aria-hidden="true">
                        {LABEL_META.resisted.symbol}
                      </span>
                      Resists
                    </span>
                    {profile.resistances.length > 0 ? (
                      renderProfileChips(profile.resistances, 'resisted')
                    ) : (
                      <span class="study-empty-inline">None</span>
                    )}
                  </div>
                  {profile.immunities.length > 0 && (
                    <div class="study-profile-row is-ineffective">
                      <span class="study-profile-label">
                        <span class="study-symbol" aria-hidden="true">
                          {LABEL_META.ineffective.symbol}
                        </span>
                        Immune to
                      </span>
                      {renderProfileChips(profile.immunities, 'ineffective')}
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </section>
  );
}

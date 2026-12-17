// Static own-team-only type-chart study summary (T072, FR-038, SC-011).
// Derived only from Team.sharedType and team member species types via the shared dex chart.

import { getDex, getSpecies, getTypeChart } from '../dex';

export type TeamStudyLabel = 'super-effective' | 'resisted' | 'ineffective' | 'neutral';

export interface TeamStudyDefensiveEntry {
  multiplier: number;
  label: TeamStudyLabel;
  members: string[];
}

export interface TeamStudyOffensiveHit {
  type: string;
  multiplier: number;
  label: TeamStudyLabel;
}

export interface TeamStudyOffensiveEntry {
  hitBy: TeamStudyOffensiveHit[];
  coverage: string[];
}

export interface TeamStudyView {
  teamId: string;
  defensive: Record<string, TeamStudyDefensiveEntry>;
  offensive: Record<string, TeamStudyOffensiveEntry>;
}

export interface TeamStudyMemberInput {
  species: string;
  nickname?: string;
}

export interface TeamStudyTeamInput {
  id: string;
  sharedType: string;
  sets?: readonly TeamStudyMemberInput[];
}

const EXCLUDED_TYPES = new Set(['Stellar', '???', 'Shadow']);

function studyTypes(): string[] {
  return getDex()
    .types.all()
    .filter((type) => type.exists && !EXCLUDED_TYPES.has(type.name))
    .map((type) => type.name);
}

function resolveTypeName(candidate: string, types: readonly string[]): string | null {
  const needle = String(candidate ?? '')
    .trim()
    .toLowerCase();
  if (!needle) return null;
  return types.find((type) => type.toLowerCase() === needle) ?? null;
}

function labelFor(multiplier: number): TeamStudyLabel {
  if (multiplier === 0) return 'ineffective';
  if (multiplier > 1) return 'super-effective';
  if (multiplier < 1) return 'resisted';
  return 'neutral';
}

function chartMultiplier(
  chart: Record<string, Record<string, number>>,
  attacking: string,
  defending: string,
): number {
  const value = chart[attacking]?.[defending];
  return typeof value === 'number' ? value : 1;
}

function memberTypes(
  species: string,
  sharedType: string | null,
  types: readonly string[],
): string[] {
  const resolved = getSpecies(species);
  if (resolved.exists) {
    const found = resolved.types
      .map((type) => resolveTypeName(type, types))
      .filter((type): type is string => type !== null);
    if (found.length > 0) return found;
  }
  return sharedType ? [sharedType] : [];
}

function memberName(member: TeamStudyMemberInput, index: number): string {
  const nickname = String(member.nickname ?? '').trim();
  if (nickname) return nickname;
  const species = String(member.species ?? '').trim();
  return species || `Slot ${index + 1}`;
}

/**
 * Compute the static type-chart study summary for a saved team.
 * Deterministic: same team input yields identical output; the input is not mutated.
 */
export function computeTeamStudy(team: TeamStudyTeamInput): TeamStudyView {
  const chart = getTypeChart();
  const types = studyTypes();
  const sharedType = resolveTypeName(team.sharedType, types);
  const members = Array.isArray(team.sets) ? team.sets : [];

  const defensive: Record<string, TeamStudyDefensiveEntry> = {};
  for (const attacking of types) {
    const evaluations = members.map((member, index) => {
      const defenses = memberTypes(member.species, sharedType, types);
      let multiplier = 1;
      if (defenses.length > 0) {
        for (const defending of defenses) {
          multiplier *= chartMultiplier(chart, attacking, defending);
        }
      } else if (sharedType) {
        multiplier = chartMultiplier(chart, attacking, sharedType);
      }
      return {
        name: memberName(member, index),
        multiplier,
        label: labelFor(multiplier),
      };
    });

    if (evaluations.length === 0) {
      const multiplier = sharedType ? chartMultiplier(chart, attacking, sharedType) : 1;
      defensive[attacking] = {
        multiplier,
        label: labelFor(multiplier),
        members: [],
      };
      continue;
    }

    let worst = evaluations[0]!.multiplier;
    for (const evaluation of evaluations) {
      if (evaluation.multiplier > worst) worst = evaluation.multiplier;
    }
    const label = labelFor(worst);
    const contributing = evaluations
      .filter((evaluation) => evaluation.label === label)
      .map((evaluation) => evaluation.name);
    defensive[attacking] = {
      multiplier: worst,
      label,
      members: contributing,
    };
  }

  const attackSet = new Set<string>();
  if (sharedType) attackSet.add(sharedType);
  for (const member of members) {
    for (const defending of memberTypes(member.species, sharedType, types)) {
      attackSet.add(defending);
    }
  }
  const attackTypes = types.filter((type) => attackSet.has(type));

  const offensive: Record<string, TeamStudyOffensiveEntry> = {};
  for (const defending of types) {
    const hitBy: TeamStudyOffensiveHit[] = attackTypes.map((attacking) => {
      const multiplier = chartMultiplier(chart, attacking, defending);
      return { type: attacking, multiplier, label: labelFor(multiplier) };
    });
    const coverage = hitBy.filter((hit) => hit.label === 'super-effective').map((hit) => hit.type);
    offensive[defending] = { hitBy, coverage };
  }

  return {
    teamId: team.id,
    defensive,
    offensive,
  };
}

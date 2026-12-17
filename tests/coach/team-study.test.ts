import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { getDex, getTypeChart, computeTeamStudy } from '../../coach/src/dex';
import { computeTeamStudy as computeTeamStudyDirect } from '../../coach/src/study/team-study';
import { createSetForSpecies } from '../../teambuilder/src/set-editor';
import { createTeamStore, type TeamStorage } from '../../teambuilder/src/store';
import type { Team } from '../../teambuilder/src/types';

function makeTeam(sharedType: string, species: string[], id = 'team-1'): Team {
  const sets = species.map((name) => createSetForSpecies(name, sharedType));
  return {
    id,
    name: 'Study Team',
    format: 'gen9monotype',
    sharedType,
    sets,
    validation: {
      verdict: 'unvalidated',
      messages: [],
      checkedAt: '2026-12-17T00:00:00.000Z',
      source: 'local-preview',
    },
    draft: false,
    updatedAt: '2026-12-17T00:00:00.000Z',
    showdownText: '',
  };
}

const STUDY_TYPES = getDex()
  .types.all()
  .filter((type) => type.exists && !['Stellar', '???', 'Shadow'].includes(type.name))
  .map((type) => type.name);

function collectStrings(value: unknown, output: string[] = []): string[] {
  if (typeof value === 'string') {
    output.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, output);
  } else if (value && typeof value === 'object') {
    for (const entry of Object.values(value as Record<string, unknown>)) {
      collectStrings(entry, output);
    }
  }
  return output;
}

function collectKeys(value: unknown, output: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, output);
  } else if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      output.push(key);
      collectKeys(entry, output);
    }
  }
  return output;
}

const FORBIDDEN =
  /\b(recommend(?:ation|ed|s|ing)?|should|predict(?:ion|ed|s|ing)?|opponent|threat(?:s|en|ens)?|battle|turn|win probability|best move|team preview)\b/i;

describe('computeTeamStudy (T070, T072, FR-038, SC-011)', () => {
  it('is exported from the shared dex subpath and the study module', () => {
    expect(computeTeamStudy).toBe(computeTeamStudyDirect);
    expect(typeof computeTeamStudy).toBe('function');
  });

  it('aggregates defensive attacking types by multiplier label with contributing member names', () => {
    const water = makeTeam('Water', ['Squirtle', 'Wartortle']);
    const study = computeTeamStudy(water);

    expect(study.teamId).toBe('team-1');
    expect(Object.keys(study.defensive).sort()).toEqual([...STUDY_TYPES].sort());

    expect(study.defensive.Electric).toEqual({
      multiplier: 2,
      label: 'super-effective',
      members: ['Squirtle', 'Wartortle'],
    });
    expect(study.defensive.Fire).toEqual({
      multiplier: 0.5,
      label: 'resisted',
      members: ['Squirtle', 'Wartortle'],
    });
    expect(study.defensive.Normal).toEqual({
      multiplier: 1,
      label: 'neutral',
      members: ['Squirtle', 'Wartortle'],
    });
    expect(study.defensive.Grass).toMatchObject({
      multiplier: 2,
      label: 'super-effective',
      members: ['Squirtle', 'Wartortle'],
    });

    const normal = makeTeam('Normal', ['Eevee', 'Snorlax']);
    const normalStudy = computeTeamStudy(normal);
    expect(normalStudy.defensive.Ghost).toEqual({
      multiplier: 0,
      label: 'ineffective',
      members: ['Eevee', 'Snorlax'],
    });
  });

  it('aggregates across dual-type team members and keeps labels and member names explicit', () => {
    const mixed = makeTeam('Water', ['Squirtle', 'Gyarados']);
    const study = computeTeamStudy(mixed);

    // Electric is 2x vs Water and 4x vs Water/Flying: the team summary reports the worst case.
    expect(study.defensive.Electric).toEqual({
      multiplier: 4,
      label: 'super-effective',
      members: ['Squirtle', 'Gyarados'],
    });
    // Ground is 1x vs Water and 0x vs Water/Flying.
    expect(study.defensive.Ground).toEqual({
      multiplier: 1,
      label: 'neutral',
      members: ['Squirtle'],
    });
  });

  it('derives offensive coverage per defending type from shared dex type chart', () => {
    const water = makeTeam('Water', ['Squirtle', 'Wartortle']);
    const study = computeTeamStudy(water);
    const chart = getTypeChart();

    expect(Object.keys(study.offensive).sort()).toEqual([...STUDY_TYPES].sort());
    expect(study.offensive.Fire?.hitBy).toEqual([
      { type: 'Water', multiplier: 2, label: 'super-effective' },
    ]);
    expect(study.offensive.Fire?.coverage).toEqual(['Water']);
    expect(study.offensive.Water?.hitBy).toEqual([
      { type: 'Water', multiplier: 0.5, label: 'resisted' },
    ]);
    expect(study.offensive.Water?.coverage).toEqual([]);
    expect(study.offensive.Ground?.coverage).toEqual(['Water']);
    expect(study.offensive.Grass?.hitBy).toEqual([
      { type: 'Water', multiplier: 0.5, label: 'resisted' },
    ]);

    const normal = makeTeam('Normal', ['Eevee']);
    const normalStudy = computeTeamStudy(normal);
    expect(normalStudy.offensive.Ghost?.hitBy).toEqual([
      { type: 'Normal', multiplier: 0, label: 'ineffective' },
    ]);
    expect(normalStudy.offensive.Ghost?.coverage).toEqual([]);

    for (const defending of STUDY_TYPES) {
      const hit = study.offensive[defending]?.hitBy.find((entry) => entry.type === 'Water');
      expect(hit?.multiplier).toBe(chart.Water?.[defending]);
    }
  });

  it('uses sharedType and member species types only, deterministically, without mutating input', () => {
    const team = makeTeam('Water', ['Squirtle', 'Gyarados']);
    const before = JSON.stringify(team);
    const first = computeTeamStudy(team);
    const second = computeTeamStudy(team);

    expect(first).toEqual(second);
    expect(JSON.stringify(team)).toBe(before);
    expect(
      first.offensive.Grass?.hitBy
        .map((entry) => entry.type)
        .slice()
        .sort(),
    ).toEqual(['Flying', 'Water']);
  });

  it('has a static one-argument own-team-only signature with no forbidden concepts in source or output', () => {
    expect(computeTeamStudy.length).toBe(1);

    const source = readFileSync(resolve(process.cwd(), 'coach/src/study/team-study.ts'), 'utf8');
    expect(source).toMatch(/export function computeTeamStudy\(\s*team\s*:/);
    expect(source).not.toMatch(/\b(opponent|battle|turn|recommend\w*|predict\w*|threat\w*)\b/i);

    const study = computeTeamStudy(makeTeam('Water', ['Squirtle', 'Wartortle']));
    expect(JSON.stringify(study)).not.toMatch(FORBIDDEN);
    for (const key of collectKeys(study)) {
      expect(key).not.toMatch(FORBIDDEN);
    }
    for (const text of collectStrings(study)) {
      expect(text).not.toMatch(FORBIDDEN);
    }
  });

  it('exposes derived Team.studySummary without persisting it in team storage', async () => {
    const files = new Map<string, string>();
    const storage: TeamStorage = {
      async read(path) {
        return files.get(path) ?? null;
      },
      async write(path, contents) {
        files.set(path, contents);
      },
      async delete(path) {
        files.delete(path);
      },
      async list(dir) {
        const prefix = dir.endsWith('/') ? dir : `${dir}/`;
        return [...files.keys()]
          .filter((path) => path.startsWith(prefix))
          .map((path) => path.slice(prefix.length));
      },
    };
    const store = createTeamStore({
      storage,
      now: () => '2026-12-17T00:00:00.000Z',
      generateId: () => 'team-study-1',
    });

    const created = await store.createTeam({
      name: 'Water Squad',
      sharedType: 'Water',
      sets: [createSetForSpecies('Squirtle', 'Water')],
    });
    expect(created.studySummary).toEqual(computeTeamStudy(created));

    const fetched = store.getTeam('team-study-1');
    expect(fetched?.studySummary).toEqual(computeTeamStudy(fetched!));
    expect(files.get('teams/index.json')).not.toContain('studySummary');
  });
});

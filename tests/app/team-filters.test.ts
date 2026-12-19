import { describe, expect, it } from 'vitest';

import { createSetForSpecies } from '../../teambuilder/src/set-editor';
import { serializeShowdownTeam } from '../../teambuilder/src/teams';
import type { Team, ValidationResult } from '../../teambuilder/src/types';
import {
  filterTeams,
  parseTeamFilterQuery,
  suggestTeamFilters,
  teamFilterQueryIsEmpty,
} from '../../app/src/state/team-filters';
import { applySearchSuggestion } from '../../teambuilder/src/query-filters';

const SERVER_ACCEPTED: ValidationResult = {
  verdict: 'accepted',
  messages: ['Your team is valid for [Gen 9] Monotype.'],
  checkedAt: '2026-12-19T00:00:00.000Z',
  source: 'server',
};

function makeTeam(overrides: Partial<Team> = {}): Team {
  const sets = overrides.sets ?? [createSetForSpecies('Squirtle', 'Water')];
  return {
    id: 'team',
    name: 'Team',
    format: 'gen9monotype',
    sharedType: 'Water',
    sets,
    validation: {
      verdict: 'unvalidated',
      messages: [],
      checkedAt: '2026-12-19T00:00:00.000Z',
      source: 'local-preview',
    },
    draft: false,
    updatedAt: '2026-12-19T00:00:00.000Z',
    showdownText: serializeShowdownTeam(sets),
    ...overrides,
  };
}

const rain = makeTeam({
  id: 'rain',
  name: 'Rain Squad',
  sets: [createSetForSpecies('Pelipper', 'Water'), createSetForSpecies('Gyarados', 'Water')],
  validation: SERVER_ACCEPTED,
});
const sun = makeTeam({
  id: 'sun',
  name: 'Sun Squad',
  sharedType: 'Fire',
  sets: [createSetForSpecies('Charizard', 'Fire'), createSetForSpecies('Talonflame', 'Fire')],
  validation: { ...SERVER_ACCEPTED, source: 'local-preview' },
});
const ou = makeTeam({
  id: 'ou',
  name: 'OU Balance',
  format: 'gen9ou',
  sharedType: '',
  sets: [createSetForSpecies('Pikachu', 'Electric'), createSetForSpecies('Gyarados', 'Water')],
});
const rejected = makeTeam({
  id: 'bad',
  name: 'Invalid Squad',
  format: 'gen9ou',
  sharedType: '',
  validation: { ...SERVER_ACCEPTED, verdict: 'rejected', messages: ['Bad set.'] },
});

describe('saved team Discord-style filters', () => {
  it('parses pokemon, format, and validity filters with repeated and comma values', () => {
    expect(parseTeamFilterQuery('pokemon:pelipper pokemon:gyarados')).toMatchObject({
      pokemon: ['pelipper', 'gyarados'],
      formats: [],
      validities: [],
    });
    expect(parseTeamFilterQuery('has:pikachu,gyarados fmt:gen9ou valid:server')).toMatchObject({
      pokemon: ['pikachu', 'gyarados'],
      formats: ['gen9ou'],
      validities: ['valid'],
    });
    expect(parseTeamFilterQuery('pokemon:"Mr. Mime" "rain squad"')).toMatchObject({
      pokemon: ['mrmime'],
      freeText: ['rain squad'],
    });
    expect(teamFilterQueryIsEmpty(parseTeamFilterQuery(''))).toBe(true);
    expect(teamFilterQueryIsEmpty(parseTeamFilterQuery('pokemon:'))).toBe(true);
  });

  it('filters saved teams by every required Pokemon, format, validity, and free text', () => {
    const context = {
      formats: [
        { value: 'gen9monotype', label: 'Gen 9 Monotype' },
        { value: 'gen9ou', label: 'OU' },
      ],
      species: ['Pelipper', 'Gyarados', 'Charizard', 'Talonflame', 'Pikachu'],
    };
    expect(filterTeams([rain, sun, ou, rejected], 'pokemon:pelipper', context)).toEqual([rain]);
    expect(
      filterTeams([rain, sun, ou, rejected], 'pokemon:pelipper pokemon:gyarados', context),
    ).toEqual([rain]);
    expect(filterTeams([rain, sun, ou, rejected], 'pokemon:pelipper,pikachu', context)).toEqual([]);
    expect(filterTeams([rain, sun, ou, rejected], 'pokemon:gyarados', context)).toEqual([rain, ou]);
    expect(filterTeams([rain, sun, ou, rejected], 'format:gen9ou', context)).toEqual([
      ou,
      rejected,
    ]);
    expect(filterTeams([rain, sun, ou, rejected], 'format:monotype', context)).toEqual([rain, sun]);
    expect(filterTeams([rain, sun, ou, rejected], 'validity:valid', context)).toEqual([rain]);
    expect(filterTeams([rain, sun, ou, rejected], 'validity:preview', context)).toEqual([sun]);
    expect(filterTeams([rain, sun, ou, rejected], 'validity:rejected', context)).toEqual([
      rejected,
    ]);
    expect(filterTeams([rain, sun, ou, rejected], 'validity:invalid', context)).toEqual([rejected]);
    expect(filterTeams([rain, sun, ou, rejected], 'validity:unvalidated', context)).toEqual([ou]);
    expect(
      filterTeams([rain, sun, ou, rejected], 'format:gen9monotype validity:preview', context),
    ).toEqual([sun]);
    expect(filterTeams([rain, sun, ou, rejected], 'rain squad', context)).toEqual([rain]);
    expect(filterTeams([rain, sun, ou, rejected], 'pikachu', context)).toEqual([ou]);
  });

  it('suggests filter keys, species, formats, and validity values for autocomplete', () => {
    const context = {
      formats: [
        { value: 'gen9monotype', label: 'Gen 9 Monotype' },
        { value: 'gen9ou', label: 'OU' },
      ],
      species: ['Pelipper', 'Gyarados', 'Mr. Mime'],
    };
    expect(suggestTeamFilters('po', 2, context).map((entry) => entry.label)).toEqual(['pokemon:']);
    expect(suggestTeamFilters('pokemon:pel', 11, context).map((entry) => entry.label)).toEqual([
      'pokemon:Pelipper',
    ]);
    expect(suggestTeamFilters('pokemon:mr', 10, context).map((entry) => entry.label)).toEqual([
      'pokemon:"Mr. Mime"',
    ]);
    expect(suggestTeamFilters('format:', 7, context).map((entry) => entry.label)).toEqual([
      'format:gen9monotype',
      'format:gen9ou',
    ]);
    expect(suggestTeamFilters('validity:ser', 12, context).map((entry) => entry.label)).toEqual([
      'validity:valid',
    ]);
    const suggestion = suggestTeamFilters('pokemon:pel', 11, context)[0]!;
    expect(applySearchSuggestion('pokemon:pel', 11, suggestion)).toEqual({
      value: 'pokemon:Pelipper ',
      cursor: 17,
    });
  });
});

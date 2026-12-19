import { describe, expect, it } from 'vitest';

import {
  isFormatChallengeable,
  packTeamForChallenge,
  resolveRematchPlan,
  type RematchPlanInput,
} from '../../app/src/state/rematch';
import type { LobbyTeam } from '../../app/src/state/lobby';

const SERVER_TEAM = {
  verdict: 'accepted' as const,
  messages: [],
  checkedAt: '2026-12-19T00:00:00.000Z',
  source: 'server' as const,
};

const LOCAL_TEAM = {
  verdict: 'accepted' as const,
  messages: [],
  checkedAt: '2026-12-19T00:00:00.000Z',
  source: 'local-preview' as const,
};

const SHOWDOWN_TEAM_TEXT = [
  'Pikachu @ Light Ball',
  'Ability: Static',
  'Level: 100',
  'EVs: 252 SpA / 4 SpD / 252 Spe',
  'Timid Nature',
  'IVs: 0 Atk',
  '- Thunderbolt',
  '- Surf',
  '',
].join('\n');

const ADVERTISED_FORMATS = [
  {
    id: 'gen9monotype',
    name: '[Gen 9] Monotype',
    section: 'Swords Dance',
    column: 1,
    flags: {
      preset: false,
      searchShow: true,
      challengeShow: true,
      tournamentShow: true,
      teambuilderLevel: null,
      partner: false,
      bestOfDefault: false,
      teraPreviewDefault: false,
      itemClauseDefault: false,
    },
  },
  {
    id: 'gen9randombattle',
    name: '[Gen 9] Random Battle',
    section: 'Randomized Metas',
    column: 3,
    flags: {
      preset: true,
      searchShow: true,
      challengeShow: true,
      tournamentShow: true,
      teambuilderLevel: null,
      partner: false,
      bestOfDefault: false,
      teraPreviewDefault: false,
      itemClauseDefault: false,
    },
  },
  {
    id: 'gen9nationaldexmonotype',
    name: '[Gen 9] National Dex Monotype',
    section: 'Swords Dance',
    column: 1,
    flags: {
      preset: false,
      searchShow: false,
      challengeShow: false,
      tournamentShow: true,
      teambuilderLevel: null,
      partner: false,
      bestOfDefault: false,
      teraPreviewDefault: false,
      itemClauseDefault: false,
    },
  },
];

function makeTeam(overrides: Partial<LobbyTeam> = {}): LobbyTeam {
  return {
    id: 'team-1',
    name: 'Water Squad',
    format: 'gen9monotype',
    validation: SERVER_TEAM,
    packedTeam: 'PACKED-TEAM',
    ...overrides,
  };
}

function makeInput(overrides: Partial<RematchPlanInput> = {}): RematchPlanInput {
  return {
    battle: {
      format: 'gen9monotype',
      players: { opponent: { name: 'Bob' } },
    },
    teamUsedId: 'team-1',
    selfUsername: 'Alice',
    advertisedFormats: ADVERTISED_FORMATS,
    advertisedFormatIds: ['gen9monotype', 'gen9randombattle', 'gen9nationaldexmonotype'],
    teams: [makeTeam()],
    selectedTeamId: 'team-1',
    ...overrides,
  };
}

describe('ended-battle rematch planning', () => {
  it('resolves the opponent, battle format, and packed team used in the battle', () => {
    const plan = resolveRematchPlan(makeInput());
    expect(plan).toEqual({
      ok: true,
      opponentName: 'Bob',
      opponentId: 'bob',
      formatId: 'gen9monotype',
      packedTeam: 'PACKED-TEAM',
    });
  });

  it('packs the saved Showdown text when a team has no cached packed form', () => {
    const team = makeTeam({ packedTeam: undefined, showdownText: SHOWDOWN_TEAM_TEXT });
    expect(packTeamForChallenge(team)).toContain('Pikachu');
    const plan = resolveRematchPlan(makeInput({ teams: [team] }));
    expect(plan.ok).toBe(true);
    if (plan.ok) expect(plan.packedTeam).toContain('Pikachu');
  });

  it('uses no team for random formats', () => {
    const plan = resolveRematchPlan(
      makeInput({
        battle: {
          format: 'gen9randombattle',
          players: { opponent: { name: 'Bob' } },
        },
        teamUsedId: '',
        teams: [],
        selectedTeamId: null,
      }),
    );
    expect(plan).toEqual({
      ok: true,
      opponentName: 'Bob',
      opponentId: 'bob',
      formatId: 'gen9randombattle',
      packedTeam: '',
    });
  });

  it('falls back to the selected team when the battle has no stored team id', () => {
    const plan = resolveRematchPlan(
      makeInput({
        battle: {
          format: 'gen9monotype',
          players: { opponent: { name: 'Bob' } },
        },
        teamUsedId: '',
        teams: [makeTeam({ id: 'other', packedTeam: 'OTHER' }), makeTeam()],
        selectedTeamId: 'team-1',
      }),
    );
    expect(plan.ok).toBe(true);
    if (plan.ok) expect(plan.packedTeam).toBe('PACKED-TEAM');
  });

  it('falls back to another server-validated team for the battle format', () => {
    const plan = resolveRematchPlan(
      makeInput({
        teamUsedId: 'deleted-team',
        selectedTeamId: null,
        teams: [
          makeTeam({ id: 'found', packedTeam: 'FOUND' }),
          makeTeam({ id: 'later', packedTeam: 'LATER' }),
        ],
      }),
    );
    expect(plan.ok).toBe(true);
    if (plan.ok) expect(plan.packedTeam).toBe('FOUND');
  });

  it('rejects formats the server does not allow for challenges', () => {
    const national = resolveRematchPlan(
      makeInput({
        battle: {
          format: 'gen9nationaldexmonotype',
          players: { opponent: { name: 'Bob' } },
        },
      }),
    );
    expect(national).toEqual({
      ok: false,
      error: 'National Dex Monotype is not challengeable on this server.',
    });

    const unadvertised = resolveRematchPlan(
      makeInput({
        battle: {
          format: 'gen9ou',
          players: { opponent: { name: 'Bob' } },
        },
      }),
    );
    expect(unadvertised.ok).toBe(false);
    if (!unadvertised.ok) expect(unadvertised.error).toMatch(/not challengeable/i);
  });

  it('rejects missing, mismatched, or no-longer-validated teams', () => {
    const missing = resolveRematchPlan(
      makeInput({
        battle: {
          format: 'gen9monotype',
          players: { opponent: { name: 'Bob' } },
        },
        teamUsedId: 'deleted-team',
        selectedTeamId: null,
        teams: [],
      }),
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toMatch(/no longer available/i);

    const localOnly = resolveRematchPlan(
      makeInput({ teams: [makeTeam({ validation: LOCAL_TEAM })] }),
    );
    expect(localOnly.ok).toBe(false);
    if (!localOnly.ok) expect(localOnly.error).toMatch(/server-validated/i);

    const wrongFormat = resolveRematchPlan(makeInput({ teams: [makeTeam({ format: 'gen9ou' })] }));
    expect(wrongFormat.ok).toBe(false);
    if (!wrongFormat.ok) expect(wrongFormat.error).toMatch(/no longer available/i);

    const noText = resolveRematchPlan(
      makeInput({ teams: [makeTeam({ packedTeam: '', showdownText: '' })] }),
    );
    expect(noText.ok).toBe(false);
    if (!noText.ok) expect(noText.error).toMatch(/no team text/i);
  });

  it('rejects missing, invalid, and self opponent names', () => {
    for (const name of ['', '   ']) {
      const plan = resolveRematchPlan(
        makeInput({
          battle: {
            format: 'gen9monotype',
            players: { opponent: { name } },
          },
        }),
      );
      expect(plan.ok).toBe(false);
      if (!plan.ok) expect(plan.error).toMatch(/no opponent/i);
    }

    const invalid = resolveRematchPlan(
      makeInput({
        battle: {
          format: 'gen9monotype',
          players: { opponent: { name: 'Bad Name' } },
        },
      }),
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error).toMatch(/valid Showdown username/i);

    const self = resolveRematchPlan(
      makeInput({
        battle: {
          format: 'gen9monotype',
          players: { opponent: { name: 'alice' } },
        },
      }),
    );
    expect(self.ok).toBe(false);
    if (!self.ok) expect(self.error).toMatch(/yourself/i);
  });

  it('checks challenge availability from advertised flags with a fallback to advertised ids', () => {
    expect(isFormatChallengeable('gen9monotype', ADVERTISED_FORMATS, [])).toBe(true);
    expect(isFormatChallengeable('gen9nationaldexmonotype', ADVERTISED_FORMATS, [])).toBe(false);
    expect(isFormatChallengeable('gen9ou', [], ['gen9ou'])).toBe(true);
    expect(isFormatChallengeable('gen9ou', [], [])).toBe(false);
  });
});

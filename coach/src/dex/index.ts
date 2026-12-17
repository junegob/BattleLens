// Single shared dex wrapper over pinned @pkmn/dex (game data) and @pkmn/sim (formats + preview).

import { Dex as PkmnDex, type ModdedDex } from '@pkmn/dex';
import { Dex as SimDex, TeamValidator, Teams } from '@pkmn/sim';
import type { Format } from '@pkmn/sim';
import { toID } from '@pkmn/dex';

import type { DataVersion } from '../protocol/types';

export type TypeChart = Record<string, Record<string, number>>;

export interface ValidationResult {
  verdict: 'accepted' | 'rejected' | 'unvalidated' | 'error';
  messages: string[];
  checkedAt: string;
  source: 'server' | 'local-preview';
}

export const PKMN_DEX_VERSION = '0.11.3';
export const PKMN_SIM_VERSION = '0.11.3';
export const CLIENT_PIN = '1926a241109d15260626dbdb1aa3dd6edc976a54';
const BUILD_TIMESTAMP = '2026-12-17T00:00:00.000Z';

const DATA_VERSION: DataVersion = Object.freeze({
  pkmnDex: PKMN_DEX_VERSION,
  pkmnSim: PKMN_SIM_VERSION,
  clientPin: CLIENT_PIN,
  generatedAt: BUILD_TIMESTAMP,
});

let cachedTypeChart: TypeChart | null = null;

export function getDex(): ModdedDex {
  return PkmnDex.mod('gen9');
}

export function getFormat(id: 'gen9monotype'): Format {
  if (id !== 'gen9monotype') {
    throw new Error(`Unsupported format id: ${id}`);
  }
  return SimDex.formats.get(id, true);
}

/** Resolve any pinned @pkmn/sim format definition by id (for the vendored client shims). */
export function getSimFormat(formatId: string): Format {
  return SimDex.formats.get(formatId, true);
}

/** Access the pinned @pkmn/sim Dex object (single shared game-data snapshot). */
export function getSimDex(): typeof SimDex {
  return SimDex;
}

export function getSpecies(nameOrId: string) {
  return getDex().species.get(nameOrId);
}

export function getMove(nameOrId: string) {
  return getDex().moves.get(nameOrId);
}

export function getAbility(nameOrId: string) {
  return getDex().abilities.get(nameOrId);
}

export function getItem(nameOrId: string) {
  return getDex().items.get(nameOrId);
}

export function getTypeChart(): TypeChart {
  if (cachedTypeChart) return cachedTypeChart;
  const dex = getDex();
  const types = dex.types.all().filter((type) => type.exists);
  const names = types.map((type) => type.name);
  const chart: TypeChart = {};
  for (const attacking of names) {
    chart[attacking] = {};
  }
  for (const defending of types) {
    for (const attacking of names) {
      // @pkmn/dex damageTaken: 0 = neutral, 1 = weak (2x), 2 = resistant (0.5x), 3 = immune (0x)
      const taken = defending.damageTaken[attacking] ?? 0;
      const multiplier = taken === 1 ? 2 : taken === 2 ? 0.5 : taken === 3 ? 0 : 1;
      chart[attacking]![defending.name] = multiplier;
    }
  }
  cachedTypeChart = chart;
  return chart;
}

export function getDataVersion(): DataVersion {
  return DATA_VERSION;
}

/**
 * Pack a Showdown export-text team (or an already packed team) into the single-line packed team
 * format expected by the server's `|/utm <packedTeam>` upload message.
 */
export function packTeamText(teamText: string): string {
  const text = String(teamText ?? '').trim();
  if (!text) throw new Error('team_text_required');
  const sets = text.includes('|') && !text.includes('\n') ? Teams.unpack(text) : Teams.import(text);
  if (!sets || sets.length === 0) throw new Error('team_text_invalid');
  const packed = Teams.pack(sets);
  if (!packed || /[\r\n]/.test(packed)) throw new Error('team_text_invalid');
  return packed;
}

export function previewValidateTeam(teamText: string, format: 'gen9monotype'): ValidationResult {
  const checkedAt = new Date().toISOString();
  try {
    const packed = teamText.includes('|') && !teamText.includes('\n') ? teamText : null;
    let sets;
    if (packed) {
      sets = Teams.unpack(packed);
    } else {
      sets = Teams.import(teamText);
    }
    const validator = new TeamValidator(getFormat(format));
    const problems = validator.validateTeam(sets);
    if (problems && problems.length > 0) {
      return {
        verdict: 'rejected',
        messages: problems.map(String),
        checkedAt,
        source: 'local-preview',
      };
    }
    return { verdict: 'accepted', messages: [], checkedAt, source: 'local-preview' };
  } catch (error) {
    return {
      verdict: 'rejected',
      messages: [error instanceof Error ? error.message : String(error)],
      checkedAt,
      source: 'local-preview',
    };
  }
}

export function normalizeDexId(text: string): string {
  return toID(text);
}

export { computeTeamStudy } from '../study/team-study';
export type {
  TeamStudyDefensiveEntry,
  TeamStudyLabel,
  TeamStudyMemberInput,
  TeamStudyOffensiveEntry,
  TeamStudyOffensiveHit,
  TeamStudyTeamInput,
  TeamStudyView,
} from '../study/team-study';

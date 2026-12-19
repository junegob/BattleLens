// Single shared dex wrapper over pinned @pkmn/dex (game data) and @pkmn/sim (formats + preview).

import { Dex as PkmnDex, type ModdedDex } from '@pkmn/dex';
import { Dex as SimDex, TeamValidator, Teams } from '@pkmn/sim';
import type { Format } from '@pkmn/sim';
import { toID } from '@pkmn/dex';

import type { DataVersion } from '../protocol/types';
import { getSpeciesFlavorGenerationsFor, type SpeciesFlavorGeneration } from './flavor';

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

export function getFormat(id: 'gen9monotype' = 'gen9monotype'): Format {
  return SimDex.formats.get(id, true);
}

/** Resolve any pinned @pkmn/sim format definition by id (for the vendored client shims). */
export function getSimFormat(formatId: string): Format {
  return SimDex.formats.get(formatId, true);
}

export type GameFormatMode = 'team' | 'random';

export interface GameFormatInfo {
  id: string;
  /** Official Showdown display name, for example `[Gen 9] OU`. */
  name: string;
  /** Short label used in compact UI, for example `OU` or `Gen 9 Monotype`. */
  label: string;
  gameType: string;
  teamMode: GameFormatMode;
  isMonotype: boolean;
  /** False when the format's resolved rule table includes Terastal Clause. */
  teraAllowed: boolean;
  generation: number | null;
  category: string;
  /** Custom-team formats offered by the Showdown teambuilder (excludes generated teams/Custom Game). */
  isTeambuilderFormat: boolean;
}

function formatGeneration(id: string, officialName: string): number | null {
  const fromName = /^\[Gen (\d+)/i.exec(officialName)?.[1];
  if (fromName) {
    const gen = Number.parseInt(fromName, 10);
    if (Number.isFinite(gen)) return gen;
  }
  // Format ids start with a single generation digit followed by the mode name
  // (gen91v1 and gen92v2doubles are Gen 9 formats, not Gen 91/92).
  const fromId = /^gen(\d)/i.exec(id)?.[1];
  if (fromId) {
    const gen = Number.parseInt(fromId, 10);
    if (Number.isFinite(gen)) return gen;
  }
  return null;
}

function formatCategory(teamMode: GameFormatMode, gameType: string): string {
  if (teamMode === 'random') return 'Randomized Metas';
  if (gameType === 'doubles') return 'Doubles';
  if (gameType !== 'singles') return 'Other Metagames';
  return 'Singles';
}

function shortFormatLabel(id: string, officialName: string): string {
  if (id === 'gen9monotype') return 'Gen 9 Monotype';
  if (/^\[Gen 9\]\s*/i.test(officialName)) {
    return officialName.replace(/^\[Gen 9\]\s*/i, '').trim() || id;
  }
  return officialName.trim() || id;
}

let cachedGameFormats: readonly GameFormatInfo[] | null = null;

export function listGameFormats(): readonly GameFormatInfo[] {
  if (cachedGameFormats) return cachedGameFormats;
  const formats: GameFormatInfo[] = [];
  for (const rawFormat of SimDex.formats.all()) {
    const format = rawFormat as Format & { exists?: boolean };
    if (!format || format.exists === false || !format.id) continue;
    const id = format.id.toLowerCase();
    const name = format.name || id;
    const isRandom = Boolean(format.team);
    const teamMode: GameFormatMode = isRandom ? 'random' : 'team';
    const gameType = format.gameType ?? 'singles';
    let teraAllowed = false;
    try {
      teraAllowed = !SimDex.formats.getRuleTable(format).has('terastalclause');
    } catch {
      teraAllowed = false;
    }
    formats.push({
      id,
      name,
      label: shortFormatLabel(id, name),
      gameType,
      teamMode,
      isMonotype: /monotype/i.test(id) || /monotype/i.test(name),
      teraAllowed,
      generation: formatGeneration(id, name),
      category: formatCategory(teamMode, gameType),
      isTeambuilderFormat: teamMode === 'team' && !/Custom Game$/i.test(name),
    });
  }
  cachedGameFormats = Object.freeze(formats);
  return cachedGameFormats;
}

export function getGameFormat(formatId: string): GameFormatInfo | null {
  const id = String(formatId ?? '')
    .trim()
    .toLowerCase();
  if (!id) return null;
  return listGameFormats().find((format) => format.id === id) ?? null;
}

export function isSupportedFormat(formatId: string): boolean {
  return getGameFormat(formatId) !== null;
}

export function isMonotypeFormat(formatId: string): boolean {
  return getGameFormat(formatId)?.isMonotype ?? formatId === 'gen9monotype';
}

/** Whether Terastallization is legal in a format (false when Terastal Clause is active). */
export function isTeraAllowedInFormat(formatId: string): boolean {
  const info = getGameFormat(formatId);
  if (info) return info.teraAllowed;
  const id = String(formatId ?? '')
    .trim()
    .toLowerCase();
  if (!id) return false;
  try {
    const format = SimDex.formats.get(id, true) as Format & { exists?: boolean };
    if (!format || format.exists === false) return false;
    return !SimDex.formats.getRuleTable(format).has('terastalclause');
  } catch {
    return false;
  }
}

export function formatLabel(formatId: string): string {
  const info = getGameFormat(formatId);
  if (info) return info.label;
  return formatId;
}

export function formatName(formatId: string): string {
  return getGameFormat(formatId)?.name ?? formatId;
}

/** Access the pinned @pkmn/sim Dex object (single shared game-data snapshot). */
export function getSimDex(): typeof SimDex {
  return SimDex;
}

export function getSpecies(nameOrId: string) {
  return getDex().species.get(nameOrId);
}

export type { SpeciesFlavorGeneration };

/** Return static Pokédex flavor entries for a species, grouped by generation. */
export function getSpeciesFlavorGenerations(nameOrId: string): SpeciesFlavorGeneration[] {
  try {
    const species = getSpecies(nameOrId);
    if (!species.exists) return [];
    return getSpeciesFlavorGenerationsFor(species);
  } catch {
    return [];
  }
}

/** Resolve a species name/id (including hyphen/space variants such as Wooper Paldea) to its canonical name. */
export function canonicalSpeciesName(nameOrId: string): string {
  const raw = String(nameOrId ?? '').trim();
  if (!raw) return raw;
  try {
    const species = getDex().species.get(raw);
    if (species.exists) return species.name;
  } catch {
    // Fall back to the raw text when the dex lookup fails.
  }
  return raw;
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

/** Whether an item is a Mega Stone (an item whose dex data transforms a holder into a Mega forme). */
export function isMegaStoneItem(nameOrId: string | null | undefined): boolean {
  const raw = String(nameOrId ?? '').trim();
  if (!raw) return false;
  try {
    const item = getItem(raw) as { exists?: boolean; megaStone?: unknown } | null | undefined;
    return Boolean(
      item?.exists &&
      item.megaStone &&
      typeof item.megaStone === 'object' &&
      Object.keys(item.megaStone as Record<string, unknown>).length > 0,
    );
  } catch {
    return false;
  }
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

export function previewValidateTeam(
  teamText: string,
  format: string = 'gen9monotype',
): ValidationResult {
  const checkedAt = new Date().toISOString();
  try {
    const formatInfo = getGameFormat(format);
    if (!formatInfo) {
      return {
        verdict: 'rejected',
        messages: [`Unsupported format: ${format}`],
        checkedAt,
        source: 'local-preview',
      };
    }
    if (formatInfo.teamMode === 'random') {
      return {
        verdict: 'rejected',
        messages: [`${formatInfo.name} uses generated teams and has no team to validate.`],
        checkedAt,
        source: 'local-preview',
      };
    }
    const packed = teamText.includes('|') && !teamText.includes('\n') ? teamText : null;
    let sets;
    if (packed) {
      sets = Teams.unpack(packed);
    } else {
      sets = Teams.import(teamText);
    }
    const validator = new TeamValidator(getSimFormat(formatInfo.id));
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

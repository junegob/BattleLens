// Search/browse picker data access backed by the shared coach dex (T063, FR-031, FR-036).

import { getDex, getMove, getSpecies } from '@showdown-enhanced/coach/dex';
import { isSpeciesEligibleForType } from './monotype';
import { getLegalAbilitiesForSpecies } from './set-editor';

export interface SpeciesOption {
  id: string;
  name: string;
  types: string[];
}

export interface ItemOption {
  id: string;
  name: string;
}

export interface SpeciesSearchOptions {
  type?: string;
  limit?: number;
}

function normalizeLimit(limit: number | undefined, fallback = Number.POSITIVE_INFINITY): number {
  if (typeof limit !== 'number' || Number.isNaN(limit)) return fallback;
  if (limit === Number.POSITIVE_INFINITY) return limit;
  if (!Number.isFinite(limit)) return fallback;
  return Math.max(0, Math.trunc(limit));
}

export function searchSpecies(query: string, options: SpeciesSearchOptions = {}): SpeciesOption[] {
  const needle = String(query ?? '')
    .trim()
    .toLowerCase();
  const limit = normalizeLimit(options.limit);
  if (limit === 0) return [];
  const results: SpeciesOption[] = [];
  for (const species of getDex().species.all()) {
    if (!species.exists || species.isNonstandard) continue;
    if (needle && !species.name.toLowerCase().includes(needle) && !species.id.includes(needle)) {
      continue;
    }
    if (options.type && !isSpeciesEligibleForType(species.name, options.type)) continue;
    results.push({ id: species.id, name: species.name, types: [...species.types] });
    if (results.length >= limit * 4) break;
  }
  results.sort((a, b) => a.name.localeCompare(b.name));
  return results.slice(0, limit);
}

export function searchItems(query: string, limit = Number.POSITIVE_INFINITY): ItemOption[] {
  const needle = String(query ?? '')
    .trim()
    .toLowerCase();
  const max = normalizeLimit(limit);
  if (max === 0) return [];
  const results: ItemOption[] = [];
  for (const item of getDex().items.all()) {
    if (!item.exists || item.isNonstandard) continue;
    if (needle && !item.name.toLowerCase().includes(needle) && !item.id.includes(needle)) continue;
    results.push({ id: item.id, name: item.name });
  }
  results.sort((a, b) => a.name.localeCompare(b.name));
  return results.slice(0, max);
}

export function getLegalAbilities(speciesName: string): string[] {
  return getLegalAbilitiesForSpecies(speciesName);
}

export function searchAbilities(speciesName: string, query = ''): string[] {
  const needle = String(query ?? '')
    .trim()
    .toLowerCase();
  return getLegalAbilities(speciesName).filter(
    (ability) => !needle || ability.toLowerCase().includes(needle),
  );
}

export function isAbilityLegalForSpecies(speciesName: string, abilityName: string): boolean {
  const needle = String(abilityName ?? '')
    .trim()
    .toLowerCase();
  if (!needle) return false;
  const legal = getLegalAbilities(speciesName);
  return legal.some((ability) => ability.toLowerCase() === needle);
}

const learnableCache = new Map<string, Promise<string[]>>();

async function loadLearnableMoves(speciesId: string): Promise<string[]> {
  const dex = getDex();
  const learnset = await dex.learnsets.get(speciesId);
  const table = learnset.learnset ?? {};
  const names: string[] = [];
  for (const [moveId, sources] of Object.entries(table)) {
    if (!Array.isArray(sources) || !sources.some((source) => String(source).startsWith('9'))) {
      continue;
    }
    const move = dex.moves.get(moveId);
    if (!move.exists || move.isNonstandard) continue;
    if (!names.includes(move.name)) names.push(move.name);
  }
  names.sort((a, b) => a.localeCompare(b));
  return names;
}

export function getLearnableMoves(speciesName: string): Promise<string[]> {
  const species = getSpecies(speciesName);
  if (!species.exists) return Promise.resolve([]);
  let pending = learnableCache.get(species.id);
  if (!pending) {
    pending = loadLearnableMoves(species.id).catch(() => []);
    learnableCache.set(species.id, pending);
  }
  return pending.then((moves) => [...moves]);
}

export async function searchMoves(
  speciesName: string,
  query = '',
  limit = Number.POSITIVE_INFINITY,
): Promise<string[]> {
  const needle = String(query ?? '')
    .trim()
    .toLowerCase();
  const max = normalizeLimit(limit);
  if (max === 0) return [];
  const moves = await getLearnableMoves(speciesName);
  return moves.filter((move) => !needle || move.toLowerCase().includes(needle)).slice(0, max);
}

export async function isMoveLegalForSpecies(
  speciesName: string,
  moveName: string,
): Promise<boolean> {
  const move = getMove(moveName);
  const canonical = move.exists ? move.name : String(moveName ?? '').trim();
  if (!canonical) return false;
  const moves = await getLearnableMoves(speciesName);
  return moves.some((candidate) => candidate.toLowerCase() === canonical.toLowerCase());
}

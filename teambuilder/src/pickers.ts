// Search/browse picker data access backed by the shared coach dex (T063, FR-031, FR-036).

import { getDex, getMove, getSpecies } from '@battle-lens/coach/dex';
import { MONOTYPE_TYPES } from './monotype';
import {
  currentSearchTokenRange,
  matchesSearchComparisons,
  normalizeSearchKey,
  normalizeSearchValue,
  parseSearchQuery,
  searchQueryIsEmpty,
  type SearchFilterKind,
  type SearchQueryConfig,
  type SearchSuggestion,
} from './query-filters';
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

export type PickerSearchKind = 'move' | 'item' | 'species';

const EXCLUDED_TYPES = new Set(['Stellar', '???', 'Shadow']);

function normalizeLimit(limit: number | undefined, fallback = Number.POSITIVE_INFINITY): number {
  if (typeof limit !== 'number' || Number.isNaN(limit)) return fallback;
  if (limit === Number.POSITIVE_INFINITY) return limit;
  if (!Number.isFinite(limit)) return fallback;
  return Math.max(0, Math.trunc(limit));
}

interface SpeciesCatalogEntry {
  id: string;
  name: string;
  types: string[];
  typeNorms: string[];
  abilityNorms: string[];
  stats: Record<string, number>;
  searchText: string;
}

let speciesCatalogCache: SpeciesCatalogEntry[] | null = null;

function speciesCatalog(): readonly SpeciesCatalogEntry[] {
  if (speciesCatalogCache) return speciesCatalogCache;
  const entries: SpeciesCatalogEntry[] = [];
  for (const species of getDex().species.all()) {
    if (!species.exists || species.isNonstandard) continue;
    const types = [...species.types].filter((type) => !EXCLUDED_TYPES.has(type));
    const abilities = [
      ...new Set(
        Object.values(species.abilities ?? {}).filter(
          (ability): ability is string => typeof ability === 'string' && ability.trim().length > 0,
        ),
      ),
    ];
    const stats = species.baseStats as Record<string, number>;
    const statValues: Record<string, number> = {
      hp: stats.hp ?? 0,
      attack: stats.atk ?? 0,
      defense: stats.def ?? 0,
      spatk: stats.spa ?? 0,
      spdef: stats.spd ?? 0,
      speed: stats.spe ?? 0,
    };
    statValues.bst =
      (statValues.hp ?? 0) +
      (statValues.attack ?? 0) +
      (statValues.defense ?? 0) +
      (statValues.spatk ?? 0) +
      (statValues.spdef ?? 0) +
      (statValues.speed ?? 0);
    const typeNorms = types.map((type) => normalizeSearchValue(type));
    const abilityNorms = abilities.map((ability) => normalizeSearchValue(ability));
    entries.push({
      id: species.id,
      name: species.name,
      types,
      typeNorms,
      abilityNorms,
      stats: statValues,
      searchText: `${species.name} ${types.join(' ')} ${abilities.join(' ')}`.toLowerCase(),
    });
  }
  speciesCatalogCache = entries;
  return entries;
}

interface ItemCatalogEntry {
  id: string;
  name: string;
  descriptionText: string;
  searchText: string;
}

let itemCatalogCache: ItemCatalogEntry[] | null = null;

function itemCatalog(): readonly ItemCatalogEntry[] {
  if (itemCatalogCache) return itemCatalogCache;
  const entries: ItemCatalogEntry[] = [];
  for (const item of getDex().items.all()) {
    // Mega Stones are marked Past/Future in the pinned dex but are selectable for the
    // server-advertised formats that allow them (for example National Dex or older gens).
    if (!item.exists || (item.isNonstandard && !item.megaStone)) continue;
    const descriptionText = `${item.shortDesc ?? ''} ${item.desc ?? ''}`.toLowerCase();
    entries.push({
      id: item.id,
      name: item.name,
      descriptionText,
      searchText: `${item.name} ${descriptionText}`.toLowerCase(),
    });
  }
  // Preserve alphabetical order expected by every picker listing.
  entries.sort((a, b) => a.name.localeCompare(b.name));
  itemCatalogCache = entries;
  return entries;
}

interface MoveCatalogEntry {
  name: string;
  typeNorm: string;
  categoryNorm: string;
  stats: Record<string, number>;
  descriptionText: string;
  searchText: string;
}

const moveCatalogCache = new Map<string, MoveCatalogEntry | null>();

function moveCatalogEntry(name: string): MoveCatalogEntry | null {
  const cached = moveCatalogCache.get(name);
  if (cached !== undefined) return cached;
  let move: ReturnType<typeof getMove> | null = null;
  try {
    const found = getMove(name);
    if (found.exists) move = found;
  } catch {
    move = null;
  }
  if (!move) {
    moveCatalogCache.set(name, null);
    return null;
  }
  const descriptionText = `${move.shortDesc ?? ''} ${move.desc ?? ''}`.toLowerCase();
  const accuracy =
    move.accuracy === true
      ? Number.POSITIVE_INFINITY
      : typeof move.accuracy === 'number'
        ? move.accuracy
        : 0;
  const entry: MoveCatalogEntry = {
    name: move.name,
    typeNorm: normalizeSearchValue(move.type),
    categoryNorm: normalizeSearchValue(move.category),
    stats: {
      power: move.basePower > 0 ? move.basePower : 0,
      accuracy,
      pp: move.pp,
      priority: move.priority,
    },
    descriptionText,
    searchText: `${move.name} ${descriptionText}`.toLowerCase(),
  };
  moveCatalogCache.set(name, entry);
  return entry;
}

const MOVE_FILTER_KEYS: Record<string, SearchFilterKind> = {
  type: 'type',
  category: 'category',
  cat: 'category',
  text: 'text',
  desc: 'text',
  effect: 'text',
};
const MOVE_NUMBER_KEYS: Record<string, string> = {
  power: 'power',
  bp: 'power',
  basepower: 'power',
  accuracy: 'accuracy',
  acc: 'accuracy',
  pp: 'pp',
  priority: 'priority',
  prio: 'priority',
};
const ITEM_FILTER_KEYS: Record<string, SearchFilterKind> = {
  text: 'text',
  desc: 'text',
  effect: 'text',
};
const ITEM_NUMBER_KEYS: Record<string, string> = {};
const SPECIES_FILTER_KEYS: Record<string, SearchFilterKind> = {
  type: 'type',
  ability: 'ability',
  abilities: 'ability',
  ab: 'ability',
};
const SPECIES_NUMBER_KEYS: Record<string, string> = {
  hp: 'hp',
  attack: 'attack',
  atk: 'attack',
  defense: 'defense',
  def: 'defense',
  spatk: 'spatk',
  spa: 'spatk',
  specialattack: 'spatk',
  spdef: 'spdef',
  spd: 'spdef',
  specialdefense: 'spdef',
  speed: 'speed',
  spe: 'speed',
  bst: 'bst',
  total: 'bst',
  basesum: 'bst',
};

const MOVE_QUERY_CONFIG: SearchQueryConfig = {
  filterKeys: MOVE_FILTER_KEYS,
  numberKeys: MOVE_NUMBER_KEYS,
};
const ITEM_QUERY_CONFIG: SearchQueryConfig = {
  filterKeys: ITEM_FILTER_KEYS,
  numberKeys: ITEM_NUMBER_KEYS,
};
const SPECIES_QUERY_CONFIG: SearchQueryConfig = {
  filterKeys: SPECIES_FILTER_KEYS,
  numberKeys: SPECIES_NUMBER_KEYS,
};

function resolveCategoryFilter(value: string): string {
  const norm = normalizeSearchValue(value);
  if (norm === 'physical' || norm === 'phys') return 'physical';
  if (norm === 'special' || norm === 'spec') return 'special';
  if (norm === 'status' || norm === 'stat') return 'status';
  return norm;
}

export function searchSpecies(query: string, options: SpeciesSearchOptions = {}): SpeciesOption[] {
  const limit = normalizeLimit(options.limit);
  if (limit === 0) return [];
  const parsed = parseSearchQuery(query, SPECIES_QUERY_CONFIG);
  const externalType = options.type ? normalizeSearchValue(options.type) : '';
  const results: SpeciesOption[] = [];
  for (const entry of speciesCatalog()) {
    if (externalType && !entry.typeNorms.includes(externalType)) continue;
    if (parsed.types.length > 0 && parsed.types.some((type) => !entry.typeNorms.includes(type))) {
      continue;
    }
    if (
      parsed.abilities.length > 0 &&
      parsed.abilities.some(
        (ability) => !entry.abilityNorms.some((candidate) => candidate.includes(ability)),
      )
    ) {
      continue;
    }
    if (
      parsed.freeText.length > 0 &&
      parsed.freeText.some((term) => !entry.searchText.includes(term))
    ) {
      continue;
    }
    if (!matchesSearchComparisons(entry.stats, parsed.comparisons)) continue;
    results.push({ id: entry.id, name: entry.name, types: [...entry.types] });
  }
  results.sort((a, b) => a.name.localeCompare(b.name));
  return results.slice(0, limit);
}

export function searchItems(query: string, limit = Number.POSITIVE_INFINITY): ItemOption[] {
  const max = normalizeLimit(limit);
  if (max === 0) return [];
  const parsed = parseSearchQuery(query, ITEM_QUERY_CONFIG);
  const results: ItemOption[] = [];
  for (const entry of itemCatalog()) {
    if (
      parsed.textFilters.length > 0 &&
      parsed.textFilters.some((filter) => !entry.descriptionText.includes(filter))
    ) {
      continue;
    }
    if (
      parsed.freeText.length > 0 &&
      parsed.freeText.some((term) => !entry.searchText.includes(term))
    ) {
      continue;
    }
    results.push({ id: entry.id, name: entry.name });
  }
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

/** Filter a species' legal move list by the same search syntax as the move search box. */
export function filterMoveNames(moves: readonly string[], query = ''): string[] {
  const parsed = parseSearchQuery(query, MOVE_QUERY_CONFIG);
  if (searchQueryIsEmpty(parsed)) return [...moves];
  return moves.filter((name) => {
    const entry = moveCatalogEntry(name);
    if (!entry) return false;
    if (parsed.types.length > 0 && parsed.types.some((type) => type !== entry.typeNorm)) {
      return false;
    }
    if (
      parsed.categories.length > 0 &&
      parsed.categories.some((category) => resolveCategoryFilter(category) !== entry.categoryNorm)
    ) {
      return false;
    }
    if (
      parsed.textFilters.length > 0 &&
      parsed.textFilters.some((filter) => !entry.descriptionText.includes(filter))
    ) {
      return false;
    }
    if (
      parsed.freeText.length > 0 &&
      parsed.freeText.some((term) => !entry.searchText.includes(term))
    ) {
      return false;
    }
    if (!matchesSearchComparisons(entry.stats, parsed.comparisons)) return false;
    return true;
  });
}

export async function searchMoves(
  speciesName: string,
  query = '',
  limit = Number.POSITIVE_INFINITY,
): Promise<string[]> {
  const max = normalizeLimit(limit);
  if (max === 0) return [];
  const moves = await getLearnableMoves(speciesName);
  return filterMoveNames(moves, query).slice(0, max);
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

interface FilterKeyDef {
  key: string;
  aliases: string[];
  detail: string;
  filterKind?: SearchFilterKind;
  numberKey?: string;
}

const COMPARISON_OPERATORS: Array<{ operator: string; description: string }> = [
  { operator: '>=', description: 'at least' },
  { operator: '<=', description: 'at most' },
  { operator: '>', description: 'greater than' },
  { operator: '<', description: 'less than' },
  { operator: '=', description: 'equal to' },
];

const MOVE_KEY_DEFS: FilterKeyDef[] = [
  {
    key: 'type',
    aliases: [],
    detail: 'Filter by move type',
    filterKind: 'type',
  },
  {
    key: 'category',
    aliases: ['cat'],
    detail: 'Physical, Special, or Status',
    filterKind: 'category',
  },
  {
    key: 'text',
    aliases: ['desc', 'effect'],
    detail: 'Search rules/effect text',
    filterKind: 'text',
  },
  {
    key: 'power',
    aliases: ['bp', 'basepower'],
    detail: 'Base power',
    numberKey: 'power',
  },
  {
    key: 'accuracy',
    aliases: ['acc'],
    detail: 'Accuracy',
    numberKey: 'accuracy',
  },
  {
    key: 'pp',
    aliases: [],
    detail: 'PP',
    numberKey: 'pp',
  },
  {
    key: 'priority',
    aliases: ['prio'],
    detail: 'Priority',
    numberKey: 'priority',
  },
];

const ITEM_KEY_DEFS: FilterKeyDef[] = [
  {
    key: 'text',
    aliases: ['desc', 'effect'],
    detail: 'Search rules/effect text',
    filterKind: 'text',
  },
];

const SPECIES_KEY_DEFS: FilterKeyDef[] = [
  {
    key: 'type',
    aliases: [],
    detail: 'Filter by type (repeat for dual types)',
    filterKind: 'type',
  },
  {
    key: 'ability',
    aliases: ['abilities', 'ab'],
    detail: 'Possible ability',
    filterKind: 'ability',
  },
  { key: 'hp', aliases: [], detail: 'HP base stat', numberKey: 'hp' },
  { key: 'attack', aliases: ['atk'], detail: 'Attack base stat', numberKey: 'attack' },
  { key: 'defense', aliases: ['def'], detail: 'Defense base stat', numberKey: 'defense' },
  {
    key: 'spatk',
    aliases: ['spa', 'specialattack'],
    detail: 'Sp. Atk base stat',
    numberKey: 'spatk',
  },
  {
    key: 'spdef',
    aliases: ['spd', 'specialdefense'],
    detail: 'Sp. Def base stat',
    numberKey: 'spdef',
  },
  { key: 'speed', aliases: ['spe'], detail: 'Speed base stat', numberKey: 'speed' },
  { key: 'bst', aliases: ['total', 'basesum'], detail: 'Base stat total', numberKey: 'bst' },
];

const KEY_DEFS: Record<PickerSearchKind, FilterKeyDef[]> = {
  move: MOVE_KEY_DEFS,
  item: ITEM_KEY_DEFS,
  species: SPECIES_KEY_DEFS,
};

let abilityNamesCache: string[] | null = null;

function abilityNames(): readonly string[] {
  if (abilityNamesCache) return abilityNamesCache;
  abilityNamesCache = getDex()
    .abilities.all()
    .filter((ability) => ability.exists && !ability.isNonstandard)
    .map((ability) => ability.name)
    .sort((a, b) => a.localeCompare(b));
  return abilityNamesCache;
}

function findKeyDef(defs: readonly FilterKeyDef[], rawKey: string): FilterKeyDef | undefined {
  const normalized = normalizeSearchKey(rawKey);
  return defs.find(
    (def) => normalizeSearchKey(def.key) === normalized || def.aliases.includes(normalized),
  );
}

function keySuggestion(def: FilterKeyDef): SearchSuggestion {
  if (def.filterKind) {
    return {
      id: `key-${def.key}`,
      label: `${def.key}:`,
      detail: def.detail,
      insert: `${def.key}:`,
      appendSpace: false,
    };
  }
  return {
    id: `key-${def.key}`,
    label: def.key,
    detail: `${def.detail} — choose >=, <=, >, <, =`,
    insert: def.key,
    appendSpace: false,
  };
}

function operatorSuggestions(def: FilterKeyDef): SearchSuggestion[] {
  return COMPARISON_OPERATORS.map(({ operator, description }) => ({
    id: `op-${def.key}-${operator}`,
    label: `${def.key}${operator}`,
    detail: `${def.detail} — ${description}`,
    insert: `${def.key}${operator}`,
    appendSpace: false,
  }));
}

function abilityValueToken(name: string): string {
  if (/[^A-Za-z0-9_-]/.test(name)) return `"${name.replace(/"/g, '\\"')}"`;
  return name;
}

function valueSuggestions(def: FilterKeyDef, rawPrefix: string): SearchSuggestion[] {
  const prefix = normalizeSearchValue(rawPrefix.replace(/^"+/, '').replace(/"+$/, ''));
  if (def.filterKind === 'type') {
    return MONOTYPE_TYPES.filter(
      (type) => !prefix || normalizeSearchValue(type).startsWith(prefix),
    ).map((type) => {
      const token = `${def.key}:${type.toLowerCase()}`;
      return {
        id: `val-${token}`,
        label: token,
        detail: `${type} type`,
        insert: token,
        appendSpace: true,
      };
    });
  }
  if (def.filterKind === 'category') {
    const categories: Array<{ value: string; detail: string }> = [
      { value: 'physical', detail: 'Physical moves' },
      { value: 'special', detail: 'Special moves' },
      { value: 'status', detail: 'Status moves' },
    ];
    return categories
      .filter(({ value }) => !prefix || value.startsWith(prefix))
      .map(({ value, detail }) => {
        const token = `${def.key}:${value}`;
        return {
          id: `val-${token}`,
          label: token,
          detail,
          insert: token,
          appendSpace: true,
        };
      });
  }
  if (def.filterKind === 'ability') {
    return abilityNames()
      .filter((ability) => !prefix || normalizeSearchValue(ability).includes(prefix))
      .slice(0, 12)
      .map((ability) => {
        const value = abilityValueToken(ability);
        const token = `${def.key}:${value}`;
        return {
          id: `val-ability-${ability}`,
          label: token,
          detail: 'Possible ability',
          insert: token,
          appendSpace: true,
        };
      });
  }
  return [];
}

/**
 * Compose-mode autocomplete for the picker search boxes: suggests filter keys, comparison
 * operators, and filter values for the token at the caret.
 */
export function suggestSearchFilters(
  kind: PickerSearchKind,
  query: string,
  cursor: number = query.length,
): SearchSuggestion[] {
  const defs = KEY_DEFS[kind];
  const token = currentSearchTokenRange(query, cursor);
  const raw = token.raw.trim();
  if (raw.startsWith('"')) return [];
  const colonIndex = raw.indexOf(':');
  if (colonIndex >= 0) {
    const keyText = raw.slice(0, colonIndex);
    const def = findKeyDef(defs, keyText);
    if (!def || def.filterKind === 'text' || def.numberKey) return [];
    return valueSuggestions(def, raw.slice(colonIndex + 1));
  }
  if (/[><=]/.test(raw)) {
    const compare = /^([A-Za-z][A-Za-z0-9_.-]*)(>=|<=|>|<|=)(.*)$/s.exec(raw);
    const def = compare ? findKeyDef(defs, compare[1]!) : undefined;
    if (def?.numberKey) return [];
    return [];
  }
  if (!raw) return [];
  if (/[^A-Za-z0-9_.-]/.test(raw)) return [];
  const exact = findKeyDef(defs, raw);
  if (exact) {
    if (exact.numberKey) return operatorSuggestions(exact);
    return [keySuggestion(exact)];
  }
  const prefix = normalizeSearchKey(raw);
  if (!prefix) return [];
  return defs
    .filter(
      (def) =>
        normalizeSearchKey(def.key).startsWith(prefix) ||
        def.aliases.some((alias) => alias.startsWith(prefix)),
    )
    .map(keySuggestion);
}

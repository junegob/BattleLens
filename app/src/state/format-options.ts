import {
  formatLabel,
  getGameFormat,
  listGameFormats,
  type GameFormatInfo,
} from '../../../coach/src/dex';
import { normalizeFormatId, type AdvertisedFormat } from '../../../coach/src/protocol/stream';
import type { SearchableSelectOption } from '../components/SearchableSelect';

const CATEGORY_COLUMNS: Record<string, number> = {
  Singles: 1,
  Doubles: 2,
  'Randomized Metas': 3,
  'Other Metagames': 4,
};

function generationFromLabel(id: string, name: string): number | null {
  const fromId = /^gen(\d+)/i.exec(id)?.[1];
  if (fromId) {
    const gen = Number.parseInt(fromId, 10);
    if (Number.isFinite(gen)) return gen;
  }
  const fromName = /^\[Gen (\d+)/i.exec(name)?.[1];
  if (fromName) {
    const gen = Number.parseInt(fromName, 10);
    if (Number.isFinite(gen)) return gen;
  }
  return null;
}

function categoryFor(name: string, teamMode: GameFormatInfo['teamMode']): string {
  if (teamMode === 'random') return 'Randomized Metas';
  if (/doubles|vgc|2v2/i.test(name)) return 'Doubles';
  if (
    /1v1|free-for-all|multi|triples|pet mod|metagame|chimera|shared power|godly gift/i.test(name)
  ) {
    return 'Other Metagames';
  }
  return 'Singles';
}

function labelForServerFormat(id: string, name: string): string {
  if (id === 'gen9monotype') return 'Gen 9 Monotype';
  const clean = name.trim();
  if (/^\[Gen 9\]\s*/i.test(clean)) return clean.replace(/^\[Gen 9\]\s*/i, '').trim() || id;
  return clean || formatLabel(id);
}

export function resolveFormatInfo(
  formatId: string,
  advertisedFormats?: readonly AdvertisedFormat[] | null,
): GameFormatInfo | null {
  const known = getGameFormat(formatId);
  if (known) return known;
  const id = normalizeFormatId(String(formatId ?? ''));
  if (!id) return null;
  const entry = advertisedFormats?.find((format) => format.id === id);
  return entry ? formatInfoFromAdvertised(entry) : null;
}

export function formatInfoFromAdvertised(entry: AdvertisedFormat): GameFormatInfo {
  const known = getGameFormat(entry.id);
  if (known) return known;
  const name = entry.name.trim() || entry.id;
  const isRandom = entry.flags.preset || /\brandom\b/i.test(name);
  const teamMode: GameFormatInfo['teamMode'] = isRandom ? 'random' : 'team';
  const gameType = /doubles|vgc|2v2/i.test(name)
    ? 'doubles'
    : /free-for-all/i.test(name)
      ? 'freeforall'
      : 'singles';
  return {
    id: entry.id,
    name,
    label: labelForServerFormat(entry.id, name),
    gameType,
    teamMode,
    isMonotype: /monotype/i.test(entry.id) || /monotype/i.test(name),
    teraAllowed: true,
    generation: generationFromLabel(entry.id, name),
    category: categoryFor(name, teamMode),
    isTeambuilderFormat: teamMode === 'team' && !/Custom Game$/i.test(name),
  };
}

function optionFromInfo(
  info: GameFormatInfo,
  extra?: Pick<SearchableSelectOption, 'section' | 'column' | 'searchText'>,
): SearchableSelectOption {
  const category = extra?.section || info.category;
  const searchText = [
    info.name,
    info.label,
    info.id,
    info.category,
    info.gameType,
    info.teamMode,
    extra?.section ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  return {
    value: info.id,
    label: info.label,
    searchText: extra?.searchText ? `${searchText} ${extra.searchText}` : searchText,
    section: category,
    column: extra?.column ?? CATEGORY_COLUMNS[info.category] ?? 1,
    generation: info.generation,
  };
}

export function teamFormatOptions(): SearchableSelectOption[] {
  return listGameFormats()
    .filter((format) => format.isTeambuilderFormat)
    .map((format) => optionFromInfo(format));
}

export function teamFormatOptionsWith(
  additionalFormats: readonly SearchableSelectOption[] = [],
): SearchableSelectOption[] {
  const base = teamFormatOptions();
  const seen = new Set(base.map((option) => option.value));
  const extras = additionalFormats.filter((option) => {
    if (seen.has(option.value)) return false;
    seen.add(option.value);
    return true;
  });
  return [...base, ...extras];
}

export function allFormatOptions(): SearchableSelectOption[] {
  return listGameFormats().map((format) => optionFromInfo(format));
}

function syntheticAdvertisedFormat(id: string): AdvertisedFormat {
  const known = getGameFormat(id);
  return {
    id,
    name: known?.name ?? formatLabel(id),
    section: '',
    column: 0,
    flags: {
      preset: known?.teamMode === 'random',
      searchShow: true,
      challengeShow: true,
      tournamentShow: true,
      teambuilderLevel: null,
      partner: false,
      bestOfDefault: false,
      teraPreviewDefault: false,
      itemClauseDefault: false,
    },
  };
}

/** Build picker options from the live server format list, preserving sections and columns. */
export function advertisedFormatOptions(
  entries: readonly AdvertisedFormat[] | null | undefined,
  fallbackIds: readonly string[],
  options: { teamBuilderOnly?: boolean } = {},
): SearchableSelectOption[] {
  const source =
    entries && entries.length > 0
      ? entries
      : fallbackIds.map((id) => syntheticAdvertisedFormat(normalizeFormatId(id)));
  const result: SearchableSelectOption[] = [];
  for (const entry of source) {
    const info = formatInfoFromAdvertised(entry);
    if (!options.teamBuilderOnly && !entry.flags.searchShow) continue;
    if (options.teamBuilderOnly && !info.isTeambuilderFormat) continue;
    result.push(
      optionFromInfo(info, {
        section: entry.section || info.category,
        column:
          entry.column ||
          (entries && entries.length > 0 ? 1 : (CATEGORY_COLUMNS[info.category] ?? 1)),
        searchText: entry.name,
      }),
    );
  }
  return result;
}

// Discord-style filter parsing, matching, and autocomplete for the saved teams list.

import { formatLabel } from '../../../coach/src/dex';
import type { Team } from '../../../teambuilder/src/types';
import { validationLabel } from '../../../teambuilder/src/validation';
import {
  currentSearchTokenRange,
  normalizeSearchKey,
  normalizeSearchValue,
  scanSearchTokens,
  unquoteSearchToken,
  type SearchSuggestion,
} from '../../../teambuilder/src/query-filters';

export interface TeamFilterQuery {
  pokemon: string[];
  formats: string[];
  validities: string[];
  freeText: string[];
}

export interface TeamFilterFormatOption {
  value: string;
  label: string;
}

export interface TeamFilterContext {
  /** Formats available for format: autocomplete (normally the formats present in saved teams). */
  formats?: readonly TeamFilterFormatOption[];
  /** Species available for pokemon: autocomplete (normally species present in saved teams). */
  species?: readonly string[];
}

type TeamFilterKey = 'pokemon' | 'format' | 'validity';

interface TeamFilterKeyDef {
  key: TeamFilterKey;
  aliases: readonly string[];
  detail: string;
}

const TEAM_FILTER_DEFS: readonly TeamFilterKeyDef[] = [
  {
    key: 'pokemon',
    aliases: ['mon', 'mons', 'has', 'contains', 'p'],
    detail: 'Require a Pokémon on the team (repeat for multiple)',
  },
  {
    key: 'format',
    aliases: ['fmt', 'mode', 'tier'],
    detail: 'Filter by format',
  },
  {
    key: 'validity',
    aliases: ['valid', 'validation', 'status'],
    detail: 'valid, preview, rejected, error, invalid, or unvalidated',
  },
];

const VALIDITY_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'valid', label: 'Server validated' },
  { value: 'preview', label: 'Local preview only' },
  { value: 'invalid', label: 'Rejected or error' },
  { value: 'rejected', label: 'Rejected by server' },
  { value: 'error', label: 'Validation error' },
  { value: 'unvalidated', label: 'Not validated' },
];

const VALIDITY_ALIASES: Record<string, string> = {
  valid: 'valid',
  server: 'valid',
  servervalidated: 'valid',
  accepted: 'valid',
  queueable: 'valid',
  ready: 'valid',
  yes: 'valid',
  true: 'valid',
  preview: 'preview',
  local: 'preview',
  localpreview: 'preview',
  localonly: 'preview',
  unverified: 'preview',
  invalid: 'invalid',
  rejected: 'rejected',
  reject: 'rejected',
  refused: 'rejected',
  error: 'error',
  errored: 'error',
  failed: 'error',
  fail: 'error',
  unvalidated: 'unvalidated',
  notvalidated: 'unvalidated',
  unchecked: 'unvalidated',
  none: 'unvalidated',
  unknown: 'unvalidated',
};

function findFilterDef(rawKey: string): TeamFilterKeyDef | undefined {
  const normalized = normalizeSearchKey(rawKey);
  return TEAM_FILTER_DEFS.find(
    (def) => normalizeSearchKey(def.key) === normalized || def.aliases.includes(normalized),
  );
}

function splitCommaValues(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('"')) return [unquoteSearchToken(trimmed)];
  const values: string[] = [];
  let current = '';
  let inQuote = false;
  for (let index = 0; index < trimmed.length; index += 1) {
    const char = trimmed[index]!;
    if (char === '\\' && index + 1 < trimmed.length) {
      current += trimmed[index + 1]!;
      index += 1;
      continue;
    }
    if (char === '"') {
      inQuote = !inQuote;
      current += char;
      continue;
    }
    if (char === ',' && !inQuote) {
      values.push(unquoteSearchToken(current));
      current = '';
      continue;
    }
    current += char;
  }
  values.push(unquoteSearchToken(current));
  return values.map((value) => value.trim()).filter(Boolean);
}

function normalizeValidityTerm(value: string): string {
  const normalized = normalizeSearchValue(unquoteSearchToken(value));
  return VALIDITY_ALIASES[normalized] ?? normalized;
}

function validityKeyForTeam(team: Team): string {
  const validation = team.validation;
  if (validation.verdict === 'accepted') {
    return validation.source === 'server' ? 'valid' : 'preview';
  }
  if (validation.verdict === 'rejected') return 'rejected';
  if (validation.verdict === 'error') return 'error';
  return 'unvalidated';
}

function formatLabelFor(teamFormat: string, context: TeamFilterContext): string {
  const id = String(teamFormat || 'gen9monotype').toLowerCase();
  const match = context.formats?.find((format) => format.value.toLowerCase() === id);
  return match?.label ?? formatLabel(id);
}

export function parseTeamFilterQuery(query: string): TeamFilterQuery {
  const parsed: TeamFilterQuery = { pokemon: [], formats: [], validities: [], freeText: [] };
  for (const token of scanSearchTokens(String(query ?? ''))) {
    const raw = token.raw.trim();
    if (!raw) continue;
    if (raw.startsWith('"')) {
      const phrase = unquoteSearchToken(raw).trim().toLowerCase();
      if (phrase) parsed.freeText.push(phrase);
      continue;
    }
    const colon = /^([A-Za-z][A-Za-z0-9_.-]*):(.*)$/s.exec(raw);
    if (colon) {
      const def = findFilterDef(colon[1]!);
      const rawValue = colon[2]!.trim();
      if (def) {
        if (!rawValue) continue;
        if (def.key === 'pokemon') {
          for (const value of splitCommaValues(rawValue)) {
            const normalized = normalizeSearchValue(value);
            if (normalized && !parsed.pokemon.includes(normalized)) {
              parsed.pokemon.push(normalized);
            }
          }
        } else if (def.key === 'format') {
          for (const value of splitCommaValues(rawValue)) {
            const normalized = normalizeSearchValue(value);
            if (normalized && !parsed.formats.includes(normalized)) {
              parsed.formats.push(normalized);
            }
          }
        } else {
          for (const value of splitCommaValues(rawValue)) {
            const normalized = normalizeValidityTerm(value);
            if (normalized && !parsed.validities.includes(normalized)) {
              parsed.validities.push(normalized);
            }
          }
        }
        continue;
      }
    }
    const freeText = unquoteSearchToken(raw).trim().toLowerCase();
    if (freeText) parsed.freeText.push(freeText);
  }
  return parsed;
}

export function teamFilterQueryIsEmpty(parsed: TeamFilterQuery): boolean {
  return (
    parsed.pokemon.length === 0 &&
    parsed.formats.length === 0 &&
    parsed.validities.length === 0 &&
    parsed.freeText.length === 0
  );
}

export function matchesTeamFilter(
  team: Team,
  parsed: TeamFilterQuery,
  context: TeamFilterContext = {},
): boolean {
  const speciesNorms = team.sets.map((set) => normalizeSearchValue(set.species)).filter(Boolean);
  if (
    parsed.pokemon.length > 0 &&
    parsed.pokemon.some((term) => !speciesNorms.some((species) => species.includes(term)))
  ) {
    return false;
  }

  if (parsed.formats.length > 0) {
    const id = String(team.format || 'gen9monotype').toLowerCase();
    const idNorm = normalizeSearchValue(id);
    const labelNorm = normalizeSearchValue(formatLabelFor(id, context));
    if (
      !parsed.formats.some(
        (term) => idNorm === term || idNorm.includes(term) || labelNorm.includes(term),
      )
    ) {
      return false;
    }
  }

  const validity = validityKeyForTeam(team);
  if (
    parsed.validities.length > 0 &&
    !parsed.validities.some(
      (term) =>
        term === validity ||
        (term === 'invalid' && (validity === 'rejected' || validity === 'error')),
    )
  ) {
    return false;
  }

  if (parsed.freeText.length > 0) {
    const formatId = String(team.format || 'gen9monotype').toLowerCase();
    const searchable = [
      team.name,
      formatId,
      formatLabel(formatId),
      formatLabelFor(formatId, context),
      team.sharedType,
      validationLabel(team.validation),
      validity,
      ...team.sets.map((set) => set.species),
    ]
      .join(' ')
      .toLowerCase();
    if (parsed.freeText.some((term) => !searchable.includes(term))) return false;
  }

  return true;
}

export function filterTeams(
  teams: readonly Team[],
  query: string,
  context: TeamFilterContext = {},
): Team[] {
  const parsed = parseTeamFilterQuery(query);
  if (teamFilterQueryIsEmpty(parsed)) return [...teams];
  return teams.filter((team) => matchesTeamFilter(team, parsed, context));
}

function filterValueToken(value: string): string {
  if (/^[A-Za-z0-9_-]+$/.test(value)) return value;
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function keySuggestion(def: TeamFilterKeyDef): SearchSuggestion {
  return {
    id: `key-${def.key}`,
    label: `${def.key}:`,
    detail: def.detail,
    insert: `${def.key}:`,
    appendSpace: false,
  };
}

export function suggestTeamFilters(
  query: string,
  cursor: number = query.length,
  context: TeamFilterContext = {},
): SearchSuggestion[] {
  const token = currentSearchTokenRange(query, cursor);
  const raw = token.raw.trim();
  if (raw.startsWith('"')) return [];
  const colonIndex = raw.indexOf(':');
  if (colonIndex >= 0) {
    const def = findFilterDef(raw.slice(0, colonIndex));
    if (!def) return [];
    const valuePrefix = raw
      .slice(colonIndex + 1)
      .trim()
      .replace(/^"+/, '')
      .replace(/"+$/, '');
    if (def.key === 'pokemon') {
      const prefix = normalizeSearchValue(valuePrefix);
      const species = [...(context.species ?? [])]
        .filter((name) => !prefix || normalizeSearchValue(name).includes(prefix))
        .slice(0, 12);
      return species.map((name) => {
        const value = filterValueToken(name);
        const tokenText = `pokemon:${value}`;
        return {
          id: `val-pokemon-${name}`,
          label: tokenText,
          detail: 'Require in team',
          insert: tokenText,
          appendSpace: true,
        };
      });
    }
    if (def.key === 'format') {
      const prefix = normalizeSearchValue(valuePrefix);
      const formats = [...(context.formats ?? [])]
        .filter(
          (format) =>
            !prefix ||
            normalizeSearchValue(format.value).includes(prefix) ||
            normalizeSearchValue(format.label).includes(prefix),
        )
        .slice(0, 12);
      return formats.map((format) => {
        const tokenText = `format:${filterValueToken(format.value)}`;
        return {
          id: `val-format-${format.value}`,
          label: tokenText,
          detail: format.label,
          insert: tokenText,
          appendSpace: true,
        };
      });
    }
    const prefix = normalizeSearchValue(valuePrefix);
    return VALIDITY_OPTIONS.filter(
      (option) =>
        !prefix ||
        option.value.startsWith(prefix) ||
        normalizeSearchValue(option.label).startsWith(prefix),
    ).map((option) => {
      const tokenText = `validity:${option.value}`;
      return {
        id: `val-validity-${option.value}`,
        label: tokenText,
        detail: option.label,
        insert: tokenText,
        appendSpace: true,
      };
    });
  }
  if (!raw) return [];
  if (/[^A-Za-z0-9_.-]/.test(raw)) return [];
  const exact = findFilterDef(raw);
  if (exact) return [keySuggestion(exact)];
  const prefix = normalizeSearchKey(raw);
  if (!prefix) return [];
  return TEAM_FILTER_DEFS.filter(
    (def) =>
      normalizeSearchKey(def.key).startsWith(prefix) ||
      def.aliases.some((alias) => alias.startsWith(prefix)),
  ).map(keySuggestion);
}

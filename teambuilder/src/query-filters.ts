// Discord-style search filter query parsing, matching helpers, and autocomplete token helpers.
// Used by the team builder move/item/species pickers.

export type ComparisonOperator = '>=' | '<=' | '>' | '<' | '=';

export type SearchFilterKind = 'type' | 'category' | 'ability' | 'text';

export interface SearchQueryConfig {
  /** Normalized filter key aliases mapped to their filter kind. */
  filterKeys: Record<string, SearchFilterKind>;
  /** Normalized numeric key aliases mapped to canonical stat keys. */
  numberKeys: Record<string, string>;
}

export interface SearchComparison {
  key: string;
  operator: ComparisonOperator;
  value: number;
}

export interface ParsedSearchQuery {
  freeText: string[];
  textFilters: string[];
  types: string[];
  categories: string[];
  abilities: string[];
  comparisons: SearchComparison[];
}

export interface SearchToken {
  raw: string;
  start: number;
  end: number;
}

export interface SearchSuggestion {
  id: string;
  /** Text shown in the autocomplete list and inserted when accepted. */
  label: string;
  /** Short explanatory hint shown next to the label. */
  detail: string;
  /** Text replacing the active token (without any trailing space). */
  insert: string;
  /** Add a separating space after accepting so another filter can be composed. */
  appendSpace: boolean;
}

export function normalizeSearchKey(value: string): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function normalizeSearchValue(value: string): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function unquoteSearchToken(raw: string): string {
  const trimmed = String(raw ?? '').trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"');
  }
  return trimmed.replace(/^"+|"+$/g, '');
}

export function scanSearchTokens(query: string): SearchToken[] {
  const tokens: SearchToken[] = [];
  let start = -1;
  let inQuote = false;
  for (let index = 0; index < query.length; index += 1) {
    const char = query[index]!;
    if (char === '\\' && index + 1 < query.length) {
      if (start < 0) start = index;
      index += 1;
      continue;
    }
    if (char === '"') {
      if (start < 0) start = index;
      inQuote = !inQuote;
      continue;
    }
    if (!inQuote && /\s/.test(char)) {
      if (start >= 0) {
        tokens.push({ raw: query.slice(start, index), start, end: index });
        start = -1;
      }
      continue;
    }
    if (start < 0) start = index;
  }
  if (start >= 0) {
    tokens.push({ raw: query.slice(start), start, end: query.length });
  }
  return tokens;
}

/** Locate the token around the caret; an empty result means the caret is in whitespace. */
export function currentSearchTokenRange(query: string, cursor: number): SearchToken {
  const safeCursor = Math.max(
    0,
    Math.min(query.length, Number.isFinite(cursor) ? cursor : query.length),
  );
  const tokens = scanSearchTokens(query);
  for (const token of tokens) {
    if (safeCursor >= token.start && safeCursor <= token.end) return token;
  }
  return { raw: '', start: safeCursor, end: safeCursor };
}

/** Replace the token around the caret with a suggestion and return the new value/caret. */
export function applySearchSuggestion(
  query: string,
  cursor: number,
  suggestion: SearchSuggestion,
): { value: string; cursor: number } {
  const token = currentSearchTokenRange(query, cursor);
  const before = query.slice(0, token.start);
  const after = query.slice(token.end);
  const trailingSpace = suggestion.appendSpace && !/^\s/.test(after);
  const insert = trailingSpace ? `${suggestion.insert} ` : suggestion.insert;
  const value = `${before}${insert}${after}`;
  return { value, cursor: before.length + insert.length };
}

export function parseSearchQuery(query: string, config: SearchQueryConfig): ParsedSearchQuery {
  const parsed: ParsedSearchQuery = {
    freeText: [],
    textFilters: [],
    types: [],
    categories: [],
    abilities: [],
    comparisons: [],
  };
  for (const token of scanSearchTokens(String(query ?? ''))) {
    const raw = token.raw.trim();
    if (!raw) continue;
    if (raw.startsWith('"')) {
      const phrase = unquoteSearchToken(raw).trim().toLowerCase();
      if (phrase) parsed.freeText.push(phrase);
      continue;
    }
    const colonMatch = /^([A-Za-z][A-Za-z0-9_.-]*):(.*)$/s.exec(raw);
    if (colonMatch) {
      const key = normalizeSearchKey(colonMatch[1]!);
      const rawValue = colonMatch[2]!.trim();
      const filterKind = config.filterKeys[key];
      if (filterKind) {
        const value = unquoteSearchToken(rawValue).trim();
        if (!value) continue;
        const normalized = normalizeSearchValue(value);
        if (filterKind === 'text') {
          parsed.textFilters.push(value.toLowerCase());
        } else if (filterKind === 'type' && normalized) {
          parsed.types.push(normalized);
        } else if (filterKind === 'category' && normalized) {
          parsed.categories.push(normalized);
        } else if (filterKind === 'ability' && normalized) {
          parsed.abilities.push(normalized);
        }
        continue;
      }
      const numericKey = config.numberKeys[key];
      if (numericKey) {
        const compare = /^(>=|<=|>|<|=)\s*(.*)$/s.exec(rawValue);
        const operator = (compare?.[1] ?? '=') as ComparisonOperator;
        const numberText = (compare ? compare[2]! : rawValue).trim();
        const value = Number(numberText);
        if (numberText !== '' && Number.isFinite(value)) {
          parsed.comparisons.push({ key: numericKey, operator, value });
        }
        continue;
      }
    }
    const compareMatch = /^([A-Za-z][A-Za-z0-9_.-]*)(>=|<=|>|<|=)(.*)$/s.exec(raw);
    if (compareMatch) {
      const key = normalizeSearchKey(compareMatch[1]!);
      const numericKey = config.numberKeys[key];
      if (numericKey) {
        const numberText = compareMatch[3]!.trim();
        const value = Number(numberText);
        if (numberText !== '' && Number.isFinite(value)) {
          parsed.comparisons.push({
            key: numericKey,
            operator: compareMatch[2] as ComparisonOperator,
            value,
          });
        }
        continue;
      }
    }
    const freeText = unquoteSearchToken(raw).trim().toLowerCase();
    if (freeText) parsed.freeText.push(freeText);
  }
  return parsed;
}

export function matchesNumericComparison(
  actual: number,
  operator: ComparisonOperator,
  target: number,
): boolean {
  if (Number.isNaN(actual)) return false;
  switch (operator) {
    case '>=':
      return actual >= target;
    case '<=':
      return actual <= target;
    case '>':
      return actual > target;
    case '<':
      return actual < target;
    case '=':
      return actual === target;
  }
}

export function matchesSearchComparisons(
  values: Record<string, number>,
  comparisons: readonly SearchComparison[],
): boolean {
  return comparisons.every((comparison) => {
    const actual = values[comparison.key];
    return (
      typeof actual === 'number' &&
      matchesNumericComparison(actual, comparison.operator, comparison.value)
    );
  });
}

export function searchQueryIsEmpty(parsed: ParsedSearchQuery): boolean {
  return (
    parsed.freeText.length === 0 &&
    parsed.textFilters.length === 0 &&
    parsed.types.length === 0 &&
    parsed.categories.length === 0 &&
    parsed.abilities.length === 0 &&
    parsed.comparisons.length === 0
  );
}

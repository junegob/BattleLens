import type { JSX } from 'preact';

import type { ReferenceEntry } from '../../../coach/src/cards/types';
import { getDex } from '../../../coach/src/dex';
import type { ReferenceEntryKind, ReferenceEntryRef } from '../../../coach/src/protocol/types';
import { buildReferenceEntry } from '../../../coach/src/reference/entries';
import { Tooltip } from './Tooltip';

interface MentionTarget {
  kind: ReferenceEntryKind;
  id: string;
}

interface TextMatch {
  start: number;
  end: number;
  entry: ReferenceEntry;
  priority: number;
}

const dynamicEntries = new Map<string, ReferenceEntry | null>();
let globalMentionTargets: Map<string, MentionTarget> | null = null;
let globalMentionPattern: RegExp | null = null;

const cardMatcherCache = new Map<
  string,
  { pattern: RegExp; entries: Map<string, ReferenceEntry> }
>();

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function resolveDynamicEntry(target: MentionTarget): ReferenceEntry | null {
  const key = `${target.kind}:${target.id}`;
  if (dynamicEntries.has(key)) return dynamicEntries.get(key) ?? null;
  const entry = buildReferenceEntry(target.kind, target.id);
  dynamicEntries.set(key, entry);
  return entry;
}

function getGlobalMentionMatcher(): {
  pattern: RegExp;
  targets: Map<string, MentionTarget>;
} {
  if (!globalMentionPattern || !globalMentionTargets) {
    const dex = getDex();
    const targets = new Map<string, MentionTarget>();
    const names: string[] = [];
    const add = (
      kind: ReferenceEntryKind,
      entry: { exists?: boolean; id: string; name?: string },
    ) => {
      if (!entry.exists || !entry.name) return;
      const name = entry.name.trim();
      if (name.length < 3 || /[?]/.test(name)) return;
      const aliases = [name];
      if (kind === 'species' && name.includes('-')) aliases.push(name.replace(/-/g, ' '));
      for (const alias of aliases) {
        const key = alias.toLowerCase();
        if (targets.has(key)) continue;
        targets.set(key, { kind, id: entry.id });
        names.push(alias);
      }
    };
    for (const entry of dex.species.all()) add('species', entry);
    for (const entry of dex.moves.all()) add('move', entry);
    for (const entry of dex.items.all()) add('item', entry);
    names.sort((a, b) => b.length - a.length);
    globalMentionPattern = new RegExp(
      `(?<![A-Za-z0-9])(${names.map(escapeRegExp).join('|')})(?![A-Za-z0-9])`,
      'gi',
    );
    globalMentionTargets = targets;
  }
  return { pattern: globalMentionPattern, targets: globalMentionTargets };
}

function resolveRefEntry(
  ref: ReferenceEntryRef,
  entriesById: Map<string, ReferenceEntry>,
): ReferenceEntry | null {
  const existing = entriesById.get(ref.entryId);
  if (existing) return existing;
  const separator = ref.entryId.indexOf(':');
  if (separator < 0) return null;
  const kind = ref.entryId.slice(0, separator) as ReferenceEntryKind;
  const id = ref.entryId.slice(separator + 1);
  return resolveDynamicEntry({ kind, id });
}

function getCardMatcher(
  references: readonly ReferenceEntryRef[],
  entriesById: Map<string, ReferenceEntry>,
) {
  const resolved: Array<{ label: string; entry: ReferenceEntry }> = [];
  const seen = new Set<string>();
  for (const ref of references) {
    const entry = resolveRefEntry(ref, entriesById);
    if (!entry) continue;
    const label = (ref.label || entry.name).trim();
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    resolved.push({ label, entry });
  }
  const cacheKey = resolved.map((item) => `${item.entry.id}:${item.label}`).join('\u0000');
  const cached = cardMatcherCache.get(cacheKey);
  if (cached) return cached;
  if (resolved.length === 0) {
    const empty = { pattern: /$^/g, entries: new Map<string, ReferenceEntry>() };
    cardMatcherCache.set(cacheKey, empty);
    return empty;
  }
  resolved.sort((a, b) => b.label.length - a.label.length);
  const entries = new Map<string, ReferenceEntry>();
  for (const item of resolved) entries.set(item.label.toLowerCase(), item.entry);
  const pattern = new RegExp(
    `(?<![A-Za-z0-9])(${resolved.map((item) => escapeRegExp(item.label)).join('|')})(?![A-Za-z0-9])`,
    'gi',
  );
  const built = { pattern, entries };
  cardMatcherCache.set(cacheKey, built);
  return built;
}

function collectMatches(
  text: string,
  references: readonly ReferenceEntryRef[],
  entriesById: Map<string, ReferenceEntry>,
): TextMatch[] {
  if (!text) return [];
  const found: TextMatch[] = [];

  const cardMatcher = getCardMatcher(references, entriesById);
  cardMatcher.pattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = cardMatcher.pattern.exec(text)) !== null) {
    const entry = cardMatcher.entries.get(match[0].toLowerCase());
    if (entry) {
      found.push({
        start: match.index,
        end: match.index + match[0].length,
        entry,
        priority: 0,
      });
    }
    if (match[0].length === 0) cardMatcher.pattern.lastIndex += 1;
  }

  const globalMatcher = getGlobalMentionMatcher();
  globalMatcher.pattern.lastIndex = 0;
  while ((match = globalMatcher.pattern.exec(text)) !== null) {
    const target = globalMatcher.targets.get(match[0].toLowerCase());
    if (target) {
      const entry = resolveDynamicEntry(target);
      if (entry) {
        found.push({
          start: match.index,
          end: match.index + match[0].length,
          entry,
          priority: 1,
        });
      }
    }
    if (match[0].length === 0) globalMatcher.pattern.lastIndex += 1;
  }

  found.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    const lengthDiff = b.end - b.start - (a.end - a.start);
    if (lengthDiff !== 0) return lengthDiff;
    return a.priority - b.priority;
  });

  const selected: TextMatch[] = [];
  let cursor = 0;
  for (const candidate of found) {
    if (candidate.start < cursor) continue;
    selected.push(candidate);
    cursor = candidate.end;
  }
  return selected;
}

export interface InlineReferenceTextProps {
  text: string;
  references: readonly ReferenceEntryRef[];
  entriesById: Map<string, ReferenceEntry>;
  idPrefix: string;
}

/**
 * Renders card text with inline reference links on mentioned Pokemon, moves, items, and other
 * referenced terms. Each mention opens the same reference tooltip as the former References list.
 */
export function InlineReferenceText({
  text,
  references,
  entriesById,
  idPrefix,
}: InlineReferenceTextProps) {
  const matches = collectMatches(text, references, entriesById);
  if (matches.length === 0) return <>{text}</>;
  const safePrefix = idPrefix.replace(/[^a-zA-Z0-9_-]/g, '-');
  const parts: Array<string | JSX.Element> = [];
  let cursor = 0;
  matches.forEach((item, index) => {
    if (item.start > cursor) parts.push(text.slice(cursor, item.start));
    parts.push(
      <Tooltip
        key={`${safePrefix}-${index}-${item.start}`}
        label={text.slice(item.start, item.end)}
        entry={item.entry}
        id={`${safePrefix}-tip-${index}`}
      />,
    );
    cursor = item.end;
  });
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}

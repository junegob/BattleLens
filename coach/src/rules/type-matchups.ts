// Combined defensive and offensive type-chart matchups for a single type or dual type combo.
// Values come solely from the pinned shared dex chart.

import { getDex, getTypeChart } from '../dex';

export interface TypeMultiplierEntry {
  type: string;
  multiplier: number;
}

export interface TypeComboMatchups {
  /** Canonical resolved type names in combo order. */
  types: string[];
  /** Incoming attack types that hit the combo super effectively (sorted 4x, 2x). */
  weakTo: TypeMultiplierEntry[];
  /** Incoming attack types the combo resists (sorted 0.25x, 0.5x). */
  resists: TypeMultiplierEntry[];
  /** Incoming attack types that cannot hit the combo. */
  immuneTo: TypeMultiplierEntry[];
  /** Defending types that at least one of the combo's attack types hits super effectively. */
  strongAgainst: string[];
}

const EXCLUDED_TYPES = new Set(['Stellar', '???', 'Shadow']);

function chartTypes(): string[] {
  return getDex()
    .types.all()
    .filter((type) => type.exists && !EXCLUDED_TYPES.has(type.name))
    .map((type) => type.name);
}

function resolveTypeName(raw: string, types: readonly string[]): string | null {
  const needle = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (!needle) return null;
  return types.find((type) => type.toLowerCase() === needle) ?? null;
}

/** Resolve and deduplicate displayable type names against the pinned gen 9 chart. */
export function resolveTypeCombo(types: readonly string[]): string[] {
  const known = chartTypes();
  const seen = new Set<string>();
  const resolved: string[] = [];
  for (const raw of types ?? []) {
    const match = resolveTypeName(raw, known);
    if (!match || seen.has(match)) continue;
    seen.add(match);
    resolved.push(match);
  }
  return resolved;
}

/**
 * Compute combined type matchups for a type combo. Returns null when no charted type is present
 * (for example Stellar or unknown display-only badges).
 */
export function computeTypeComboMatchups(types: readonly string[]): TypeComboMatchups | null {
  const combo = resolveTypeCombo(types);
  if (combo.length === 0) return null;
  const allTypes = chartTypes();
  const chart = getTypeChart();
  const order = new Map(allTypes.map((type, index) => [type, index]));
  const byTypeOrder = (a: TypeMultiplierEntry, b: TypeMultiplierEntry) =>
    (order.get(a.type) ?? 0) - (order.get(b.type) ?? 0);
  const weakTo: TypeMultiplierEntry[] = [];
  const resists: TypeMultiplierEntry[] = [];
  const immuneTo: TypeMultiplierEntry[] = [];

  for (const attacking of allTypes) {
    let multiplier = 1;
    for (const defending of combo) {
      const value = chart[attacking]?.[defending];
      multiplier *= typeof value === 'number' ? value : 1;
    }
    if (multiplier > 1) weakTo.push({ type: attacking, multiplier });
    else if (multiplier === 0) immuneTo.push({ type: attacking, multiplier: 0 });
    else if (multiplier < 1) resists.push({ type: attacking, multiplier });
  }

  weakTo.sort((a, b) => b.multiplier - a.multiplier || byTypeOrder(a, b));
  resists.sort((a, b) => a.multiplier - b.multiplier || byTypeOrder(a, b));
  immuneTo.sort(byTypeOrder);

  const strong = new Set<string>();
  for (const attacking of combo) {
    for (const defending of allTypes) {
      const value = chart[attacking]?.[defending];
      if (typeof value === 'number' && value > 1) strong.add(defending);
    }
  }
  const strongAgainst = allTypes.filter((type) => strong.has(type));

  return { types: combo, weakTo, resists, immuneTo, strongAgainst };
}

/** Format a multiplier for compact tooltip labels, for example `4×`, `2×`, `0.5×`, `0×`. */
export function formatTypeMultiplier(multiplier: number): string {
  if (multiplier === 0) return '0×';
  if (Number.isInteger(multiplier)) return `${multiplier}×`;
  return `${Number(multiplier.toFixed(2))}×`;
}

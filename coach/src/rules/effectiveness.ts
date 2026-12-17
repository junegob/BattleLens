// Type-chart effectiveness helpers shared by the engine and move rule family.

import { getTypeChart } from '../dex';

/** Multiplier of an attacking type against a target's current defending types. */
export function moveTypeMultiplier(
  moveType: string,
  defendingTypes: readonly string[],
): number | null {
  if (!moveType || defendingTypes.length === 0) return null;
  const chart = getTypeChart();
  let multiplier = 1;
  for (const type of defendingTypes) {
    const value = chart[moveType]?.[type];
    if (typeof value !== 'number') return null;
    multiplier *= value;
  }
  return multiplier;
}

export function effectivenessWord(multiplier: number): string {
  if (multiplier === 0) return 'no effect';
  if (multiplier >= 2) return 'super effective';
  if (multiplier === 1) return 'neutral';
  return 'not very effective';
}

export function effectivenessDisplay(multiplier: number | null): string {
  if (multiplier === null) return 'Neutral (1×)';
  if (multiplier === 0) return 'Immune (0×)';
  if (multiplier >= 2) return `Super effective (${multiplier}×)`;
  if (multiplier === 1) return 'Neutral (1×)';
  return `Not very effective (${multiplier}×)`;
}

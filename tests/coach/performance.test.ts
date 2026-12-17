import { describe, expect, it } from 'vitest';

import { CoachEngine } from '../../coach/src/rules/engine';
import { createCoachSession } from '../../coach/src/index';
import { replayFixture } from '../../coach/src/replay';
import { basicBattle } from './fixtures/logs';
import { buildStressLog, STRESS_TURNS } from './fixtures/stress';

const TYPICAL_BATCH = [
  '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
  '|-damage|p1a: Pikachu|60/100',
  '|-ability|p2a: Gyarados|Intimidate|boost',
  '|-unboost|p1a: Pikachu|atk|1',
  '|-heal|p1a: Pikachu|66/100|[from] item: Leftovers',
  '|upkeep',
].join('\n');

const HEADER = basicBattle('').split('\n').slice(0, 13).join('\n');

function percentile(values: readonly number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.floor(sorted.length * fraction));
  return sorted[index]!;
}

describe('coach performance (SC-004, contracts/coach-api.md guarantee 8)', () => {
  it('processes a typical pushServerMessage batch in under 100 ms', () => {
    const durations: number[] = [];

    // Warm up the JIT and dex caches outside the measured window.
    for (let index = 0; index < 8; index += 1) {
      const engine = new CoachEngine('gen9monotype');
      engine.pushLog(HEADER);
      engine.pushServerMessage(TYPICAL_BATCH);
    }

    for (let index = 0; index < 40; index += 1) {
      const engine = new CoachEngine('gen9monotype');
      engine.pushLog(HEADER);
      const start = performance.now();
      const cards = engine.pushServerMessage(TYPICAL_BATCH);
      const elapsed = performance.now() - start;
      expect(cards.length).toBeGreaterThan(0);
      durations.push(elapsed);
    }

    const average = durations.reduce((sum, value) => sum + value, 0) / durations.length;
    const p95 = percentile(durations, 0.95);
    expect(average, `average batch time ${average.toFixed(2)} ms`).toBeLessThan(100);
    expect(p95, `p95 batch time ${p95.toFixed(2)} ms`).toBeLessThan(100);
  });

  it('keeps incremental 320-turn replay batches under 100 ms at p95', () => {
    const log = buildStressLog();
    const lines = log.split('\n').filter((line) => line.length > 0);
    const headerEnd = lines.findIndex((line) => line === '|turn|1');
    expect(headerEnd).toBeGreaterThan(0);

    const rest = lines.slice(headerEnd);
    const batches: string[] = [];
    let current: string[] = [];
    for (const line of rest) {
      if (line.startsWith('|turn|') && current.length > 0) {
        batches.push(current.join('\n'));
        current = [];
      }
      current.push(line);
    }
    if (current.length > 0) batches.push(current.join('\n'));
    expect(batches.length).toBeGreaterThanOrEqual(STRESS_TURNS);

    // Warm up the JIT on a throwaway session before measuring.
    const warmup = createCoachSession('gen9monotype');
    warmup.pushServerMessage(lines.slice(0, headerEnd).join('\n'));
    for (let index = 0; index < 5; index += 1) warmup.pushServerMessage(batches[index]!);

    const session = createCoachSession('gen9monotype');
    session.pushServerMessage(lines.slice(0, headerEnd).join('\n'));
    const durations: number[] = [];
    let cards = 0;
    for (let index = 0; index < batches.length; index += 1) {
      const start = performance.now();
      const produced = session.pushServerMessage(batches[index]!);
      const elapsed = performance.now() - start;
      if (index >= 5) durations.push(elapsed);
      cards += produced.length;
    }
    expect(cards).toBeGreaterThan(500);
    const p95 = percentile(durations, 0.95);
    expect(p95, `p95 turn batch ${p95.toFixed(2)} ms`).toBeLessThan(100);
    expect(session.getProjection().turn).toBe(STRESS_TURNS);
  });

  it('replays the full 320-turn stress log within 2 s deterministically', () => {
    const log = buildStressLog();
    const start = performance.now();
    const first = replayFixture(log);
    const elapsed = performance.now() - start;
    expect(elapsed, `stress replay ${elapsed.toFixed(0)} ms`).toBeLessThan(2000);
    expect(first.cards.length).toBeGreaterThan(900);
    const second = replayFixture(log);
    expect(second.cards).toEqual(first.cards);
    expect(second.firings).toEqual(first.firings);
  });
});

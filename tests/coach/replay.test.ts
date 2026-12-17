import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { createCoachSession } from '../../coach/src/index';
import { RULE_IDS } from '../../coach/src/rules/registry';
import { countRuleFirings, replayFixture, type ReplayResult } from '../../coach/src/replay';
import { buildStressLog, STRESS_TURNS } from './fixtures/stress';

const LOG_DIR = resolve('tests/fixtures/battles/logs');

function localLogFiles(): string[] {
  if (!existsSync(LOG_DIR)) return [];
  return readdirSync(LOG_DIR)
    .filter((name) => name.endsWith('.log') && !name.includes('stress'))
    .sort()
    .map((name) => resolve(LOG_DIR, name));
}

/** 100% factual claim match audit against the raw battle log (SC-003). */
function auditClaims(result: ReplayResult, log: string): string[] {
  const findings: string[] = [];
  const logLines = new Set(log.split('\n'));
  const eventById = new Map(result.events.map((event) => [event.id, event]));
  for (const event of result.events) {
    if (!logLines.has(event.rawMessage)) {
      findings.push(`event ${event.id} raw line not in log: ${event.rawMessage}`);
    }
  }
  for (const card of result.cards) {
    const cardEvents = card.eventIds.map((id) => eventById.get(id));
    if (cardEvents.some((e) => !e)) {
      findings.push(`${card.id} references missing event ids`);
      continue;
    }
    const cardSourceText = cardEvents.map((e) => e!.rawMessage).join('\n');
    // Every numeric HP fraction X/Y HP shown in detail must be server-reported in one of the
    // card's events (dex description rows use kind 'text' and are not battle-state claims).
    for (const d of card.detail) {
      if (d.kind !== 'number') continue;
      const fractions = [...d.value.matchAll(/(\d+)\/(\d+) HP/g)];
      for (const match of fractions) {
        const token = `${match[1]}/${match[2]}`;
        const fainted = match[1] === '0' && /\b0 fnt\b/.test(cardSourceText);
        if (!cardSourceText.includes(token) && !fainted) {
          findings.push(
            `${card.id} detail "${d.label}: ${d.value}" has ${token} not in source events`,
          );
        }
      }
    }
    for (const claim of card.claims) {
      const claimEvents = claim.sourceEventIds.map((id) => eventById.get(id));
      if (claimEvents.some((e) => !e)) {
        findings.push(`${card.id} claim sources missing event ids`);
        continue;
      }
      for (const id of claim.sourceEventIds) {
        if (!card.eventIds.includes(id)) {
          findings.push(`${card.id} claim source ${id} not in card eventIds`);
        }
      }
      const claimSourceText = claimEvents.map((e) => e!.rawMessage).join('\n');
      if (claim.groundedIn === 'server') {
        const fractions = [...(claim.detail ?? '').matchAll(/(\d+)\/(\d+)\s*HP/g)];
        for (const match of fractions) {
          const token = `${match[1]}/${match[2]}`;
          const fainted = match[1] === '0' && /\b0 fnt\b/.test(claimSourceText);
          if (!claimSourceText.includes(token) && !fainted) {
            findings.push(
              `${card.id} server claim "${claim.text}" has ${token} not in its source events`,
            );
          }
        }
      }
      if (
        claim.groundedIn === 'dex' &&
        /\bwill\s+(?:be|deal|do|take|hit|knock|survive|outspeed|move|act|have|get)\b|\bnext turn\b|\bshould\b/i.test(
          claim.text,
        )
      ) {
        // Dex claims must be static game-data statements, never battle-state predictions.
        findings.push(`${card.id} dex claim reads like a prediction: ${claim.text}`);
      }
    }
  }
  return findings;
}

describe('headless fixture replay helper (T038)', () => {
  it('replays the deterministic 320-turn stress battle with responsive incremental pushes', () => {
    const log = buildStressLog();
    const result = replayFixture(log);
    expect(STRESS_TURNS).toBeGreaterThanOrEqual(300);
    expect(result.battle.turn).toBe(STRESS_TURNS);
    expect(result.battle.result).toBe('win');
    expect(result.turns[0]!.turn).toBe(0);
    expect(result.turns.at(-1)!.turn).toBe(STRESS_TURNS);

    const generic = result.cards.filter((c) => c.category === 'generic').length;
    expect(1 - generic / result.cards.length).toBeGreaterThanOrEqual(0.95);
    // Early cards survive the full 300+ turn replay.
    const firstMoveCard = result.cards.find(
      (c) => c.category === 'move' && c.title === 'Waterfall',
    );
    expect(firstMoveCard).toBeDefined();
    expect(firstMoveCard!.turn).toBe(1);
    const thunderWave = result.cards.find(
      (c) => c.category === 'move' && c.title === 'Thunder Wave',
    );
    expect(thunderWave).toBeDefined();
    expect(thunderWave!.summary).toContain('it paralyzed the opposing Gyarados');
    expect(result.cards.filter((c) => c.category === 'turn')).toHaveLength(STRESS_TURNS);

    // Every rule that fires on the corpus is traceable; the stress battle itself is deterministic.
    const second = replayFixture(log);
    expect(second.cards).toEqual(result.cards);
    expect(second.firings).toEqual(result.firings);
    expect(second.events).toEqual(result.events);
    expect(auditClaims(result, log)).toEqual([]);

    // Incremental session: push one turn batch at a time and confirm < 100 ms per batch.
    const session = createCoachSession('gen9monotype');
    const lines = log.split('\n').filter((l) => l.length > 0);
    const headerEnd = lines.findIndex((line) => line === '|turn|1');
    session.pushServerMessage(lines.slice(0, headerEnd).join('\n'));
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
    const durations: number[] = [];
    let pushedCards = 0;
    for (const batch of batches) {
      const started = performance.now();
      const cards = session.pushServerMessage(batch);
      durations.push(performance.now() - started);
      pushedCards += cards.length;
    }
    durations.sort((a, b) => a - b);
    const p95 = durations[Math.floor(durations.length * 0.95)] ?? 0;
    expect(pushedCards).toBeGreaterThan(0);
    expect(p95).toBeLessThan(100);
    expect(session.getProjection().turn).toBe(STRESS_TURNS);
  });

  it('replays the local sanitized corpus when present: >=95% specific cards and 100% factual claim audit', () => {
    const files = localLogFiles();
    if (files.length === 0) {
      // Local replay fixtures are git-ignored by design; the synthetic tests above still run.
      expect(files.length).toBe(0);
      return;
    }
    expect(files.length).toBeGreaterThanOrEqual(25);
    let totalCards = 0;
    let genericCards = 0;
    const ruleCounts: Record<string, number> = {};
    for (const file of files) {
      const log = readFileSync(file, 'utf8');
      const result = replayFixture(log);
      const cards = result.cards;
      totalCards += cards.length;
      genericCards += cards.filter((c) => c.category === 'generic').length;
      expect(result.battle.result, `${file} result`).not.toBeNull();
      expect(result.battle.turn, `${file} turn`).toBeGreaterThan(0);
      expect(
        cards.some((c) => c.category === 'switch'),
        `${file} switch cards`,
      ).toBe(true);

      // Every move in the log produces exactly one move card (FR-016/FR-017); delayed attacks
      // (Future Sight / Doom Desire) resolve later on a `-end` line and get their own move card.
      const logLines = log.split('\n');
      const moveLines = logLines.filter((line) => line.startsWith('|move|')).length;
      const delayedStrikes = logLines.filter((line) =>
        /^\|-end\|[^|]*\|move: (Future Sight|Doom Desire)/i.test(line),
      ).length;
      const moveCards = cards.filter((c) => c.category === 'move').length;
      expect(moveCards, `${file} move cards`).toBe(moveLines + delayedStrikes);

      // Every card leads with one plain-language summary sentence.
      for (const card of cards) {
        expect(card.summary.endsWith('.'), `${file} ${card.summary}`).toBe(true);
        expect(card.summary.match(/[.!?](\s|$)/g)?.length ?? 0, `${file} ${card.summary}`).toBe(1);
        expect(card.summary).not.toMatch(/\d+\s*[%/×]|\b\d+\s*(HP|stage|stages|damage|hits?)\b/i);
      }

      // 100% factual claim match with the battle log.
      expect(auditClaims(result, log), `${file} claim audit`).toEqual([]);

      for (const [id, count] of Object.entries(countRuleFirings(result.firings))) {
        ruleCounts[id] = (ruleCounts[id] ?? 0) + count;
      }
    }
    const specificRatio = 1 - genericCards / totalCards;
    expect(totalCards).toBeGreaterThan(1000);
    expect(specificRatio, `specific ratio ${specificRatio}`).toBeGreaterThanOrEqual(0.95);
    // Every canonical rule id is exercised by the real-log corpus.
    for (const id of RULE_IDS) {
      expect(ruleCounts[id] ?? 0, `corpus should exercise ${id}`).toBeGreaterThan(0);
    }
  });

  it('replays the local 320-turn stress fixture file when present', () => {
    const stressPath = resolve(LOG_DIR, 'gen9monotype-stress-320turns.log');
    if (!existsSync(stressPath)) return;
    const log = readFileSync(stressPath, 'utf8');
    const result = replayFixture(log);
    expect(result.battle.turn).toBeGreaterThanOrEqual(300);
    expect(result.battle.result).toBe('win');
    expect(result.cards.filter((c) => c.category === 'generic')).toHaveLength(0);
    expect(auditClaims(result, log)).toEqual([]);
    const manifestPath = resolve(LOG_DIR, 'manifest.json');
    if (existsSync(manifestPath)) {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
        logs: Array<{
          id: string;
          stressFixture?: boolean;
          derivedFrom?: string;
          extension?: string;
        }>;
      };
      const entry = manifest.logs.find((l) => l.id === 'gen9monotype-stress-320turns');
      expect(entry).toBeDefined();
      expect(entry!.stressFixture).toBe(true);
      expect(entry!.derivedFrom).toBeTruthy();
      expect(entry!.extension).toMatch(/320/);
    }
  });
});

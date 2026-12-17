import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { getSpecies } from '../../coach/src/dex';
import { RULE_IDS, RULES } from '../../coach/src/rules/registry';
import { countRuleFirings, replayFixture, type ReplayResult } from '../../coach/src/replay';
import { basicBattle, makeLog } from './fixtures/logs';

const FORBIDDEN_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  { name: 'recommendation', pattern: /\byou should\b/i },
  { name: 'best move', pattern: /\bbest (move|switch|play|choice|option)\b/i },
  { name: 'recommend', pattern: /\brecommend/i },
  { name: 'correct switch', pattern: /\bcorrect (switch|move|play)\b/i },
  { name: 'win probability', pattern: /\bwin (probability|chance|rate|percentage)\b/i },
  { name: 'damage range', pattern: /\bdamage range\b/i },
  { name: 'prediction', pattern: /\bpredict(ed|ion|s)?\b/i },
  { name: 'speed comparison', pattern: /\boutspeed(s|ing)?\b|\bfaster than\b/i },
  { name: 'threat alert', pattern: /\bthreat(s|ening)?\b/i },
  { name: 'should action', pattern: /\bshould (use|switch|stay|click|play)\b/i },
  { name: 'consider action', pattern: /\bconsider (using|switching|playing)\b/i },
  { name: 'guaranteed ko', pattern: /\b(guaranteed|likely|probable) (ko|kill|ohko|survive)\b/i },
  { name: 'if you action', pattern: /\bif you (use|switch|click|play)\b/i },
  { name: 'you could action', pattern: /\byou (could|can|might|may) (use|switch|click|play)\b/i },
];

function cardText(result: ReplayResult): string {
  const parts: string[] = [];
  for (const card of result.cards) {
    parts.push(card.title, card.summary);
    for (const d of card.detail) parts.push(`${d.label}: ${d.value}`);
    for (const c of card.claims) parts.push(c.text, c.detail ?? '');
    for (const r of card.references) parts.push(r.label);
  }
  for (const entry of result.referenceEntries) {
    parts.push(entry.name, entry.description, ...Object.values(entry.properties).map(String));
  }
  return parts.join('\n');
}

const SYNTHETIC_LOGS = [
  basicBattle(
    [
      '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
      '|-damage|p1a: Pikachu|50/100',
      '|-ability|p2a: Gyarados|Intimidate|boost',
      '|-unboost|p1a: Pikachu|atk|1',
      '|upkeep',
      '|-heal|p1a: Pikachu|56/100|[from] item: Leftovers',
      '|turn|2',
      '|move|p2a: Gyarados|Dual Wingbeat|p1a: Pikachu',
      '|-damage|p1a: Pikachu|30/100',
      '|-damage|p1a: Pikachu|10/100',
      '|-hitcount|p1a: Pikachu|2',
      '|win|PlayerA',
    ].join('\n'),
  ),
  basicBattle('|-message|PlayerB forfeited.\n|win|PlayerA'),
];

function localLogs(): string[] {
  const dir = resolve('tests/fixtures/battles/logs');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.log') && !f.includes('stress'))
    .sort()
    .map((f) => readFileSync(resolve(dir, f), 'utf8'));
}

describe('retrospective-only prohibitions and hidden-info audits (FR-025, FR-025a, SC-009, SC-011)', () => {
  it('uses no recommendation, prediction, or decision-support vocabulary (all card and reference text)', () => {
    const logs = [...SYNTHETIC_LOGS, ...localLogs()];
    const findings: string[] = [];
    for (const log of logs) {
      const result = replayFixture(log);
      const text = cardText(result);
      for (const { name, pattern } of FORBIDDEN_PATTERNS) {
        const match = pattern.exec(text);
        if (match) findings.push(`${name}: "${match[0]}"`);
      }
    }
    expect(findings).toEqual([]);
  });

  it('keeps the card/result schema free of advice, candidate-action, damage-range or probability fields', () => {
    const result = replayFixture(SYNTHETIC_LOGS[0]!);
    const allowedCardKeys = [
      'category',
      'claims',
      'detail',
      'eventIds',
      'id',
      'inferred',
      'rawMessage',
      'references',
      'side',
      'summary',
      'title',
      'turn',
    ].sort();
    for (const card of result.cards) {
      expect(Object.keys(card).sort()).toEqual(allowedCardKeys);
      for (const claim of card.claims) {
        expect(Object.keys(claim).sort()).toEqual([
          'detail',
          'groundedIn',
          'sourceEventIds',
          'text',
        ]);
      }
      expect(['self', 'opponent', 'field']).toContain(card.side);
    }
    expect(Object.keys(result).sort()).toEqual([
      'battle',
      'cards',
      'events',
      'firings',
      'referenceEntries',
      'turns',
    ]);
    const resultKeys = Object.keys(result);
    for (const forbiddenKey of [
      'recommendation',
      'advice',
      'suggestion',
      'candidateActions',
      'damageRanges',
      'winProbability',
      'predictions',
      'threats',
    ]) {
      expect(resultKeys).not.toContain(forbiddenKey);
    }
    const serviceText = JSON.stringify(result).toLowerCase();
    expect(serviceText).not.toContain('candidateaction');
    expect(serviceText).not.toContain('winprobability');
  });

  it('rule functions receive only the single revealed-context argument (no candidate action parameter)', () => {
    for (const id of RULE_IDS) {
      const rule = RULES[id];
      expect(rule.matches.length, `${id}.matches arity`).toBeLessThanOrEqual(1);
      expect(rule.apply.length, `${id}.apply arity`).toBeLessThanOrEqual(1);
    }
  });

  it('never mentions unrevealed opponent abilities or items before the server reveals them (FR-025)', () => {
    const gyarados = getSpecies('Gyarados');
    const opponentAbilities = Object.values(gyarados.abilities).map((ability) =>
      String(ability).toLowerCase(),
    );
    expect(opponentAbilities.length).toBeGreaterThan(0);

    const unrevealedLog = basicBattle(
      '|move|p2a: Gyarados|Waterfall|p1a: Pikachu\n|-damage|p1a: Pikachu|70/100',
    );
    const before = replayFixture(unrevealedLog);
    expect(before.battle.actives.opponent!.ability).toBeNull();
    expect(before.battle.actives.opponent!.item).toBeNull();
    const beforeText = cardText(before).toLowerCase();
    for (const ability of opponentAbilities) {
      expect(beforeText, `leaked unrevealed ability ${ability}`).not.toContain(ability);
    }
    expect(before.cards.some((c) => c.category === 'ability')).toBe(false);
    expect(before.cards.some((c) => c.category === 'item')).toBe(false);

    const revealedLog = basicBattle(
      [
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
        '|-damage|p1a: Pikachu|70/100',
        '|-ability|p2a: Gyarados|Intimidate|boost',
        '|-unboost|p1a: Pikachu|atk|1',
        '|-item|p2a: Gyarados|Leftovers',
      ].join('\n'),
    );
    const after = replayFixture(revealedLog);
    expect(after.battle.actives.opponent!.ability).toBe('Intimidate');
    expect(after.battle.actives.opponent!.item).toBe('Leftovers');
    const revealedAbilityCards = after.cards.filter((c) => c.category === 'ability');
    expect(revealedAbilityCards.map((c) => c.title)).toEqual(['Intimidate']);
    const revealedItemCards = after.cards.filter((c) => c.category === 'item');
    expect(revealedItemCards.map((c) => c.title)).toEqual(['Leftovers']);
    // The ability never appears before the ability event in the ordered feed.
    const moveCardIndex = after.cards.findIndex((c) => c.category === 'move');
    const abilityCardIndex = after.cards.findIndex((c) => c.category === 'ability');
    expect(abilityCardIndex).toBeGreaterThan(moveCardIndex);
  });

  it('keeps every server/dex/inferred claim traceable to real logged events and card event ids', () => {
    const logs = [...SYNTHETIC_LOGS, ...localLogs()];
    for (const log of logs) {
      const logLines = new Set(log.split('\n'));
      const result = replayFixture(log);
      const eventById = new Map(result.events.map((event) => [event.id, event]));
      for (const event of result.events) {
        expect(
          logLines.has(event.rawMessage),
          `event raw line not in log: ${event.rawMessage}`,
        ).toBe(true);
      }
      for (const card of result.cards) {
        expect(card.eventIds.length).toBeGreaterThan(0);
        for (const id of card.eventIds) expect(eventById.has(id), `${card.id} -> ${id}`).toBe(true);
        for (const claim of card.claims) {
          for (const id of claim.sourceEventIds) {
            expect(eventById.has(id), `${card.id} claim -> ${id}`).toBe(true);
            expect(card.eventIds).toContain(id);
          }
        }
        if (card.inferred) {
          expect(card.claims.some((claim) => claim.groundedIn === 'inferred')).toBe(true);
        }
      }
    }
  });

  it('hidden-info claim-source audit: no claim or card references unrevealed team-preview-only members', () => {
    const log = makeLog(
      [
        '|switch|p1a: Pikachu|Pikachu, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
        '|-damage|p1a: Pikachu|60/100',
      ].join('\n'),
      { p1Team: ['Pikachu, M'], p2Team: ['Gyarados, M', 'Dragonite, M', 'Garchomp, M'] },
    );
    const result = replayFixture(log);
    expect(result.battle.remaining.opponent).toContain('Gyarados');
    const text = cardText(result).toLowerCase();
    expect(text).not.toContain('dragonite');
    expect(text).not.toContain('garchomp');
    const counts = countRuleFirings(result.firings);
    expect(counts['switch.in']).toBeGreaterThan(0);
    expect(counts['generic.fallback'] ?? 0).toBe(0);
  });
});

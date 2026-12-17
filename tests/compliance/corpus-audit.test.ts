import { describe, expect, it } from 'vitest';

import { replayFixture } from '../../coach/src/replay';
import { buildStressLog } from '../coach/fixtures/stress';
import { basicBattle } from '../coach/fixtures/logs';
import { RULE_FIXTURES } from '../coach/rules/fixtures';
import { localBattleFixtures } from './helpers';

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
  { name: 'win chance phrase', pattern: /\bodds of winning\b|\bchance to win\b/i },
  { name: 'opponent set guess', pattern: /\b(probably|likely) (has|runs|uses|holds)\b/i },
];

function cardText(result: ReturnType<typeof replayFixture>): string {
  const parts: string[] = [];
  for (const card of result.cards) {
    parts.push(card.title, card.summary, card.rawMessage ?? '');
    for (const item of card.detail) parts.push(item.label, item.value);
    for (const claim of card.claims) parts.push(claim.text, claim.detail ?? '');
    for (const ref of card.references) parts.push(ref.label);
  }
  for (const entry of result.referenceEntries) {
    parts.push(entry.name, entry.description);
    for (const value of Object.values(entry.properties)) parts.push(String(value));
  }
  return parts.join('\n');
}

function buildCorpus(): Array<{ id: string; log: string }> {
  const synthetic: Array<{ id: string; log: string }> = [];
  let index = 0;
  for (const [ruleId, fixtures] of Object.entries(RULE_FIXTURES)) {
    for (const fixture of [...fixtures.positive, ...fixtures.negative]) {
      index += 1;
      synthetic.push({ id: `synthetic-${ruleId}-${fixture.name}-${index}`, log: fixture.log });
    }
  }
  synthetic.push({
    id: 'synthetic-comprehensive',
    log: basicBattle(
      [
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
        '|-damage|p1a: Pikachu|60/100',
        '|-ability|p2a: Gyarados|Intimidate|boost',
        '|-unboost|p1a: Pikachu|atk|1',
        '|-weather|RainDance',
        '|-fieldstart|move: Electric Terrain',
        '|-sidestart|p2: PlayerB|move: Stealth Rock',
        '|-sidestart|p1: PlayerA|move: Reflect',
        '|-sidestart|p1: PlayerA|move: Tailwind',
        '|move|p1a: Pikachu|Thunder Wave|p2a: Gyarados',
        '|-status|p2a: Gyarados|par',
        '|-damage|p1a: Pikachu|52/100 brn|[from] brn',
        '|upkeep',
        '|totallyunknown|raw-unknown-line',
        '|win|PlayerA',
      ].join('\n'),
    ),
  });
  synthetic.push({ id: 'synthetic-stress-40', log: buildStressLog(40) });
  const seen = new Set<string>();
  const corpus: Array<{ id: string; log: string }> = [];
  for (const entry of [...synthetic, ...localBattleFixtures()]) {
    if (seen.has(entry.log)) continue;
    seen.add(entry.log);
    corpus.push(entry);
  }
  return corpus;
}

describe('compliance: forbidden vocabulary and claim-source audit over full fixture corpus (FR-025, FR-025a, SC-009, SC-011)', () => {
  const corpus = buildCorpus();

  it('runs over synthetic fixtures in a clean checkout and adds local git-ignored logs when present', () => {
    expect(corpus.length).toBeGreaterThanOrEqual(25);
    expect(corpus.some((entry) => entry.id.startsWith('synthetic-'))).toBe(true);
  });

  it('contains zero recommendation, prediction, or decision-support vocabulary in any card or reference text', () => {
    const findings: string[] = [];
    for (const entry of corpus) {
      const result = replayFixture(entry.log);
      const text = cardText(result);
      for (const { name, pattern } of FORBIDDEN_PATTERNS) {
        const match = pattern.exec(text);
        if (match) findings.push(`${entry.id}: ${name}: "${match[0]}"`);
      }
    }
    expect(findings).toEqual([]);
  });

  it('keeps every factual claim traceable to logged events and marks every inference', () => {
    const findings: string[] = [];
    for (const entry of corpus) {
      const result = replayFixture(entry.log);
      const logLines = new Set(entry.log.split(/\r?\n/));
      const eventById = new Map(result.events.map((event) => [event.id, event]));
      for (const event of result.events) {
        if (!logLines.has(event.rawMessage)) {
          findings.push(`${entry.id}: event raw message not in log: ${event.rawMessage}`);
        }
      }
      for (const card of result.cards) {
        if (card.eventIds.length === 0) findings.push(`${entry.id}: ${card.id} has no events`);
        for (const id of card.eventIds) {
          if (!eventById.has(id)) findings.push(`${entry.id}: ${card.id} -> missing event ${id}`);
        }
        for (const claim of card.claims) {
          if (!['server', 'dex', 'inferred'].includes(claim.groundedIn)) {
            findings.push(`${entry.id}: ${card.id} invalid grounding ${claim.groundedIn}`);
          }
          if (claim.sourceEventIds.length === 0) {
            findings.push(`${entry.id}: ${card.id} claim has no source event ids`);
          }
          for (const id of claim.sourceEventIds) {
            if (!eventById.has(id)) {
              findings.push(`${entry.id}: ${card.id} claim -> missing event ${id}`);
            }
            if (!card.eventIds.includes(id)) {
              findings.push(`${entry.id}: ${card.id} claim event ${id} not attached to card`);
            }
          }
          if (claim.groundedIn === 'inferred' && !card.inferred) {
            findings.push(`${entry.id}: ${card.id} inferred claim on non-inferred card`);
          }
        }
        if (card.inferred && !card.claims.some((claim) => claim.groundedIn === 'inferred')) {
          findings.push(`${entry.id}: ${card.id} marked inferred without an inferred claim`);
        }
        if (!card.summary.endsWith('.')) {
          findings.push(`${entry.id}: ${card.id} summary is not one sentence`);
        }
      }
      for (const entryRef of result.referenceEntries) {
        expect(entryRef.dataVersion).toEqual(result.referenceEntries[0]!.dataVersion);
        expect(entryRef.dataVersion.pkmnDex.length).toBeGreaterThan(0);
        expect(entryRef.dataVersion.pkmnSim.length).toBeGreaterThan(0);
        expect(entryRef.dataVersion.clientPin.length).toBeGreaterThan(0);
        expect(entryRef.dataVersion.generatedAt.length).toBeGreaterThan(0);
      }
    }
    expect(findings).toEqual([]);
  });

  it('keeps the card/reference schema free of advice, candidate-action, or opponent-profile fields', () => {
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
    for (const entry of corpus.slice(0, 10)) {
      const result = replayFixture(entry.log);
      for (const card of result.cards) {
        expect(Object.keys(card).sort()).toEqual(allowedCardKeys);
        for (const ref of card.references) {
          expect(result.referenceEntries.some((candidate) => candidate.id === ref.entryId)).toBe(
            true,
          );
          const referenced = result.referenceEntries.find(
            (candidate) => candidate.id === ref.entryId,
          )!;
          expect(ref.kind).toBe(referenced.kind);
        }
      }
      const serialized = JSON.stringify(result).toLowerCase();
      for (const forbidden of [
        'candidateaction',
        'winprobability',
        'damagerange',
        'opponentprofile',
        'scouting',
        'recommendation',
      ]) {
        expect(serialized, `${entry.id} contains ${forbidden}`).not.toContain(forbidden);
      }
    }
  });

  it('never leaks unrevealed opponent abilities or items in synthetic hidden-info fixtures', () => {
    const log = basicBattle(
      '|move|p2a: Gyarados|Waterfall|p1a: Pikachu\n|-damage|p1a: Pikachu|70/100',
    );
    const result = replayFixture(log);
    expect(result.battle.actives.opponent!.ability).toBeNull();
    expect(result.battle.actives.opponent!.item).toBeNull();
    const text = cardText(result).toLowerCase();
    expect(text).not.toContain('intimidate');
    expect(text).not.toContain('moxie');
    expect(text).not.toContain('leftovers');
    expect(result.cards.some((card) => card.category === 'ability')).toBe(false);
    expect(result.cards.some((card) => card.category === 'item')).toBe(false);
  });
});

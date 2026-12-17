import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { replayFixture } from '../../coach/src/replay';
import { basicBattle } from './fixtures/logs';

const LOG_DIR = resolve('tests/fixtures/battles/logs');
const SANITIZATION_FORBIDDEN = [
  /^\|(c|c:|j|J|l|L|n|name|raw|html|uhtml|uhtmlchange|pm|t:|request)\|/m,
  /^\|player\|p[12]\|(?!PlayerA\||PlayerB\|)/m,
  /^\|win\|(?!PlayerA$|PlayerB$)/m,
];

const REQUIRED_CATEGORIES = [
  'abilities',
  'battle_end',
  'boosts',
  'damaging_or_status_move',
  'failed_move',
  'faint',
  'hazards',
  'healing',
  'immunity',
  'items',
  'miss',
  'multi_hit',
  'protect',
  'resisted',
  'screens',
  'status',
  'super_effective',
  'switch',
  'tailwind',
  'terrain',
  'weather',
];

describe('T023 battle fixtures (local corpus is git-ignored)', () => {
  const logFiles = existsSync(LOG_DIR)
    ? readdirSync(LOG_DIR)
        .filter((name) => name.endsWith('.log') && !name.includes('stress'))
        .sort()
    : [];

  it.skipIf(logFiles.length === 0)(
    'has >= 25 sanitized real Gen 9 Monotype logs with no PII leaks',
    () => {
      expect(logFiles.length).toBeGreaterThanOrEqual(25);
      for (const file of logFiles) {
        const text = readFileSync(resolve(LOG_DIR, file), 'utf8');
        expect(text).toContain('|gen|9');
        expect(text).toContain('|tier|[Gen 9] Monotype');
        expect(text).toContain('|start');
        expect(text).toMatch(/\|(win\|Player[AB]|tie)\b/);
        expect(text).toMatch(/^\|player\|p1\|PlayerA\|/m);
        expect(text).toMatch(/^\|player\|p2\|PlayerB\|/m);
        for (const pattern of SANITIZATION_FORBIDDEN) {
          expect(pattern.test(text), `${file} matched forbidden ${pattern}`).toBe(false);
        }
        expect(text).not.toMatch(/\|t:\|/);
        expect(text).not.toMatch(/\|inactive\|[^\n]*requested by (?!Player[AB]\))/);
      }
    },
  );

  it.skipIf(logFiles.length === 0)(
    'records provenance and category coverage in the local manifest',
    () => {
      const manifestPath = resolve(LOG_DIR, 'manifest.json');
      expect(existsSync(manifestPath)).toBe(true);
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
        source: string;
        format: string;
        logs: Array<{
          id: string;
          url: string | null;
          format: string;
          categories: string[];
          stressFixture?: boolean;
        }>;
        categoriesFound: string[];
      };
      expect(manifest.source).toContain('replay.pokemonshowdown.com');
      expect(manifest.source).toContain('gen9monotype');
      expect(manifest.format).toBe('gen9monotype');
      expect(manifest.logs.length).toBeGreaterThanOrEqual(25);
      for (const entry of manifest.logs) {
        if (entry.stressFixture) continue;
        expect(entry.url).toMatch(/^https:\/\/replay\.pokemonshowdown\.com\/gen9monotype-\d+$/);
        expect(entry.format).toBe('[Gen 9] Monotype');
        expect(entry.categories.length).toBeGreaterThan(0);
      }
      for (const category of REQUIRED_CATEGORIES) {
        expect(manifest.categoriesFound, `manifest category ${category}`).toContain(category);
      }
    },
  );

  it.skipIf(logFiles.length === 0)(
    'replays every local fixture without throwing; stress fixture is labelled',
    () => {
      const manifest = existsSync(resolve(LOG_DIR, 'manifest.json'))
        ? (JSON.parse(readFileSync(resolve(LOG_DIR, 'manifest.json'), 'utf8')) as {
            logs: Array<{ id: string; stressFixture?: boolean; derivedFrom?: string }>;
          })
        : { logs: [] };
      const stressEntry = manifest.logs.find((l) => l.stressFixture);
      expect(stressEntry, 'stress fixture entry in manifest').toBeDefined();
      expect(stressEntry!.derivedFrom).toBeTruthy();
      const stressFile = resolve(LOG_DIR, `${stressEntry!.id}.log`);
      expect(existsSync(stressFile)).toBe(true);
      const stressResult = replayFixture(readFileSync(stressFile, 'utf8'));
      expect(stressResult.battle.turn).toBeGreaterThanOrEqual(300);
      for (const file of logFiles) {
        const result = replayFixture(readFileSync(resolve(LOG_DIR, file), 'utf8'));
        expect(result.cards.length).toBeGreaterThan(0);
        expect(result.battle.result).not.toBeNull();
      }
    },
  );

  it('covers Terastallization with a synthetic fixture (Terastal Clause bans Tera in Gen 9 Monotype)', () => {
    const log = basicBattle(
      '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados\n|-terastallize|p1a: Pikachu|Electric\n|-damage|p2a: Gyarados|40/100',
    );
    const result = replayFixture(log);
    expect(result.cards.some((c) => c.title === 'Terastallized')).toBe(true);
    expect(result.battle.actives.self!.terastallized).toBe(true);
    expect(result.battle.actives.self!.teraType).toBe('Electric');
  });
});

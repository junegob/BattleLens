import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { getDataVersion, getSpecies } from '../../coach/src/dex';
import { Dex, toID } from '../../teambuilder/src/vendor-shims/battle-dex';
import {
  BattleNatures,
  BattleStatIDs,
  BattleStatNames,
} from '../../teambuilder/src/vendor-shims/battle-dex-data';

const UPSTREAM_FILES: Record<string, string> = {
  'battle-teams.ts': '98bdf92ffa0f68454c31e81d41ef835d16ca63fae50a2b98776d59ca4e17a72e',
  LICENSE: '76a97c878c9c7a8321bb395c2b44d3fe2f8d81314d219b20138ed0e2dddd5182',
};

const ACTIVE_VENDOR_FILES = [
  'LICENSE',
  'VENDOR.md',
  'battle-dex-data.ts',
  'battle-dex.ts',
  'battle-teams.ts',
];

const ACTIVE_SHIM_FILES = ['battle-dex-data.ts', 'battle-dex.ts'];

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

describe('vendored Showdown client modules (T058-T059, Principle II)', () => {
  it('keeps the vendored parser/serializer byte-for-byte unmodified and records provenance', () => {
    const vendorDir = resolve('teambuilder/vendor');
    const vendorDoc = readFileSync(resolve(vendorDir, 'VENDOR.md'), 'utf8');
    for (const [file, expected] of Object.entries(UPSTREAM_FILES)) {
      expect(sha256(resolve(vendorDir, file)), `modified vendored file ${file}`).toBe(expected);
      expect(vendorDoc).toContain(file);
    }
    expect(vendorDoc).toContain('smogon/pokemon-showdown-client');
    expect(vendorDoc).toContain('1926a241109d15260626dbdb1aa3dd6edc976a54');
    expect(vendorDoc).toContain('AGPL-3.0');
    expect(vendorDoc).toContain('Guangcong Luo');
    expect(vendorDoc).toContain('No upstream file was edited');
    expect(vendorDoc).toContain('src/vendor-shims/battle-dex.ts');
    expect(readFileSync(resolve(vendorDir, 'LICENSE'), 'utf8')).toContain(
      'GNU AFFERO GENERAL PUBLIC LICENSE',
    );
    expect(readdirSync(vendorDir).sort()).toEqual(ACTIVE_VENDOR_FILES);
  });

  it('wires vendored BattleDex/data shims to the single shared coach dex', () => {
    expect(Dex.species.get('Pikachu').name).toBe(getSpecies('Pikachu').name);
    expect(Dex.gen).toBe(9);
    expect(Dex.modid).toBe('gen9');
    expect(Dex.statNames).toEqual(['hp', 'atk', 'def', 'spa', 'spd', 'spe']);
    expect(toID('Thunder Wave')).toBe('thunderwave');
    expect(Object.keys(BattleNatures)).toHaveLength(25);
    expect(BattleNatures.Adamant).toEqual({ name: 'Adamant', plus: 'atk', minus: 'spa' });
    expect(BattleStatNames.atk).toBe('Atk');
    expect(BattleStatIDs.Atk).toBe('atk');
    expect(getDataVersion().clientPin).toBe('1926a241109d15260626dbdb1aa3dd6edc976a54');

    const shimSources = [
      'teambuilder/src/vendor-shims/battle-dex.ts',
      'teambuilder/src/vendor-shims/battle-dex-data.ts',
      'teambuilder/vendor/battle-dex.ts',
      'teambuilder/vendor/battle-dex-data.ts',
    ].map((path) => readFileSync(resolve(path), 'utf8'));
    for (const source of shimSources) {
      expect(source).not.toContain('cdn');
      expect(source.match(/https?:\/\/[^'"`\s)]+/g) ?? []).toEqual([]);
    }
  });

  it('uses only the active parser/serializer integration and documents every local shim', () => {
    const teams = readFileSync(resolve('teambuilder/src/teams.ts'), 'utf8');
    expect(teams).toContain("from '../vendor/battle-teams.ts'");
    expect(teams).not.toContain('battle-team-editor');
    const parser = readFileSync(resolve('teambuilder/vendor/battle-teams.ts'), 'utf8');
    expect(parser).toContain('from "./battle-dex.ts"');
    expect(parser).toContain('from "./battle-dex-data.ts"');

    const screen = readFileSync(resolve('app/src/screens/TeamEditor.tsx'), 'utf8');
    expect(screen).not.toContain('VendoredTeamEditor');
    expect(screen).not.toContain('Official Showdown editor');

    const vendorDoc = readFileSync(resolve('teambuilder/vendor/VENDOR.md'), 'utf8');
    for (const shim of [
      'teambuilder/vendor/battle-dex.ts',
      'teambuilder/vendor/battle-dex-data.ts',
      'teambuilder/src/vendor-shims/battle-dex.ts',
      'teambuilder/src/vendor-shims/battle-dex-data.ts',
    ]) {
      expect(vendorDoc, `VENDOR.md should list shim ${shim}`).toContain(shim);
    }
    expect(readdirSync(resolve('teambuilder/src/vendor-shims')).sort()).toEqual(ACTIVE_SHIM_FILES);
  });

  it('has no leftover editor-era vendored files, shims, wrapper, or browser-global polyfill', () => {
    for (const path of [
      'teambuilder/vendor/battle-team-editor.tsx',
      'teambuilder/vendor/battle-tooltips.ts',
      'teambuilder/vendor/battle-dex-search.ts',
      'teambuilder/vendor/panel-teambuilder.tsx',
      'teambuilder/vendor/panel-teambuilder-team.tsx',
      'teambuilder/src/vendor-editor-bridge.js',
      'teambuilder/src/vendor-editor-bridge.d.ts',
      'teambuilder/src/vendor-shims/client-main.js',
      'teambuilder/src/vendor-shims/client-connection.js',
      'teambuilder/js/lib/preact.ts',
      'app/src/components/VendoredTeamEditor.tsx',
      'app/src/polyfills/global.ts',
    ]) {
      expect(existsSync(resolve(path)), `${path} should be removed`).toBe(false);
    }
    const main = readFileSync(resolve('app/src/main.tsx'), 'utf8');
    expect(main).not.toContain('polyfills/global');
  });
});

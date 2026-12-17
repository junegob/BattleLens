import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
  'battle-dex-search.ts': '0ba21fcefe67f6a82201637d507ca1f82a35b3de58cfb994fb4cb304bee2da88',
  'battle-tooltips.ts': 'afc33694c3b8fdaea3c9403b0c57d4f08f434de50b521dffb38f0afde6210d79',
  'battle-team-editor.tsx': '0de9a9807ea9d4d11432ea2abf25c2e87be86a4729a11151e129627f44bd79ed',
  'panel-teambuilder-team.tsx': '5130b83f57700908c8206703a168fb9755bc68d3644487731f475b581512d0a5',
  'panel-teambuilder.tsx': 'fedcbe04aa4f8b1aff9610037ee4c7bfc4c3097a1e8165ff78657b20819123d0',
  'miniedit.ts': '473eadbda7d48288501757d7f84cc77a5329a7dfd52856ba4c0f8f61500bf3a0',
  'battle-searchresults.tsx': '47668d084d88e355a96cba4e6bffa6e8fcdf88b4529c87143bf16d7dab13025a',
  LICENSE: '76a97c878c9c7a8321bb395c2b44d3fe2f8d81314d219b20138ed0e2dddd5182',
};

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

describe('vendored Showdown client modules (T058-T059, Principle II)', () => {
  it('keeps upstream files byte-for-byte unmodified and records provenance', () => {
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
      const urls = source.match(/https?:\/\/[^'"`\s)]+/g) ?? [];
      for (const url of urls) {
        expect(url, `shim URL must stay on the allowlisted Showdown image host`).toMatch(
          /^https:\/\/play\.pokemonshowdown\.com\//,
        );
      }
    }
  });

  it('wraps the vendored official TeamEditor UI at runtime and documents every local shim', () => {
    const bridge = readFileSync(resolve('teambuilder/src/vendor-editor-bridge.js'), 'utf8');
    expect(bridge).toContain("'../vendor/battle-team-editor.tsx'");
    const wrapper = readFileSync(resolve('app/src/components/VendoredTeamEditor.tsx'), 'utf8');
    expect(wrapper).toContain('vendor-editor-bridge');
    expect(wrapper).toContain('UpstreamTeamEditor');
    const screen = readFileSync(resolve('app/src/screens/TeamEditor.tsx'), 'utf8');
    expect(screen).not.toContain('VendoredTeamEditor');
    expect(screen).not.toContain('Official Showdown editor');
    const vendorDoc = readFileSync(resolve('teambuilder/vendor/VENDOR.md'), 'utf8');
    for (const shim of [
      'client-main.ts',
      'client-core.ts',
      'client-connection.ts',
      'battle-log.ts',
      'battle-text-parser.ts',
      'panels.tsx',
      'teambuilder/js/lib/preact.ts',
      'teambuilder/src/vendor-editor-bridge.js',
      'app/src/components/VendoredTeamEditor.tsx',
    ]) {
      expect(vendorDoc, `VENDOR.md should list shim ${shim}`).toContain(shim);
    }
    for (const file of [
      'teambuilder/vendor/client-main.ts',
      'teambuilder/vendor/client-core.ts',
      'teambuilder/vendor/client-connection.ts',
      'teambuilder/vendor/battle-log.ts',
      'teambuilder/vendor/battle.ts',
      'teambuilder/vendor/battle-animations.ts',
      'teambuilder/vendor/battle-text-parser.ts',
      'teambuilder/vendor/panels.tsx',
      'teambuilder/js/lib/preact.ts',
    ]) {
      expect(readFileSync(resolve(file), 'utf8').length).toBeGreaterThan(0);
    }
    for (const file of [
      'teambuilder/src/vendor-shims/client-core.js',
      'teambuilder/src/vendor-shims/panels.js',
      'teambuilder/src/vendor-shims/battle.js',
    ]) {
      const source = readFileSync(resolve(file), 'utf8');
      expect(source).not.toContain('cdn');
      expect(source).not.toMatch(/https?:\/\//);
    }
  });

  it('defines the browser global shim before loading the vendored editor bundle', () => {
    const main = readFileSync(resolve('app/src/main.tsx'), 'utf8');
    expect(main.split('\n')[0]).toBe("import './polyfills/global';");
    const wrapper = readFileSync(resolve('app/src/components/VendoredTeamEditor.tsx'), 'utf8');
    expect(wrapper.split('\n')[0]).toBe("import '../polyfills/global';");
    const polyfill = readFileSync(resolve('app/src/polyfills/global.ts'), 'utf8');
    expect(polyfill).toContain('scope.global = scope');
  });
});

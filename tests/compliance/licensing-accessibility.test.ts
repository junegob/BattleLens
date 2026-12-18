import { existsSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { readText, walkFiles } from './helpers';

function pngDimensions(path: string): { width: number; height: number } {
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  return { width, height };
}

describe('compliance: licence, attribution, and vendored file provenance (FR-053, Principle II)', () => {
  it('keeps the repository AGPL-3.0, MIT @pkmn notices, README licensing text, and disclaimer', () => {
    const license = readText(resolve('LICENSE'));
    expect(license).toContain('GNU AFFERO GENERAL PUBLIC LICENSE');
    expect(license).toContain('Version 3');
    for (const pkgPath of [
      'package.json',
      'app/package.json',
      'coach/package.json',
      'teambuilder/package.json',
      'desktop/Cargo.toml',
    ]) {
      const text = readText(resolve(pkgPath));
      expect(text, pkgPath).toMatch(/AGPL-3\.0(-only)?/);
    }

    const readme = readText(resolve('README.md'));
    expect(readme).toContain('## Overview');
    expect(readme).toContain('## Build, run, and test');
    expect(readme).toContain('pnpm install');
    expect(readme).toContain('pnpm typecheck');
    expect(readme).toContain('pnpm lint');
    expect(readme).toContain('pnpm test');
    expect(readme).toContain('pnpm build');
    expect(readme).toContain('AGPL-3.0');
    expect(readme).toMatch(/complete corresponding source/i);
    expect(readme).toMatch(/make the\s+complete corresponding source available/i);
    expect(readme).toContain(
      'Battle Lens is an unofficial, fan-made client. It is not affiliated with, endorsed by, or\nsponsored by Pokémon Showdown, Smogon, Nintendo, Creatures Inc., GAME FREAK inc., or The Pokémon\nCompany.',
    );
  });

  it('documents every vendored file and additive shim in VENDOR.md', () => {
    const vendorDoc = readText(resolve('teambuilder/vendor/VENDOR.md'));
    expect(vendorDoc).toContain('smogon/pokemon-showdown-client');
    expect(vendorDoc).toContain('1926a241109d15260626dbdb1aa3dd6edc976a54');
    expect(vendorDoc).toContain('AGPL-3.0');
    expect(vendorDoc).toContain('Guangcong Luo');
    expect(vendorDoc).toContain('No upstream file was edited');

    const vendorFiles = walkFiles(resolve('teambuilder/vendor'), ['.ts', '.tsx', '.js', '.md', '']);
    const documented = new Set<string>();
    for (const file of vendorFiles) {
      const name = basename(file);
      if (name === 'VENDOR.md') continue;
      expect(vendorDoc, `VENDOR.md must list vendored file ${name}`).toContain(name);
      documented.add(name);
    }
    expect(documented.size).toBeGreaterThanOrEqual(15);

    const shimFiles = [
      ...walkFiles(resolve('teambuilder/src/vendor-shims'), ['.ts', '.js']),
      resolve('teambuilder/src/vendor-editor-bridge.js'),
      resolve('teambuilder/src/vendor-editor-bridge.d.ts'),
      resolve('teambuilder/js/lib/preact.ts'),
      resolve('app/src/components/VendoredTeamEditor.tsx'),
    ];
    for (const file of shimFiles) {
      const name = basename(file);
      expect(vendorDoc, `VENDOR.md must list local shim ${name}`).toContain(name);
    }
    const preactShimExists = existsSync(resolve('teambuilder/js/lib/preact.ts'));
    expect(preactShimExists).toBe(true);
  });

  it('keeps pinned @pkmn/* package versions and their MIT licence notices intact', () => {
    const expectations: Array<{ manifest: string; packageDir: string }> = [
      { manifest: 'coach/package.json', packageDir: 'coach/node_modules' },
      { manifest: 'app/package.json', packageDir: 'app/node_modules' },
    ];
    const pkmnPackages: string[] = [];
    for (const { manifest, packageDir } of expectations) {
      const pkg = JSON.parse(readText(resolve(manifest))) as {
        dependencies?: Record<string, string>;
      };
      for (const [name, version] of Object.entries(pkg.dependencies ?? {})) {
        if (!name.startsWith('@pkmn/')) continue;
        expect(version, `${manifest} ${name} must be pinned exactly`).toMatch(/^\d+\.\d+\.\d+$/u);
        const installedManifest = resolve(packageDir, name, 'package.json');
        expect(existsSync(installedManifest), `installed package ${name}`).toBe(true);
        const installed = JSON.parse(readText(installedManifest)) as {
          version: string;
          license: string;
        };
        expect(installed.version, `${name} installed version`).toBe(version);
        expect(installed.license, `${name} licence`).toBe('MIT');
        const noticeCandidates = [
          resolve(packageDir, name, 'LICENSE'),
          resolve(packageDir, name, 'README.md'),
        ].filter((candidate) => existsSync(candidate));
        expect(noticeCandidates.length, `${name} licence notice missing`).toBeGreaterThan(0);
        const noticeText = noticeCandidates.map((candidate) => readText(candidate)).join('\n');
        expect(noticeText, `${name} MIT notice`).toMatch(/MIT|Permission is hereby granted/i);
        pkmnPackages.push(`${name}@${version}`);
      }
    }
    expect(pkmnPackages).toEqual(
      expect.arrayContaining([
        '@pkmn/dex@0.11.3',
        '@pkmn/sim@0.11.3',
        '@pkmn/protocol@0.7.5',
        '@pkmn/client@0.7.5',
        '@pkmn/img@0.3.6',
      ]),
    );
  });
  it('loads Pokémon sprites on demand from @pkmn/img URLs without bundling image assets', () => {
    const spriteSource = readText(resolve('app/src/components/SpeciesSprite.tsx'));
    expect(spriteSource).toContain("from '@pkmn/img'");
    expect(spriteSource).toContain('Sprites.getPokemon');
    expect(spriteSource).not.toMatch(/https?:\/\//);
    const typeIconSource = readText(resolve('app/src/components/TypeIcon.tsx'));
    expect(typeIconSource).toContain("from '@pkmn/img'");
    expect(typeIconSource).toContain('Icons.getType');
    expect(typeIconSource).not.toMatch(/https?:\/\//);

    const imageExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
    const bundled = [
      ...walkFiles(resolve('app/src'), imageExts),
      ...walkFiles(resolve('coach/src'), imageExts),
      ...walkFiles(resolve('teambuilder/src'), imageExts),
      ...walkFiles(resolve('teambuilder/vendor'), imageExts),
    ];
    expect(bundled).toEqual([]);

    const readme = readText(resolve('README.md'));
    expect(readme).toContain('does not bundle or redistribute');
    expect(readme).toContain('loaded on demand');
  });
});

describe('compliance: accessibility audit evidence and screenshots (T083, FR-045)', () => {
  it('provides landscape README screenshots for the Battle and Team Builder screens only', () => {
    const screenshots = ['battle-populated', 'team-editor-populated'];
    const readme = readText(resolve('README.md'));
    const committed = walkFiles(resolve('docs/screenshots'), ['.png']);
    expect(committed.map((file) => basename(file)).sort()).toEqual(
      screenshots.map((name) => `${name}.png`).sort(),
    );
    for (const name of screenshots) {
      const relative = `docs/screenshots/${name}.png`;
      expect(readme, `README must embed ${relative}`).toContain(relative);
      const path = resolve(relative);
      expect(existsSync(path), `missing screenshot ${relative}`).toBe(true);
      const { width, height } = pngDimensions(path);
      expect(width, `${name} width`).toBeGreaterThanOrEqual(800);
      expect(height, `${name} height`).toBeGreaterThanOrEqual(600);
      expect(width, `${name} should be widescreen landscape`).toBeGreaterThanOrEqual(height * 1.5);
    }
  });

  it('keeps visible focus, scalable text, accessible roles, and keyboard tooltips in source', () => {
    const css = readText(resolve('app/src/styles/base.css'));
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:/s);
    expect(css).toContain('text-size-adjust: 100%');
    expect(css).toContain('overflow-wrap: anywhere');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).not.toMatch(/font-size:\s*\d+(?:\.\d+)?px/);

    const main = readText(resolve('app/src/main.tsx'));
    expect(main).toContain('Skip to main content');
    const sidebar = readText(resolve('app/src/components/SidebarNav.tsx'));
    expect(sidebar).toContain('aria-label="Screens"');

    const tooltip = readText(resolve('app/src/components/Tooltip.tsx'));
    expect(tooltip).toContain('onFocus');
    expect(tooltip).toContain('onBlur');
    expect(tooltip).toContain("event.key === 'Escape'");
    const referenceCard = readText(resolve('app/src/components/ReferenceCard.tsx'));
    expect(referenceCard).toContain('role="tooltip"');
    const typeMatchups = readText(resolve('app/src/components/TypeMatchupBadges.tsx'));
    expect(typeMatchups).toContain('role="tooltip"');
    expect(typeMatchups).toContain('onFocus');
    expect(typeMatchups).toContain('onBlur');
    expect(typeMatchups).toContain("event.key === 'Escape'");

    const coachFeed = readText(resolve('app/src/screens/CoachFeed.tsx'));
    expect(coachFeed).toContain('aria-expanded');
    expect(coachFeed).toContain('aria-label="Battle Log"');

    const battle = readText(resolve('app/src/screens/Battle.tsx'));
    expect(battle).toContain('aria-label="Battle controls"');

    const historyViewer = readText(resolve('app/src/screens/HistoryViewer.tsx'));
    expect(historyViewer).toContain('aria-label="Turn stepping"');
    expect(historyViewer).toContain('class="battle-layout"');
    expect(historyViewer).toContain('aria-label="Battle field and battle log"');
    expect(historyViewer).not.toContain('Saved battle log');
    const historyList = readText(resolve('app/src/screens/HistoryList.tsx'));
    expect(historyList).toContain('aria-label="Export log"');

    const monPanel = readText(resolve('app/src/components/MonPanel.tsx'));
    expect(monPanel).toContain('role="progressbar"');
    expect(monPanel).toContain('alt={`${pokemon.species} sprite`}');

    const settingsAbout = readText(resolve('app/src/screens/SettingsAbout.tsx'));
    expect(settingsAbout).toContain('role="status"');
    expect(settingsAbout).toContain('role="alert"');
    expect(settingsAbout).toContain('<fieldset');

    const screensAndComponents = [
      ...walkFiles(resolve('app/src/screens'), ['.tsx']),
      ...walkFiles(resolve('app/src/components'), ['.tsx']),
    ];
    for (const file of screensAndComponents) {
      const source = readText(file);
      expect(source, `${file} uses listbox role incorrectly`).not.toContain('role="listbox"');
      expect(source, `${file} has a click handler on a non-interactive div`).not.toMatch(
        /<div[^>]*onClick=/,
      );
      expect(source, `${file} has a click handler on a non-interactive span`).not.toMatch(
        /<span[^>]*onClick=/,
      );
    }
  });
});

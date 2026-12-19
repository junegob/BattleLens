import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { CLIENT_VERSION } from '../../app/src/net/showdown-client';

describe('compliance: release changelog', () => {
  it('has a non-empty CHANGELOG.md entry for the current client version', () => {
    const notes = execFileSync(
      process.execPath,
      [resolve('tools/release-notes.mjs'), `v${CLIENT_VERSION}`],
      { encoding: 'utf8' },
    );
    expect(notes).toContain('Source code (AGPL-3.0-only): https://github.com/junegob/BattleLens');
    const changelogOnly = execFileSync(
      process.execPath,
      [resolve('tools/release-notes.mjs'), CLIENT_VERSION, '--changelog-only'],
      { encoding: 'utf8' },
    );
    expect(changelogOnly).not.toContain('Source code');
    expect(changelogOnly).not.toMatch(/^#{1,6}\s/m);
    expect(changelogOnly).not.toContain('`');
    expect(changelogOnly).toContain('Features');
    const changelog = readFileSync(resolve('CHANGELOG.md'), 'utf8');
    const escaped = CLIENT_VERSION.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    expect(changelog).toMatch(new RegExp(`^##\\s+\\[?${escaped}\\]?`, 'm'));
    const lines = notes
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('- '));
    expect(lines.length).toBeGreaterThan(0);
    expect(notes).not.toContain('Windows downloads:');
    expect(notes).not.toContain('Linux downloads:');
  });

  it('uses the extracted changelog as the release body so in-app update notes are a changelog', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    expect(workflow).toContain('tools/release-notes.mjs');
    expect(workflow).toContain('releaseBody: ${{ steps.changelog.outputs.body }}');
    expect(workflow).toContain('--changelog-only');
    expect(workflow).toContain('manifest.notes');
    expect(workflow).not.toContain('Windows downloads:');
    expect(workflow).not.toContain('Linux downloads:');
  });
});

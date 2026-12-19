#!/usr/bin/env node
// Extract the CHANGELOG.md section for a release tag/version for use as the GitHub Release body
// (and therefore the in-app updater changelog).

/* global console, process */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const rawVersion = String(process.argv[2] ?? '').trim();
const version = rawVersion.replace(/^v/i, '');
if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) {
  console.error('Usage: node tools/release-notes.mjs <version|tag>');
  process.exit(1);
}

const changelog = readFileSync(resolve(import.meta.dirname, '..', 'CHANGELOG.md'), 'utf8');
const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const heading = new RegExp(`^##\\s+\\[?v?${escaped}\\]?(?:\\s|$)`, 'i');
const lines = changelog.replace(/\r\n/g, '\n').split('\n');
const start = lines.findIndex((line) => heading.test(line.trim()));
if (start < 0) {
  console.error(`CHANGELOG.md has no section for version ${version}.`);
  process.exit(1);
}

const section = [];
for (const line of lines.slice(start + 1)) {
  if (/^##\s+/.test(line)) break;
  section.push(line);
}
const notes = section.join('\n').trim();
if (!notes) {
  console.error(`CHANGELOG.md section for version ${version} is empty.`);
  process.exit(1);
}

const changelogOnly = process.argv.includes('--changelog-only');
if (changelogOnly) {
  // Updater notes are also shown by older installed clients that render them as pre-wrapped
  // plain text, so keep the wording clean there while preserving list bullets for newer
  // markdown-aware clients.
  const updaterNotes = notes
    .split('\n')
    .map((line) => {
      const heading = /^#{1,6}\s+(.+)$/.exec(line.trim());
      if (heading) return heading[1].trim();
      return line.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');
    })
    .join('\n');
  process.stdout.write(`${updaterNotes}\n`);
} else {
  process.stdout.write(
    `${notes}\n\n---\n\n` +
      'Source code (AGPL-3.0-only): https://github.com/junegob/BattleLens\n\n' +
      'Battle Lens is an unofficial, fan-made client and is not affiliated with Pokémon Showdown, ' +
      'Smogon, Nintendo, Creatures Inc., GAME FREAK inc., or The Pokémon Company.\n',
  );
}

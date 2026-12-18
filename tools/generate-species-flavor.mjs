#!/usr/bin/env node
// Generates the static Pokédex flavor-text table consumed by the shared dex
// (`coach/src/dex/species-flavor.json`).
//
// Development-only tool: it downloads the PokeAPI CSV data at a pinned commit, normalizes the
// English Pokémon game flavor text into clean single-line strings, groups it by National Pokédex
// number and generation, and writes the compact JSON used by `getSpeciesFlavorGenerations()`.
// The shipped app never runs this script and makes no runtime request for flavor text.
//
// Source: PokeAPI (https://pokeapi.co), repository PokeAPI/pokeapi commit
// b5b860c21d16c158c53cf5a26bc576fac17ea1e9, BSD-3-Clause. Flavor text originates from the
// Pokémon games and remains the property of their respective rights holders.
//
// Run with: node tools/generate-species-flavor.mjs

/* global URL, console, fetch */

import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const POKEAPI_COMMIT = 'b5b860c21d16c158c53cf5a26bc576fac17ea1e9';
const POKEAPI_CSV_BASE = `https://raw.githubusercontent.com/PokeAPI/pokeapi/${POKEAPI_COMMIT}/data/v2/csv/`;
const OUTPUT_PATH = fileURLToPath(new URL('../coach/src/dex/species-flavor.json', import.meta.url));

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += character;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ',') {
      row.push(cell);
      cell = '';
    } else if (character === '\n') {
      row.push(cell);
      cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else if (character !== '\r') {
      cell += character;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

async function loadCsv(filename) {
  const response = await fetch(`${POKEAPI_CSV_BASE}${filename}`);
  if (!response.ok) {
    throw new Error(`PokeAPI CSV request failed (${response.status}): ${filename}`);
  }
  return parseCsv((await response.text()).replace(/^\uFEFF/, ''));
}

// The games wrap flavor text onto multiple lines and mark word breaks with soft hyphens.
// Normalize that presentation into one clean sentence string without changing the wording.
function sanitizeFlavorText(raw) {
  return raw
    .replace(/\u00ad\s*/gu, '')
    .replace(/[\f\r\n\t\u00a0]+/gu, ' ')
    .replace(/[’‘]/gu, "'")
    .replace(/[“”]/gu, '"')
    .replace(/[—–−]/gu, '-')
    .replace(/…/gu, '...')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/\bPOKéMON\b/gu, 'Pokémon')
    .replace(/\bPokéMON\b/gu, 'Pokémon')
    .replace(/\bPOKé BALLS\b/gu, 'Poké Balls')
    .replace(/\bPoké BALLS\b/gu, 'Poké Balls')
    .replace(/\bPOKé BALL\b/gu, 'Poké Ball')
    .replace(/\bPoké BALL\b/gu, 'Poké Ball')
    .replace(/\bPOKéGEAR\b/gu, 'Pokégear')
    .replace(/\bPokéGEAR\b/gu, 'Pokégear');
}

async function main() {
  const requireFromCoach = createRequire(new URL('../coach/package.json', import.meta.url));
  const { Dex } = requireFromCoach('@pkmn/dex');
  const dex = Dex.mod('gen9');
  const dexSpecies = dex.species.all().filter((species) => species.exists && species.num > 0);
  const usedNumbers = new Set(dexSpecies.map((species) => String(species.num)));

  const [languages, versions, versionGroups, flavorRows] = await Promise.all([
    loadCsv('languages.csv'),
    loadCsv('versions.csv'),
    loadCsv('version_groups.csv'),
    loadCsv('pokemon_species_flavor_text.csv'),
  ]);

  const englishLanguageId = languages.find((row) => row[3] === 'en')?.[0];
  if (!englishLanguageId) throw new Error('PokeAPI languages.csv has no English entry');

  const versionById = new Map(
    versions.slice(1).map((row) => [row[0], { identifier: row[2], groupId: row[1] }]),
  );
  const generationByGroupId = new Map(
    versionGroups.slice(1).map((row) => [row[0], Number(row[2])]),
  );

  const bySpeciesNumber = new Map();
  for (const row of flavorRows.slice(1)) {
    const [speciesId, versionId, languageId, rawText] = row;
    if (languageId !== englishLanguageId) continue;
    if (!usedNumbers.has(speciesId)) continue;
    const version = versionById.get(versionId);
    const generation = version ? generationByGroupId.get(version.groupId) : undefined;
    if (!version || !generation) continue;
    const text = sanitizeFlavorText(rawText ?? '');
    if (!text || text.includes('\uFFFD')) continue;
    let generations = bySpeciesNumber.get(speciesId);
    if (!generations) {
      generations = new Map();
      bySpeciesNumber.set(speciesId, generations);
    }
    let entries = generations.get(generation);
    if (!entries) {
      entries = [];
      generations.set(generation, entries);
    }
    if (!entries.includes(text)) entries.push(text);
  }

  const output = {};
  let entryCount = 0;
  const numbers = [...bySpeciesNumber.keys()].sort((left, right) => Number(left) - Number(right));
  for (const number of numbers) {
    const generations = bySpeciesNumber.get(number);
    const ordered = {};
    for (const generation of [...generations.keys()].sort((left, right) => left - right)) {
      const entries = generations.get(generation);
      if (entries.length === 0) continue;
      ordered[String(generation)] = entries;
      entryCount += entries.length;
    }
    output[number] = ordered;
  }

  writeFileSync(OUTPUT_PATH, `${JSON.stringify(output)}\n`, 'utf8');
  console.log(
    `Wrote ${entryCount} flavor entries for ${numbers.length} species numbers to ${OUTPUT_PATH}`,
  );
}

await main();

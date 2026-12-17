import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { replayFixture } from '../../coach/src/replay';
import { RULE_FIXTURES } from '../coach/rules/fixtures';
import { basicBattle } from '../coach/fixtures/logs';
import { extractUserFacingStrings, readText, walkFiles } from './helpers';

const NON_ENGLISH_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  // French
  {
    name: 'French',
    pattern:
      /\b(réglages|paramètres|serveur|équipe|adversaire|aucune?|enregistrer|annuler|erreur|déconnexion|chargement|retour|suivant|précédent|valider|supprimer|fichier|règles|compte|connexion|bonjour|merci|pour|vous|nous|avec|dans|sont|pas)\b/i,
  },
  // Spanish
  {
    name: 'Spanish',
    pattern:
      /\b(servidor|equipo|oponente|ninguno|guardar|cancelar|volver|ajustes|configuración|conexión|combate|adversario|ninguna|siguiente|anterior|eliminar|archivo|reglas|cuenta|hola|gracias|para|pero|pero)\b/i,
  },
  // German
  {
    name: 'German',
    pattern:
      /\b(einstellungen|verbindung|abbrechen|speichern|zurück|löschen|regeln|konto|gegner|kampf|keine|nicht|und|für|der|die|das|verbunden|laden|fehler|zurück)\b/i,
  },
  // Portuguese
  {
    name: 'Portuguese',
    pattern:
      /\b(não|você|servidor|equipe|oponente|nenhum|nenhuma|salvar|cancelar|voltar|configurações|conexão|combate|adversário|próximo|anterior|excluir|arquivo|regras|conta|obrigado|olá)\b/i,
  },
  // Italian
  {
    name: 'Italian',
    pattern:
      /\b(impostazioni|squadra|avversario|nessuno|annulla|indietro|connessione|combattimento|regole|elimina|prossimo|precedente|rimuovi|salva|cancella|grazie|ciao)\b/i,
  },
  // Polish
  {
    name: 'Polish',
    pattern:
      /\b(ustawienia|połączenie|zapisz|anuluj|wróć|drużyna|przeciwnik|zasady|konto|błąd|brak|następny|poprzedni|usuń|plik)\b/i,
  },
];

function isAllowedSymbol(code: number): boolean {
  if (code === 0x00a0 || code === 0x00b0 || code === 0x00b7 || code === 0x00d7) return true;
  if (code >= 0x2000 && code <= 0x206f) return true; // general punctuation (…, —, ’, “ ”)
  if (code >= 0x2190 && code <= 0x21ff) return true; // arrows
  if (code >= 0x2200 && code <= 0x23ff) return true; // math/technical symbols
  if (code >= 0x25a0 && code <= 0x27bf) return true; // shapes, geometric, dingbats
  if (code >= 0x2b00 && code <= 0x2bff) return true;
  if (code === 0x200d || code === 0xfe0f) return true;
  return false;
}

function isLatinAccentedLetter(code: number): boolean {
  if (code === 0x00d7 || code === 0x00f7) return false;
  return (code >= 0x00c0 && code <= 0x024f) || (code >= 0x1e00 && code <= 0x1eff);
}

function lintEnglishText(text: string, options: { allowLatinProperNouns: boolean }): string[] {
  const findings: string[] = [];
  if (text.includes('\uFFFD')) {
    findings.push('contains Unicode replacement character U+FFFD');
    return findings;
  }
  // Remove the one accented English-interface proper noun before checking characters.
  const withoutPokemon = text.replace(/Pokémon/gi, 'Pokemon');
  for (const char of withoutPokemon) {
    const code = char.codePointAt(0)!;
    if (code < 0x80 || isAllowedSymbol(code)) continue;
    if (isLatinAccentedLetter(code)) {
      if (options.allowLatinProperNouns) continue;
      findings.push(`accented letter "${char}" (U+${code.toString(16).toUpperCase()})`);
      continue;
    }
    findings.push(`non-Latin character "${char}" (U+${code.toString(16).toUpperCase()})`);
    break;
  }
  for (const { name, pattern } of NON_ENGLISH_PATTERNS) {
    const match = pattern.exec(text);
    if (match) findings.push(`${name} wording "${match[0]}"`);
  }
  return findings;
}

describe('compliance: English-only copy audit (FR-046)', () => {
  it('scans all UI strings, coach templates, reference text, and user-facing messages for non-English content', () => {
    const files = [
      ...walkFiles(resolve('app/src'), ['.ts', '.tsx', '.js']),
      ...walkFiles(resolve('coach/src'), ['.ts', '.tsx', '.js']),
      ...walkFiles(resolve('teambuilder/src'), ['.ts', '.tsx', '.js']),
    ];
    expect(files.length).toBeGreaterThan(20);
    const findings: string[] = [];
    for (const file of files) {
      const strings = extractUserFacingStrings(file);
      for (const value of strings) {
        if (!value.trim()) continue;
        const issues = lintEnglishText(value, { allowLatinProperNouns: false });
        for (const issue of issues) {
          findings.push(
            `${file.replace(resolve('.'), '')}: ${issue}: ${JSON.stringify(value.slice(0, 100))}`,
          );
        }
      }
    }
    expect(findings).toEqual([]);
  });

  it('confirms core interface labels are English', () => {
    const appStrings = walkFiles(resolve('app/src'), ['.ts', '.tsx'])
      .flatMap((file) => extractUserFacingStrings(file))
      .join('\n');
    for (const label of [
      'Sign in',
      'Lobby',
      'Battle',
      'Teams',
      'Team analysis',
      'Analyze',
      'History',
      'Settings & About',
      'Hide battle log',
      'Show battle log',
      'Details',
      'Inferred',
      'Save server settings',
      'Open Pokémon Showdown rules',
    ]) {
      expect(appStrings, `missing English UI label: ${label}`).toContain(label);
      expect(lintEnglishText(label, { allowLatinProperNouns: false })).toEqual([]);
    }
  });

  it('scans generated coach card text and reference entries over synthetic and local fixtures', () => {
    const syntheticLogs = Object.values(RULE_FIXTURES).flatMap((fixtures) =>
      fixtures.positive.map((fixture) => fixture.log),
    );
    syntheticLogs.push(
      basicBattle(
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu\n|-damage|p1a: Pikachu|40/100\n|win|PlayerA',
      ),
    );
    const logDir = resolve('tests/fixtures/battles/logs');
    let localLogs: string[] = [];
    try {
      // Local logs are git-ignored; synthetic fixtures cover a clean checkout.
      localLogs = walkFiles(logDir, ['.log']).map((file) => readText(file));
    } catch {
      localLogs = [];
    }
    const sources = [...new Set([...syntheticLogs, ...localLogs])];
    expect(sources.length).toBeGreaterThanOrEqual(20);

    const findings: string[] = [];
    let cardsChecked = 0;
    let referencesChecked = 0;
    for (const log of sources) {
      const result = replayFixture(log);
      cardsChecked += result.cards.length;
      referencesChecked += result.referenceEntries.length;
      const texts: string[] = [];
      for (const card of result.cards) {
        texts.push(card.title, card.summary, card.rawMessage ?? '');
        for (const item of card.detail) texts.push(item.label, item.value);
        for (const claim of card.claims) texts.push(claim.text, claim.detail ?? '');
        for (const ref of card.references) texts.push(ref.label);
      }
      for (const entry of result.referenceEntries) {
        if (!entry.description || entry.description.trim().length === 0) {
          findings.push(`empty reference description for ${entry.id}`);
        }
        texts.push(entry.name, entry.description);
        for (const value of Object.values(entry.properties)) texts.push(String(value));
      }
      for (const text of texts) {
        if (!text.trim()) continue;
        const issues = lintEnglishText(text, { allowLatinProperNouns: true });
        for (const issue of issues) {
          findings.push(`${issue}: ${JSON.stringify(text.slice(0, 100))}`);
        }
      }
    }
    expect(cardsChecked).toBeGreaterThan(100);
    expect(referencesChecked).toBeGreaterThan(10);
    expect(findings).toEqual([]);
  });
});

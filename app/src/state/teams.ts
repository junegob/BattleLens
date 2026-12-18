// Minimal saved-team loader for the Lobby queue screen (T047). The full team store and editor
// are implemented by the team-builder story; this reader consumes the documented on-disk shape
// (`teams/index.json` metadata plus `teams/<id>.txt` Showdown text) without a queue gate bypass.

import type { ValidationResult } from '../../../coach/src/dex';
import { parseShowdownTeam } from '../../../teambuilder/src/teams';
import type { LobbyTeam } from './lobby';

export interface TeamStorage {
  read(path: string): Promise<string | null>;
}

interface RawTeamMetadata {
  id?: unknown;
  name?: unknown;
  format?: unknown;
  sharedType?: unknown;
  validation?: unknown;
  packedTeam?: unknown;
  showdownText?: unknown;
  draft?: unknown;
}

function sanitizeValidation(value: unknown): ValidationResult {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const verdict =
    raw.verdict === 'accepted' ||
    raw.verdict === 'rejected' ||
    raw.verdict === 'unvalidated' ||
    raw.verdict === 'error'
      ? raw.verdict
      : 'unvalidated';
  const source =
    raw.source === 'server' || raw.source === 'local-preview' ? raw.source : 'local-preview';
  const messages = Array.isArray(raw.messages) ? raw.messages.map(String) : [];
  const checkedAt = typeof raw.checkedAt === 'string' ? raw.checkedAt : '';
  return { verdict, messages, checkedAt, source };
}

export async function loadLobbyTeams(
  storage: TeamStorage,
  indexPath: string = 'teams/index.json',
): Promise<LobbyTeam[]> {
  const indexRaw = await storage.read(indexPath);
  if (!indexRaw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(indexRaw);
  } catch {
    return [];
  }
  let records: RawTeamMetadata[] = [];
  if (Array.isArray(parsed)) {
    records = parsed as RawTeamMetadata[];
  } else if (
    parsed &&
    typeof parsed === 'object' &&
    Array.isArray((parsed as { teams?: unknown }).teams)
  ) {
    records = (parsed as { teams: RawTeamMetadata[] }).teams;
  }

  const teams: LobbyTeam[] = [];
  for (const record of records) {
    if (!record || typeof record.id !== 'string' || typeof record.name !== 'string') continue;
    if (
      record.format !== undefined &&
      (typeof record.format !== 'string' ||
        !/^[a-z0-9]{2,80}$/.test(record.format.trim().toLowerCase()))
    ) {
      continue;
    }
    const format =
      typeof record.format === 'string' ? record.format.trim().toLowerCase() : 'gen9monotype';
    const packedTeam = typeof record.packedTeam === 'string' ? record.packedTeam : undefined;
    let showdownText = typeof record.showdownText === 'string' ? record.showdownText : undefined;
    if (!packedTeam && !showdownText) {
      try {
        const text = await storage.read(`teams/${record.id}.txt`);
        if (text) showdownText = text;
      } catch {
        // Leave the team unselectable for queueing until its text can be read.
      }
    }
    let members: Array<{ species: string; shiny?: boolean }> = [];
    if (showdownText) {
      try {
        members = parseShowdownTeam(showdownText)
          .filter((set) => Boolean(set.species))
          .map((set) => ({ species: set.species, shiny: set.shiny === true }));
      } catch {
        members = [];
      }
    }
    teams.push({
      id: record.id,
      name: record.name,
      format,
      sharedType: typeof record.sharedType === 'string' ? record.sharedType : undefined,
      validation: sanitizeValidation(record.validation),
      leadSpecies: members[0]?.species,
      leadShiny: members[0]?.shiny === true,
      members,
      packedTeam,
      showdownText,
    });
  }
  return teams;
}

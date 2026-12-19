// Rematch planning for ended battles. A rematch is an explicit user action that reuses the
// battle's format and team to send the same audited `/utm` + `/challenge` messages as a friend
// challenge. No automated actions or timers.

import { formatLabel, packTeamText } from '../../../coach/src/dex';
import type { AdvertisedFormat } from '../../../coach/src/protocol/stream';
import { resolveFormatInfo } from './format-options';
import { isTeamQueueable, type LobbyTeam } from './lobby';
import { showdownId } from './rooms';

export function packTeamForChallenge(team: LobbyTeam | null): string | null {
  if (!team) return null;
  const rawPacked = (team.packedTeam ?? '').trim();
  if (rawPacked) return rawPacked;
  const showdownText = (team.showdownText ?? '').trim();
  if (!showdownText) return null;
  try {
    return packTeamText(showdownText);
  } catch {
    return null;
  }
}

export function isFormatChallengeable(
  formatId: string,
  advertisedFormats?: readonly AdvertisedFormat[] | null,
  advertisedFormatIds: readonly string[] = [],
): boolean {
  const entry = advertisedFormats?.find((format) => format.id === formatId);
  if (entry) return entry.flags.challengeShow;
  return advertisedFormatIds.includes(formatId);
}

export interface RematchPlanInput {
  battle: {
    format: string;
    players: { opponent: { name: string } };
  };
  teamUsedId: string;
  selfUsername: string;
  advertisedFormats?: readonly AdvertisedFormat[];
  advertisedFormatIds: readonly string[];
  teams: readonly LobbyTeam[];
  selectedTeamId?: string | null;
}

export type RematchPlan =
  | {
      ok: true;
      opponentName: string;
      opponentId: string;
      formatId: string;
      packedTeam: string;
    }
  | { ok: false; error: string };

/** Resolve the opponent, format, and packed team for an explicit ended-battle rematch. */
export function resolveRematchPlan(input: RematchPlanInput): RematchPlan {
  const opponentName = input.battle.players.opponent.name.trim();
  if (!opponentName) {
    return { ok: false, error: 'This battle has no opponent to rematch.' };
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(opponentName)) {
    return { ok: false, error: 'The opponent name is not a valid Showdown username.' };
  }
  const opponentId = showdownId(opponentName);
  const selfId = showdownId(input.selfUsername);
  if (!opponentId) {
    return { ok: false, error: 'The opponent name is not a valid Showdown username.' };
  }
  if (selfId && opponentId === selfId) {
    return { ok: false, error: 'You cannot challenge yourself to a rematch.' };
  }

  const formatId = input.battle.format.trim().toLowerCase();
  const info = resolveFormatInfo(formatId, input.advertisedFormats);
  if (!isFormatChallengeable(formatId, input.advertisedFormats, input.advertisedFormatIds)) {
    return {
      ok: false,
      error: `${info?.label ?? formatLabel(formatId)} is not challengeable on this server.`,
    };
  }

  let packedTeam = '';
  if (info?.teamMode !== 'random') {
    const matchingFormat = input.teams.filter(
      (candidate) => (candidate.format ?? 'gen9monotype') === formatId,
    );
    const teamId = input.teamUsedId || input.selectedTeamId || '';
    const preferred = matchingFormat.find((candidate) => candidate.id === teamId) ?? null;
    const fallback = preferred
      ? null
      : (matchingFormat.find(
          (candidate) => isTeamQueueable(candidate.validation) && packTeamForChallenge(candidate),
        ) ?? null);
    const team = preferred ?? fallback;
    if (!team) {
      const other = matchingFormat[0];
      if (other && !isTeamQueueable(other.validation)) {
        return {
          ok: false,
          error: 'Your team is no longer server-validated. Validate it again before rematching.',
        };
      }
      if (other) {
        return { ok: false, error: 'This saved team has no team text to send.' };
      }
      return {
        ok: false,
        error:
          'The team you used in this battle is no longer available. Select it again in the Lobby to rematch.',
      };
    }
    if (!isTeamQueueable(team.validation)) {
      return {
        ok: false,
        error: 'Your team is no longer server-validated. Validate it again before rematching.',
      };
    }
    const packed = packTeamForChallenge(team);
    if (!packed) {
      return { ok: false, error: 'This saved team has no team text to send.' };
    }
    packedTeam = packed;
  }

  return { ok: true, opponentName, opponentId, formatId, packedTeam };
}

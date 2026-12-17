// Lobby queue state and gates (FR-007, FR-014, FR-034).
//
// The queue gate is exactly `verdict === 'accepted' && source === 'server'`; local-preview
// acceptance is advisory and never enables queueing. Format availability comes only from the
// server-advertised format id list and never queues another format.

import { packTeamText, type ValidationResult } from '../../../coach/src/dex';
import { extractAdvertisedFormatIds } from '../../../coach/src/protocol/stream';
import { ShowdownProtocolClient, SUPPORTED_FORMAT } from '../net/showdown-client';

export interface LobbyTeam {
  id: string;
  name: string;
  validation: ValidationResult;
  sharedType?: string;
  leadSpecies?: string;
  packedTeam?: string;
  showdownText?: string;
}

export interface QueueActionResult {
  ok: boolean;
  reason?: string;
  error?: string;
}

export interface LobbyControllerOptions {
  send: (message: string) => Promise<void>;
  canAct?: () => boolean;
  advertisedFormatIds?: readonly string[];
}

const LOCAL_PREVIEW_ACCEPTED = {
  verdict: 'accepted',
  source: 'local-preview',
} as const;

export function isTeamQueueable(validation: ValidationResult | null | undefined): boolean {
  return validation?.verdict === 'accepted' && validation.source === 'server';
}

export function isLocalPreviewAccepted(validation: ValidationResult | null | undefined): boolean {
  return (
    validation?.verdict === LOCAL_PREVIEW_ACCEPTED.verdict &&
    validation.source === LOCAL_PREVIEW_ACCEPTED.source
  );
}

export function isFormatAvailable(
  advertisedFormatIds: readonly string[],
  formatId: string = SUPPORTED_FORMAT,
): boolean {
  return advertisedFormatIds.includes(formatId);
}

export function validationLabel(validation: ValidationResult | null | undefined): string {
  if (!validation) return 'Not validated';
  if (validation.source === 'local-preview') {
    return validation.verdict === 'accepted'
      ? 'Preview (not final) — server validation required'
      : 'Preview (not final)';
  }
  switch (validation.verdict) {
    case 'accepted':
      return 'Server validated';
    case 'rejected':
      return 'Rejected by server';
    case 'error':
      return 'Validation error';
    default:
      return 'Not validated';
  }
}

export class LobbyController {
  private readonly client: ShowdownProtocolClient;
  private readonly canAct: () => boolean;
  private advertisedFormatIds: string[];
  private queued = false;
  private selectedTeamId: string | null = null;

  constructor(options: LobbyControllerOptions) {
    this.canAct = options.canAct ?? (() => true);
    this.client = new ShowdownProtocolClient(options.send, this.canAct);
    this.advertisedFormatIds = [...(options.advertisedFormatIds ?? [])];
  }

  setAdvertisedFormatIds(ids: readonly string[]): void {
    this.advertisedFormatIds = [...ids];
  }

  getAdvertisedFormatIds(): string[] {
    return [...this.advertisedFormatIds];
  }

  isFormatAvailable(formatId: string = SUPPORTED_FORMAT): boolean {
    return isFormatAvailable(this.advertisedFormatIds, formatId);
  }

  selectTeam(teamId: string | null): void {
    this.selectedTeamId = teamId;
  }

  getSelectedTeamId(): string | null {
    return this.selectedTeamId;
  }

  isQueued(): boolean {
    return this.queued;
  }

  getState(): { queued: boolean; formatAvailable: boolean; advertisedFormatIds: string[] } {
    return {
      queued: this.queued,
      formatAvailable: this.isFormatAvailable(),
      advertisedFormatIds: this.getAdvertisedFormatIds(),
    };
  }

  /** Consume a server line that affects queue/format state (no automatic actions are emitted). */
  handleServerMessage(line: string): void {
    for (const raw of line.replace(/\r\n/g, '\n').split('\n')) {
      const trimmed = raw.trimEnd();
      if (!trimmed) continue;
      if (trimmed.startsWith('|formats|')) {
        // The server's current complete format list replaces any previous list.
        this.setAdvertisedFormatIds(extractAdvertisedFormatIds(trimmed));
      } else if (trimmed.startsWith('|updatesearch|')) {
        const payload = trimmed.slice('|updatesearch|'.length);
        try {
          const parsed = JSON.parse(payload) as { searching?: unknown };
          this.queued =
            Array.isArray(parsed.searching) && parsed.searching.includes(SUPPORTED_FORMAT);
        } catch {
          if (payload.trim() === '' || payload.trim() === '[]') this.queued = false;
        }
      }
    }
  }

  async joinQueue(team: LobbyTeam): Promise<QueueActionResult> {
    if (!this.canAct()) {
      return {
        ok: false,
        reason: 'action-blocked',
        error: 'Action blocked: not connected or blocked by moderation.',
      };
    }
    if (!this.isFormatAvailable()) {
      return {
        ok: false,
        reason: 'format-unavailable',
        error: 'Gen 9 Monotype is not available on this server.',
      };
    }
    if (!isTeamQueueable(team.validation)) {
      return {
        ok: false,
        reason: 'team-not-server-accepted',
        error: 'This team has not been accepted by the server validator.',
      };
    }
    const rawPacked = (team.packedTeam ?? '').trim();
    const showdownText = (team.showdownText ?? '').trim();
    let packedTeam = rawPacked;
    if (!packedTeam && showdownText) {
      try {
        packedTeam = packTeamText(showdownText);
      } catch {
        return {
          ok: false,
          reason: 'invalid-team-data',
          error: 'This saved team text could not be packed for the server.',
        };
      }
    }
    if (!packedTeam) {
      return {
        ok: false,
        reason: 'missing-team-data',
        error: 'This saved team has no team text to send.',
      };
    }
    try {
      await this.client.joinQueue(packedTeam);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/blocked/i.test(message)) {
        return { ok: false, reason: 'action-blocked', error: message };
      }
      return { ok: false, reason: 'join-failed', error: message };
    }
    this.selectedTeamId = team.id;
    this.queued = true;
    return { ok: true };
  }

  async cancelQueue(): Promise<QueueActionResult> {
    if (!this.canAct()) {
      return {
        ok: false,
        reason: 'action-blocked',
        error: 'Action blocked: not connected or blocked by moderation.',
      };
    }
    if (!this.queued) {
      return { ok: false, reason: 'not-queued', error: 'You are not in the queue.' };
    }
    try {
      await this.client.cancelQueue();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/blocked/i.test(message)) {
        return { ok: false, reason: 'action-blocked', error: message };
      }
      return { ok: false, reason: 'cancel-failed', error: message };
    }
    this.queued = false;
    return { ok: true };
  }
}

export function createLobbyController(options: LobbyControllerOptions): LobbyController {
  return new LobbyController(options);
}

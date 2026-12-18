// Lobby queue state and gates (FR-007, FR-014, FR-034).
//
// The queue gate is exactly `verdict === 'accepted' && source === 'server'`; local-preview
// acceptance is advisory and never enables queueing. Format availability comes only from the
// server-advertised format id list and never queues another format.

import { formatLabel, packTeamText, type ValidationResult } from '../../../coach/src/dex';
import {
  extractAdvertisedFormats,
  type AdvertisedFormat,
} from '../../../coach/src/protocol/stream';
import { resolveFormatInfo } from './format-options';
import { ShowdownProtocolClient, SUPPORTED_FORMAT } from '../net/showdown-client';

export interface LobbyTeam {
  id: string;
  name: string;
  format?: string;
  validation: ValidationResult;
  sharedType?: string;
  leadSpecies?: string;
  leadShiny?: boolean;
  members?: Array<{ species: string; shiny?: boolean; nickname?: string }>;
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
  advertisedFormats?: readonly AdvertisedFormat[];
  formatId?: string;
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
  private advertisedFormats: AdvertisedFormat[];
  private formatId: string;
  private queued = false;
  private selectedTeamId: string | null = null;

  constructor(options: LobbyControllerOptions) {
    this.canAct = options.canAct ?? (() => true);
    this.client = new ShowdownProtocolClient(options.send, this.canAct);
    this.advertisedFormats = (options.advertisedFormats ?? []).map((format) => ({
      ...format,
      flags: { ...format.flags },
    }));
    this.advertisedFormatIds = options.advertisedFormatIds
      ? [...options.advertisedFormatIds]
      : this.advertisedFormats.map((format) => format.id);
    this.formatId = (options.formatId ?? SUPPORTED_FORMAT).trim().toLowerCase();
  }

  setAdvertisedFormatIds(ids: readonly string[]): void {
    this.advertisedFormatIds = [...ids];
  }

  setAdvertisedFormats(formats: readonly AdvertisedFormat[]): void {
    this.advertisedFormats = formats.map((format) => ({
      ...format,
      flags: { ...format.flags },
    }));
    this.advertisedFormatIds = formats.map((format) => format.id);
  }

  getAdvertisedFormatIds(): string[] {
    return [...this.advertisedFormatIds];
  }

  getAdvertisedFormats(): AdvertisedFormat[] {
    return this.advertisedFormats.map((format) => ({
      ...format,
      flags: { ...format.flags },
    }));
  }

  setFormat(formatId: string): void {
    const next = String(formatId ?? '')
      .trim()
      .toLowerCase();
    if (next) this.formatId = next;
  }

  getFormatId(): string {
    return this.formatId;
  }

  isFormatAvailable(formatId: string = this.formatId): boolean {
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

  getState(): {
    queued: boolean;
    formatId: string;
    formatAvailable: boolean;
    advertisedFormatIds: string[];
  } {
    return {
      queued: this.queued,
      formatId: this.formatId,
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
        this.setAdvertisedFormats(extractAdvertisedFormats(trimmed));
      } else if (trimmed.startsWith('|updatesearch|')) {
        const payload = trimmed.slice('|updatesearch|'.length);
        try {
          const parsed = JSON.parse(payload) as { searching?: unknown };
          this.queued = Array.isArray(parsed.searching) && parsed.searching.includes(this.formatId);
        } catch {
          if (payload.trim() === '' || payload.trim() === '[]') this.queued = false;
        }
      }
    }
  }

  async joinQueue(
    team: LobbyTeam | null,
    formatId: string = this.formatId,
  ): Promise<QueueActionResult> {
    if (!this.canAct()) {
      return {
        ok: false,
        reason: 'action-blocked',
        error: 'Action blocked: not connected or blocked by moderation.',
      };
    }
    const formatInfo = resolveFormatInfo(formatId, this.advertisedFormats);
    if (!formatInfo) {
      return {
        ok: false,
        reason: 'format-unavailable',
        error: 'This game format is not supported by the client.',
      };
    }
    if (!this.isFormatAvailable(formatInfo.id)) {
      return {
        ok: false,
        reason: 'format-unavailable',
        error: `${formatInfo.label} is not available on this server.`,
      };
    }
    if (formatInfo.teamMode === 'random') {
      try {
        await this.client.joinQueue('', formatInfo.id);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (/blocked/i.test(message)) {
          return { ok: false, reason: 'action-blocked', error: message };
        }
        return { ok: false, reason: 'join-failed', error: message };
      }
      this.selectedTeamId = null;
      this.queued = true;
      return { ok: true };
    }
    if (!team) {
      return {
        ok: false,
        reason: 'team-required',
        error: `Select a ${formatInfo.label} team before joining the queue.`,
      };
    }
    const teamFormat = (team.format ?? SUPPORTED_FORMAT).toLowerCase();
    if (teamFormat !== formatInfo.id) {
      return {
        ok: false,
        reason: 'team-format-mismatch',
        error: `This team is built for ${resolveFormatInfo(teamFormat, this.advertisedFormats)?.label ?? formatLabel(teamFormat)}. Pick a ${formatInfo.label} team.`,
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
      await this.client.joinQueue(packedTeam, formatInfo.id);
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

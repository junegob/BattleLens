// Validation flow (T064, FR-034, contracts/team-format.md, docs/protocol-notes.md).
// Local preview is advisory and explicitly labelled "Preview (not final)". Only a server-sourced
// acceptance can satisfy the queue gate (`verdict === 'accepted' && source === 'server'`).

import {
  getGameFormat,
  packTeamText,
  previewValidateTeam,
  type GameFormatInfo,
} from '@battle-lens/coach/dex';
import type { ValidationResult } from './types';

export type { ValidationResult } from './types';

export const LOCAL_PREVIEW_LABEL = 'Preview (not final)';

export function validationLabel(validation: ValidationResult | null | undefined): string {
  if (!validation) return 'Not validated';
  if (validation.verdict === 'unvalidated') return 'Not validated';
  if (validation.source === 'local-preview') {
    const status =
      validation.verdict === 'accepted'
        ? 'accepted - server validation required'
        : validation.verdict;
    return `${LOCAL_PREVIEW_LABEL} - ${status}`;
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

/** Exact queue gate: only server-sourced acceptance enables queueing. */
export function canQueueWithValidation(validation: ValidationResult | null | undefined): boolean {
  return validation?.verdict === 'accepted' && validation.source === 'server';
}

export function runLocalPreview(
  teamText: string,
  format: string = 'gen9monotype',
): ValidationResult {
  return previewValidateTeam(teamText, format);
}

export interface ServerValidatorOptions {
  send: (message: string) => Promise<void> | void;
  isSignedIn: () => boolean;
  isConnected: () => boolean;
  isBlocked?: () => boolean;
  now?: () => string;
  responseTimeoutMs?: number;
  /** Resolve server-advertised formats that are not in the local pinned @pkmn/sim catalog. */
  getFormatInfo?: (formatId: string) => GameFormatInfo | null;
}

function cleanPopupLines(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split(/\|\||\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export class ServerTeamValidator {
  private readonly options: ServerValidatorOptions;
  private pending: {
    resolve: (result: ValidationResult) => void;
    timer: ReturnType<typeof setTimeout> | null;
  } | null = null;

  constructor(options: ServerValidatorOptions) {
    this.options = options;
  }

  private now(): string {
    return (this.options.now ?? (() => new Date().toISOString()))();
  }

  private errorResult(message: string): ValidationResult {
    return {
      verdict: 'error',
      messages: [message],
      checkedAt: this.now(),
      source: 'server',
    };
  }

  async validateTeam(
    teamText: string,
    formatId: string = 'gen9monotype',
  ): Promise<ValidationResult> {
    const resolveFormat = this.options.getFormatInfo ?? getGameFormat;
    const formatInfo = resolveFormat(formatId);
    if (!formatInfo || formatInfo.teamMode === 'random') {
      return this.errorResult(`Server validation unavailable: unsupported format ${formatId}.`);
    }
    if (!this.options.isSignedIn()) {
      return this.errorResult('Server validation unavailable: sign in to validate your team.');
    }
    if (!this.options.isConnected()) {
      return this.errorResult('Server validation unavailable: not connected to the server.');
    }
    if (this.options.isBlocked?.()) {
      return this.errorResult(
        'Server validation unavailable: a moderation restriction is active on this account.',
      );
    }

    let packed: string;
    try {
      packed = packTeamText(teamText);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return this.errorResult(`Server validation unavailable: team text is invalid (${message}).`);
    }

    if (this.pending) {
      if (this.pending.timer) clearTimeout(this.pending.timer);
      this.pending.resolve(
        this.errorResult('Server validation unavailable: superseded by a newer request.'),
      );
      this.pending = null;
    }

    const timeoutMs = this.options.responseTimeoutMs ?? 15_000;
    return new Promise<ValidationResult>((resolve) => {
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              if (this.pending && this.pending.resolve === resolve) {
                this.pending = null;
                resolve(
                  this.errorResult(
                    'Server validation unavailable: the server did not respond in time.',
                  ),
                );
              }
            }, timeoutMs)
          : null;
      this.pending = { resolve, timer };
      void (async () => {
        try {
          await this.options.send(`|/utm ${packed}`);
          await this.options.send(`|/vtm ${formatInfo.id}`);
        } catch (error) {
          if (!this.pending || this.pending.resolve !== resolve) return;
          if (this.pending.timer) clearTimeout(this.pending.timer);
          this.pending = null;
          const message = error instanceof Error ? error.message : String(error);
          resolve(
            this.errorResult(`Server validation unavailable: the request failed (${message}).`),
          );
        }
      })();
    });
  }

  /** Consume server popup messages for an in-flight validation request. */
  handleServerMessage(text: string): boolean {
    if (!this.pending || typeof text !== 'string') return false;
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const popupIndex = normalized.indexOf('|popup|');
    if (popupIndex === -1) return false;
    const payload = normalized.slice(popupIndex + '|popup|'.length);
    const lines = cleanPopupLines(payload);
    if (lines.length === 0) return false;

    const header = lines[0] ?? '';
    let result: ValidationResult;
    if (/your team is valid/i.test(header)) {
      result = {
        verdict: 'accepted',
        messages: [header],
        checkedAt: this.now(),
        source: 'server',
      };
    } else if (/your team was rejected/i.test(header)) {
      const messages = lines
        .slice(1)
        .map((line) => line.replace(/^-\s*/, '').trim())
        .filter((line) => line.length > 0);
      result = {
        verdict: 'rejected',
        messages: messages.length > 0 ? messages : ['Your team was rejected by the server.'],
        checkedAt: this.now(),
        source: 'server',
      };
    } else {
      const messages = lines.map((line) => line.replace(/^-\s*/, '').trim());
      result = {
        verdict: 'rejected',
        messages,
        checkedAt: this.now(),
        source: 'server',
      };
    }

    const pending = this.pending;
    this.pending = null;
    if (pending.timer) clearTimeout(pending.timer);
    pending.resolve(result);
    return true;
  }
}

export function createServerValidator(options: ServerValidatorOptions): ServerTeamValidator {
  return new ServerTeamValidator(options);
}

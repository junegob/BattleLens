import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import {
  canQueueWithValidation,
  createServerValidator,
  runLocalPreview,
  validationLabel,
} from '../../teambuilder/src/validation';

const VALID_TEAM = [
  'Pikachu @ Light Ball',
  'Ability: Static',
  'Tera Type: Electric',
  'EVs: 252 SpA / 4 SpD / 252 Spe',
  'Timid Nature',
  '- Thunderbolt',
  '- Quick Attack',
  '- Protect',
  '- Thunder Wave',
].join('\n');

const EDGE_TEXT = readFileSync(resolve('tests/fixtures/teams/edge-illegal.txt'), 'utf8');

describe('validation labels and local preview (T056, FR-034, contracts/team-format.md)', () => {
  it('labels local preview as Preview (not final) and never as final', () => {
    const result = runLocalPreview(VALID_TEAM);
    expect(result.verdict).toBe('accepted');
    expect(result.source).toBe('local-preview');
    expect(result.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const label = validationLabel(result);
    expect(label).toContain('Preview (not final)');
    expect(label).not.toMatch(/server validated/i);

    const rejected = runLocalPreview(EDGE_TEXT);
    expect(rejected.verdict).toBe('rejected');
    expect(rejected.source).toBe('local-preview');
    expect(rejected.messages.length).toBeGreaterThan(0);
    expect(validationLabel(rejected)).toContain('Preview (not final)');

    expect(validationLabel(null)).toBe('Not validated');
    expect(
      validationLabel({
        verdict: 'accepted',
        messages: [],
        checkedAt: '2026-12-17T00:00:00.000Z',
        source: 'server',
      }),
    ).toBe('Server validated');
    expect(
      validationLabel({
        verdict: 'rejected',
        messages: ['bad'],
        checkedAt: '2026-12-17T00:00:00.000Z',
        source: 'server',
      }),
    ).toMatch(/rejected/i);
    expect(
      validationLabel({
        verdict: 'error',
        messages: ['offline'],
        checkedAt: '2026-12-17T00:00:00.000Z',
        source: 'server',
      }),
    ).toMatch(/error/i);
  });

  it('gates queueing strictly on accepted + server only', () => {
    const base = { messages: [], checkedAt: '2026-12-17T00:00:00.000Z' };
    expect(canQueueWithValidation({ ...base, verdict: 'accepted', source: 'server' })).toBe(true);
    expect(canQueueWithValidation({ ...base, verdict: 'accepted', source: 'local-preview' })).toBe(
      false,
    );
    expect(canQueueWithValidation({ ...base, verdict: 'rejected', source: 'server' })).toBe(false);
    expect(
      canQueueWithValidation({ ...base, verdict: 'unvalidated', source: 'local-preview' }),
    ).toBe(false);
    expect(canQueueWithValidation({ ...base, verdict: 'error', source: 'server' })).toBe(false);
    expect(canQueueWithValidation(null)).toBe(false);
    expect(canQueueWithValidation(undefined)).toBe(false);

    // A local-preview accepted result is explicitly not final and cannot queue.
    const previewAccepted = runLocalPreview(VALID_TEAM);
    expect(previewAccepted.verdict).toBe('accepted');
    expect(canQueueWithValidation(previewAccepted)).toBe(false);
    expect(validationLabel(previewAccepted)).toContain('Preview (not final)');
  });
});

describe('authoritative server validation flow (T056, FR-034, docs/protocol-notes.md)', () => {
  it('uses the logged-in session protocol flow and accepts only a server verdict', async () => {
    const sent: string[] = [];
    const validator = createServerValidator({
      send: async (message) => {
        sent.push(message);
      },
      isSignedIn: () => true,
      isConnected: () => true,
      now: () => '2026-12-17T12:00:00.000Z',
    });
    expect(sent).toEqual([]); // construction never sends

    const pending = validator.validateTeam(VALID_TEAM);
    await Promise.resolve();
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatch(/^\|\/utm Pikachu\|/);
    expect(sent[0]).not.toContain('\n');
    expect(sent[1]).toBe('|/vtm gen9monotype');

    expect(validator.handleServerMessage('|popup|Your team is valid for [Gen 9] Monotype.')).toBe(
      true,
    );
    const accepted = await pending;
    expect(accepted.verdict).toBe('accepted');
    expect(accepted.source).toBe('server');
    expect(accepted.checkedAt).toBe('2026-12-17T12:00:00.000Z');
    expect(canQueueWithValidation(accepted)).toBe(true);
    expect(validationLabel(accepted)).toBe('Server validated');
  });

  it('maps server rejection popups to rejected messages from the server', async () => {
    const validator = createServerValidator({
      send: async () => {},
      isSignedIn: () => true,
      isConnected: () => true,
    });
    const pending = validator.validateTeam(VALID_TEAM);
    await Promise.resolve();
    const handled = validator.handleServerMessage(
      '|popup|Your team was rejected for the following reasons:||- Pikachu is banned.||- Must have at least 1 move.',
    );
    expect(handled).toBe(true);
    const result = await pending;
    expect(result.verdict).toBe('rejected');
    expect(result.source).toBe('server');
    expect(result.messages).toEqual(['Pikachu is banned.', 'Must have at least 1 move.']);
    expect(canQueueWithValidation(result)).toBe(false);
  });

  it('returns error when signed out, offline, moderation-blocked, or send fails', async () => {
    for (const flags of [
      { isSignedIn: false, isConnected: true },
      { isSignedIn: true, isConnected: false },
      { isSignedIn: true, isConnected: true, isBlocked: true },
    ]) {
      const send = vi.fn(async () => {});
      const validator = createServerValidator({
        send,
        isSignedIn: () => flags.isSignedIn,
        isConnected: () => flags.isConnected,
        isBlocked: () => flags.isBlocked ?? false,
      });
      const result = await validator.validateTeam(VALID_TEAM);
      expect(result.verdict).toBe('error');
      expect(result.source).toBe('server');
      expect(result.messages.join(' ')).toMatch(
        /sign in|offline|connection|moderation|unavailable/i,
      );
      expect(canQueueWithValidation(result)).toBe(false);
      expect(send).not.toHaveBeenCalled();
    }

    const failing = createServerValidator({
      send: async () => {
        throw new Error('socket closed');
      },
      isSignedIn: () => true,
      isConnected: () => true,
    });
    const failed = await failing.validateTeam(VALID_TEAM);
    expect(failed.verdict).toBe('error');
    expect(failed.source).toBe('server');
    expect(failed.messages.join(' ')).toMatch(/unavailable|failed|closed/i);

    const empty = createServerValidator({
      send: async () => {},
      isSignedIn: () => true,
      isConnected: () => true,
    });
    const emptyResult = await empty.validateTeam('');
    expect(emptyResult.verdict).toBe('error');
    expect(emptyResult.source).toBe('server');
  });

  it('validates teams with the selected non-Monotype format and rejects random formats', async () => {
    const sent: string[] = [];
    const validator = createServerValidator({
      send: async (message) => {
        sent.push(message);
      },
      isSignedIn: () => true,
      isConnected: () => true,
    });
    const pending = validator.validateTeam(VALID_TEAM, 'gen9ou');
    await Promise.resolve();
    expect(sent[1]).toBe('|/vtm gen9ou');
    expect(validator.handleServerMessage('|popup|Your team is valid for [Gen 9] OU.')).toBe(true);
    expect((await pending).verdict).toBe('accepted');

    const random = await validator.validateTeam(VALID_TEAM, 'gen9randombattle');
    expect(random.verdict).toBe('error');
    expect(random.messages.join(' ')).toMatch(/unsupported format/i);
  });
});

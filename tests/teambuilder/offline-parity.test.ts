import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { createSetForSpecies } from '../../teambuilder/src/set-editor';
import { createTeamStore } from '../../teambuilder/src/store';
import { canQueueWithValidation, runLocalPreview } from '../../teambuilder/src/validation';

const FIXTURES_DIR = resolve('tests/fixtures/teams');

function makeStorage() {
  const files = new Map<string, string>();
  return {
    files,
    async read(path: string) {
      return files.get(path) ?? null;
    },
    async write(path: string, contents: string) {
      files.set(path, contents);
    },
    async delete(path: string) {
      files.delete(path);
    },
  };
}

describe('offline operation and fixture validation parity (T069, SC-005, quickstart Scenarios 2-3)', () => {
  it('runs the offline team builder flow without any network access', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('network access is forbidden in offline team builder tests');
    });
    try {
      const storage = makeStorage();
      const store = createTeamStore({ storage, now: () => '2026-12-17T00:00:00.000Z' });
      const team = await store.createTeam({
        name: 'Offline Team',
        sharedType: 'Water',
        sets: [{ ...createSetForSpecies('Squirtle', 'Water'), moves: ['Surf', 'Protect'] }],
      });
      const edited = await store.updateTeam(team.id, {
        sets: [
          {
            ...createSetForSpecies('Wartortle', 'Water'),
            nickname: 'Draft',
            moves: ['Surf', 'Protect', 'Tackle'],
          },
        ],
      });
      expect(edited.draft).toBe(true);
      const saved = await store.saveTeam(team.id);
      expect(saved.draft).toBe(false);
      const preview = runLocalPreview(saved.showdownText);
      expect(preview.source).toBe('local-preview');
      expect(canQueueWithValidation(preview)).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('local preview accepts every legal fixture and rejects the intentional edge fixture', () => {
    const files = readdirSync(FIXTURES_DIR)
      .filter((file) => file.endsWith('.txt'))
      .sort();
    const legal = files.filter((file) => file !== 'edge-illegal.txt');
    expect(legal.length).toBeGreaterThanOrEqual(30);
    for (const file of legal) {
      const text = readFileSync(join(FIXTURES_DIR, file), 'utf8');
      const result = runLocalPreview(text);
      expect(result.source, file).toBe('local-preview');
      expect(result.verdict, `${file}: ${result.messages.join('; ')}`).toBe('accepted');
      expect(canQueueWithValidation(result), file).toBe(false);
    }
    const edge = runLocalPreview(readFileSync(join(FIXTURES_DIR, 'edge-illegal.txt'), 'utf8'));
    expect(edge.source).toBe('local-preview');
    expect(edge.verdict).toBe('rejected');
    expect(edge.messages.length).toBeGreaterThan(0);
    expect(canQueueWithValidation(edge)).toBe(false);
  });
});

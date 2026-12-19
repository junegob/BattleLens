import { describe, expect, it } from 'vitest';

import {
  ChallengesStore,
  buildChallengeShareLink,
  parseChallengeDeepLink,
  parseChallengePmLine,
  parseUpdateChallengesLine,
} from '../../app/src/state/challenges';

describe('challenge protocol parsing', () => {
  it('parses legacy |updatechallenges| JSON incoming and outgoing challenge state', () => {
    expect(
      parseUpdateChallengesLine(
        '|updatechallenges|{"challengesFrom":{"alice":"gen9monotype","carol":"gen9ou"},"challengeTo":{"to":"bob","format":"gen9monotype"}}',
      ),
    ).toEqual({
      incoming: [
        { from: 'alice', fromName: 'alice', format: 'gen9monotype' },
        { from: 'carol', fromName: 'carol', format: 'gen9ou' },
      ],
      outgoing: { to: 'bob', toName: 'bob', format: 'gen9monotype' },
    });
    expect(
      parseUpdateChallengesLine('|updatechallenges|{"challengesFrom":{},"challengeTo":null}'),
    ).toEqual({ incoming: [], outgoing: null });
    expect(parseUpdateChallengesLine('|updatechallenges|not-json')).toBeNull();
    expect(parseUpdateChallengesLine('|updatechallenges|')).toBeNull();
    expect(parseUpdateChallengesLine('|pm|Alice|Bob|/challenge gen9ou')).toBeNull();
    expect(
      parseUpdateChallengesLine(
        '|updatechallenges|{"challengesFrom":{"bad":"","":"gen9ou"},"challengeTo":{"to":"","format":""}}',
      ),
    ).toEqual({ incoming: [], outgoing: null });
  });

  it('parses current PM-based /challenge updates and clear notifications', () => {
    expect(
      parseChallengePmLine('|pm|+Alice|+Bob|/challenge gen9monotype|gen9monotype|||', 'Bob'),
    ).toEqual({
      direction: 'incoming',
      userId: 'alice',
      displayName: 'Alice',
      format: 'gen9monotype',
      cleared: false,
    });
    expect(
      parseChallengePmLine('|pm| Bob| Alice|/challenge gen9ou|gen9ou|Hi!|Accept|Reject', 'Bob'),
    ).toEqual({
      direction: 'outgoing',
      userId: 'alice',
      displayName: 'Alice',
      format: 'gen9ou',
      cleared: false,
    });
    expect(parseChallengePmLine('|pm|+Alice|+Bob|/challenge', 'Bob')).toEqual({
      direction: 'incoming',
      userId: 'alice',
      displayName: 'Alice',
      format: null,
      cleared: true,
    });
    expect(parseChallengePmLine('|pm|+Alice|+Bob|/challenge ', 'Bob')).toMatchObject({
      cleared: true,
    });
    expect(
      parseChallengePmLine('|pm|+Alice|+Bob|/challenge ||||message only', 'Bob'),
    ).toMatchObject({
      cleared: true,
    });
    // PMs not involving the signed-in user are ignored, as are non-challenge PMs.
    expect(parseChallengePmLine('|pm|+Alice|+Bob|/challenge gen9ou|gen9ou|||', 'Carol')).toBeNull();
    expect(parseChallengePmLine('|pm|+Alice|+Bob|/log Alice wants to battle!', 'Bob')).toBeNull();
    expect(parseChallengePmLine('|c|+Alice|/challenge gen9ou', 'Bob')).toBeNull();
  });
});

describe('ChallengesStore', () => {
  it('tracks PM challenge adds, display names, clears, and JSON state resets', () => {
    const store = new ChallengesStore();
    const snapshots: number[] = [];
    store.subscribe((snapshot) => snapshots.push(snapshot.incoming.length));

    store.ingestServerText(
      [
        '>lobby',
        '|pm|+Alice|+Bob|/log Alice wants to battle!',
        '|pm|+Alice|+Bob|/challenge gen9monotype|gen9monotype|||',
      ].join('\n'),
      'Bob',
    );
    expect(store.getState().incoming).toEqual([
      { from: 'alice', fromName: 'Alice', format: 'gen9monotype' },
    ]);
    expect(store.getState().outgoing).toBeNull();

    // A later legacy JSON update preserves the display name we learned from the PM.
    store.ingestServerText(
      '|updatechallenges|{"challengesFrom":{"alice":"gen9monotype","carol":"gen9ou"},"challengeTo":{"to":"dave","format":"gen9monotype"}}',
      'Bob',
    );
    expect(store.getState()).toEqual({
      incoming: [
        { from: 'alice', fromName: 'Alice', format: 'gen9monotype' },
        { from: 'carol', fromName: 'carol', format: 'gen9ou' },
      ],
      outgoing: { to: 'dave', toName: 'dave', format: 'gen9monotype' },
    });
    expect(snapshots).toEqual([1, 2]);

    // A PM clear removes only the matching incoming challenge (sent from Bob to Alice after
    // rejecting/cancelling, so other-user resolution works in both directions).
    store.ingestServerText('|pm|+Bob|+Alice|/challenge', 'Bob');
    expect(store.getState().incoming).toEqual([
      { from: 'carol', fromName: 'carol', format: 'gen9ou' },
    ]);
    expect(store.getState().outgoing).toEqual({
      to: 'dave',
      toName: 'dave',
      format: 'gen9monotype',
    });

    // Duplicate PM updates do not notify or duplicate entries.
    store.ingestServerText('|pm|+Carol|+Bob|/challenge gen9ou|gen9ou|||', 'Bob');
    expect(store.getState().incoming).toHaveLength(1);

    // Outgoing PM clear cancels a pending challenge.
    store.ingestServerText('|pm|+Bob|+Dave|/challenge', 'Bob');
    expect(store.getState().outgoing).toBeNull();

    // JSON update with no challenges clears stale incoming/outgoing state.
    store.ingestServerText('|updatechallenges|{"challengesFrom":{},"challengeTo":null}', 'Bob');
    expect(store.getState()).toEqual({ incoming: [], outgoing: null });

    store.ingestServerText('|pm|+Alice|+Bob|/challenge gen9ou|gen9ou|||', 'Bob');
    store.reset();
    expect(store.getState()).toEqual({ incoming: [], outgoing: null });
  });

  it('returns independent snapshots and ignores malformed or unrelated lines', () => {
    const store = new ChallengesStore();
    store.ingestServerText(
      '|updatechallenges|{"challengesFrom":{"alice":"gen9monotype"},"challengeTo":null}',
      'Bob',
    );
    const snapshot = store.getState();
    snapshot.incoming.push({ from: 'mallory', fromName: 'Mallory', format: 'gen9ou' });
    expect(store.getState().incoming).toHaveLength(1);

    store.ingestServerText('|updatechallenges|{bad json', 'Bob');
    store.ingestServerText('|c|Alice|hello', 'Bob');
    expect(store.getState().incoming).toEqual([
      { from: 'alice', fromName: 'alice', format: 'gen9monotype' },
    ]);
  });
});

describe('Battle Lens challenge links', () => {
  it('builds and parses one-click challenge links with Showdown username validation', () => {
    expect(buildChallengeShareLink('Alice')).toBe('battlelens://challenge/Alice');
    expect(buildChallengeShareLink(' Bob_1 ')).toBe('battlelens://challenge/Bob_1');
    expect(() => buildChallengeShareLink('')).toThrow(/username_invalid/);
    expect(() => buildChallengeShareLink('Bad Name')).toThrow(/username_invalid/);
    expect(() => buildChallengeShareLink('Bad|Name')).toThrow(/username_invalid/);

    expect(parseChallengeDeepLink('battlelens://challenge/Alice')).toEqual({
      ok: true,
      username: 'Alice',
    });
    expect(parseChallengeDeepLink('battlelens://challenge/Alice/')).toEqual({
      ok: true,
      username: 'Alice',
    });
    expect(parseChallengeDeepLink('battlelens://room/lobby')).toMatchObject({ ok: false });
    expect(parseChallengeDeepLink('battlelens://challenge/bad%20name')).toMatchObject({
      ok: false,
    });
    expect(parseChallengeDeepLink('battlelens://challenge/Alice?format=gen9ou')).toMatchObject({
      ok: false,
    });
    expect(parseChallengeDeepLink('challenge Alice')).toMatchObject({ ok: false });
    expect(parseChallengeDeepLink(null)).toMatchObject({ ok: false });
  });
});

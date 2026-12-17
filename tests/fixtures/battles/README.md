# Battle Log Fixtures

This directory holds recorded Gen 9 Monotype battle logs used by the headless coach
fixture-replay suite (`pnpm test:coach`).

## Provenance

Every fixture MUST record its provenance alongside the log (or in the fixture manifest):

- Source: official Pokémon Showdown server or a locally run Showdown server.
- Recording date (ISO 8601).
- Format id: `gen9monotype`.
- Whether the log is an unmodified recording or deterministically extended from a real log
  (for example, the 300+ turn stress fixture), with the extension method documented.

## PII and secret stripping

Logs MUST be sanitized before being committed:

- Replace player usernames consistently with neutral labels (for example, `PlayerA` / `PlayerB`).
- Remove account identifiers, user ids, challenge strings, chat, room introductions, and any
  timestamps that identify a person.
- Keep the protocol lines required for deterministic replay (battle messages, turn markers,
  requests, and result lines), preserving exact server wording for coach claims.
- Confirm no passwords, login assertions, session tokens, or other credential material remain.

Sanitization must not alter mechanics, reported damage/healing numbers, or server-reported
failure causes.

## Stress fixture (300+ turns)

Recorded Gen 9 Monotype ladder replays of 300+ turns are effectively unobtainable, so the stress
fixture is deterministically extended from a real sanitized log as permitted by T023:

- Source log: the first real replay in the local manifest (`derivedFrom` in `manifest.json`).
- Method: keep the original pre-turn header (players, team preview `poke` lines, lead switches, lead
  effects) verbatim, then append 320 synthetic turns. Each synthetic turn emits `|turn|N`, both
  active leads using `Splash` (a move with no effect), and `|upkeep`; finally `|win|PlayerA`.
- The stress log itself lives in the git-ignored `logs/` directory and is labelled
  `stressFixture: true` in `manifest.json` with the extension method recorded in `extension`.
- The headless tests also build the same 320-turn shape deterministically in code
  (`tests/coach/fixtures/stress.ts`), so the 300+ turn performance/virtualization checks run even
  when the local log directory is absent.

Tera coverage note: Gen 9 Monotype's `Terastal Clause` forbids Terastallization, so the downloaded
ladder logs contain no `-terastallize` line; Tera handling is covered by small synthetic fixtures in
`tests/coach/` instead.

## Local layout (not committed)

`tests/fixtures/battles/logs/` is git-ignored: it holds the locally downloaded, sanitized replay
logs (`<replay-id>.log`) and a `manifest.json` recording each replay's public id/URL, date,
rating, coverage tags, and sanitization summary. Only this README is committed from this
directory; sanitized logs stay on the developer's machine.

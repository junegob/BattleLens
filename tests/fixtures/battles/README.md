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

## Local layout (not committed)

`tests/fixtures/battles/logs/` is git-ignored: it holds the locally downloaded, sanitized replay
logs (`<replay-id>.log`) and a `manifest.json` recording each replay's public id/URL, date,
rating, coverage tags, and sanitization summary. Only this README is committed from this
directory; sanitized logs stay on the developer's machine.

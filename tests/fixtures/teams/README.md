# Team Fixtures

This directory holds Showdown-format team text fixtures for import/export golden tests and
validator parity checks.

## Provenance

Every fixture MUST record:

- Where the team came from (official Showdown team builder export, hand-authored legal team,
  or a documented test generator).
- The Monotype shared type represented (fixtures must span all 18 types in the final corpus).
- Any intentional illegality or edge case the fixture exercises, recorded next to the fixture.

## Sanitization

Fixtures MUST contain no personal account information, credentials, or private notes. Use
neutral team names. Showdown export text must remain exact so round-trip golden tests are
meaningful.

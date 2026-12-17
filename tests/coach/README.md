# Coach Tests

Headless fixture-driven tests for the shared dex wrapper, protocol stream parsing, battle-state
projection, coach rule families, card composition, and reference entries.

Tests run against the sanitized logs in `tests/fixtures/battles/` and must be deterministic. Every
registered rule id requires at least one positive fixture and one negative fixture. No test may
rely on network access or unrevealed opponent information.

# Teambuilder Tests

Golden import/export tests, set/stat calculation tests, Monotype eligibility tests, picker tests,
validation-flow tests, and team store persistence/draft tests.

Team fixtures live in `tests/fixtures/teams/` and use sanitized standard Showdown export text. A
local-preview validation result must never enable queueing; only a server-sourced acceptance does.

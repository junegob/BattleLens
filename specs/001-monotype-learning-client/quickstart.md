# Quickstart Validation Guide — ShowdownEnhanced Monotype Learning Client

**Feature**: `001-monotype-learning-client` | **Date**: 2026-12-17

Validation scenarios prove the feature works end-to-end without duplicating contracts/data model.
References: [plan.md](./plan.md), [data-model.md](./data-model.md), [contracts/](./contracts/).

## Prerequisites

- Windows 10/11 x64 with WebView2 runtime.
- Node 22 LTS, pnpm 10, Rust stable toolchain (with MSVC build tools for Tauri).
  Workstation status (checked 2026-12-17): Node v22.14.0, pnpm 10.34.9, WebView2 runtime
  159.0.4402.55 present; **Rust is not installed yet** (`rustc`/`cargo` absent, no `~/.cargo`) —
  install rustup + Visual Studio Build Tools (Desktop development with C++) before any
  `desktop/` work.
- Python/PowerShell not required beyond Windows defaults; optional local Pokémon Showdown server
  (for dev/practice integration tests) configured in the app’s local-server setting.
- Official account for manual ladder validation (registration on the official site is out of scope).
- Licensing: the project is AGPL-3.0 (`LICENSE` at repo root); vendored upstream files are
  AGPL-3.0 and complete source must be available with any distributed build. Release check:
  `LICENSE` present, `VENDOR.md` matches the vendored files, `@pkmn/*` MIT notices intact.

## Setup

```powershell
pnpm install
pnpm --filter @showdown-enhanced/coach build
pnpm --filter @showdown-enhanced/teambuilder test
pnpm typecheck
pnpm lint
pnpm test
cd desktop; cargo check; cargo clippy
```

Run the desktop app in dev mode:

```powershell
pnpm tauri dev
```

(Exact script names may be aliased in root `package.json`; `pnpm typecheck`, `pnpm lint`, `pnpm test`
are the required quality gates.)

## Validation Scenario 1 — Coach against recorded logs (no network)

1. Place ≥25 real Gen 9 Monotype battle logs (PII stripped) in `tests/fixtures/battles/`.
2. Run `pnpm test --filter coach` (or `pnpm test tests/coach`).
3. Expected:
   - Every opponent action yields a card; ≥95% are specific non-generic cards (SC-002).
   - Move cards include type, category, power when applicable, accuracy, priority, target,
     effectiveness, observable outcome; failure cards name immunity/ability immunity/Protect/miss/
     failure as reported (FR-017/018).
   - Ability/item/stat/field/status/switch/faint/end cards explain change and effect, ordered
     (FR-019–022); one summary sentence + expandable detail (FR-023); inferred claims visibly marked
     (FR-024).
   - Factual claims audit matches the log (SC-003); no unrevealed information appears (SC-009).
   - Unknown synthetic message produces a generic card with the raw message and does not crash or
     desync state (FR-028).
4. Open the app’s History viewer with a fixture log (or run the headless replay helper) and confirm
   the same cards appear grouped by turn offline.

## Validation Scenario 2 — Team builder offline (no sign-in, no network)

1. Launch app signed out/offline, open Team Builder.
2. Create a team, choose a shared type (e.g., Water), add six Pokémon with that type; verify ineligible
   species are filtered/flagged.
3. In the set editor: move picker shows only learnable moves; ability picker only legal abilities.
   Set EVs over 252/508 → editor prevents/flags; resulting stats update for level/nature/IVs.
4. Import a Showdown-format team text; verify sets load without loss. Export the text; round-trip
   `import(export(team))` is lossless; paste export into official Showdown client and confirm it
   parses unchanged.
5. Edit a set, then attempt to leave editor / close app → prompt; restart app → draft restored.
6. Create/duplicate/rename/delete teams; restart app → all changes persisted in human-readable files
   under app data (`teams/`).
7. Run `pnpm test --filter teambuilder` for golden round-trip over `tests/fixtures/teams/` (≥30 teams,
   all 18 types).

## Validation Scenario 3 — Legality parity with official validator

1. With a test account on a local Showdown server (or official server via explicit user action),
   validate fixture teams using the app’s Validate action.
2. Expected: verdict and rejection reasons match the official validator/server for the same sets
   (SC-005); label distinguishes local preview vs server verdict; a local-preview `accepted`
   ("Preview (not final)", `source: 'local-preview'`) never enables queueing — only server-sourced
   acceptance (`verdict === 'accepted' && source === 'server'`) does; rejected/unvalidated/error
   teams cannot queue (FR-034).
3. Confirm no automation: validation/queue and reconnects happen only after explicit clicks/key
   presses; the only automatic sign-in is the single launch-restore attempt for a saved session
   (FR-003, FR-048).

## Validation Scenario 4 — Sign-in, queue, and play a Monotype battle (manual / local server first)

1. Sign in with valid Showdown username/password. Confirm the session is restored on the next app
   launch by exactly one sign-in attempt using the stored credential (no retry on failure; if the
   server is unreachable the app shows disconnected and requires an explicit reconnect); sign out
   removes the stored credential from Windows Credential Manager and UI (FR-001–003).
2. Attempt sign-in with wrong password / unreachable server: plain-language error, password never
   echoed or logged (FR-002, scan app-data logs).
3. Select a validated team, join Gen 9 Monotype singles queue; confirm queued state; cancel before
   match (FR-007).
4. If Monotype format is unavailable, app says so and does not queue another format (FR-014).
5. On match: team preview shows both teams; arrange order/lead and confirm via keyboard (FR-008).
   Verify battle screen displays both actives’ species, HP bar+%, status, stat stages, revealed
   ability/item, Tera state; turn number, weather, terrain, hazards, screens, remaining members
   (FR-010); complete scrollable log (FR-011); timer and rejection messages in plain language (FR-009).
6. Choose legal moves/switches/forced replacement only via app controls; forfeit prompts confirmation
   (FR-012/015). Confirm coach cards appear within ~1 s of events (SC-004) and never advise/predict
   (SC-011 audit).
7. After battle ends, confirm result + reason, history entry stored (date, format, opponent, result,
   team used, full log) idempotently (no duplicates on reconnect/disconnect) (FR-013/039, SC-007).
   Queue again works.
8. Disconnect mid-battle: connection state shows disconnected/recovery action, no tight retry loop;
   reconnect only on demand. Login elsewhere concurrently: conflict explained, reconnect on demand
   (FR-004/005).

## Validation Scenario 5 — History and study

1. Complete battle → open History offline → entry opens with same coach cards grouped by turn;
   export log as standard Showdown text; delete entry / clear history with confirmation; teams and
   settings untouched (FR-040/041).
2. Open a saved team’s Study view: aggregated defensive/offensive type summaries match type chart;
   view is only reachable from team list/editor, never auto-surfaced in battle, contains no opponent/
   turn/recommendation content (FR-038, SC-011).

## Validation Scenario 6 — Tooltips, accessibility, privacy, compliance

1. Hover/focus any visible move, ability, item, status, weather, terrain, hazard, boost, type → reference
   card with name, description, key properties from shared dex (FR-026).
2. Keyboard-only pass over battle controls and tooltips: all operable, visible focus, text/symbols
   alongside colour, and text scaling with the Windows system text-size setting without clipping or
   losing access to controls (FR-045).
3. About screen shows pinned data version (FR-042); settings local-server option works against a
   locally run Showdown server; automated compliance scan finds zero non-Showdown hosts and zero
   credential strings in files/logs/exports (SC-008); `contracts/compliance-checklist.md` signed off
   with zero open findings (SC-012).
4. Launch timing check: usable main window within 3 s (SC-010); long battle fixture (300+ turns)
   stays responsive (controls respond within 1 s) without losing early cards.

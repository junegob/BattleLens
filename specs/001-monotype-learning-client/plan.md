# Implementation Plan: ShowdownEnhanced — Monotype Learning Client

**Branch**: `001-monotype-learning-client` | **Date**: 2026-12-17 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-monotype-learning-client/spec.md`

**Note**: This template is filled in by the `/speckit.plan` command; its definition describes the execution workflow.

## Summary

ShowdownEnhanced is a standalone Windows desktop client (Tauri v2 + WebView2, TypeScript/Preact UI)
that connects directly to the official Pokémon Showdown server to play the current Gen 9 Monotype
singles ladder. Its distinguishing feature is a deterministic, retrospective **coach**: every logged
battle event is turned into plain-language explanation cards (summary first, expandable detail,
marked inferences) with reference tooltips, grounded in the battle stream and pinned `@pkmn/*` data
— never advice, predictions, or automation. The first playable milestone bundles the official
Showdown **team builder**, vendored from `smogon/pokemon-showdown-client` (AGPL-3.0) with
Monotype additions, using Showdown's own text format and the server as legality authority. The
project itself is licensed AGPL-3.0 (Constitution Principle II).

Technical approach: a pnpm workspace with four packages mirroring the constitution's repository
layout (`coach/`, `teambuilder/`, `app/`, `desktop/`) plus `tests/fixtures/`. All game logic, protocol
parsing (`@pkmn/protocol`), battle-state tracking (`@pkmn/client`), dex access (pinned `@pkmn/dex`),
coach rules, and team data live in TypeScript; Rust is a thin capability shell (credential storage,
HTTP login request, local file persistence, single WebSocket bridge, opening links).

## Technical Context

**Language/Version**: TypeScript 6.x (pinned to the version compatible with vendored official client),
Node 22 LTS, pnpm 10 workspace; Rust stable (Tauri v2, edition 2021) for the thin desktop shell.

**Primary Dependencies**:
- `@pkmn/protocol@0.7.5` (MIT) — battle/room message parser and encoder.
- `@pkmn/client@0.7.5` (MIT) — battle state tracker (species, HP, boosts, status, field, revealed info).
- `@pkmn/dex@0.11.3` (MIT) — Gen 9 game data (species, moves, abilities, items, learnsets, type
  chart); single source for both coach and team builder via `coach/src/dex/`. Note: it carries no
  format definitions or validator.
- `@pkmn/sim@0.11.3` (MIT) — format definitions (`gen9monotype`, i.e. `[Gen 9] Monotype`, with
  its rulesets and banlist) and the local preview `TeamValidator`. Its bundled snapshot may lag
  the live server's bans; local preview is advisory only and the server verdict wins.
- `@pkmn/img@0.3.6` (MIT) — sprite/icon URL resolution.
- `wss://sim3.psim.us/showdown/websocket` (verified reachable 2026-12-17, returns `|challstr|`)
  + `POST https://play.pokemonshowdown.com/api/login` with `name`, `pass`, `challstr`
  (documented in `PROTOCOL.md`; verified live 2026-12-17). The upstream client instead posts
  `act=login` to `/~~showdown/action.php`; the login response shape is verified in M0.
- Tauri v2 (`@tauri-apps/api@2.x`): `keyring` crate (Windows Credential Manager), `reqwest` (login
  POST only), local app-data files, single WebSocket connection bridge (to set an honest `User-Agent`
  and client identifier), `opener` for links.
- Frontend: `preact@10.29.x` (matching the official client's `^10.29.2`) and `esbuild@0.28.x`
  (this project's bundler choice; upstream at the pinned commit uses Vite 8) so vendored
  teambuilder modules stay copy-compatible.
- Testing: `vitest@5.x` (unit, component, fixture/golden tests), `tsc --noEmit`, ESLint/Prettier,
  `cargo check`/`clippy` for the shell.

**Storage**:
- Teams: human-readable Showdown-format text + JSON metadata under the app-data directory
  (`teams/*.txt`, `teams/index.json`), with draft state autosaved.
- Battle history: `history/index.json` + `history/logs/<id>.log` (raw Showdown log).
- Settings: `settings.json`.
- Credentials: Windows Credential Manager only (via Rust `keyring`); never in files/logs/exports.
- No database server.

**Testing**:
- Vitest for coach rules (test-first on recorded Monotype fixtures), protocol parser edge cases,
  team import/export golden tests, EV/stat calculator, store logic.
- Fixture corpus `tests/fixtures/battles/` (≥25 real Gen 9 Monotype logs, PII stripped) and
  `tests/fixtures/teams/` (≥30 teams across all 18 types).
- Component tests for coach feed, tooltips, battle controls (keyboard accessibility).
- Golden/integration check: local preview via `@pkmn/sim`'s `TeamValidator`; authoritative
  validation through the local Showdown server's validator; live smoke test on local server and
  manual ladder check on official server.
- Compliance audit script/test: no non-Showdown hosts configured, no credential material in files.

**Target Platform**: Windows 10/11 x64 with WebView2 runtime; official server by default, optionally
a locally configured Showdown dev server (explicit setting).

**Project Type**: desktop-app (Tauri v2 shell + TypeScript/Preact frontend).

**Performance Goals**:
- Coach card rendered within 1 second of triggering server message for 95% of events (SC-004).
- Coach event-batch processing (`pushServerMessage` for one server message batch) completes in
  under 100 ms (contracts/coach-api.md guarantee 8; measured in T025, T084).
- Usable main window within 3 seconds of launch (SC-010).
- 300+ turn battles remain responsive: controls respond within 1 second and the virtualized feed
  keeps early turn cards (spec Edge Cases; tasks T023, T027, T084).

**Constraints**:
- Strictly retrospective coach: no recommendations, predictions, damage/speed calculations for
  unchosen actions, win probabilities, unrevealed-set predictions, team-preview inference, or threat
  alerts (FR-025a, SC-011). `@smogon/calc` is deliberately not a dependency (no damage calculator in
  the app); static type effectiveness and stat multipliers come from dex data.
- No hidden-information leakage: only data revealed in the player's own battle stream (FR-025).
- No automation: all server actions triggered by explicit user input; only connection/login upkeep
  is automatic (FR-015, FR-048).
- Deterministic explanations: templates + pinned data, no AI at runtime.
- Fully offline team builder and history; only Showdown endpoints (or configured local server).
- English UI/rules text; Windows locale for dates/numbers; keyboard-operable, color-independent.
- WebView remote content is limited to official Showdown image endpoints for sprites/icons (via
  `@pkmn/img`, CSP allowlist naming only those hosts) and Showdown's own login page as a fallback;
  no remote scripts, styles, or frames (Constitution Platform Constraints, FR-053).
- Vendored team builder tracked in `teambuilder/vendor/VENDOR.md` (AGPL-3.0 licence, pinned commit
  1926a241109d15260626dbdb1aa3dd6edc976a54); project licensed AGPL-3.0 with source availability
  for distributed builds.

**Scale/Scope**: ~10–12 main views (sign-in/connection, main lobby/queue, battle, coach feed,
team list, team editor, import/export, team study, history list, history viewer, settings/about),
1 format (Gen 9 Monotype singles), 1–6 Pokémon per team, 22 registered coach rule ids across 11
rule-family modules (canonical manifest in `contracts/coach-api.md`; adding a rule id requires
updating the manifest and its positive/negative fixtures).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate | Status | Notes |
|---|---|---|---|
| I. Explain Only What Happened; Never Advise or Play | Coach is retrospective-only; no forward-looking/decision-support outputs; inference marked; deterministic; no hidden info; human-only controls | PASS | Architecture has a single coach pipeline fed only by observed `BattleEvent`s; rule templates have no access to "what if" state; explicit inference marker field on every card claim; no automation commands exist in the protocol layer except connect/login upkeep. |
| II. Upstream Truth, Vendored Fidelity | Pinned `@pkmn/*` (data `@pkmn/dex`, formats/validator `@pkmn/sim`); project licensed AGPL-3.0; teambuilder vendored from AGPL-3.0 official client with `VENDOR.md`; single shared dex source; Showdown text import/export; server is legality authority | PASS | Root `LICENSE` is AGPL-3.0; `VENDOR.md` records the AGPL-3.0 upstream licence per file; source availability is a release gate. `coach/src/dex/` is the only data-access module (formats sourced from `@pkmn/sim`); teambuilder imports it; no hand-typed game data; local preview is advisory and server verdict wins. |
| III. Desktop, Local, Private by Default | Tauri v2 WebView2 shell; local human-readable storage; no telemetry; credentials in Windows Credential Manager only | PASS | Rust capability layer limited to keyring, login POST, file storage, single WebSocket bridge, link opening. |
| IV. Respect the Official Server | Documented protocol only; honest identity; backoff; user-surfaced disconnects; official default + configurable local server | PASS | Single connection, explicit reconnect action, no retry loops; client name/version in User-Agent / handshake where protocol allows. |
| V. Test-First on Real Battle Logs | Real Monotype fixture corpus; rule TDD with positive/negative fixtures for **every registered rule** (not merely each rule family); golden import/export tests; graceful degradation | PASS | Fixture corpus and per-rule (positive + negative) fixture requirement are part of the task breakdown (T024, T038) and quickstart. |
| VI. Radical Simplicity (YAGNI) | Prefer `@pkmn/*` and vendored code; no engine/parser/dex rewrite; Rust thin; deletion preferred | PASS | No custom engine or parser; single format only; only one WebSocket bridge abstraction required for identity/UA. |
| VII. Showdown Compliance | No cheating/automation; moderation obeyed; one identity/session; no harvesting; assets attributed; compliance checklist committed | PASS | `contracts/compliance-checklist.md` is a required deliverable; every server-touching feature maps to it; conservative default. |

**Gate result**: PASS. Complexity Tracking records four decisions: the Rust WebSocket bridge, the
shared dex via the coach package, the Rust login request, and the `@pkmn/sim` runtime dependency.

## Project Structure

### Documentation (this feature)

```text
specs/001-monotype-learning-client/
├── plan.md              # This file (/speckit.plan command output)
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output
└── tasks.md             # Phase 2 output (/speckit.tasks command - NOT created by /speckit.plan)
```

### Source Code (repository root)

```text
coach/
├── package.json                     # @showdown-enhanced/coach, exports core + ./dex
├── src/
│   ├── dex/                         # single shared data access (@pkmn/dex game data; @pkmn/sim formats + validator)
│   ├── protocol/
│   │   ├── types.ts                 # BattleEvent, SideRef, and shared protocol/battle types
│   │   ├── stream.ts                # parse server stream via @pkmn/protocol
│   │   └── battle-tracker.ts        # @pkmn/client wrapper, revealed-info projection
│   ├── rules/                       # deterministic rule families (moves, abilities, items, field, status, ...)
│   │   ├── registry.ts              # ordered rule dispatch
│   │   ├── move.ts, ability.ts, item.ts, field.ts, status.ts, boost.ts,
│   │   ├── switch.ts, faint.ts, turn.ts, end.ts, generic.ts
│   ├── cards/
│   │   ├── types.ts                 # CoachCard, CardClaim, Inference marker
│   │   └── compose.ts               # summary-first composition, expandable detail
│   ├── reference/
│   │   └── entries.ts               # Reference Entry builder (tooltips)
│   ├── study/
│   │   └── team-study.ts            # static own-team type aggregation
│   ├── replay.ts                    # headless fixture replay helper
│   └── index.ts
└── tests/                           # or root tests/ (see below)

teambuilder/
├── package.json                     # @showdown-enhanced/teambuilder
├── vendor/                          # unmodified vendored official client modules (AGPL-3.0)
│   ├── VENDOR.md                    # repo, commit, AGPL-3.0 licence, file list, local modifications
│   ├── LICENSE
│   ├── battle-dex.ts                # upstream BattleDex wrapper adapted via shim to coach/src/dex
│   ├── teams.ts                     # Showdown team text import/export
│   ├── random-team.ts / sets logic  # set editor data helpers used by the builder
│   └── ...
├── src/
│   ├── vendor-shims/                # additive shims wiring vendored imports to coach/src/dex
│   ├── teams.ts                     # Showdown text import/export (vendored parser/serializer)
│   ├── pickers.ts                   # search/browse species, moves, abilities, items
│   ├── monotype.ts                  # shared-type selection, eligibility (primary/secondary)
│   ├── set-editor.ts                # EV/IV/nature/stat computation, limits
│   ├── validation.ts                # local preview + server validator request flow
│   └── store.ts                     # team CRUD, drafts, persistence via app storage
└── tests/

app/
├── package.json                     # @showdown-enhanced/app (Preact UI, built with esbuild)
├── index.html
├── src/
│   ├── main.tsx
│   ├── state/                       # store (signals/reducer) for session, battle, teams, history
│   ├── net/                         # Tauri command calls: ws-bridge event stream, login
│   ├── screens/
│   │   ├── SignIn.tsx
│   │   ├── Lobby.tsx                # queue / cancel / format availability
│   │   ├── Battle.tsx               # controls, field, team preview, timer, log
│   │   ├── CoachFeed.tsx            # turn-grouped cards, hide/reopen
│   │   ├── TeamList.tsx
│   │   ├── TeamEditor.tsx           # vendored editor shell + Monotype type selector
│   │   ├── TeamStudy.tsx
│   │   ├── HistoryList.tsx
│   │   ├── HistoryViewer.tsx        # offline replay with coach cards grouped by turn
│   │   └── SettingsAbout.tsx        # local server, data version, compliance info
│   ├── components/                  # Tooltip/ReferenceCard, FieldBar, MonPanel, TypeBadge, ...
│   └── styles/
└── tests/

desktop/
├── Cargo.toml
├── tauri.conf.json                  # v2, WebView2, CSP, capability scopes
├── build.rs
├── capabilities/default.json
├── icons/
└── src/
    ├── main.rs
    └── commands/
        ├── credentials.rs           # Windows Credential Manager store/get/clear
        ├── login.rs                 # POST /api/login with honest User-Agent; returns assertion/error
        ├── ws.rs                    # single WebSocket session bridge (connect/send/close), no auto-retry
        ├── storage.rs               # app-data read/write/list/delete for teams/history/settings
        └── links.rs                 # open official URLs (rules, account page)

tests/
├── fixtures/
│   ├── battles/                     # ≥25 real Gen 9 Monotype logs (PII stripped)
│   └── teams/                       # ≥30 teams across all 18 types
├── coach/                           # fixture-driven rule tests (positive + negative)
├── teambuilder/                     # import/export golden tests, EV/stat tests
├── app/                             # component/accessibility tests
└── compliance/                      # host allowlist, no-secrets scan, checklist checks

docs/
├── compliance-checklist.md          # mapped to Showdown rules & protocol (FR-052), mirrored in specs contracts
├── protocol-notes.md                # verified M0 protocol details (login, team upload, /utm, handshake)
├── usability-validation.md          # SC-006 rubric and novice validation results
└── screenshots/                     # per-screen state screenshots for UI changes

package.json                         # pnpm workspace root scripts
pnpm-workspace.yaml
tsconfig.base.json
```

**Structure Decision**: The four first-level packages follow the constitution's mandated repository
layout exactly. `coach/` is pure TypeScript (no DOM/UI imports) so rules and protocol tracking are
testable headlessly against fixtures; `app/` consumes it. `teambuilder/` vendors upstream modules in
`vendor/` with additive shims in `src/`; both coach and teambuilder import the one dex module at
`coach/src/dex/`. `desktop/` holds only capability commands. `tests/` holds the cross-cutting fixture
corpus and compliance checks used by all packages.

## Complexity Tracking

| Decision | Why Needed | Simpler Alternative Rejected Because | Ongoing Cost |
|---|---|---|---|
| Rust WebSocket bridge in `desktop/src/commands/ws.rs` (instead of browser `WebSocket` in WebView) | The app must identify itself honestly (client name/version/User-Agent, FR-048) and hold exactly one connection with user-controlled reconnect (FR-004); WebView `WebSocket` cannot set a custom `User-Agent` and gives weaker lifecycle control. | Browser `WebSocket` directly in the frontend: simpler, but cannot set the `User-Agent` header, weakening honest identification and the compliance audit; and makes single-connection/backoff enforcement rely on UI code. | Must serialize WS events over Tauri IPC (~small overhead, well within the 1s card budget) and keep one reconnect owner; protocol parsing still lives in TypeScript per Principle VI. |
| Thin shared dex wrapper `coach/src/dex/` imported by `teambuilder/` | Principle II requires one dex source shared by coach and builder; avoids a new Workspace package (YAGNI). | A fifth `shared/` package: extra package/config churn for one small module; or duplicating dex wrappers: prohibited by Principle II. | Teambuilder depends on the coach package's `./dex` export subpath; any dex wrapper change affects both (intended). |
| Rust `login.rs` HTTP request instead of WebView `fetch` | Avoids WebView CORS restrictions on the login endpoint and lets the request carry the honest `User-Agent`; keeps password out of WebView network logs. | Frontend `fetch`: likely blocked by CORS and harder to guarantee no credentials in webview devtools/logs. | Login errors must be mapped to plain-language messages in Rust/TS boundary. |
| `@pkmn/sim@0.11.3` as a runtime dependency (formats + `TeamValidator`) alongside `@pkmn/dex` | `@pkmn/dex` contains no format definitions or validator (verified 0.11.3); availability of `gen9monotype` (FR-014), ruleset/banlist data, and local preview parity (FR-034) need `@pkmn/sim`, whose `config/formats.js` carries `[Gen 9] Monotype`. | Hand-copying format rules (prohibited by Principle II); reimplementing validation (diverges from official); relying only on the server (breaks offline preview and format-availability check). | Larger frontend bundle and a second pinned data snapshot that may lag the live server's banlist; mitigated by treating local preview as advisory and keeping server verdict authoritative. Bundle budget re-checked at implementation. |

## Post-Design Constitution Re-check

After producing `research.md`, `data-model.md`, `contracts/`, and `quickstart.md`, all gates remain
PASS: coach contract only exposes observed-event inputs; shared dex is single-sourced; all server
interaction is confined to user-triggered commands plus connect/login; fixtures and compliance
checklist are defined in the validation guide.

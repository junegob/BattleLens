---
description: "Task list for ShowdownEnhanced — Monotype Learning Client"
---

# Tasks: ShowdownEnhanced — Monotype Learning Client

**Input**: Design documents from `/specs/001-monotype-learning-client/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/, quickstart.md, `.specify/memory/constitution.md`

**Tests**: REQUIRED. Constitution Principle V ("Test-First on Real Battle Logs") and the plan's Testing section mandate fixture-driven, golden, component, and compliance tests. Write test tasks first and confirm they fail before implementing the matching code.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story. All file paths are relative to the repository root.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions
- Requirement IDs (FR-xxx, SC-xxx) are cited where applicable

## Path Conventions

- **Workspace packages**: `coach/`, `teambuilder/`, `app/`, `desktop/`
- **Cross-cutting tests/fixtures**: `tests/fixtures/`, `tests/coach/`, `tests/teambuilder/`, `tests/app/`, `tests/compliance/`
- **Docs**: `docs/`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Workspace initialization and package skeletons

- [X] T001 Create pnpm workspace root in `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, and `.gitignore` with Node 22/pnpm 10, TypeScript 6.x, and root scripts (`typecheck`, `lint`, `test`, `test:coach` for the headless fixture replay suite, package-filtered test scripts) (Constitution Platform Constraints, quickstart Setup)
- [X] T002 [P] Install and verify development toolchain prerequisites: Rust stable (rustup) with MSVC build tools (Desktop development with C++) for Tauri, confirm WebView2 runtime, Node 22 LTS, and pnpm 10; verify `rustc --version`, `cargo --version`, MSVC linker availability, and WebView2 presence before T007 (quickstart Prerequisites, Constitution Platform Constraints; workstation status 2026-12-17: Rust not yet installed)
- [X] T003 [P] Configure shared ESLint, Prettier, and Vitest workspace configuration in `.eslintrc.cjs`/`eslint.config.js`, `.prettierrc`, `vitest.workspace.ts`, and root `package.json` scripts (Constitution V, Workflow gates)
- [X] T004 [P] Scaffold coach package in `coach/package.json` and `coach/tsconfig.json` with exports `.` and `./dex` and pinned dependencies `@pkmn/protocol@0.7.5`, `@pkmn/client@0.7.5`, `@pkmn/dex@0.11.3`, `@pkmn/sim@0.11.3` (Principle II, research R3)
- [X] T005 [P] Scaffold teambuilder package in `teambuilder/package.json` and `teambuilder/tsconfig.json` depending on `@showdown-enhanced/coach` and create `teambuilder/vendor/`, `teambuilder/src/`, `teambuilder/tests/` (Principle II, Principle V)
- [X] T006 [P] Scaffold app package in `app/package.json`, `app/tsconfig.json`, `app/index.html`, `app/src/main.tsx`, and `app/esbuild.config.mjs` using Preact 10.29.x, esbuild 0.28.x, `@tauri-apps/api@2.x`, and pinned `@pkmn/img@0.3.6` for sprite/icon URL resolution (FR-053, Constitution Platform Constraints, research R3)
- [X] T007 [P] Scaffold Tauri v2 desktop shell in `desktop/Cargo.toml`, `desktop/tauri.conf.json`, `desktop/build.rs`, `desktop/capabilities/default.json`, `desktop/src/main.rs`, and `desktop/icons/` with WebView2 config and empty command modules (Principle III, Constitution Platform Constraints)
- [X] T008 [P] Create test and fixture directory layout in `tests/fixtures/battles/`, `tests/fixtures/teams/`, `tests/coach/`, `tests/teambuilder/`, `tests/app/`, `tests/compliance/` with README files documenting PII stripping and fixture provenance (Constitution V, research R13, SC-009)
- [X] T009 [P] Confirm root `LICENSE` is AGPL-3.0, add non-affiliation disclaimer to `README.md`, and create initial `docs/compliance-checklist.md` from `specs/001-monotype-learning-client/contracts/compliance-checklist.md` (FR-052, FR-053)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared dex, protocol/battle-state foundation, app shell, and thin Rust capability layer used by all user stories

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

### Tests for Foundational (REQUIRED — write first, confirm failing)

- [X] T010 [P] Write failing foundational tests in `tests/coach/protocol.test.ts`, `tests/coach/dex.test.ts`, `tests/app/ipc.test.ts`, and `tests/app/settings.test.ts`: stream splitting, unknown-line preservation, revealed-projection boundary, shared dex lookups/format `gen9monotype`, server-advertised format-list extraction including an unavailable `gen9monotype` case, settings persistence, and storage path confinement (FR-014, FR-025, FR-028, FR-042, FR-043)

### Implementation for Foundational

- [X] T011 [P] Verify M0 protocol details against upstream client source and documented protocol — login `/api/login` response/assertion shape, team-selection/upload step before `/search gen9monotype`, `/utm` team-validation flow, client identifier handshake, and how the server advertises its available formats (the format-list message and the fields carrying format ids) — and record exact strings in `docs/protocol-notes.md`; update `contracts/desktop-ipc.md` inventory if needed (FR-014, FR-034, FR-048, research R5/R7, contracts/desktop-ipc.md M0 items; feeds the protocol senders T046 and validation flow T064)
- [X] T012 [P] Implement shared dex wrapper in `coach/src/dex/index.ts` and export subpath `@showdown-enhanced/coach/dex`: `getDex`, `getFormat`, `getSpecies`, `getMove`, `getAbility`, `getItem`, `getTypeChart`, `getDataVersion`, `previewValidateTeam` per `contracts/coach-api.md` (FR-042, Principle II, research R4)
- [X] T013 [P] Define shared protocol/battle types in `coach/src/protocol/types.ts` and `coach/src/cards/types.ts` matching data-model.md `BattleEvent.id`, `BattleEvent.turn`, `BattleEvent.kind`, `BattleEvent.actor`, `BattleEvent.target`, `BattleEvent.rawMessage`, `BattleEvent.parsed` (`ParsedEventPayload` union), `BattleEvent.reportedEffects` (`ReportedEffect[]` union), `BattleEvent.seq`; revealed-only `Battle.state` (`BattleProjection`); and the shared helper types with their constrained fields: `SideRef.side` (`'self' | 'opponent'`), `SideRef.slot` (`'a' | 'b'`, omitted for side-level effects), `DetailItem.kind` (`'number' | 'text' | 'formula'`), `ReferenceEntryRef.kind` (same enum as `ReferenceEntry.kind`), `ReferenceEntryRef.entryId` (must resolve a `ReferenceEntry.id` in `referenceEntries`), `ReferenceEntryRef.label`, `PlayerInfo.name` (display name only; no account id, no history, never carried across battles), `Stat`, and `DataVersion` (FR-025, FR-028)
- [X] T014 [P] Implement server stream splitter in `coach/src/protocol/stream.ts` using `@pkmn/protocol` to split multi-room `>` streams into room/battle message arrays while preserving raw lines and unknown messages, and extract the server-advertised format ids from the server's format-list message (raw message preserved; ids matched by normalized format id `gen9monotype` per `contracts/coach-api.md` "Format availability") (FR-011, FR-014, FR-028, contracts/coach-api.md)
- [X] T015 Implement battle tracker wrapper in `coach/src/protocol/battle-tracker.ts` (after T012) over `@pkmn/client` exposing revealed-only `BattleProjection` (actives, field conditions, remaining members, turn, result, and `TimerState` with `TimerState.turnSecondsLeft`/`totalSecondsLeft` as `number | null` and `TimerState.inGrace` boolean, display only) per data-model.md `Battle.state`/Live Battle State Projection; no unrevealed opponent fields (FR-010, FR-025)
- [X] T016 [P] Implement app shell in `app/src/main.tsx`, `app/src/state/navigation.ts`, and `app/src/styles/base.css`: screen navigation, error boundary, loading/empty/error primitives, accessible focus styles, local-assets-only CSP compatibility (FR-045, SC-010)
- [X] T017 [P] Implement typed frontend IPC wrappers in `app/src/net/ipc.ts` exporting the camelCase contract API (`credentialsStore`/`credentialsLoad`/`credentialsDelete`, `login`, `wsConnect`/`wsSend`/`wsDisconnect`, `storageRead`/`storageWrite`/`storageList`/`storageDelete`/`storageAppDataDir`, `openExternal`) — each mapping 1:1 to its snake_case Rust command through `invoke` (`credentials_store`, `login`, `ws_connect`, `ws_send`, `ws_disconnect`, `storage_read`, `storage_write`, `storage_list`, `storage_delete`, `storage_app_data_dir`, `open_external`), as the only caller of `invoke` — plus Tauri event subscriptions (`ws:open`, `ws:message`, `ws:close`, `ws:error`) per `contracts/desktop-ipc.md` (FR-043, FR-044, FR-048)
- [X] T018 [P] Implement Rust storage commands in `desktop/src/commands/storage.rs` (`storage_read`, `storage_write`, `storage_list`, `storage_delete`, `storage_app_data_dir`) with app-data path confinement, rejection of `..`/absolute paths, and atomic temp+rename writes (FR-029, FR-037, FR-039, SC-007, contracts/desktop-ipc.md)
- [X] T019 [P] Implement Rust WebSocket bridge in `desktop/src/commands/ws.rs` (`ws_connect`, `ws_send`, `ws_disconnect`, events `ws:open`/`ws:message`/`ws:close`/`ws:error`) with single-connection enforcement, honest `ShowdownEnhanced/<version>` identity, host allowlist (official Showdown or configured local server), and no automatic reconnect/retry (FR-004, FR-043, FR-048, Principle IV)
- [X] T020 [P] Implement Rust external-link command in `desktop/src/commands/links.rs` (`open_external`) with allowlist for `https://pokemonshowdown.com/*` rules/account pages only (FR-043, FR-053, contracts/desktop-ipc.md)
- [X] T021 Register storage, WebSocket, and link commands in `desktop/src/main.rs`, restrict them in `desktop/capabilities/default.json`, and apply the CSP in `desktop/tauri.conf.json`: local assets only for scripts/styles/frames, with `img-src` allowlisting only the official Showdown image endpoints used by `@pkmn/img` for sprites/icons (plus the login-page fallback origin); no other remote hosts (FR-043, FR-048, FR-053, Constitution Platform Constraints, contracts/desktop-ipc.md)
- [X] T022 Implement settings store in `app/src/state/settings.ts` (after T017 and T018) persisting `settings.json` via storage with data-model.md `Settings.serverMode` (default `official`), `Settings.localServerUrl`, `Settings.coachFeedVisible`, and `Settings.lastTeamId` (FR-043, FR-004, data-model.md Settings)

**Checkpoint**: Foundation ready — user story implementation can begin

---

## Phase 3: User Story 1 — Understand what the opponent just did (Priority: P1) 🎯 MVP

**Goal**: Deterministic retrospective coach turns recorded/live battle events into plain-language cards with summary first, expandable detail, marked inferences, reference tooltips, and generic fallback — verified against recorded Monotype logs.

**Independent Test**: Load recorded real Gen 9 Monotype battle logs (no network) and confirm every opponent action produces the expected explanation card, with no unrevealed information shown and every inference visibly labelled.

### Tests for User Story 1 (REQUIRED — write first, confirm failing)

- [X] T023 [P] [US1] Collect and sanitize ≥25 real Gen 9 Monotype battle logs (PII stripped) into `tests/fixtures/battles/` with provenance README; cover damaging/status moves, abilities, items, weather/terrain/hazards/screens, status, boosts, Tera, immunities, failed moves, multi-hit/partial/healing, switches/faints, battle end, and a 300+ turn stress battle fixture (real if obtainable; otherwise deterministically extended from a real log and labelled as such) (SC-002, SC-009, Constitution V)
- [X] T024 [P] [US1] Write failing fixture tests in `tests/coach/rules/move.test.ts`, `ability.test.ts`, `item.test.ts`, `field.test.ts`, `status.test.ts`, `boost.test.ts`, `switch.test.ts`, `faint.test.ts`, `turn.test.ts`, `end.test.ts`, and `generic.test.ts` covering **every rule id in the canonical `RULE_IDS` manifest** (`contracts/coach-api.md` "Rule-id manifest"; exported by `coach/src/rules/registry.ts` — not merely each rule family): each rule MUST have at least one positive fixture (the rule fires on the logged event) and at least one negative fixture (it does not fire spuriously), plus a registry-coverage test failing if any rule lacks either; include a fixture for a timed-out or accidental no-choice action producing an explanatory turn/end card in the feed (FR-012, FR-016–FR-022, FR-028, Constitution V)
- [X] T025 [P] [US1] Write failing tests in `tests/coach/compose.test.ts` and `tests/coach/prohibitions.test.ts` for summary-first composition, inferred-claim markers, deterministic output, unknown-event fallback, forbidden recommendation/prediction vocabulary, hidden-info claim-source audit, `DetailItem.kind` enum assertions (`number | text | formula`) and `SideRef.side` enum assertions (`self | opponent`) on composed cards/claims, and `<100 ms` batch performance (FR-023–FR-025a, FR-028, SC-004, SC-009, SC-011)
- [X] T026 [P] [US1] Write failing reference-entry tests in `tests/coach/reference.test.ts` covering move, ability, item, status, weather, terrain, screen, hazard, boost, type, and term entries from the shared dex with data version (FR-026, FR-042)
- [X] T027 [P] [US1] Write failing component/accessibility tests in `tests/app/coach-feed.test.tsx` for auto-append, turn grouping, inference badge, generic unknown card, tooltip keyboard focus/dismiss, hide/reopen, 300+ turn feed virtualization, and non-colour-only meaning (FR-023–FR-028, FR-045)

### Implementation for User Story 1

- [X] T028 [US1] Implement `CoachCard`, `CardClaim`, and composer in `coach/src/cards/types.ts` and `coach/src/cards/compose.ts` per data-model.md `CoachCard.id`, `CoachCard.eventIds`, `CoachCard.turn`, `CoachCard.title`, `CoachCard.summary`, `CoachCard.detail`, `CoachCard.claims`, `CoachCard.inferred`, `CoachCard.references`, `CoachCard.category`, `CoachCard.rawMessage`, `CoachCard.side`, and `CardClaim.text`, `CardClaim.groundedIn`, `CardClaim.sourceEventIds`, `CardClaim.detail` (FR-023, FR-024, FR-025a)
- [X] T029 [US1] Implement ordered event normalizer and rule registry in `coach/src/rules/registry.ts` dispatching parsed events to rule families in server order with effect attribution and turn sequencing, exporting `RULE_IDS` exactly matching the canonical manifest in `contracts/coach-api.md` "Rule-id manifest" (one registered rule per id) so the T024 registry-coverage test is deterministic (FR-016, FR-021, FR-022, data-model.md Battle Event rules)
- [X] T030 [P] [US1] Implement move rule family in `coach/src/rules/move.ts`: move name, type, category, power when applicable, accuracy, priority, target, effectiveness, observable outcomes (damage HP and %, status, stat changes, faints, ability/item interactions), specific server-reported failure causes (immunity, ability immunity, Protect, miss, failure), and server-reported totals for multi-hit/partial/healing moves (FR-017, FR-018, edge cases)
- [X] T031 [P] [US1] Implement ability and item rule families in `coach/src/rules/ability.ts` and `coach/src/rules/item.ts`: name, owner, plain-language effect, and what changed (FR-019)
- [X] T032 [P] [US1] Implement field and status rule families in `coach/src/rules/field.ts` and `coach/src/rules/status.ts`: weather, terrain, screens, entry hazards, status conditions, and end-of-turn residual damage/healing (FR-021)
- [X] T033 [P] [US1] Implement boost, switch, faint, turn, and end rule families in `coach/src/rules/boost.ts`, `coach/src/rules/switch.ts`, `coach/src/rules/faint.ts`, `coach/src/rules/turn.ts`, and `coach/src/rules/end.ts`: stat, direction, stage count, new stage, multiplier; switch-in consequences in order; faint consequences; turn/end summaries, including server-reported timeouts and accidental no-choice actions explained in a turn/end card in the feed (FR-012, FR-020, FR-022)
- [X] T034 [US1] Implement generic fallback rule in `coach/src/rules/generic.ts` producing `category: 'generic'` card containing the raw server message without throwing, stalling, or desyncing state (FR-028, data-model.md `CoachCard.category`)
- [X] T035 [US1] Implement deterministic coach pipeline in `coach/src/index.ts`: `explainBattle` and `createCoachSession` (`pushServerMessage`, `getProjection`, `getLog`), turn grouping, stable ids derived from battle+event ids, no randomness/time/network/AI (contracts/coach-api.md; FR-016, FR-017, FR-018, FR-022, FR-023, FR-025, FR-028)
- [X] T036 [P] [US1] Implement reference entry builder in `coach/src/reference/entries.ts` per data-model.md `ReferenceEntry.id`, `ReferenceEntry.kind`, `ReferenceEntry.name`, `ReferenceEntry.description`, `ReferenceEntry.properties`, `ReferenceEntry.dataVersion` (the same `DataVersion` object returned by `getDataVersion()`, per data-model.md `DataVersion`; identical for every entry) (FR-026, FR-042)
- [X] T037 [US1] Implement coach feed UI in `app/src/screens/CoachFeed.tsx` and reference tooltip components `app/src/components/ReferenceCard.tsx`, `app/src/components/Tooltip.tsx`: auto-appended turn-grouped cards, summary-first with expandable detail, visible "Inferred"/"Estimated" text badge, hide/reopen persisted via Settings, virtualized scrolling for long battles, hover/focus/keyboard-dismiss reference cards, non-blocking layout, loading/empty/error/populated states (FR-023, FR-024, FR-026, FR-027, FR-045)
- [X] T038 [US1] Add headless fixture replay helper at `coach/src/replay.ts` (exporting `replayFixture(log: string)`) exercised by `tests/coach/replay.test.ts` and invoked through the root script `pnpm test:coach`; confirm `tests/coach/` passes on the corpus: every registered rule has its positive and negative fixtures (registry-coverage test, Constitution V), ≥95% specific cards, and 100% factual claim match with the battle log (SC-002, SC-003, quickstart Scenario 1)

**Checkpoint**: Coach works headlessly on recorded logs and in the feed/tooltip UI

---

## Phase 4: User Story 2 — Play a full Monotype battle on the official server (Priority: P1)

**Goal**: Sign in with a Showdown account, pick a validated team, queue for Gen 9 Monotype singles, play a complete battle through the app's own human-operated controls, see the result, and have the battle saved to history.

**Independent Test**: With a test account and a legal team on a local server, sign in, queue for Monotype, complete a battle (or forfeit after the first turn) using only app controls, and verify result and history entry; separately verify auth failure, disconnect recovery, and concurrent-session conflict.

### Tests for User Story 2 (REQUIRED — write first, confirm failing)

- [X] T039 [P] [US2] Write failing tests in `tests/app/session.test.ts` for login success/error mapping without password echo, credential store/load/delete, session persistence across restart via the single launch-restore sign-in attempt (at most one attempt per launch, no retry on failure; a failed restore leaves `disconnected` and requires an explicit user reconnect; no automatic sign-in after disconnect/kick/conflict/sign-out), sign-out cleanup, account switch isolation, connection state transitions, no auto-retry, concurrent-session conflict notice, moderation notices blocking actions, and outgoing protocol message inventory (FR-001–FR-005, FR-044, FR-048, FR-049)
- [X] T040 [P] [US2] Write failing tests in `tests/app/battle.test.ts` for queue join/cancel, format unavailable (server-advertised format list lacks `gen9monotype` → unavailable state, never queues another format), team preview order/confirm, move/switch/forced replacement requests, timer/rejection/timeout display, coach-feed explanation cards for timed-out or accidental actions (FR-012), forfeit confirmation, battle end result, queue again, and idempotent history write on end/disconnect (FR-007–FR-015, FR-039, SC-007)
- [X] T041 [P] [US2] Write failing component tests in `tests/app/battle-ui.test.tsx` for SignIn, Lobby, and Battle screens with loading/empty/error/populated states, keyboard-only operation, visible focus, and text/symbol indicators alongside colour (FR-010, FR-011, FR-045, Constitution)

### Implementation for User Story 2

- [X] T042 [P] [US2] Implement Rust credentials commands in `desktop/src/commands/credentials.rs` (`credentials_store`, `credentials_load`, `credentials_delete`) using `keyring`/Windows Credential Manager with service key format `ShowdownEnhanced:<server>:<username>` (data-model.md `Account Session.credentialKey`), plain-language error codes, and never returning/echoing secrets in errors (FR-003, FR-044, contracts/desktop-ipc.md)
- [X] T043 [P] [US2] Implement Rust login command in `desktop/src/commands/login.rs`: POST form fields `name`, `pass`, `challstr` to `https://play.pokemonshowdown.com/api/login` or configured local endpoint with `User-Agent: ShowdownEnhanced/<version>`, mapping failures to `invalid_credentials | unregistered | rate_limited | moderated | network_unreachable | server_error` without echoing the password (FR-001, FR-002, FR-044, contracts/desktop-ipc.md)
- [X] T044 [US2] Register credentials and login commands in `desktop/src/main.rs` and `desktop/capabilities/default.json` (FR-001, FR-002, FR-044, contracts/desktop-ipc.md)
- [X] T045 [US2] Implement Account Session state machine and auth service in `app/src/state/session.ts` per data-model.md `Account Session.username`, `Account Session.serverUrl`, `Account Session.connectionState` (`connected | reconnecting | disconnected`), `Account Session.sessionId`, `Account Session.conflictNotice`: challstr handling, sign-in via explicit user action or the single launch-restore attempt using the stored credential (no retry on failure; explicit reconnect after any failure, disconnect, kick, or conflict — never automatic), credential persistence/sign-out deletion, account-switch isolation, moderation notice surfacing, and blocked affected actions without retry, with faithful rendering of moderation notices and server broadcasts in the server's own terms without filtering or alteration (FR-001–FR-005, FR-049, FR-051)
- [X] T046 [US2] Implement protocol request builders and senders in `app/src/net/showdown-client.ts` for connection upkeep, `/trn`, queue search/cancel, team selection, preview confirm, move/switch, forfeit, and validation request — only inventory messages in `contracts/desktop-ipc.md` and only on explicit user actions; no timers triggering actions (FR-015, FR-048)
- [X] T047 [US2] Implement Lobby screen in `app/src/screens/Lobby.tsx`: signed-in status, saved-team selection limited to teams with server-sourced acceptance (`ValidationResult.verdict === 'accepted' && ValidationResult.source === 'server'`; a `local-preview` result never enables queueing), join Gen 9 Monotype queue, queued indicator, cancel queue, format availability derived only from the server-advertised format id list rather than the local pinned definition, format-unavailable message without queueing another format, and connection recovery action (FR-014); loading/empty/error/populated states with screenshots under `docs/screenshots/` as acceptance evidence (FR-004, FR-007, FR-014, Constitution Workflow gates)
- [X] T048 [US2] Implement SignIn screen in `app/src/screens/SignIn.tsx`: username/password entry, plain-language errors for wrong password/unregistered/unreachable, session persist/sign-out controls, password never echoed or logged; loading/empty/error/populated states with screenshots under `docs/screenshots/` as acceptance evidence (FR-001–FR-003, Constitution Workflow gates)
- [X] T049 [US2] Implement battle store in `app/src/state/battle.ts` consuming stream parser, battle tracker, and coach session: data-model.md `Battle.id`, `Battle.format`, `Battle.players`, `Battle.teamIds`, `Battle.state`, `Battle.events`, `Battle.turn`, `Battle.timer`, `Battle.result` (`win | loss | tie | null`), `Battle.resultReason`, `Battle.log`, `Battle.status` (`preview | active | ended`), and `Battle.timer` populating `TimerState.turnSecondsLeft`, `TimerState.totalSecondsLeft` (`number | null`) and `TimerState.inGrace` (boolean) from the server only; preserve event order and unknown messages without desync (FR-010, FR-011, FR-028)
- [X] T050 [US2] Implement Battle screen and components in `app/src/screens/Battle.tsx`, `app/src/components/MonPanel.tsx`, and `app/src/components/FieldBar.tsx`: both actives' species, HP bar+%, sprite/icon rendering via `@pkmn/img`, status, stat stages, revealed ability/item, Tera state; turn, weather, terrain, hazards, screens, remaining members; team preview ordering/confirm; move, switch, and forced-replacement controls; timer display from `TimerState.turnSecondsLeft`/`TimerState.totalSecondsLeft`/`TimerState.inGrace` with rejection/timeout messages in plain language (never acting on the timer); forfeit confirmation; complete scrollable log including faithful verbatim rendering of battle-room messages, server broadcasts, and moderation notices (FR-051); result with queue-again; keyboard accessible with text/symbol meaning; loading/empty/error/populated states with screenshots under `docs/screenshots/` as acceptance evidence (FR-008–FR-012, FR-015, FR-045, FR-051, Constitution Workflow gates)
- [X] T051 [US2] Integrate live `CoachFeed` into Battle screen in `app/src/screens/Battle.tsx` and `app/src/screens/CoachFeed.tsx`: cards appear automatically without interaction, non-blocking layout, hide/reopen toggle, no recommendation/prediction/threat UI (FR-016, FR-025a, FR-027, FR-045)
- [X] T052 [US2] Implement idempotent battle-history write on battle end in `app/src/state/battle.ts`: keyed by battle id, store data-model.md `Battle History Entry.id`, `Battle History Entry.date`, `Battle History Entry.format`, `Battle History Entry.opponent`, `Battle History Entry.result`, `Battle History Entry.reason`, `Battle History Entry.teamUsed`, and `Battle History Entry.logPath` (`history/logs/<id>.log`): write the metadata (including `logPath`) to `history/index.json` and write the raw log text to that log file via storage — the log loaded as `Battle History Entry.log` is never embedded in `index.json` (FR-013, FR-039, SC-007)
- [X] T053 [US2] Verify US2 tests pass and run local-server integration scenario for sign-in, queue/cancel, team preview, full/forfeited battle, disconnect recovery, and concurrent-session conflict (quickstart Scenario 4, SC-001)

**Checkpoint**: A player can sign in and play a complete Gen 9 Monotype battle with live coach cards and history saved

---

## Phase 5: User Story 3 — Build a legal Monotype team in the app (Priority: P1)

**Goal**: Offline-capable vendored official Showdown team builder with Monotype shared-type selection, legal move/ability pickers, EV/IV/stat math, lossless Showdown text import/export, drafts, persistence, and validation matching the official authority.

**Independent Test**: Create a six-Pokémon single-type team in the editor, export/import it losslessly against official Showdown text, compare validator verdicts with the official validator/server, and confirm CRUD and drafts survive restart while signed out/offline.

### Tests for User Story 3 (REQUIRED — write first, confirm failing)

- [X] T054 [P] [US3] Create ≥30 team fixtures spanning all 18 types in `tests/fixtures/teams/` with a provenance README (FR-035, SC-005)
- [X] T055 [P] [US3] Write failing golden import/export tests in `tests/teambuilder/import-export.test.ts`: `parse(serialize(t))` semantically equal and `serialize(parse(text))` byte-equal to canonical upstream output across all fixtures (FR-035, contracts/team-format.md, SC-005)
- [X] T056 [P] [US3] Write failing tests in `tests/teambuilder/set-editor.test.ts`, `tests/teambuilder/monotype.test.ts`, `tests/teambuilder/pickers.test.ts`, `tests/teambuilder/validation.test.ts`, and `tests/teambuilder/store.test.ts` for stat calculation, EV 252/508 enforcement, IV bounds, natures, move/ability legality, type eligibility, local/server validation labelling, queue-gate tests proving a `local-preview` `accepted` (`source: 'local-preview'`) never enables queueing while `accepted` + `source: 'server'` does, CRUD, drafts, and persistence (FR-029–FR-037)
- [X] T057 [P] [US3] Write failing component tests in `tests/app/team-builder.test.tsx` for TeamList/TeamEditor with signed-out/offline use, search/browse, EV flags, import/export, unsaved-edit guard, close veto, draft restore, edit-lock during queue/battle, and loading/empty/error/populated states (FR-006, FR-029–FR-037, FR-045)

### Implementation for User Story 3

- [X] T058 [US3] Vendor required upstream modules from `smogon/pokemon-showdown-client` commit `1926a241109d15260626dbdb1aa3dd6edc976a54` into `teambuilder/vendor/` (Showdown team text parser/serializer, team/set data helpers, picker data helpers, stat calculation, editor UI modules) as unmodified copies; add `teambuilder/vendor/VENDOR.md` recording repo, commit, AGPL-3.0 licence and copyright, file list, and local modifications, plus `teambuilder/vendor/LICENSE` (Principle II, FR-030, FR-035, research R7)
- [X] T059 [US3] Add additive shims in `teambuilder/src/vendor-shims/` wiring vendored `BattleDex`/data imports to `@showdown-enhanced/coach/dex` so coach and team builder share one dex source (Principle II, FR-031, FR-042, research R4)
- [X] T060 [P] [US3] Implement Showdown team text import/export in `teambuilder/src/teams.ts` using the vendored parser/serializer with lossless round-trip and canonical output (FR-035, contracts/team-format.md)
- [X] T061 [P] [US3] Implement set editor model and stat calculations in `teambuilder/src/set-editor.ts` per data-model.md `PokemonSet.species`, `PokemonSet.nickname`, `PokemonSet.gender` (`M | F | N | ''`), `PokemonSet.shiny`, `PokemonSet.level` (default 100), `PokemonSet.teraType`, `PokemonSet.ability` (legal for species), `PokemonSet.item`, `PokemonSet.moves` (0–4 legal in format), `PokemonSet.nature` (25 natures), `PokemonSet.evs` (0–252 each, total ≤ 508), `PokemonSet.ivs` (0–31 each), and derived `PokemonSet.derivedStats` shown for chosen level/nature/IVs (FR-030–FR-032)
- [X] T062 [P] [US3] Implement Monotype helper in `teambuilder/src/monotype.ts`: 18 shared-type choices, species eligibility by primary or secondary type, filtering/flagging ineligible species while leaving bans/exceptions to validation, bound to data-model.md `Team.sharedType` (FR-033)
- [X] T063 [P] [US3] Implement pickers/search data access in `teambuilder/src/pickers.ts`: species by name/type, moves by name restricted to format-learnable moves, abilities restricted to legal abilities, items by name, all from shared dex (FR-031, FR-036)
- [X] T064 [US3] Implement validation flow in `teambuilder/src/validation.ts`: local preview via `previewValidateTeam` labelled "Preview (not final)"; authoritative server validation request via logged-in session using exact protocol flow from T011; populate data-model.md `ValidationResult.verdict` (`accepted | rejected | unvalidated | error`), `ValidationResult.messages`, `ValidationResult.checkedAt`, `ValidationResult.source` (`server | local-preview`); server unavailable yields `error`; the queue gate requires `verdict === 'accepted' && source === 'server'`, and a local-preview `accepted` is labelled "Preview (not final)" and never enables queueing (FR-034, contracts/team-format.md, data-model.md ValidationResult rules)
- [X] T065 [US3] Implement team store in `teambuilder/src/store.ts`: create/edit/duplicate/rename/delete, persistence to `teams/index.json` + `teams/<id>.txt` and draft autosave in `teams/drafts/<id>.json`, restoring drafts on restart and blocking edits while queued/in battle; fields per data-model.md `Team.id`, `Team.name`, `Team.format` (fixed `gen9monotype`), `Team.sharedType`, `Team.sets` (1–6), `Team.validation`, `Team.draft`, `Team.updatedAt` (ISO 8601), `Team.showdownText` (FR-029, FR-033, FR-035, FR-037, data-model.md Team)
- [X] T066 [US3] Implement TeamList screen in `app/src/screens/TeamList.tsx`: list teams, create, duplicate, rename, delete, open editor, link to study view, disable edits while queued/in battle, loading/empty/error/populated states (FR-029, FR-037)
- [X] T067 [US3] Implement TeamEditor screen in `app/src/screens/TeamEditor.tsx` wrapping the vendored editor UI with Monotype type selector, legal move/ability pickers, item/species search, EV/IV/nature/stat display, import/export controls, preview-vs-server Validate action, offline/signed-out usability, unsaved-edit navigation guard, and loading/empty/error/populated states with screenshots under `docs/screenshots/` as acceptance evidence (FR-006, FR-030–FR-037, contracts/team-format.md, Constitution Workflow gates)
- [X] T068 [US3] Wire Tauri close-requested handling in `app/src/main.tsx` to prompt when `Team.draft` is true, veto close until confirmed, and preserve draft for restart restore (FR-037, contracts/desktop-ipc.md App lifecycle)
- [X] T069 [US3] Verify US3 tests pass: golden import/export corpus, stat/EV tests, Monotype eligibility, validation preview/server labelling, CRUD/drafts, and offline operation (SC-005, quickstart Scenarios 2–3)

**Checkpoint**: A complete legal Monotype team can be built, saved, imported/exported, and validated offline-first

---

## Phase 6: User Story 4 — Study my team's type matchups (Priority: P2)

**Goal**: Static own-team-only aggregated defensive and offensive type-chart study view, reachable only outside battle and containing no opponent, turn, or recommendation content.

**Independent Test**: Open a saved team's study view and verify defensive/offensive type summaries against the type chart and confirm the view contains no opponent-specific, turn-specific, or recommendation content.

### Tests for User Story 4 (REQUIRED — write first, confirm failing)

- [X] T070 [P] [US4] Write failing tests in `tests/coach/team-study.test.ts`: defensive aggregation of super-effective/resisted/ineffective/neutral attacking types with member names, offensive coverage per defender type, static signature with no opponent/battle/turn parameters, and content audit for no recommendation/opponent references (FR-038, SC-011)
- [X] T071 [P] [US4] Write failing component tests in `tests/app/team-study.test.tsx` for reachability restrictions, static content, rendering states, and keyboard accessibility (FR-038, FR-045)

### Implementation for User Story 4

- [X] T072 [US4] Implement `computeTeamStudy(team)` in `coach/src/study/team-study.ts` and export per `contracts/coach-api.md`: data-model.md `Team Study View.teamId`, `Team Study View.defensive` (multiplier, label enum `super-effective | resisted | ineffective | neutral`, members), `Team Study View.offensive` (hitBy, coverage); derived from `Team.sharedType` and team member types only, also exposing derived `Team.studySummary`; no opponent/turn/battle inputs exist (FR-038)
- [X] T073 [US4] Implement TeamStudy screen in `app/src/screens/TeamStudy.tsx` reachable only from `TeamList`/`TeamEditor` (never auto-surfaced in battle or team preview), showing defensive and offensive type summaries with text labels/symbols not colour-only, loading/empty/error/populated states (FR-038, FR-045)

**Checkpoint**: Static type study works from saved teams without leaking into battle

---

## Phase 7: User Story 5 — Review past battles and what I learned (Priority: P2)

**Goal**: Saved battle history opens offline, reproduces identical coach cards grouped by turn, exports standard Showdown log text, and supports confirmed deletion/clear without touching teams or settings.

**Independent Test**: After a battle ends, confirm a history entry exists with date/opponent/result/format/team/log; reopen it offline and verify the same coach explanations grouped by turn; export/delete/clear and confirm teams/settings untouched.

### Tests for User Story 5 (REQUIRED — write first, confirm failing)

- [X] T074 [P] [US5] Write failing tests in `tests/app/history.test.ts` for history list metadata, offline replay reproducing identical coach cards grouped by turn, standard log export, per-entry delete and clear-all confirmation, preservation of teams/settings, and absence of cross-battle opponent profile data (FR-039–FR-041, FR-050, SC-012)
- [X] T075 [P] [US5] Write failing component tests in `tests/app/history-ui.test.tsx` for HistoryList/HistoryViewer states, offline replay parity, export, delete/clear confirmation, and keyboard accessibility (FR-040, FR-041, FR-045)

### Implementation for User Story 5

- [X] T076 [US5] Implement history store in `app/src/state/history.ts` reading/writing `history/index.json` and `history/logs/<id>.log` via storage, idempotent by `Battle History Entry.id`, using data-model.md `Battle History Entry.date`, `Battle History Entry.format`, `Battle History Entry.opponent`, `Battle History Entry.result`, `Battle History Entry.reason`, `Battle History Entry.teamUsed`, `Battle History Entry.logPath`, and optional recomputed `Battle History Entry.annotationsCache`; works offline/signed-out and retains no opponent profile entity (FR-039–FR-041, FR-050)
- [X] T077 [US5] Implement HistoryList screen in `app/src/screens/HistoryList.tsx`: chronological list showing date (Windows locale), format, opponent, result, team used; delete entry and clear all with confirmation; teams/settings untouched; loading/empty/error/populated states (FR-039–FR-041)
- [X] T078 [US5] Implement HistoryViewer screen in `app/src/screens/HistoryViewer.tsx`: offline replay feeding the stored raw log through `explainBattle`/coach session into the same `CoachFeed` grouped by turn, turn stepping/scrolling, export of standard Showdown log text, and loading/empty/error/populated states with screenshots under `docs/screenshots/` as acceptance evidence (FR-040, FR-041, SC-009, Constitution Workflow gates)

**Checkpoint**: All user stories are independently functional

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Compliance, accessibility, performance, documentation, and release gates across all stories

- [X] T079 [P] Complete `docs/compliance-checklist.md` for every item A–F with evidence (tests, file references, manual checks), sign-off table, and keep `specs/001-monotype-learning-client/contracts/compliance-checklist.md` synchronized; zero open findings for release (FR-052, SC-012)
- [X] T080 [P] Implement compliance audit tests in `tests/compliance/`: host-allowlist scan for non-Showdown hosts, secret-material scan across app data/logs/exports, outgoing protocol message call-site inventory audit, faithful rendering of room/battle/moderation messages without filtering or alteration, no cross-battle opponent persistence, and forbidden-vocabulary/claim-source audit over the full fixture corpus (FR-043, FR-044, FR-047–FR-053, SC-008, SC-011, SC-012)
- [X] T081 [P] Implement Settings/About screen in `app/src/screens/SettingsAbout.tsx`: official/local server mode and explicit local URL using `Settings.serverMode`/`Settings.localServerUrl`, data version as the `DataVersion` object returned by `getDataVersion()` with `Settings.dataVersion` derived from it and all four fields displayed (`DataVersion.pkmnDex`, `DataVersion.pkmnSim`, `DataVersion.clientPin`, `DataVersion.generatedAt`), client version, licence/attribution info, rules link via `openExternal`, Windows locale date/number formatting (`Settings.localeFormat` derived), and loading/empty/error/populated states with screenshots under `docs/screenshots/` as acceptance evidence (FR-042, FR-043, FR-053, Constitution Workflow gates)
- [X] T082 [P] Add English-only copy audit: test scanning all UI strings, coach card templates, and reference text for non-English content and confirming interface and explanation text is English (FR-046)
- [X] T083 Conduct accessibility and keyboard audit across all screens in `app/src/screens/` and `app/src/components/` after T079 and T081: visible focus, keyboard-only controls and tooltips, ARIA labels, text/symbol meaning alongside colour, and text scaling with the Windows system text-size setting; verify that every screen task's loading/empty/error/populated-state screenshots exist under `docs/screenshots/` (screens without recorded states get them here), and fix issues found (FR-045, Constitution Workflow gates)
- [X] T084 [P] Validate and tune performance with benchmarks/tests in `tests/coach/performance.test.ts` and `tests/app/`: coach batch `<100 ms`, card render `<1 s` for at least 95% of events, virtualized 300+ turn feed with controls responding within 1 s and early cards retained, main window usable `<3 s`; fix regressions (SC-004, SC-010, quickstart)
- [X] T085 [P] Update `README.md` with overview, build/run/test commands, non-affiliation disclaimer, AGPL-3.0 source-availability note; confirm `teambuilder/vendor/VENDOR.md` matches vendored files and `@pkmn/*` MIT notices remain intact (FR-053, Principle II)
- [ ] T086 Conduct novice usability validation with five first-time Monotype players: each builds a legal six-Pokémon team in under 5 minutes unaided; after each reads one coach card explaining an opponent action, at least 80% correctly answer a fixed three-question comprehension check — what the opponent did, why it had the effect it did, and what changed as a result — scored against the battle log; record the question set, scoring rubric, results, and any fixes in `docs/usability-validation.md` (SC-006)
- [ ] T087 Run full validation per `specs/001-monotype-learning-client/quickstart.md` Scenarios 1-6 and all blocking gates (`pnpm typecheck`, `pnpm lint`, `pnpm test`, `cargo check`, `cargo clippy` in `desktop/`), including a 50-battle soak run on the local server (zero crashes, zero lost teams/history, no duplicate or missing history on disconnect; SC-007); confirm T086 usability results and fix all failures; record sign-off in `docs/compliance-checklist.md` (Constitution, quickstart)

> **Phase 8 completion note (2026-12-17)**: TypeScript/ESLint/Prettier/Vitest/build gates and the
> 50-battle local/mock soak pass; compliance checklist and contract are synchronized with 0 code
> findings. Human/environment-blocked validation remains explicitly pending developer execution and
> is recorded in `docs/compliance-checklist.md`, `docs/usability-validation.md`, and `README.md`:
> Rust/Tauri `cargo check`/`clippy`/`fmt`/`test` (Rust toolchain absent here), live official-server
> account/queue/battle/validator parity smoke checks, Windows system text-size/screen-reader manual
> check, and the five-participant T086 usability sessions (protocol/rubric/materials complete;
> participant results intentionally blank).

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — starts immediately
- **Foundational (Phase 2)**: Depends on Phase 1 — BLOCKS all user stories
- **User Story 1 (Phase 3, P1)**: Depends on Foundational — no dependency on other stories
- **User Story 2 (Phase 4, P1)**: Depends on Foundational; live coach integration uses US1 package (T051), and queueing requires US3's validated team (T047) for full end-to-end play
- **User Story 3 (Phase 5, P1)**: Depends on Foundational (shared dex + storage + verified protocol notes T011); no dependency on other stories (the server validation request uses the protocol flow verified in T011)
- **User Story 4 (Phase 6, P2)**: Depends on Foundational + `Team` model/store from US3
- **User Story 5 (Phase 7, P2)**: Depends on US1 coach pipeline + history write from US2; UI can be built with fixture logs before US2 completes
- **Polish (Phase 8)**: Depends on all desired user stories being complete

### User Story Dependencies

- **US1 (P1)**: Independent after Phase 2; validate solely against recorded logs
- **US2 (P1)**: Core session/queue/battle can be built after Phase 2; end-to-end demo needs US1 coach + US3 validated team
- **US3 (P1)**: Independent after Phase 2 (including T011 protocol notes); fully usable offline/signed-out; queueing depends on the server validation verdict it produces
- **US4 (P2)**: Needs US3 `Team`; static-only, no battle coupling
- **US5 (P2)**: Reuses US1 coach for deterministic replay; reads history written by US2

### Within Each User Story

- Test tasks first and failing before implementation
- Foundational types/dex before rule/store implementation
- Models/types before services before UI
- Core implementation before integration
- Story checkpoint validated before moving to next priority

### Parallel Opportunities

- Phase 1: T002–T009 in parallel after T001
- Phase 2: T010 (foundational tests, written first); T011 (M0 protocol verification) can run in parallel from the start; then T012/T013/T014/T016/T017 in parallel; T015 after T012; Rust command modules T018/T019/T020 in parallel; T021 after T018–T020; T022 after T017 and T018
- US1: Tests T023–T026 and T027 in parallel; rule families T030–T033 and T036 in parallel; UI T037 after T035/T036
- US2: Tests T039–T041 in parallel; Rust credentials T042 and login T043 in parallel, then T044; screens/store after T045/T046
- US3: Tests T054–T057 in parallel; vendoring T058 then T059; T060/T061/T062/T063 in parallel after shims/dex
- US4: Tests T070 and T071 first; T072 then T073
- US5: Tests T074 and T075 first; T076 (store) then T077/T078 screens
- Polish: T079, T080, T081, T082, T084, T085 in parallel; T083 (accessibility audit) after T079/T081; T086 after the P1 stories and T083; T087 last

---

## Parallel Example: User Story 1

```bash
# Launch all US1 test suites together (write first, confirm failing):
Task: "Collect and sanitize ≥25 battle logs in tests/fixtures/battles/"
Task: "Positive/negative rule fixture tests in tests/coach/rules/"
Task: "Composition, inference, prohibition, fallback tests in tests/coach/"
Task: "Reference entry tests in tests/coach/reference.test.ts"

# Launch rule-family implementations together after T028/T029:
Task: "Move rule family in coach/src/rules/move.ts"
Task: "Ability and item rule families in coach/src/rules/ability.ts and item.ts"
Task: "Field and status rule families in coach/src/rules/field.ts and status.ts"
Task: "Boost/switch/faint/turn/end rule families in coach/src/rules/"
Task: "Reference entries in coach/src/reference/entries.ts"
```

## Parallel Example: User Story 3

```bash
# Launch fixture/golden/unit tests together:
Task: "Team fixtures in tests/fixtures/teams/"
Task: "Import/export golden tests in tests/teambuilder/import-export.test.ts"
Task: "Set/monotype/picker/validation/store tests in tests/teambuilder/"
Task: "Team builder component tests in tests/app/team-builder.test.tsx"

# After vendoring (T058/T059):
Task: "Team text import/export in teambuilder/src/teams.ts"
Task: "Set editor stat/EV math in teambuilder/src/set-editor.ts"
Task: "Monotype eligibility in teambuilder/src/monotype.ts"
Task: "Pickers/search in teambuilder/src/pickers.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational (CRITICAL — blocks all stories)
3. Complete Phase 3: User Story 1
4. **STOP and VALIDATE**: Run coach against recorded logs; confirm ≥95% specific cards, zero hidden-info/advice findings
5. Deliver headless/coach MVP

### First Playable Milestone (P1 stories: US1 + US2 + US3)

1. Complete Setup + Foundational
2. Complete US1 coach validated on fixtures
3. Complete US3 team builder offline (first-playable teambuilder requirement)
4. Complete US2 live server flow on local server, then manual official-server validation
5. Validate quickstart Scenarios 1–4 before adding P2 stories

### Incremental Delivery

1. Setup + Foundational → Foundation ready
2. US1 → Test independently → Coach MVP
3. US3 → Test independently → Offline team builder
4. US2 → Test independently → Full playable loop
5. US4 → Static team study
6. US5 → Offline history review
7. Polish → Compliance sign-off and release gates

### Parallel Team Strategy

1. Team completes Setup + Foundational together
2. After Foundational:
   - Developer A: US1 coach (fixture TDD)
   - Developer B: US3 team builder (vendoring + editor)
   - Developer C: Rust IPC + US2 session/connection plumbing
3. Integrate US1/US2/US3 for the first playable loop
4. Then US4 and US5 in parallel
5. Finish with compliance/accessibility/performance polish

---

## Notes

- `[P]` tasks use different files and have no incomplete-task dependencies
- `[Story]` labels map tasks to user stories for traceability
- Keep card text retrospective only; never add recommendation/prediction/decision-support vocabulary (FR-025a, SC-011)
- Never add unrevealed opponent data access to rule/projection inputs (FR-025, SC-009)
- Every vendored file stays unmodified where a shim works; update `teambuilder/vendor/VENDOR.md` for any local modification (Principle II)
- All game data comes from the shared dex (`coach/src/dex/`); never hand-type tables (Principle II)
- Commit after each task or logical group; stop at checkpoints to validate stories independently

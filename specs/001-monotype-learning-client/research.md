# Phase 0 Research — ShowdownEnhanced Monotype Learning Client

**Feature**: `001-monotype-learning-client` | **Date**: 2026-12-17

All Technical Context items were resolvable from the constitution, the specification, and upstream
package/protocol references. Decisions are recorded below.

## R1. Desktop shell and packaging

- **Decision**: Tauri v2 (current `@tauri-apps/api` 2.13.x / CLI 2.13.x), Windows 10/11 x64, WebView2.
  Rust stable toolchain builds the shell; single capability file limits commands to credentials,
  login, WebSocket bridge, local storage, and opening external links.
- **Rationale**: Mandated by Constitution Principle III and Platform Constraints; small footprint,
  native WebView2, direct Windows Credential Manager integration via `keyring`.
- **Alternatives considered**: Electron (heavier, bundles Chromium, more update/telemetry surface);
  .NET WinUI/WPF (would split from the TypeScript `@pkmn/*` and vendored JS ecosystem).

## R2. Frontend stack and build

- **Decision**: Preact `10.29.x` + TypeScript 6.x matching the official client's pinned versions
  (`preact ^10.29.2`, `typescript ^6.0.3` at `smogon/pokemon-showdown-client` commit
  `1926a241109d15260626dbdb1aa3dd6edc976a54`, 2026-12-15), bundled with esbuild `0.28.x`.
  pnpm 10 workspace on Node 22 LTS. Upstream itself bundles with `vite ^8.4.2`; esbuild is this
  project's choice per the constitution.
- **Rationale**: Privileged by principle II/VI: vendored official teambuilder modules expect Preact
  10 and the same JSX/ESM conventions (`.ts` extension imports); esbuild keeps startup fast
  (SC-010).
- **Alternatives considered**: Preact 11 latest (mismatch risk with vendored code); React (diverges
  from upstream); Vite (official repo moved toward Vite 8, but constitution explicitly names esbuild;
  if upstream modules require Vite-specific transforms, a compatibility shim is documented in
  `VENDOR.md`; default remains esbuild per constitution).

## R3. Upstream data packages and pinning

- **Decision**: Pin exact versions: `@pkmn/protocol@0.7.5`, `@pkmn/client@0.7.5`, `@pkmn/dex@0.11.3`,
  `@pkmn/sim@0.11.3` (runtime dependency: format definitions and the local preview
  `TeamValidator`), `@pkmn/img@0.3.6`. Versions are recorded in the lockfile and displayed in
  About (FR-042). All are MIT and were verified to exist on npm on 2026-12-17.
- **Rationale**: Principle II requires pinned `@pkmn/*` packages and no hand-typed game data.
  `@pkmn/protocol` parses the server stream, `@pkmn/client` tracks visible battle state, `@pkmn/dex`
  provides species/move/ability/item/learnset/type data, and `@pkmn/sim` provides format rules
  and validation — verified that `@pkmn/dex@0.11.3` contains no format definitions or
  `TeamValidator`, while `@pkmn/sim@0.11.3`'s `config/formats.js` carries `[Gen 9] Monotype`
  (id `gen9monotype`, ruleset `Standard`, `Evasion Abilities Clause`, `Same Type Clause`,
  `Terastal Clause`, plus its banlist) and `sim/team-validator.js`.
- **Caveat**: the `@pkmn/sim` snapshot is generated from a Showdown data snapshot and may lag the
  live server's banlist; local preview is advisory and the server validator remains
  authoritative (FR-034).
- **Alternatives considered**: Importing the full `pokemon-showdown` server or client data files
  directly (larger, less stable API); hand-maintained tables (prohibited).

## R4. Shared dex module

- **Decision**: `coach/src/dex/` exports a small wrapper over `@pkmn/dex` (Gen 9 data, lookup
  functions, type chart access, data-version string) via package export
  `@showdown-enhanced/coach/dex`; format lookups (`getFormat('gen9monotype')`) and local preview
  validation delegate to `@pkmn/sim` (the only MIT package that carries format definitions and
  the `TeamValidator`). Both coach and teambuilder import this wrapper. The vendored `BattleDex`
  from upstream is adapted with a thin shim pointing at this module rather than keeping a second
  dex instance.
- **Rationale**: Principle II single dex source; no extra workspace package (Principle VI).
- **Alternatives considered**: Separate `shared/dex` workspace package (extra package for one module);
  letting teambuilder use its own `BattleDex` copy (divergent descriptions/mechanics).

## R5. Protocol connection, client identity, and login

- **Decision**:
  - Connect to `wss://sim3.psim.us/showdown/websocket` (configurable to a local server; verified
    reachable 2026-12-17 and returns `|updateuser| Guest …` followed by `|challstr|`). Single
    connection owned by `desktop/src/commands/ws.rs`; frontend receives parsed room streams over Tauri
    events and sends only explicit user-triggered commands through `ws_send`.
  - Identify honestly: set `User-Agent: ShowdownEnhanced/<version>` on the HTTP login request, and
    append a client identifier to the WebSocket URL in the documented handshake form if supported by
    the server (verify against current protocol docs at implementation; conservative fallback is a
    `|/trn` name that includes no impersonation and the About page showing client name/version).
  - Login flow per `PROTOCOL.md`: receive `|challstr|<id>`, POST to
    `https://play.pokemonshowdown.com/api/login` with form fields `name`, `pass`, `challstr` from
    Rust (`login.rs`), then send `|/trn USERNAME,0,ASSERTION` over the socket. (Verified live
    2026-12-17: `/api/login` answers with the POST-data requirement; bare `/action.php` returns
    404 "Request needs an action". The upstream client posts `act=login` to
    `/~~showdown/action.php`; the documented `/api/login` is primary, and the exact response
    shape is confirmed in M0.) Password is held only transiently, stored/retrieved via Windows
    Credential Manager for persistent sessions; never logged or echoed (FR-002/FR-044).
  - No automatic reconnect/login loops. Session restore on launch (FR-003): one sign-in attempt
    using the stored credential; on failure the app shows `disconnected` and waits for an explicit
    reconnect (no retry). Connection state machine: `connected` / `reconnecting` (only during the
    single launch-restore attempt or an in-flight user-requested reconnect) / `disconnected`;
    the user provides the explicit recovery action. Concurrent-login (`|nametaken|` / conflict
    message) ends the session and prompts reconnect on demand (FR-005).
  - Message encoding/parsing uses `@pkmn/protocol`; unknown messages are preserved raw for generic
    cards/log rendering.
  - Format availability (FR-014): live availability of `gen9monotype` is derived only from the
    format list the server advertises to the client (exact message and id fields verified in M0 /
    T011 and recorded in `docs/protocol-notes.md`). `getFormat('gen9monotype')` from `@pkmn/sim` is
    the pinned local definition for labels and advisory preview only and never proves availability.
- **Rationale**: Protocol-documented flow; avoids CORS and keeps credentials out of WebView devtools;
  satisfies Principle IV/VII.
- **Alternatives considered**: Browser WebSocket + fetch directly in WebView (CORS on login, no
  custom User-Agent); third-party login libs (unnecessary).

## R6. Coach rule engine design

- **Decision**: Pure TypeScript pipeline in `coach/`:
  1. `protocol/stream.ts` splits the multi-room `>` stream into room/battle message arrays using
     `@pkmn/protocol`.
  2. `protocol/battle-tracker.ts` wraps `@pkmn/client`'s Battle tracker and exposes a
     revealed-information projection (only what the player's stream has disclosed: own team full,
     opponent revealed moves/ability/item/species/HP/status/boosts/tera; plus public field state).
  3. `rules/registry.ts` iterates parsed `BattleEvent`s in order and dispatches to rule families
     (`move`, `ability`, `item`, `field`, `status`, `boost`, `switch`, `faint`, `turn`, `end`,
     `generic`). Rules are pure functions `(event, context) -> CoachCardDraft | null`, deterministic,
     no access to hidden state or future events.
  4. `cards/compose.ts` composes a `CoachCard`: one plain-language summary sentence first, structured
     detail items (expandable), `inferred` markers on any derived claim (e.g., speed-order reasons),
     reference links to `Reference Entry` ids. Numeric outcomes come from server-reported numbers /
     `@pkmn/client` deltas, never estimates presented as facts.
  5. `reference/entries.ts` builds reference cards (name, description, key properties) for hovered /
     focused terms from the shared dex.
  6. Unrecognised events fall through to a generic card containing the server's raw message
     (FR-028).
  - Timing budget: processing a batch of events for one server message must complete well within
    ~100 ms so cards render <1 s after arrival (SC-004). Feed grouped by turn; virtualize long logs.
  - Explicit prohibition tests: rule outputs are scanned for recommendation/prediction vocabulary
    and for calculations of unchosen actions in the test suite (SC-011).
- **Rationale**: Matches Principles I, V, VI; testable headlessly on recorded logs; no AI at runtime.
- **Alternatives considered**: Data-driven DSL/plugin system (overkill); server-side processing
  (violates local/private); embedding a battle simulator to compute "what would happen" (would create
  decision-support and hidden-info risk, explicitly forbidden).

## R7. Team builder vendoring and validation

- **Decision**:
  - Vendor required upstream modules from `smogon/pokemon-showdown-client` (pinned commit
    `1926a241109d15260626dbdb1aa3dd6edc976a54`, **AGPL-3.0** — verified from the repo LICENSE,
    package.json `"license"`, and README "License" section) into `teambuilder/vendor/`: team text
    import/export, set/team data structures, move/ability/item/species picker data helpers, EV/IV/nature
    stat calculation, and the team editor UI modules needed by the first-playable milestone. Record
    commit, AGPL-3.0 licence, upstream copyright, file list, and local modifications in
    `teambuilder/vendor/VENDOR.md`. Prefer additive shims in `teambuilder/src/` over editing
    vendored files. The project root carries an AGPL-3.0 `LICENSE`; because the combined work is
    AGPL-3.0, source stays available for every distributed build (Constitution Principle II).
  - Monotype additions in `teambuilder/src/`: team type selector (18 types), species eligibility
    (primary or secondary type, format bans resolved by validation), Monotype format selection
    (`gen9monotype` from shared dex format data).
  - Persistence: teams stored as Showdown export text + JSON metadata in app-data; drafts autosaved
    separately and restored on restart (FR-037). Unsaved-edit guard in UI + Tauri close handler.
  - Validation: local preview checks use the pinned `@pkmn/sim` `TeamValidator` for `gen9monotype`
    (EV/IV limits, learnsets, ability legality, Monotype type clause, current `@pkmn/sim` banlist),
    labelled "Preview (not final)"; the authoritative verdict comes from the official server's
    team validator invoked through the same logged-in session (e.g., `/utm` flow as used by
    official client — exact protocol message verified against upstream client source and
    `PROTOCOL.md` at implementation). Server accept/reject messages are shown
    verbatim-equivalent and gate queueing (FR-034, Principle II). M0 verify items: the `/utm`
    flow and the team-selection/upload step that precedes `|/search gen9monotype`.
- **Rationale**: Principle II requires vendored official builder with unchanged text format and
  server-authoritative legality; Principle VI prefers reuse.
- **Alternatives considered**: Building a new editor from scratch (diverges from official fields and
  text format); local-only validator reimplementation (could disagree with server).

## R8. Local storage and data model persistence

- **Decision**: App-data root resolved by Tauri path API (`%APPDATA%/ShowdownEnhanced` or equivalent):
  - `teams/index.json` (list metadata, Monotype type, validation status, draft ref) and
    `teams/<id>.txt` (Showdown export text) — open, human-readable.
  - `history/index.json` (Battle summary: id, dateISO, format, opponent, result, reason, team id/name,
    log file) and `history/logs/<id>.log` (raw log).
  - `settings.json` (server URL selection, coach feed visibility, last team, UI prefs).
  - Atomic writes (write temp + rename) to avoid corruption (SC-007); no history entry duplication on
    disconnect (battle-end handler idempotent keyed by battle id).
  - Credentials only in Windows Credential Manager under a service key like
    `ShowdownEnhanced:<server>:<username>`; sign-out deletes entry. Account switch clears session
    data in memory and does not expose prior account's session.
- **Rationale**: Meets Principle III and FR-039/041/044; no DB server needed.
- **Alternatives considered**: SQLite (unneeded complexity for small files); storing in WebView
  localStorage (less transparent/exportable, lost on clear).

## R9. Coach feed, tooltips, and study view

- **Decision**:
  - Coach feed: turn-grouped cards, auto-appended on events, hide/reopen toggle, scrollable virtualized
    list, does not overlay/block battle controls (FR-027). Summary sentence + expandable detail
    (`<details>` or accessible toggle); inferred claims carry a visible text badge "Inferred" /
    "Estimated" (not colour-only).
  - Reference tooltips: hover/focus on any move, ability, item, status, weather, terrain, hazard, boost,
    type, or term opens `ReferenceCard` from `reference/entries.ts`; dismissible, keyboard accessible.
  - Team study view (`coach/src/study/team-study.ts`): static aggregation of type chart over the
    player's saved team's species/types; defensive (attacking types super-effective/resisted/immune
    against team) and offensive (team attack move types/coverage vs defender types) summaries. No
    battle context, no opponent input, not linked from live battle controls; navigation only from team
    list/editor outside battle. Explicit content test ensures no recommendation/opponent references.
- **Rationale**: FR-016–028, FR-038; supports accessibility (FR-045).

## R10. Battle UI and controls

- **Decision**: Battle screen consumes `@pkmn/client` state projection for both actives (species, HP
  bar + %, status, boosts, revealed ability/item, Tera), field (turn, weather, terrain, hazards each
  side, screens, remaining team members), timer and server rejection/timeout messages. Controls are
  plain buttons/forms for team preview order/confirm, move/switch, forced replacement, cancel queue,
  forfeit (with confirmation). Keyboard focus order, ARIA labels, text/symbol alongside colour.
  Forfeit/move/switch/queue send single documented protocol messages only on click/keyboard action
  (FR-009/012/015). Complete scrollable raw log available during/after battle (FR-011).
- **Rationale**: Meets US2 and accessibility requirements; no automation.

## R11. Team import/export and stat math

- **Decision**: Use vendored Showdown text serializer/parser (byte-compatible round trip) with golden
  tests on ≥30 teams across all 18 types (SC-005). Stat display uses shared dex species base stats with
  Showdown's standard formula (from vendored `sets` logic), respecting level/nature/IVs/EVs. EV input
  clamps/flags 252 per stat and 508 total (FR-032).
- **Rationale**: Principle II exact text format; no invented formulas.

## R12. Compliance checklist and audits

- **Decision**: Add `docs/compliance-checklist.md` (also referenced from `specs/.../contracts/compliance-checklist.md`)
  mapping FR-047–053 and principles to concrete checks: protocol message inventory (each outgoing
  message tied to a user action or connection/login upkeep), single session, honest identity, no
  non-Showdown hosts (automated host-allowlist check), no credential strings in files/logs (scan test),
  no scraping/history of opponent across battles (data model has no opponent cross-battle store),
  faithful rendering of room/mod messages, conservative ambiguity policy. Licence compliance is a
  checklist section too: root AGPL-3.0 `LICENSE`, AGPL-3.0 attribution for every vendored file in
  `VENDOR.md`, intact `@pkmn/*` MIT notices, and complete corresponding source available for any
  distributed build. Completed per release (SC-012). Fixture PII stripping step documented.
- **Rationale**: FR-052, Principle VII.

## R13. Test strategy and fixture corpus

- **Decision**:
  - Record/collect ≥25 real Gen 9 Monotype battle logs, strip player names/IDs, store in
    `tests/fixtures/battles/`. **Every registered coach rule** (each rule id in
    `coach/src/rules/registry.ts`, not merely each rule family) has at least one positive fixture
    (the rule fires) and one negative fixture (it does not fire spuriously), enforced by a
    registry-coverage check (Principle V). Golden tests for import/export and stat calculation.
  - Fixture tests also assert: no hidden-info claims (SC-009) by checking rule access to only
    revealed-projection state; generic fallback on synthetic unknown messages; event ordering.
  - Local Showdown dev server used for integration tests (login/queue not automated in tests against
    official server; live ladder verification is manual with test account as spec allows).
  - UI component tests cover loading/empty/error/populated states and keyboard navigation.
  - Quality gates script: `pnpm typecheck`, `pnpm lint`, `pnpm test`, fixture/golden suites,
    compliance scan, `cargo check` + `cargo clippy` in `desktop/`.
- **Rationale**: Principle V blocking gates; SC-002–SC-012 verification.

<!--
Sync Impact Report
==================
Version change: 1.2.0 → 1.2.1 (PATCH: clarification of the Desktop shell constraint; no new
  principle or obligation, and no change to any existing requirement's behaviour)
Bump rationale: Spec analysis flagged a contradiction: the plan and tasks render Pokémon sprites and
  icons in the WebView from official Showdown image endpoints (via @pkmn/img, per spec FR-053
  "assets loaded from official sources"), while the Desktop shell bullet said remote URLs are not
  loaded in the WebView except Showdown's login page fallback. The bullet now states explicitly the
  only remote content allowed: the official login page fallback and official Showdown image
  endpoints for sprites/icons, under a CSP allowlist; no remote scripts, styles, or frames.

Modified principles: none

Modified sections:
  - Platform & Technology Constraints, Desktop shell bullet: allowed remote content clarified.

Added sections: none
Removed sections: none

Follow-up TODOs: none — all placeholders resolved.
-->

# ShowdownEnhanced Constitution

## Core Principles

### I. Explain Only What Happened; Never Advise or Play (NON-NEGOTIABLE)

ShowdownEnhanced is a learning client for Monotype. It observes the battle and explains what
has already happened or is currently in effect. It gives the player no competitive advantage:
no advice, no predictions, no decision support, and no action taken on the player's behalf.

- Every battle decision MUST be made by the human through the app's own controls: team
  selection, ladder search, team preview, move choice, switch choice, and forfeit. The app
  MUST NOT auto-search, auto-choose, auto-forfeit, auto-relogin in a loop, or script play.
- The coach MUST be retrospective. It describes events that have already occurred and states
  that are currently visible. It MUST NOT produce forward-looking or decision-shaping output:
  no move or switch recommendations, no "best move" or "correct switch", no damage ranges,
  speed comparisons, or KO estimates for actions the player is considering, no win
  probabilities, no prediction of the opponent's unrevealed set, moves, item, ability, or
  stats, and no threat alerts or highlights telling the player what to click or fear next.
  A concrete explanation of why an action that already happened succeeded or failed is in
  scope; what would happen if the player chose an action now is not.
- Every factual claim in an explanation MUST be grounded in the server's battle protocol
  messages or in the pinned dex data. Anything the app infers (for example, why a Pokémon
  moved first) MUST be visibly marked as inferred or estimated.
- Explanations MUST be deterministic: no generative or remote AI model is called at runtime.
  Templates plus data tables produce every card, so results are reproducible and testable.
- Explanations MUST NOT leak information the player has not yet seen in the battle: no
  unrevealed moves, items, abilities, spreads, or team members beyond what the server has
  revealed. The coach works only from the same battle stream the official client receives
  for that player.
- Static study material that is not tied to a live decision (for example, a view of the
  type matchups of the player's own saved team, dex reference cards, saved battle history)
  is permitted; it MUST NOT be presented as advice for the current turn or matchup.

Rationale: the user wants understanding, not an edge. Anything that predicts, recommends, or
calculates unchosen actions turns a learning tool into a decision aid and an unfair
advantage over the opponent. Explaining the past teaches; forecasting the future plays.

### II. Upstream Truth, Vendored Fidelity (NON-NEGOTIABLE)

Mechanics, game data, protocol handling, and legal-team rules come from Pokémon Showdown and
its ecosystem, never re-typed from memory. ShowdownEnhanced itself is licensed AGPL-3.0,
compatible with the AGPL-3.0 official client code it vendors.

- Licences are tracked accurately. The official client `smogon/pokemon-showdown-client` is
  AGPL-3.0 (not MIT); the `@pkmn/*` packages are MIT. The repository ships an AGPL-3.0
  `LICENSE` file, vendored files retain their upstream copyright and AGPL-3.0 licence, and
  any distributed build is accompanied by (or written-offer access to) the complete
  corresponding source of the AGPL-covered work.
- Dex data (Pokémon, moves, abilities, items, learnsets, type chart) and format rules MUST
  come from pinned `@pkmn/*` packages: game data from `@pkmn/dex`, format definitions
  (`gen9monotype`) and local validation from `@pkmn/sim` (which is MIT). Where the official
  client's own data tables are the source, they come from the pinned official client.
  Hand-maintained copies of game data are prohibited. Pinned versions are part of the
  lockfile and upgrade deliberately.
- The team builder MUST be ported from `smogon/pokemon-showdown-client` (AGPL-3.0). Vendored
  modules live under `teambuilder/vendor/` with the upstream commit, the AGPL-3.0 licence
  text, and the list of local modifications recorded in `VENDOR.md`. Vendored files are kept
  unmodified wherever a shim or an additive file can do the job, so upstream rebases stay
  mechanical.
- The coach and the team builder MUST share one dex data source. Divergent copies of a
  move description or rule are a defect.
- Team import and export MUST use Showdown's text format exactly: a team exported by the app
  MUST import unchanged into the official client and vice versa.
- Legality is decided by the same authority the official client uses (the server's team
  validator). Local checks MAY preview obvious errors (using the pinned `@pkmn/sim`
  validator, which may lag the live server's rules) but MUST NOT claim authority over the
  server; the server's verdict wins.

Rationale: Showdown is the reference implementation of the format being learned. Diverging
from it produces wrong lessons and illegal teams, and misstating its licence would violate
the very compliance this project is built on.

### III. Desktop, Local, Private by Default

ShowdownEnhanced is a standalone Windows desktop application, not a website and not a
service.

- The app MUST be delivered as a Windows desktop application (Tauri shell hosting the UI in
  WebView2). There is no project-operated backend server, no hosted proxy, and no cloud
  component; the app talks to Pokémon Showdown directly.
- All user data — teams, battle history, settings, notes — MUST live on the user's machine
  and be readable or exportable by the user. Teams MUST be stored in an open,
  human-readable format.
- No telemetry, analytics, crash reporting, or update pings that contact project-operated
  infrastructure. The only network destinations are the official Pokémon Showdown
  endpoints (plus a local server when explicitly configured for development or practice).
- Showdown credentials MUST be entered by the user, sent only to Showdown's own login
  endpoint, stored only in Windows Credential Manager, and never written to logs, files,
  crash output, or chat.

Rationale: the app handles a personal account and personal study material. Keeping
everything local removes a whole class of privacy, hosting, and security obligations.

### IV. Respect the Official Server

The app is a guest on Pokémon Showdown's public server and MUST behave like a well-mannered
one.

- The app MUST speak the documented Showdown protocol and send only the messages a human
  client would send in response to human actions.
- The app MUST identify itself honestly (a recognizable client name and version in its
  User-Agent where the protocol allows), back off on errors, and MUST NOT scrape, flood,
  parallel-connect, or retry in tight loops.
- Disconnects, server restarts, kicks, and concurrent-session conflicts MUST be surfaced to
  the user in plain language with a recovery action; the app MUST NOT silently fight the
  server to stay connected.
- Both official endpoints and a locally run Showdown server MUST be selectable for
  development and practice; the official server is the default for real play.

Rationale: custom human-played clients are welcome on Showdown; automated or abusive clients
are not. Staying inside that line is a product requirement, not a nicety.

### V. Test-First on Real Battle Logs (NON-NEGOTIABLE)

Coach rules and protocol handling are verified against real recorded battles before they are
considered done.

- A corpus of real Monotype battle logs (recorded from the official server or the local
  simulator, with identifying information removed) MUST live in the repository as fixtures.
- Every explanation rule MUST be developed test-first and MUST ship with at least one fixture
  proving it triggers correctly and one proving it does not fire spuriously. New mechanics
  support begins with a failing fixture.
- The fixture corpus MUST cover the situations the coach claims to explain: damaging moves,
  status moves, stat changes, abilities, items, weather, terrain, entry hazards, status
  conditions, Tera, immunities, failed moves, and battle end.
- Golden tests MUST prove team import/export round-trips and that teams produced by the
  editor pass the official validation flow.
- Protocol handling MUST degrade gracefully on anything unrecognised: show the raw log line
  and a generic card, never crash or desync the visible battle state.

Rationale: explanations that are subtly wrong are worse than none. Recorded logs are the
only cheap, repeatable oracle for "what actually happened".

### VI. Radical Simplicity (YAGNI)

Build the smallest set of moving parts that satisfies the approved specification.

- Prefer existing packages (`@pkmn/protocol`, `@pkmn/client`, `@pkmn/dex`, `@pkmn/img`,
  `@smogon/calc`, and the vendored official client code) over new code. Do not write a
  battle engine, dex, protocol parser, or team format.
- No plugin system, no generic abstraction with a single consumer, no configuration options
  nobody asked for, no speculative multi-format support. Target the current Gen 9 Monotype
  singles format only.
- The Rust side of the desktop shell is a thin capability layer (login request, credential
  storage, team file storage, opening links). Game logic, protocol parsing, and explanation
  rules MUST NOT live in Rust.
- Deletion is a preferred simplification. Unused code and vendored files that are not
  imported MUST be removed rather than left behind.
- Each significant complexity increase MUST record in the plan: the problem, the simpler
  alternative considered, why it was rejected, and the ongoing cost.

Rationale: a small codebase is the only one a single maintainer can keep correct against a
living protocol and a moving upstream client.

### VII. Showdown Compliance (NON-NEGOTIABLE)

ShowdownEnhanced MUST be fully compliant with Pokémon Showdown's published rules
(https://pokemonshowdown.com/rules) and protocol documentation, and MUST behave as an
ordinary, human-operated third-party client with no privileged or hidden access.

- **No cheating**: the app MUST NOT exploit bugs or undocumented behaviour, game the ladder
  (including intentional losses, win-trading, or battling own accounts), manipulate the
  turn timer, impersonate staff, or gain any advantage the official client does not have.
  Principle I's no-advantage rule is part of this compliance.
- **No automation**: the app is a client, never a bot. It MUST send only the protocol
  messages a human client would send in direct response to explicit user actions, on the
  documented public protocol and officially served endpoints. It MUST NOT join queues,
  pick teams, choose moves, or respond to prompts on its own.
- **Respect moderation and server controls**: locks, mutes, bans, kicks, rate limits, and
  room rules MUST be surfaced to the user and obeyed. The app MUST NOT reconnect, re-login,
  or switch accounts to evade a punishment, and MUST back off rather than hammer the server
  on errors or rate limits.
- **One honest identity**: the app identifies itself with a recognizable client name and
  version where the protocol provides a field for it, opens a single session per signed-in
  account, and never runs multiple accounts at once.
- **No data harvesting**: the app MUST NOT scrape replays, ladder data, user lists, or
  other players' information. The only server data it retains is the user's own team data
  and battle history. Opponent information seen in a battle MUST NOT be accumulated into
  any cross-battle scouting, profiling, or lookup feature.
- **Assets**: sprites, data, and reference text are loaded from or attributed to their
  official sources; the app does not redistribute assets it has no right to redistribute,
  and does not present itself as an official Pokémon Showdown product.
- **Ambiguity is resolved conservatively**: where the rules or protocol are unclear about
  whether a feature is acceptable, the feature is not built until the ambiguity is
  resolved in the conservative direction. Every feature touching server interaction is
  checked against a committed compliance checklist mapped to the published rules.

Rationale: custom human-played clients are welcome on Showdown, but the rules put cheating,
automation, and abuse squarely out of bounds, and moderators have discretion. Compliance is
a condition of connecting to the official server at all.

## Platform & Technology Constraints

- **Target platform**: Windows 10/11 x64 with the WebView2 runtime available. macOS, Linux,
  mobile, and web hosting are out of scope.
- **Desktop shell**: Tauri v2. Capabilities are limited to what the app needs. The webview
  loads no remote scripts, styles, or frames. The only remote content allowed in the webview is
  (a) Showdown's own login page if a fallback is needed, and (b) official Pokémon Showdown image
  endpoints serving sprites and icons for display (via `@pkmn/img`, per spec FR-053 and
  Principle II), restricted by a CSP allowlist naming only those hosts.
- **Frontend**: TypeScript 6.x and Preact 10.29.x, bundled with esbuild, in a pnpm workspace.
  Preact and TypeScript major versions match the official client (which bundles with Vite 8;
  esbuild is this project's bundler choice), which keeps the vendored team builder modules
  copy-compatible.
- **Licence**: the project is licensed AGPL-3.0. The root `LICENSE` file, `VENDOR.md`
  attributions, and source availability for any distributed build are part of the definition
  of done.
- **Repository layout**: `coach/` (pure TypeScript explanation engine, no UI or DOM),
  `teambuilder/` (vendored official modules, shims, Monotype additions), `app/` (Preact UI),
  `desktop/` (Tauri shell and Rust commands), `specs/` (SDD documents), `tests/fixtures/`.
- **Data**: `@pkmn/*` packages pinned to exact versions; the vendored client's `BattleDex`
  wrapper and the coach's data access meet in one shared module. Data tables are never
  hand-edited.
- **Local storage**: teams as Showdown-format text plus metadata in the user's app-data
  directory; battle history in a local file; settings in a local file. No database server.
- **Accessibility**: all battle controls reachable by keyboard, visible focus states,
  color is never the only carrier of meaning (type effectiveness and stat changes always
  carry text or an icon), and text scales with the system setting.

## Development Workflow & Quality Gates

- Work proceeds spec → (clarify) → plan → tasks → implement. Every plan MUST include a
  Constitution Check section; tasks reference the requirement IDs they satisfy.
- Every plan and every change touching server interaction, explanations, or team data MUST
  pass the committed Showdown compliance checklist (published rules, protocol, automation,
  data harvesting, hidden information, no-advantage review). A release MUST NOT ship with
  an unresolved compliance finding.
- Every change MUST pass these blocking gates: TypeScript typecheck, lint/format, unit and
  component tests, coach fixture tests, team import/export golden tests, the compliance
  checklist, and the Rust `cargo check`/`clippy` when the desktop shell changed.
- Vendored upstream code is tracked in `VENDOR.md` (source repository, commit, AGPL-3.0
  licence, file list, local modifications). Updating the pin is its own change with its own
  test run.
- Every release MUST verify licence compliance: root `LICENSE` is AGPL-3.0, `VENDOR.md`
  records the AGPL-3.0 upstream licence for every vendored file, `@pkmn/*` MIT notices are
  intact, and any distributed binary is paired with complete corresponding source.
- UI changes MUST cover the loading, empty, error, and populated states and MUST include
  screenshots in the pull request. Explanations MUST be reviewed for novice readability: one
  plain-language summary line first, expandable math and details second.
- Definition of done: requirement satisfied with passing tests, fixtures added for new
  mechanics, docs and `VENDOR.md` updated, no secrets, no dead code, no unlabelled inference.
- Reviewers MUST reject changes that violate this constitution, even when the feature works.

## Governance

This constitution supersedes conflicting local conventions, habits, and tooling defaults.
Where guidance is silent, the simplest option consistent with these principles wins.

- **Amendments**: propose a change as a pull request editing this file, stating the
  motivation, the affected principles, and any migration work required. Approval by at least
  one maintainer is required. The amendment takes effect when merged.
- **Versioning**: semantic versioning applies to this document. MAJOR for removal or
  redefinition of a principle that invalidates existing work; MINOR for a new principle,
  section, or materially expanded requirement; PATCH for clarification, wording, or typo
  fixes with no behavioral change.
- **Compliance review**: every plan and pull request MUST be checked against these
  principles. A violation is either fixed or recorded as an approved, time-bounded exception
  with an owner and a removal date. Auto-play or automation on the official server,
  evading moderation, decision support or predictions about unchosen actions, committed
  secrets, fabricated mechanics claims, and unexplained game-data copies are never
  granted exceptions.
- **Runtime guidance**: templates under `.specify/templates/` and feature documents under
  `specs/` MUST be read as subordinate to this constitution; update them when they conflict.
- **Review cadence**: the constitution MUST be re-read at the start of each feature and
  revisited whenever the platform, upstream client pin, or product scope changes materially.
- **Sync Impact Report**: amendments MUST leave a temporary report at the top of this file
  describing version change, modified/added/removed sections, and deferred items. It is
  scratch material for review and MUST be removed before the amendment is committed.

**Version**: 1.2.1 | **Ratified**: 2026-12-17 | **Last Amended**: 2026-12-17

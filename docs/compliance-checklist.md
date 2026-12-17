# ShowdownEnhanced Compliance Checklist (FR-052, Principle VII)

Completed for every release; the contract source is
`specs/001-monotype-learning-client/contracts/compliance-checklist.md`. A release MUST NOT ship with
an unresolved finding. Ambiguous features are not built until resolved conservatively.

Mapped to https://pokemonshowdown.com/rules and the Showdown protocol documentation.

## A. Protocol & identity

- [ ] Every outgoing protocol message is listed in `contracts/desktop-ipc.md` inventory and triggered
      by an explicit user action or connection/login upkeep only (automated audit of send call sites).
- [ ] App identifies itself honestly (`ShowdownEnhanced/<version>` User-Agent / client identifier
      where protocol allows); does not impersonate staff or the official client.
- [ ] Only documented protocol messages/endpoints used; no undocumented behavior or bug exploitation.
- [ ] At most one active session per account; no multi-account support or simultaneous connections.
- [ ] Login uses documented `challstr` + `POST https://play.pokemonshowdown.com/api/login` (or the
      explicitly configured local server's login endpoint); assertion sent via `/trn`.

## B. No automation / no advantage

- [ ] No automatic queueing, team selection, preview confirm, move/switch choice, or forfeit;
      timers never trigger actions on the player's behalf (FR-015). The only automatic sign-in is
      the single launch-restore attempt for the saved session (at most once per app launch, no
      retries, FR-003); after any failure, disconnect, kick, or conflict there is no automatic
      re-login (FR-049).
- [ ] No reconnect/retry tight loops; backoff on errors/rate limits; user-initiated reconnect only.
- [ ] Coach is retrospective-only: forbidden output audit (recommendations, best move/switch, damage/
      speed/KO estimates for considered actions, win probability, unrevealed set prediction,
      team-preview inference, threat alerts) passes with zero findings (SC-011).
- [ ] No hidden-information leakage: coach input/projection contains only revealed stream data (SC-009).
- [ ] No ladder gaming, win-trading, timer manipulation, or own-account battling features exist.

## C. Moderation & server controls

- [ ] Mutes, locks, bans, kicks, timer warnings, rate limits rendered faithfully in server's terms;
      affected action stopped; no evasion/account switch.
- [ ] Room/battle messages (including moderation notices/broadcasts) rendered faithfully without
      filtering or alteration (FR-051).
- [ ] Disconnect/session-conflict/server-restart states surfaced plainly with recovery action;
      local data intact; no malformed/repeated requests.

## D. Data handling / privacy

- [ ] Only official Showdown endpoints (or explicitly configured local server) contacted; automated
      host-allowlist check passes (SC-008, FR-043).
- [ ] No telemetry, analytics, crash reporting, or update pings.
- [ ] Credentials stored only in Windows Credential Manager; secret scan of files/logs/exports finds
      zero credential material (FR-044, SC-008).
- [ ] No scraping/bulk collection of replays/ladder/user lists/other players' info (FR-050).
- [ ] No cross-battle opponent profile, scouting notes, or lookup data; per-battle opponent isolation
      tested (SC-012).
- [ ] Only user's own teams, history, settings stored locally in open human-readable formats.

## E. Assets, attribution & licence

- [ ] Sprites/data/reference text from official sources or used under licence with attribution;
      `VENDOR.md` records source repo/commit/licence/files/modifications; pinned `@pkmn/*` versions
      recorded and shown in About.
- [ ] Root `LICENSE` is AGPL-3.0; `VENDOR.md` records the AGPL-3.0 upstream licence and copyright
      for every vendored `smogon/pokemon-showdown-client` file; `@pkmn/*` MIT notices are intact.
- [ ] Complete corresponding source is published / offered with every distributed binary
      (AGPL-3.0 source-availability obligation, Constitution Principle II).
- [ ] App does not present itself as an official Pokémon Showdown product; README carries the
      non-affiliation disclaimer.
- [ ] WebView loads no remote scripts, styles, or frames; remote content is limited to official
      Showdown image endpoints for sprites/icons (CSP allowlist) and the login page fallback
      (Constitution Platform Constraints).

## F. Testing & gates

- [ ] TypeScript typecheck passes.
- [ ] Lint/format passes.
- [ ] Unit + component tests pass (loading/empty/error/populated states covered).
- [ ] Coach fixture corpus (≥25 real Gen 9 Monotype battles, PII stripped) passes with **every
      registered rule** (each rule id in `coach/src/rules/registry.ts`) having at least one positive
      and one negative fixture, verified by a registry-coverage check; ≥95% specific cards; factual
      claims match log (SC-002/003, Constitution V).
- [ ] Team import/export golden tests (≥30 teams across 18 types) and server validation parity pass
      (SC-005).
- [ ] `cargo check` + `cargo clippy` pass when desktop shell changed.
- [ ] UI accessibility check: keyboard-only operation, visible focus, non-colour-only meaning, system text scaling without clipping (FR-045).
- [ ] Screenshots included for UI changes.
- [ ] No dead code/unimported vendored files; docs updated.

## Sign-off

| Release                   | Date | Reviewer | Open findings |
| ------------------------- | ---- | -------- | ------------- |
| (pending first milestone) |      |          |               |

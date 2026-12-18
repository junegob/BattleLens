# Battle Lens

A standalone Windows desktop client for Pokémon Showdown focused on **learning Monotype**.
It lets you build a legal Monotype team offline and play real Gen 9 Monotype ladder battles on the
official Pokémon Showdown server, and — after every action — explains in plain language what just
happened and why.

The coach is strictly retrospective: it explains completed events and current state only. It gives
no advice, no predictions, no damage/speed calculators for decisions, and performs no automated
actions.

## Overview

- **Desktop shell**: Tauri v2 + WebView2 with a thin Rust capability layer (login POST, Windows
  Credential Manager, app-data storage, single WebSocket bridge, allowlisted external links).
- **Frontend and coach**: TypeScript 6 + Preact 10.29 + esbuild in a pnpm workspace
  (`coach/`, `teambuilder/`, `app/`, `desktop/`).
- **Shared game data**: pinned `@pkmn/dex`, `@pkmn/sim`, `@pkmn/protocol`, and `@pkmn/client`
  (all MIT), accessed only through `coach/src/dex/`; `@pkmn/img` (MIT) is used only to compute
  sprite/icon URLs. No Pokémon sprite images are stored in this repository or bundled in the app:
  they are loaded on demand from the allowlisted official Showdown image hosts and cached locally
  on each user's machine under the app-data `sprite-cache` folder.
- **Pokédex flavor text**: species hover cards show a randomly selected generation's English
  Pokédex entry from the static shared-dex table `coach/src/dex/species-flavor.json`, generated at
  development time from PokeAPI's pinned CSV export (`PokeAPI/pokeapi` commit
  `b5b860c21d16c158c53cf5a26bc576fac17ea1e9`, BSD-3-Clause) by
  `tools/generate-species-flavor.mjs` (PokeAPI's BSD-3-Clause notice is retained in
  `coach/src/dex/SPECIES_FLAVOR_LICENSE`). The app reads the table locally and makes no runtime
  request to PokeAPI; the flavor text remains the property of its respective rights holders.
- **Team builder**: unmodified upstream Showdown team-editor modules vendored from
  [`smogon/pokemon-showdown-client`](https://github.com/smogon/pokemon-showdown-client)
  (AGPL-3.0) with additive shared-dex shims and Monotype support.
- **Pinned data version**: surfaced in the Settings & About screen from the canonical
  `DataVersion` object (`getDataVersion()`).
- **Game formats**: team building and battling support the Gen 9 singles formats from the pinned
  `@pkmn/sim` format set - Monotype, OU, UU, RU, NU, PU, ZU, Ubers/Ubers UU, LC/LC UU, Anything
  Goes, National Dex variants, CAP, Balanced/Pure Hackmons, BSS Reg I, and Random Battle singles.
  Teams carry their own format, local/server validation uses that format (`/vtm <format>`), and the
  Lobby queues any format the server advertises (random formats queue without a team). The coach is
  format-generic retrospective explanation; no format-specific coach rules are written yet.

## Status

Spec-driven development (SDD), Phases 1–8 complete: workspace scaffold, foundation, US1
retrospective coach engine and feed, US2 account session/lobby/battle/history, US3 offline vendored
team builder, US4 static own-team type-chart analysis view, US5 offline battle history review, and
Phase 8 polish (compliance audits, Settings & About, English-only copy audit, accessibility audit
and screenshots, performance validation, documentation, and validation gates).

- Constitution: [`.specify/memory/constitution.md`](.specify/memory/constitution.md) (v1.2.2)
- Specification: [`specs/001-monotype-learning-client/spec.md`](specs/001-monotype-learning-client/spec.md)
- Plan, research, data model, contracts: [`specs/001-monotype-learning-client/`](specs/001-monotype-learning-client/)
- Compliance checklist and evidence: [`docs/compliance-checklist.md`](docs/compliance-checklist.md)
- Usability validation protocol and rubric: [`docs/usability-validation.md`](docs/usability-validation.md)
- SDD commands live in `.opencode/commands/speckit.*.md` (GitHub Spec Kit 1.4.5)

Automated validation gates pass on the supported Node/pnpm toolchain, including the compliance
audits and the 50-battle local/mock soak run; `docs/compliance-checklist.md` records the evidence
and **0 unresolved code findings**, with final release sign-off pending the manual validation items
below. Manual validation items that require a human or an environment prerequisite remain
explicitly marked pending there: final official-server login/queue/battle and validator parity
smoke check, interactive desktop GUI walkthrough and packaged release binary/source-offering
verification (`pnpm tauri dev` launch smoke, Rust `cargo check`, clippy, fmt, and tests pass on
this workstation), Windows system text-size/screen-reader manual check, and the five
first-time-player usability sessions described in `docs/usability-validation.md`.

## Prerequisites

- Windows 10/11 x64 with the WebView2 runtime.
- Node 22 LTS and pnpm 10.
- Rust stable with MSVC build tools (Desktop development with C++) for the Tauri desktop shell.
- Rust dependency audit tool: `cargo install cargo-audit --locked` (required for `pnpm run audit`).
- Optional: a locally run Pokémon Showdown server for development/practice at a loopback address
  configured explicitly in Settings & About.

## Build, run, and test

```powershell
pnpm install
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:coach
pnpm test:teambuilder
pnpm test:app
pnpm test:compliance
pnpm run audit
pnpm build

# Desktop shell gates (requires Rust stable + MSVC build tools)
pnpm tauri dev
cd desktop
cargo check
cargo clippy -- -D warnings
cargo fmt --check
cargo test
```

Headless validation against recorded Gen 9 Monotype logs uses the local, git-ignored fixture corpus
under `tests/fixtures/battles/logs/` when present; synthetic fixtures exercise the same rules in a
clean checkout.

## Try the battle screen without another player

`tools/practice-server.mjs` is a development-only, loopback-only mock Showdown server for trying
the Lobby, Team Preview, Battle, Coach, and History screens without contacting the official server
or queueing against a real player. It accepts any non-empty username/password, accepts uploaded
teams, advertises the supported Gen 9 formats, and answers queue search with a scripted battle
against a local Practice Bot that uses your uploaded team's nicknames, species, and moves (falling
back to Struggle if all move PP is spent) so a battle can be played through to its result.

1. Start the practice server (defaults to `127.0.0.1:8000`; pass a port to change it):

   ```powershell
   node tools/practice-server.mjs
   ```

2. In **Settings & About**, choose **Local Showdown server (development or practice)** and enter
   `ws://127.0.0.1:8000/showdown/websocket`, then save. The login endpoint is derived as
   `http://127.0.0.1:8000/api/login`.
3. Sign in with any non-empty username and password (for example `Tester` / `practice`).
4. Create or import a Gen 9 Monotype team (for example from `tests/fixtures/teams/fire-01.txt`) and
   save it; the practice server returns a server-accepted validation for the team.
5. In **Lobby**, select the team and choose **Start queue**. After a short delay the battle opens
   with team preview; confirm your order, then use moves, switches, or confirmed forfeit. The
   battle ends normally and is saved to local history. Random formats also work without a team.
6. Before using the official server again, switch the server mode back to Official.

The practice server is not part of the shipped app, binds only to `127.0.0.1`, and is not used by
the automated test suite.

## Licence and source availability (AGPL-3.0)

Battle Lens is licensed under the **GNU Affero General Public License v3.0**
(`AGPL-3.0-only`; see [`LICENSE`](LICENSE)). The complete corresponding source of this project —
including all `coach/`, `teambuilder/`, `app/`, and `desktop/` sources, the vendored upstream files
and additive shims under `teambuilder/vendor/` and `teambuilder/src/vendor-shims/`, and the pinned
dependency lockfile `pnpm-lock.yaml` — is this repository.

Under AGPL-3.0, anyone who distributes a built application or modified version MUST make the
complete corresponding source available to recipients under the same licence. Distributors of
Battle Lens binaries must publish or offer that corresponding source alongside the binary.

Vendored files from `smogon/pokemon-showdown-client` (commit
`1926a241109d15260626dbdb1aa3dd6edc976a54`, AGPL-3.0) are recorded in
[`teambuilder/vendor/VENDOR.md`](teambuilder/vendor/VENDOR.md). The `@pkmn/*` packages are MIT and
their upstream licence notices remain intact in their installed packages.

## Sprites and third-party artwork

Battle Lens does not bundle or redistribute Pokémon sprite images or type icons. The MIT-licensed
`@pkmn/img` package is used only to resolve image URLs from species/type metadata (including the official type icons such as `/sprites/types/Water.png`); the desktop
shell validates each URL against Pokémon Showdown's public image host
(`https://play.pokemonshowdown.com/sprites/...`, allowlisted in the desktop CSP), loads the image on
demand, and caches it locally in the app-data `sprite-cache` folder for faster and offline reuse.
Those cached copies stay on the user's machine and are not part of the distributed app. Pokémon
names, characters, and
artwork remain the property of their respective rights holders. Pokémon Showdown's sprite files
include official game-derived and community-made artwork and are not relicensed by this project's
AGPL licence or by `@pkmn/img`'s MIT licence. Do not copy, mirror, or package sprite images in a
distributed build unless you have the right to redistribute them, keep the unofficial fan-made
disclaimer visible, and respect Pokémon Showdown's rules and usage expectations (the `@pkmn/img`
documentation also recommends self-hosting/mirroring to avoid driving up Showdown's bandwidth
costs; that option requires checking the artwork rights first). This is a project note, not legal
advice; review the applicable terms and seek legal advice for release or commercial distribution.

## Disclaimer

Battle Lens is an unofficial, fan-made client. It is not affiliated with, endorsed by, or
sponsored by Pokémon Showdown, Smogon, Nintendo, Creatures Inc., GAME FREAK inc., or The Pokémon
Company. Pokémon and Pokémon character names are trademarks of their respective owners.

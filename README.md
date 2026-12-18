# Battle Lens

A standalone desktop client for Pokémon Showdown on **Windows and Linux**, focused on **learning
Monotype**. Battle Lens lets you build a legal Monotype team offline, play real Gen 9 Monotype
ladder battles on the official Pokémon Showdown server (or an explicitly configured loopback
practice server), and read a plain-language, retrospective explanation of every logged action.

The coach is strictly retrospective: it explains completed events and current state only. It gives
no advice, no predictions, no damage/speed calculators for decisions, and performs no automated
actions.

## What this is

Battle Lens is a Tauri v2 desktop app (WebView2 on Windows, WebKitGTK on Linux) with a
Preact/TypeScript frontend and a thin Rust capability layer. It connects directly to Pokémon
Showdown over its normal WebSocket protocol and keeps your teams, battle history, settings, and
sprite cache on your own machine.

It is not a bot, an overlay, a damage calculator, or a Showdown replacement. It is a study and
play client built around one question: **what just happened in this battle, and why?**

## Why should you use it

- **Learn Monotype by playing.** Queue Gen 9 Monotype on the official server, then read plain
  explanations of completed turns, moves, abilities, items, statuses, field effects, and stat
  changes as the battle unfolds.
- **No hidden-information coaching.** The Battle Log and History viewer explain only what is
  visible in the battle log and your own team. The coach never predicts, recommends a move, or
  computes damage or speed for your decision.
- **Build legal teams offline.** The team builder checks species, moves, abilities, items, EVs,
  IVs, natures, and Monotype shared-type rules locally, imports/exports standard Showdown teams,
  and only enables queueing after server-sourced validation accepts the team.
- **Study your team before you queue.** The Team Study screen shows a static type-chart analysis
  of your own team, plus species and move reference information with keyboard-accessible
  tooltips.
- **Review and learn from past battles.** Local History stores your logs; the viewer steps through
  turns, replays lightweight CSS battle animations, and lets you search, filter, export, or delete
  entries. Nothing is uploaded.
- **Readable on your desktop.** Windows and Linux builds, System/Light/Dark themes,
  reduced-motion support, keyboard navigation, visible focus states, and an optional Battle
  animations toggle.
- **Updates built in.** Future signed releases are published on GitHub Releases and can be checked
  and installed from **Settings & About → Application → Updates**.

## Screenshots

| Battle and coach                                                                                                                           | Build and study teams                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/battle-populated.png" alt="Battle screen with active Pokémon, moves, and retrospective Battle Log" width="420"> | <img src="docs/screenshots/team-editor-populated.png" alt="Team builder editing a Pokémon set with type badges and move cards" width="420"> |
| <img src="docs/screenshots/coach-feed-populated.png" alt="Battle Log retrospective explanation cards" width="420">                         | <img src="docs/screenshots/team-study-populated.png" alt="Team Study type-chart analysis view" width="420">                                 |

| History and review                                                                                                                      | Settings, About, and updates                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/history-list-populated.png" alt="History list with search, filters, and saved Monotype battles" width="420"> | <img src="docs/screenshots/settings-about-populated.png" alt="Settings and About Application tab with appearance, animations, and updates" width="420"> |
| <img src="docs/screenshots/history-viewer-populated.png" alt="History viewer replaying a saved battle turn by turn" width="420">        | <img src="docs/screenshots/settings-about-about.png" alt="Settings and About About tab with version, licence, and attribution" width="420">             |

More loading, empty, error, and populated state screenshots for every screen are in
[`docs/screenshots/`](docs/screenshots).

## How to install it

Open the [Battle Lens GitHub Releases page](https://github.com/junegob/BattleLens/releases) and
pick the build for your operating system. `SHA256SUMS.txt` contains SHA-256 checksums for every
downloadable build; verify a download before running it if you want extra assurance.

### Windows (10/11 x64)

1. Download one of these builds for version 0.1.0:
   - **Recommended installer:** `Battle.Lens_0.1.0_x64-setup.exe` (NSIS; installed per-user and
     used by in-app updates).
   - **MSI installer:** `Battle.Lens_0.1.0_x64_en-US.msi` (for managed deployments).
   - **Portable build:** `Battle.Lens_0.1.0_x64-portable.exe` or
     `Battle.Lens_0.1.0_x64-portable.zip` (no installer; WebView2 must already be installed).
2. Run the installer or launch the portable executable. Battle Lens requires the Microsoft Edge
   WebView2 Runtime; the installer's bootstrapper downloads WebView2 if it is missing.
3. Launch **Battle Lens** from the Start menu (or from the portable executable). Windows may show
   a SmartScreen warning for a new unsigned build; choose **More info → Run anyway** only if you
   downloaded it from this repository's Releases page and its checksum matches `SHA256SUMS.txt`.

### Linux (x86_64)

Linux builds are produced for x86_64 distributions with GTK 3 and WebKitGTK 4.1.

1. Download one of these builds for version 0.1.0:
   - **AppImage (recommended for most distributions):** `Battle.Lens_0.1.0_amd64.AppImage` — a
     single portable executable; make it executable with
     `chmod +x Battle.Lens_0.1.0_amd64.AppImage` and run it. If FUSE is unavailable, run it with
     `--appimage-extract-and-run`.
   - **Debian/Ubuntu package:** `Battle.Lens_0.1.0_amd64.deb` — install with
     `sudo apt install ./Battle.Lens_0.1.0_amd64.deb`.
   - **Fedora/RHEL package:** `Battle.Lens-0.1.0-1.x86_64.rpm` — install with
     `sudo dnf install ./Battle.Lens-0.1.0-1.x86_64.rpm`.
2. On minimal installations make sure the WebKitGTK 4.1 runtime and Secret Service provider (for
   example `gnome-keyring` or `KWallet`) are installed; the `.deb`/`.rpm` packages declare their
   distribution dependencies automatically.
3. Launch **Battle Lens** from your application launcher or by running the AppImage. Linux builds
   are not OS-code-signed; verify the published `SHA256SUMS.txt` checksum. In-app updates on Linux
   apply to the AppImage build; if you installed via `.deb` or `.rpm`, update through your package
   manager or download the newer package.

Battle Lens 0.1.0 is the first release. Windows builds are not signed with a commercial Windows
certificate, so SmartScreen reputation may take time to build.

### Build from source

Prerequisites:

- **Windows:** Windows 10/11 x64 with the WebView2 runtime, Rust stable (1.90 or newer) with MSVC
  build tools (Desktop development with C++).
- **Linux:** x86_64 with `build-essential`, `libwebkit2gtk-4.1-dev`,
  `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf`, `libxdo-dev`, `libssl-dev`,
  `libdbus-1-dev`, `pkg-config`, `rpm`, and `file` (on Debian/Ubuntu:
  `sudo apt-get install -y build-essential libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev patchelf libxdo-dev libssl-dev libdbus-1-dev pkg-config rpm file`).
- Node 22 LTS and pnpm 10.
- Rust dependency audit tool: `cargo install cargo-audit --locked` (required for `pnpm run audit`).
- Optional: a locally run Pokémon Showdown server for development/practice at a loopback address
  configured explicitly in Settings & About.

From the repository root:

```powershell
pnpm install
pnpm build
pnpm tauri build
```

Bundles are written under `desktop/target/release/bundle/`: NSIS `.exe`, `.msi`, and the
standalone executable on Windows; `.AppImage`, `.deb`, and `.rpm` on Linux. For development, run
`pnpm tauri dev`.

## Using Battle Lens

1. **Sign in** to the official Pokémon Showdown server, or configure a local loopback server in
   **Settings & About → Show advanced → Server**.
2. **Build or import a team** in **Teams**. Local checks are labelled as a local preview; the Lobby
   only allows queueing when the server accepts the team for the selected format.
3. **Queue** from the Lobby, choose your lead in Team Preview, and play the battle using moves,
   switches, or a confirmed forfeit.
4. **Read the Battle Log** beside the battlefield. It explains logged events and current state
   retrospectively, with optional animation cues for moves, hits, statuses, switches, and faints.
5. **Review later** in **History**. Saved battles replay offline turn by turn, with animations
   shared with the live Battle screen and export to standard Showdown log text.
6. **Study your team** in **Team Study** for a static type-chart view of your own team.

## In-app updates

Battle Lens uses the official Tauri updater plugin with signed GitHub Releases artifacts.

- Open **Settings & About → Application → Updates** and select **Check for updates**.
- Battle Lens reads
  `https://github.com/junegob/BattleLens/releases/latest/download/latest.json` from the Rust
  updater plugin (not from the WebView page), compares the signed release version with the
  installed version, and shows release notes when a newer version exists.
- Choose **Download and install** to fetch and verify the signed update package (NSIS installer on
  Windows, AppImage on Linux), then restart the app. No update is downloaded or installed
  automatically.
- Update manifests and packages are verified against the updater public key embedded in
  `desktop/tauri.conf.json`. The private signing key is never committed; it is stored outside the
  repository and supplied to CI through the `TAURI_SIGNING_PRIVATE_KEY` secret.
- If an update check fails or is run outside the installed desktop shell, the app reports the
  problem in plain language without blocking the rest of Settings.

<img src="docs/screenshots/settings-about-updates.png" alt="Updates panel showing version 0.2.0 is available with release notes and a Download and install button" width="560">

### Publishing a release (maintainers)

The [`.github/workflows/release.yml`](.github/workflows/release.yml) workflow runs when a `v*` tag
is pushed. It builds Windows (NSIS setup `.exe`, `.msi`, portable `.exe`/`.zip`) and Linux
(`.AppImage`, `.deb`, `.rpm`) bundles in a matrix, merges both platforms into the signed
`latest.json` updater manifest, attaches combined `SHA256SUMS.txt`, and publishes the GitHub
Release only after every job succeeds.

Required repository secrets:

- `TAURI_SIGNING_PRIVATE_KEY` — contents of the Tauri updater private key file.
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — optional key password (empty when the key has no password).

Before tagging a release, bump the version in `package.json`, `app/package.json`,
`desktop/Cargo.toml`, and `desktop/tauri.conf.json`, then push a tag such as `v0.2.0`. The
updater endpoint always points at the latest non-draft GitHub Release.

## Overview

- **Desktop shell**: Tauri v2 with WebView2 on Windows and WebKitGTK on Linux, plus a thin Rust
  capability layer (login POST, Windows Credential Manager / Linux Secret Service credentials,
  app-data storage, single WebSocket bridge, allowlisted external links, and signed in-app
  updates).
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

## Privacy and local data

- **No telemetry, analytics, or crash reporting.** Battle Lens has no analytics SDK, no background
  network loop, and no remote logging.
- **Network scope**: Showdown WebSocket/login endpoints, allowlisted Showdown sprite/icon hosts,
  the configured loopback practice server, and the updater check/download from GitHub Releases when
  you use **Check for updates**.
- **Local storage**: teams, settings, and battle history live in the app data directory. Passwords
  are stored only in the operating system credential store (Windows Credential Manager on Windows,
  Secret Service via the system keyring on Linux). Battle logs are saved as plain text on your
  machine, so treat exported logs and history files as private data.
- **No bundled artwork**: sprites and type icons are fetched on demand and cached locally under
  `sprite-cache`.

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

`pnpm run audit` runs the JavaScript production dependency audit (`pnpm audit --prod`) and the
Rust advisory audit (`cargo audit --file desktop/Cargo.lock`); `pnpm run audit:js` and
`pnpm run audit:rust` run each half separately. If `cargo-audit` is not on `PATH`, the script also
looks in `%USERPROFILE%\.cargo\bin`.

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

## Project status and documentation

Spec-driven development (SDD), Phases 1-8 complete: workspace scaffold, foundation, US1
retrospective coach engine and feed, US2 account session/lobby/battle/history, US3 offline vendored
team builder, US4 static own-team type-chart analysis view, US5 offline battle history review, and
Phase 8 polish (compliance audits, Settings & About, English-only copy audit, accessibility audit
and screenshots, performance validation, documentation, and validation gates). Version 0.1.0 adds
signed in-app updates from GitHub Releases.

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
verification on Windows and Linux, system text-size/screen-reader manual check, and the five
first-time-player usability sessions described in `docs/usability-validation.md`.

## Licence and source availability (AGPL-3.0)

Battle Lens is licensed under the **GNU Affero General Public License v3.0**
(`AGPL-3.0-only`; see [`LICENSE`](LICENSE)). The complete corresponding source of this project -
including all `coach/`, `teambuilder/`, `app/`, and `desktop/` sources, the vendored upstream files
and additive shims under `teambuilder/vendor/` and `teambuilder/src/vendor-shims/`, and the pinned
dependency lockfile `pnpm-lock.yaml` - is this repository.

Under AGPL-3.0, anyone who distributes a built application or modified version MUST make the
complete corresponding source available to recipients under the same licence. Distributors of
Battle Lens binaries must publish or offer that corresponding source alongside the binary. Release
assets link back to this repository, which is the complete corresponding source.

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

Screenshots in `docs/screenshots/` show the app with sprites loaded on demand from the public
Showdown image hosts for documentation; they are not packaged into the application.

## Disclaimer

Battle Lens is an unofficial, fan-made client. It is not affiliated with, endorsed by, or
sponsored by Pokémon Showdown, Smogon, Nintendo, Creatures Inc., GAME FREAK inc., or The Pokémon
Company. Pokémon and Pokémon character names are trademarks of their respective owners.

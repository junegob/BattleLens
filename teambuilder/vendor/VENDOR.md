# Vendored Showdown client modules

Battle Lens vendors one unmodified module from the official Pokémon Showdown client so the offline
team builder can parse, serialize, and pack teams in the upstream Showdown text format without
remote runtime code or a CDN. The app's team editor is Battle Lens's own TypeScript/Preact
implementation backed by the shared coach dex.

## Source

- Repository: <https://github.com/smogon/pokemon-showdown-client>
- Commit: `1926a241109d15260626dbdb1aa3dd6edc976a54`
- Upstream path: `play.pokemonshowdown.com/src/`
- Upstream package: `pokemon-showdown-client` 0.11.2
- Licence: **GNU Affero General Public License v3.0 (AGPL-3.0)** for the client as a whole. The
  full upstream licence text is copied verbatim to `teambuilder/vendor/LICENSE`. The upstream
  repository's `package.json` declares `"license": "AGPL-3.0"`.
- Copyright: © Pokémon Showdown contributors, including Guangcong Luo
  <guangcongluo@gmail.com> (author of the upstream client modules). The upstream project's
  AGPL-3.0 distribution licence covers the vendored file below. Battle Lens itself is distributed
  under AGPL-3.0-only (see the repository root `LICENSE`).

## Vendored upstream file (unmodified)

| File under `teambuilder/vendor/` | Upstream path | Purpose | Licence |
| --- | --- | --- | --- |
| `battle-teams.ts` | `play.pokemonshowdown.com/src/battle-teams.ts` | Showdown team text import/export, packed team parser/serializer, set helpers | AGPL-3.0 (upstream client) |
| `LICENSE` | `LICENSE` | Verbatim upstream AGPL-3.0 licence text | AGPL-3.0 |

No upstream file was edited after copying; the byte-for-byte copy is checked by
`tests/teambuilder/vendor.test.ts`. Every file currently present under `teambuilder/vendor/` is
listed above or in the table below (this `VENDOR.md` file itself is documentation). The other
upstream editor, picker, tooltip, panel, and search modules that were previously vendored as
reference copies are not used by the app and were removed.

## Local modifications and additive shims

The upstream file above is **not modified**. To keep the shared coach dex as the single source of
game data (Constitution Principle II, FR-042), additive shims replace the `./battle-dex.ts` and
`./battle-dex-data.ts` imports used by `battle-teams.ts`. They are not upstream files and are
listed here for provenance:

| Local file | Kind | Purpose |
| --- | --- | --- |
| `teambuilder/vendor/battle-dex.ts` | Additive shim | Redirects the vendored relative `./battle-dex.ts` import to the shared-dex shim |
| `teambuilder/vendor/battle-dex-data.ts` | Additive shim | Redirects the vendored relative `./battle-dex-data.ts` import to the shared-dex shim |
| `teambuilder/src/vendor-shims/battle-dex.ts` | Additive shim | Exposes the minimal upstream-style `Dex`/`toID` API needed by `battle-teams.ts`, backed by `@battle-lens/coach/dex` |
| `teambuilder/src/vendor-shims/battle-dex-data.ts` | Additive shim | Exposes natures and stat tables derived from the shared dex, no hand-typed data |

`teambuilder/src/teams.ts` imports only `teambuilder/vendor/battle-teams.ts`, which resolves those
two shim imports locally. No remote runtime code, CDN, external stylesheet, external script, or
network URL is loaded by the vendored module or either shim.

## Source availability

Battle Lens is licensed AGPL-3.0-only. Complete corresponding source is this repository,
including `teambuilder/vendor/battle-teams.ts`, its shared-dex shims, and the pinned `@pkmn/*`
dependencies recorded in `pnpm-lock.yaml`.

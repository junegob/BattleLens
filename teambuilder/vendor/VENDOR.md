# Vendored Showdown client modules

These files are unmodified copies of team-builder modules from the official Pokémon Showdown
client, vendored so ShowdownEnhanced can use the upstream Showdown team text format, picker data,
stat calculations, and editor UI model offline without any remote runtime code or CDN.

## Source

- Repository: <https://github.com/smogon/pokemon-showdown-client>
- Commit: `1926a241109d15260626dbdb1aa3dd6edc976a54`
- Upstream path: `play.pokemonshowdown.com/src/`
- Upstream package: `pokemon-showdown-client` 0.11.2
- Licence: **GNU Affero General Public License v3.0 (AGPL-3.0)** for the client as a whole. The
  full upstream licence text is copied verbatim to `teambuilder/vendor/LICENSE`. The upstream
  repository's `package.json` declares `"license": "AGPL-3.0"`.
- Copyright: © Pokémon Showdown contributors, including Guangcong Luo
  <guangcongluo@gmail.com> (author of the upstream client modules). Files whose upstream header
  notes MIT (`battle-dex.ts`, `battle-dex-data.ts`, `battle-dex-search.ts`) remain covered by the
  upstream project's AGPL-3.0 distribution licence in this combined work. ShowdownEnhanced itself
  is distributed under AGPL-3.0-only (see the repository root `LICENSE`).

## Vendored upstream files (unmodified)

| File under `teambuilder/vendor/` | Upstream path | Purpose | Licence |
| --- | --- | --- | --- |
| `battle-teams.ts` | `play.pokemonshowdown.com/src/battle-teams.ts` | Showdown team text import/export, packed team parser/serializer, set helpers | AGPL-3.0 (upstream client) |
| `battle-dex-search.ts` | `play.pokemonshowdown.com/src/battle-dex-search.ts` | Picker/search data helpers | MIT (upstream header) / AGPL-3.0 distribution |
| `battle-tooltips.ts` | `play.pokemonshowdown.com/src/battle-tooltips.ts` | Stat calculation helpers (`BattleStatGuesser`, `BattleStatOptimizer`) and tooltips | AGPL-3.0 (upstream client, MIT battle engine header) |
| `battle-team-editor.tsx` | `play.pokemonshowdown.com/src/battle-team-editor.tsx` | Vendored team editor UI/model reference | AGPL-3.0 (upstream header) |
| `panel-teambuilder-team.tsx` | `play.pokemonshowdown.com/src/panel-teambuilder-team.tsx` | Team room panel wrapper | AGPL-3.0 (upstream header) |
| `panel-teambuilder.tsx` | `play.pokemonshowdown.com/src/panel-teambuilder.tsx` | Team builder panel | AGPL-3.0 (upstream header) |
| `miniedit.ts` | `play.pokemonshowdown.com/src/miniedit.ts` | Editor helper module | AGPL-3.0 (upstream client) |
| `battle-searchresults.tsx` | `play.pokemonshowdown.com/src/battle-searchresults.tsx` | Picker results UI module | AGPL-3.0 (upstream client) |
| `LICENSE` | `LICENSE` | Verbatim upstream AGPL-3.0 licence text | AGPL-3.0 |

No upstream file was edited after copying; byte-for-byte copies are checked by
`tests/teambuilder/vendor.test.ts`.

## Local modifications and additive shims

The upstream files above are **not modified**. To keep the shared coach dex as the single source
of game data (Constitution Principle II, FR-042), additive shim files are provided. They are not
upstream files and are listed here for provenance:

| Local file | Kind | Purpose |
| --- | --- | --- |
| `teambuilder/vendor/battle-dex.ts` | Additive shim | Redirects the vendored relative `./battle-dex.ts` import to the shared-dex shim |
| `teambuilder/vendor/battle-dex-data.ts` | Additive shim | Redirects the vendored relative `./battle-dex-data.ts` import to the shared-dex shim |
| `teambuilder/src/vendor-shims/battle-dex.ts` | Additive shim | Exposes the upstream-style `Dex`/`toID` API backed by `@showdown-enhanced/coach/dex` |
| `teambuilder/src/vendor-shims/battle-dex-data.ts` | Additive shim | Exposes natures/stat tables derived from the shared dex, no hand-typed data |

No remote runtime code, CDN, external stylesheet, or external script is loaded by these modules.
The vendored modules that are imported at runtime resolve entirely locally through the shims and
the pinned shared dex.

## Source availability

ShowdownEnhanced is licensed AGPL-3.0-only. Complete corresponding source is this repository,
including this `vendor/` directory, the shim files, and the pinned `@pkmn/*` dependencies recorded
in `pnpm-lock.yaml`.

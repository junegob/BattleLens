# ShowdownEnhanced

A standalone Windows desktop client for Pokémon Showdown focused on **learning Monotype**.
It lets you build a legal Monotype team and play real Gen 9 Monotype ladder battles on the
official Pokémon Showdown server, and — after every action — explains in plain language what
just happened and why.

The coach is strictly retrospective: it explains completed events and current state only. It
gives no advice, no predictions, no damage/speed calculators for decisions, and performs no
automated actions.

## Status

Spec-driven development (SDD), in progress - Phase 1 workspace scaffold, Phase 2 foundation, Phase 3 (US1 retrospective coach engine, rule families, reference entries, coach feed UI), Phase 4 (US2 account session, lobby queue, battle screen/store, history), Phase 5 (US3 offline vendored team builder, golden import/export corpus, Monotype pickers/validation, drafts, TeamList/TeamEditor screens wrapping the official Showdown editor UI), Phase 6 (US4 static own-team type-chart study view reachable only from TeamList/TeamEditor), and Phase 7 (US5 offline battle history store, HistoryList, and HistoryViewer with identical turn-grouped coach replay and standard Showdown log export) complete:

- Constitution: [`.specify/memory/constitution.md`](.specify/memory/constitution.md) (v1.2.2)
- Specification: [`specs/001-monotype-learning-client/spec.md`](specs/001-monotype-learning-client/spec.md)
- Plan, research, data model, contracts: [`specs/001-monotype-learning-client/`](specs/001-monotype-learning-client/)
- SDD commands live in `.opencode/commands/speckit.*.md` (GitHub Spec Kit 1.4.5)

## Planned stack (from the plan)

- Windows desktop app: Tauri v2 + WebView2 shell, thin Rust capability layer (login request,
  Windows Credential Manager, local team/history files, single WebSocket bridge)
- Frontend and coach: TypeScript 6.x + Preact 10.29.x + esbuild, pnpm workspace
  (`coach/`, `teambuilder/`, `app/`, `desktop/`)
- Data: `@pkmn/dex` (species, moves, abilities, items, learnsets, type chart),
  `@pkmn/sim` (format definitions and local validation preview), `@pkmn/protocol`,
  `@pkmn/client`, `@pkmn/img` — all MIT
- Team builder: vendored from
  [`smogon/pokemon-showdown-client`](https://github.com/smogon/pokemon-showdown-client)
  (AGPL-3.0), with Monotype additions

## Licence

ShowdownEnhanced is licensed under the **GNU Affero General Public License v3.0**
(see [`LICENSE`](LICENSE)). It vendors code from `smogon/pokemon-showdown-client`, which is
also AGPL-3.0. Vendored files and their provenance are recorded in `teambuilder/vendor/VENDOR.md`
(upstream commit `1926a241109d15260626dbdb1aa3dd6edc976a54`, unmodified copies plus additive
shared-dex shims).

## Disclaimer

ShowdownEnhanced is an unofficial, fan-made client. It is not affiliated with, endorsed by, or
sponsored by Pokémon Showdown, Smogon, Nintendo, Creatures Inc., GAME FREAK inc., or The
Pokémon Company. Pokémon and Pokémon character names are trademarks of their respective owners.

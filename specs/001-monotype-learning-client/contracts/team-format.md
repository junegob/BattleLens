# Contract: Team Format, Import/Export, and Validation (`teambuilder/`)

## Showdown Team Text
- Import/export MUST be lossless with the official Pokémon Showdown client's export format (FR-035).
- Format is the standard Showdown packed/unpacked team text: sets separated by blank lines; fields as
  produced by official serializer (species + gender/shiny, `Ability:`, `Tera Type:`, `EVs:`,
  `IVs:` when non-default, nature + `Level:` when non-100, `- Move` lines, `Item:`/nickname handling).
- Implementation uses vendored upstream serializer/parser (pinned commit recorded in `VENDOR.md`);
  no reimplementation of format quirks unless upstream code requires a shim.
- Golden tests: `tests/fixtures/teams/` ≥30 teams spanning all 18 types; `parse(serialize(t))` equals
  `t` semantically and `serialize(parse(text))` byte-equals canonical upstream output; exported text
  imports unchanged in official client (manual/automated bracket check).

## Team Editor Fields (FR-030)
`s species, nickname, gender, shiny, level (default 100), teraType, ability, item, moves (0–4),
nature, evs, ivs`, plus derived stats. Picker rules:
- Moves: only learnable by species in current Gen 9 Monotype format (shared dex learnsets).
- Abilities: only legal for species.
- Items: dex items (format bans flagged by validation).
- EV limits: 0–252 per stat, total ≤ 508; editor prevents/flags; derived stats shown for chosen level,
  nature, IVs (FR-032).
- Monotype shared type: user selects one of 18 types; species eligibility if primary or secondary
  type matches; ineligible species filtered/flagged (bans/exceptions decided by validation) (FR-033).

## Local Preview vs Authoritative Validation (FR-034, Principle II)
- Local preview MAY check: EV/IV bounds, learnset membership, legal ability, species type eligibility,
  basic team size (1–6). It is labelled "Preview (not final)".
- Authoritative validation is performed by the official server's team validator through the logged-in
  session, using the same method/message as the official client (verified against upstream source and
  `PROTOCOL.md`; e.g., team validator room/command). Result displays same accept verdict or same
  rejection reasons as official validator; server verdict wins.
- If server validation is unavailable (offline/unvalidated), UI shows status plainly and queueing is
  disabled (FR-034, FR-006/008 builder remains fully usable offline).
- `ValidationResult.verdict ∈ {accepted, rejected, unvalidated, error}`, `ValidationResult.source ∈ {server, local-preview}`; **queue gate**: only server-sourced acceptance (`verdict === 'accepted' && source === 'server'`) enables queue. A local-preview `accepted` is labelled "Preview (not final)" and NEVER enables queueing.

## Storage Contract
- `teams/index.json`: array of `Team` metadata (see data-model.md).
- `teams/<id>.txt`: canonical Showdown export text.
- Drafts: `teams/drafts/<id>.json` (or index flag + draft text) autosaved on change; restored on
  restart; leaving the editor or closing the app autosaves drafts without a warning prompt (FR-037).
- All writes atomic (temp + rename). Team changes not allowed while queued/in battle.

## Monotype Study Contract
`computeTeamStudy(team)` in `coach/src/dex` (or `coach/src/study/`) returns static aggregated type
matchups for the player's own team only. Input type has no opponent/battle/turn fields. UI exposes it
only from team list/editor, never automatically during battle or from team preview (FR-038).

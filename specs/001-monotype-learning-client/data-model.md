# Phase 1 Data Model — Battle Lens Monotype Learning Client

**Feature**: `001-monotype-learning-client` | **Date**: 2026-12-17

All entities are local TypeScript types; persistence is open JSON/Showdown-text files under the
app-data directory, except credentials in Windows Credential Manager. Game data (species, moves,
abilities, items, learnsets, type chart) and format rules are never stored in the data model — they
are read from the shared pinned data wrapper (`coach/src/dex/`: `@pkmn/dex` for game data,
`@pkmn/sim` for format definitions and the advisory `TeamValidator`).

## Shared Helper Types

Small types referenced by several entities (TypeScript notation; no behaviour of their own):

```ts
export type Stat = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe';
export type TypeName = string; // one of the 18 Pokémon type names, from the shared dex type list
export type AttackingType = TypeName;
export type DefendingType = TypeName;

/** `slot` is the active position within the side, matching the server's `p1a:`/`p1b:` prefixes:
 *  `'a'` = first/only active slot, `'b'` = second active slot (reserved for formats with two
 *  actives; never produced in v1 singles). It is omitted when the message refers to the side as a
 *  whole (field effects, hazards, screens) rather than to one active Pokémon. */
export interface SideRef { side: 'self' | 'opponent'; slot?: 'a' | 'b' }

/** Display name only — no account id, no history, never carried across battles. */
export interface PlayerInfo { name: string }

/** Server-reported timer/grace state; shown to the player, never acted on automatically. */
export interface TimerState {
  turnSecondsLeft: number | null;
  totalSecondsLeft: number | null;
  inGrace: boolean;
}

/** One expandable detail row inside a Coach Card (FR-023). */
export interface DetailItem {
  label: string;
  value: string;
  kind: 'number' | 'text' | 'formula';
}

/** Link from a Coach Card to a Reference Entry resolved in CoachResult.referenceEntries. */
export interface ReferenceEntryRef {
  kind: ReferenceEntry['kind'];   // must equal the referenced entry's ReferenceEntry.kind
  entryId: string;                // must resolve to an existing ReferenceEntry.id in referenceEntries
  label: string;                  // display text shown on the link
}

/** Result of getDataVersion(): pinned package versions plus build time. The single canonical
 *  shape used everywhere a "data version" is needed (getDataVersion(), ReferenceEntry.dataVersion,
 *  Settings.dataVersion, About screen). */
export interface DataVersion {
  pkmnDex: string;     // pinned @pkmn/dex version, e.g. '0.11.3'
  pkmnSim: string;     // pinned @pkmn/sim version, e.g. '0.11.3'
  clientPin: string;   // pinned smogon/pokemon-showdown-client commit
  generatedAt: string; // ISO 8601 build timestamp of the wrapper bundle
}

/** Live, derived, revealed-only battle state (see "Live Battle State Projection" under Battle).
 *  Named BattleProjection in contracts/coach-api.md and tasks; alias BattleStateProjection. */
export type BattleStateProjection = BattleProjection;
```

`BattleProjection` (the projection produced by `coach/src/protocol/battle-tracker.ts` over
`@pkmn/client`) has exactly these parts and no fields for unrevealed opponent information:

| Part | Shape | Notes |
|---|---|---|
| actives | `{ self: ActivePokemon \| null; opponent: ActivePokemon \| null }` | `ActivePokemon = { species: string; level: number \| null; hp: number; hpMax: number; hpMaxKnown: boolean; hpPercent: number; status: string \| null; boosts: Record<Stat, number>; ability: string \| null; item: string \| null; teraType: string \| null; terastallized: boolean; fainted: boolean }` — opponent `ability`/`item`/`level`/`teraType` stay `null` until the stream reveals them; `hpMaxKnown` is true only when exact total HP is known (own request secret or non-`/100` exact line) |
| field | `{ weather: string \| null; terrain: string \| null; pseudoWeather: string[]; hazards: { self: string[]; opponent: string[] }; screens: { self: string[]; opponent: string[] }; tailwind: { self: boolean; opponent: boolean } }` | Public effects only |
| party | `{ self: PartyPokemon[]; opponent: PartyPokemon[] }` | `PartyPokemon = { species: string; shiny: boolean; hp: number \| null; hpMax: number \| null; hpMaxKnown: boolean; hpPercent: number \| null; status: string \| null; fainted: boolean; active: boolean; healthKnown: boolean }`; own party uses request conditions, opponent only revealed members and `healthKnown: false` with null HP/status until revealed |
| remaining | `{ self: string[]; opponent: string[] }` | Species names only; own team complete, opponent only revealed members |
| turn, timer, result | `turn: number; timer: TimerState \| null; result: Battle['result']` | Display data |

## Account Session

Represents the signed-in Showdown identity and connection state. Never tied to teams/history.

| Field | Type | Notes |
|---|---|---|
| username | string | Showdown username |
| credentialKey | string | Reference to Windows Credential Manager entry (`Battle Lens:<server>:<username>`); password never held in app state beyond login request |
| serverUrl | string | Official default (`wss://sim3.psim.us/showdown/websocket` + login endpoint) or configured local server |
| connectionState | `'connected' \| 'reconnecting' \| 'disconnected'` | `reconnecting` only while an explicit user reconnect attempt or the single launch-restore sign-in attempt is in flight; no auto-retry loop |
| sessionId | string \| null | Current server session token/id for battle stream correlation |
| conflictNotice | string \| null | Plain-language concurrent-session notice when server ends session |

**Validation / rules**:
- Session restore on launch (FR-003): if a stored credential exists, the app makes exactly one
  sign-in attempt using it (permitted login upkeep under FR-048). If that attempt fails, the app
  shows the saved username in `connectionState: 'disconnected'` and waits for an explicit user
  reconnect; there is no retry. After a connection loss, kick, conflict, or sign-out, no automatic
  sign-in happens — reconnect is always a user action.
- Sign-out clears credential entry from Windows Credential Manager and in-memory session; account
  switch must not expose previous account's session (FR-003, edge case).
- Login failure messages must be plain language and never include the password (FR-002).
- Moderation notices (mute/lock/ban/kick/rate limit) are surfaced faithfully and block the affected
  action without retry/evasion (FR-049).

## Team

A named Monotype team bound to the current format.

| Field | Type | Notes |
|---|---|---|
| id | string (uuid) | Stable local id |
| name | string | User-visible name; renameable |
| format | string | `gen9monotype` (fixed for v1) |
| sharedType | string | One of the 18 Pokémon types chosen for Monotype |
| sets | PokemonSet[] | 0–6 sets while building (must be 1–6 to validate/queue) |
| validation | ValidationResult | Last validation status/messages |
| draft | boolean | True while unsaved edits exist |
| updatedAt | string (ISO 8601) | Local timestamp |
| showdownText | string | Serialized Showdown export text (source of truth for sets) |
| studySummary | (derived, not stored) | Computed by `coach/src/study/team-study.ts` |

**Persistence**: `teams/index.json` metadata + `teams/<id>.txt` text. Draft autosaved separately/
flagged so restart restores unsaved edits and leaving or closing saves without a prompt (FR-029, FR-037).

**Validation / rules**:
- Add/edit/duplicate/rename/delete; all persist across restarts (FR-029).
- Team usable for queueing ONLY when `validation.verdict === 'accepted' && validation.source === 'server'` (server-sourced acceptance); a `local-preview` result never enables queueing even when its verdict reads `accepted` (FR-034, Principle II).
- Teams cannot be edited while queued or in battle (FR-007/edge case).
- Shared type controls eligibility display (species with primary or secondary type matching), but
  bans/exceptions are decided by validation (FR-033).
- Offline/signed-out use fully supported (FR-006).
- Import/export round-trip lossless in Showdown text format (FR-035).
- Draft-state persistence survives app restart; close/leave autosaves without prompts (FR-037).

### PokemonSet

The spec's Key Entity "Pokémon Set"; canonical field name is `PokemonSet`.

| Field | Type | Notes |
|---|---|---|
| species | string | Dex id/name; must be in format dex |
| nickname | string | Optional; empty means species name |
| gender | `'M' \| 'F' \| 'N' \| ''` | As official editor |
| shiny | boolean | |
| level | number | Default 100 |
| teraType | string \| null | Gen 9 Tera type |
| ability | string | Must be legal ability for species (FR-031) |
| item | string | Held item or empty |
| moves | string[] | 0–4; each legally learnable in format (FR-031) |
| nature | string | One of 25 natures |
| evs | Record<Stat, number> | 0–252 each, total ≤ 508 (FR-032) |
| ivs | Record<Stat, number> | 0–31 each (Gen 9 standard) |
| derivedStats | Record<Stat, number> (derived) | Computed from base stats, level, nature, IVs, EVs; never stored as truth |

**Validation / rules**: EV violations prevented or flagged in editor; resulting stats shown for
chosen level/nature/IVs (FR-032). Move picker offers only learnable moves; ability picker only legal
abilities (FR-031).

## ValidationResult

| Field | Type | Notes |
|---|---|---|
| verdict | `'accepted' \| 'rejected' \| 'unvalidated' \| 'error'` | `accepted`/`rejected` reflect the authority named by `source`; `unvalidated` = no result yet; `error` = validation request failed or server unavailable |
| messages | string[] | Rejection reasons / plain-language summary |
| checkedAt | string (ISO 8601) | |
| source | `'server' \| 'local-preview'` | `'server'` = authoritative official validator verdict; `'local-preview'` = advisory `@pkmn/sim` preview, labelled "Preview (not final)" |

Rules (FR-034, Principle II):
- The authoritative verdict comes only from the official server's validator (`source: 'server'`).
  Accept/reject reasons match the official validator; the server verdict wins.
- **Queue gate**: a team is usable for queueing ONLY when `verdict === 'accepted' && source === 'server'`.
  A `local-preview` result is advisory: it may show `accepted` with `source: 'local-preview'` and the
  label "Preview (not final)", but it NEVER enables queueing (the UI and queue handler MUST check both
  fields). Pre-queue server validation (W-L / upload flow, verified in T011) produces the
  server-sourced result.
- `unvalidated` or `error` never enable queueing; server unavailability yields `error` shown plainly.

## Team Study View (derived, not persisted)

| Field | Type | Notes |
|---|---|---|
| teamId | string | |
| defensive | Record<AttackingType, { multiplier: number; label: 'super-effective' \| 'resisted' \| 'ineffective' \| 'neutral'; members: string[] }> | Aggregated over team members' types (type chart); multiplicity labels per member |
| offensive | Record<DefendingType, { hitBy: { type: string; multiplier: number; label }[]; coverage: string[] }> | Team attack types vs defender types |

Rules: static reference only about player's own saved team; no opponent, turn, battle, or
recommendation fields exist in the type (FR-038, SC-011). Not surfaced during battle; never derived
from team preview.

## Battle

A live or completed Monotype singles battle.

| Field | Type | Notes |
|---|---|---|
| id | string | Server room id (e.g., `battle-gen9monotype-123456`) |
| format | string | `gen9monotype` |
| players | { self: PlayerInfo; opponent: PlayerInfo } | Display names only; no cross-battle profile retained |
| teamIds | { self: string } | Id of the player's own saved team used at queue. The opponent has no stored team: their side exists only as revealed state in `state` and `events` |
| state | BattleProjection (live, derived; alias `BattleStateProjection`) | From `@pkmn/client` + revealed projection; shape in "Shared Helper Types" |
| events | BattleEvent[] | Ordered parsed events with turn numbers |
| turn | number | Current turn |
| timer | TimerState \| null | Server-reported timer/grace info; display only, no manipulation |
| result | `'win' \| 'loss' \| 'tie' \| null` | |
| resultReason | string \| null | Forfeit/disconnect/timeout/etc. as reported |
| log | string | Raw full Showdown battle log |
| status | `'preview' \| 'active' \| 'ended'` | Team preview → active → ended |

**Rules**:
- During battle show for both actives: species, HP bar+%, status, stat stages, ability/item once
  revealed, Tera state; field: turn, weather, terrain, hazards each side, screens, remaining members
  (FR-010).
- Complete scrollable log available during and after battle (FR-011).
- Only legal moves/switches/forced replacements sent on explicit user actions; queue cancel before
  match; forfeit requires confirmation (FR-007/009/012/015).
- Forfeit/disconnect/timeout result and reason recorded accurately; history write idempotent per
  battle id (SC-007).
- Any event the coach cannot classify becomes a generic card; battle state never desyncs (FR-028).

### Live Battle State Projection (derived from `@pkmn/client`)

Type: `BattleProjection` (defined in "Shared Helper Types"; referenced as `Battle.state`).

- Active Pokémon side state: species, level (if revealed), hp/hpMax + percent, status, boosts (stages
  -6..+6), revealed ability/item, Tera type/state, fainted flag.
- Field: weather, terrain, pseudo-weather (Trick Room etc.), hazards per side (Stealth Rock, Spikes,
  Toxic Spikes, Sticky Web), screens per side (Reflect, Light Screen, Aurora Veil), Tailwind,
  turn number.
- Remaining team members per side (revealed/own full).
- **Revealed-info boundary**: the projection passed to coach rules contains only info disclosed in
  the player's stream; own team is fully known. No fields for unrevealed opponent info exist.

## Battle Event

One parsed server message (or logical sub-event of a composite message) with turn/actor/action.

| Field | Type | Notes |
|---|---|---|
| id | string | Monotonic per-battle event id |
| turn | number | Turn number at event time |
| kind | string | Message family: `'move' \| 'switch' \| 'faint' \| 'turn' \| 'end' \| 'other' \| 'unknown'` (the fine-grained `@pkmn/protocol` tag is in `parsed.subtype` for `other`) |
| actor | SideRef \| null | `SideRef` per Shared Helper Types (`side: 'self' \| 'opponent'`, optional `slot`) |
| target | SideRef \| null | |
| rawMessage | string | Original server message line(s) for faithful generic fallback / log |
| parsed | ParsedEventPayload | Normalized payload (union defined below); `type` mirrors the message family |
| reportedEffects | ReportedEffect[] | Ordered server-reported effects (union defined below); never estimated |
| seq | number | Ordering within turn for stable display |

**Normalized payload and effect shapes** (canonical; rule functions and tests depend on these):

```ts
export type ParsedEventPayload =
  | { type: 'move'; name: string; moveId: string; target?: SideRef; fromEffect?: string }
  | { type: 'switch'; pokemon: string; species: string; from?: 'self' | 'opponent' | 'recycle' }
  | { type: 'faint'; pokemon: string }
  | { type: 'turn'; turn: number }
  | { type: 'end'; winner: 'self' | 'opponent' | 'tie' | 'none'; reason?: string }
  // any other known @pkmn/protocol message tag (e.g. '-boost', '-ability', '-weather', 'cant')
  | { type: 'other'; subtype: string }
  // unparseable or unknown message; becomes the generic card and is never dropped
  | { type: 'raw'; raw: string };

/** One effect the server explicitly reported for this event. No field is computed or estimated. */
export type ReportedEffect =
  | { type: 'damage'; target: SideRef; amount: number; hpAfter: number; hpMax: number; percent: number }
  | { type: 'heal'; target: SideRef; amount: number; hpAfter: number; hpMax: number; percent: number }
  | { type: 'status'; target: SideRef; status: string }        // e.g. 'brn', 'par', 'slp'
  | { type: 'curestatus'; target: SideRef; status: string }
  | { type: 'boost' | 'unboost'; target: SideRef; stat: Stat; stages: number }
  | { type: 'faint'; target: SideRef }
  | { type: 'fail' | 'immune' | 'miss' | 'activate' | 'prepare' | 'cant'; target: SideRef; cause?: string }
  | { type: 'field'; effect: 'weather' | 'terrain' | 'hazard' | 'screen' | 'tailwind';
      name: string; side?: 'self' | 'opponent'; state: 'start' | 'end' }
  | { type: 'volatile' | 'enditem' | 'endability'; target: SideRef; name: string };
```

**Mapping**: `protocol/stream.ts` uses `@pkmn/protocol` to split the room stream into messages;
`protocol/battle-tracker.ts` folds them in server order into `BattleEvent`s — a `move` message is
one `kind: 'move'` event with its `parsed` payload, and the `-damage`, `-boost`, `-ability`,
`-weather`, `-sidestart` etc. messages that follow are `kind: 'other'` events carrying the
corresponding `ReportedEffect` (or `kind: 'unknown'` / `parsed.type: 'raw'` with empty effects for
unrecognised lines). One `Coach Card` may attach several consecutive events through `eventIds`.

**Rules**:
- Events preserve server order; nested/simultaneous effects (weather → ability → item → boost →
  residual) keep order and attributable cause (edge case).
- Multi-hit/partial/healing summaries use server-reported totals (edge case).
- Unknown kind allowed (`kind: 'unknown'`), never dropped.

## Coach Card

Deterministic explanation attached to one or more Battle Events, produced by a rule.

| Field | Type | Notes |
|---|---|---|
| id | string | Stable id derived from battle id + event id(s) |
| eventIds | string[] | Primary battle events explained |
| turn | number | For grouping in feed |
| title | string | Short heading, e.g., move/ability/item name |
| summary | string | One plain-language sentence, novice-readable, first (FR-023) |
| detail | DetailItem[] | Expandable calculation/numeric breakdown |
| claims | CardClaim[] | Structured factual statements for tests/audits |
| inferred | boolean | True if any claim is inferred/estimated; each inferred claim marked |
| references | ReferenceEntryRef[] | Links to Reference Entry ids for hover/focus cards |
| category | `'move' \| 'ability' \| 'item' \| 'field' \| 'status' \| 'boost' \| 'switch' \| 'faint' \| 'turn' \| 'end' \| 'generic'` | |
| rawMessage | string \| null | For generic card: server's message |
| side | `'self' \| 'opponent' \| 'field'` | Whose event |

### CardClaim

| Field | Type | Notes |
|---|---|---|
| text | string | Statement shown to player |
| groundedIn | `'server' \| 'dex' \| 'inferred'` | Everything factual is `server` or `dex`; derived claims are `inferred` |
| sourceEventIds | string[] | Which events support the claim |
| detail | string \| null | Numeric/explanation shown in expanded section |

**Validation / rules**:
- Card appears automatically without interaction within 1 s of server messages for at least 95% of events (FR-016, SC-004).
- Move cards include name, type, category, power (when applicable), accuracy, priority, target,
  effectiveness vs target, and observable outcome (damage as HP+%, status, stat changes, faints,
  ability/item interactions) (FR-017).
- Outcome-shaped failures name specific server-reported cause: immunity, ability immunity, Protect,
  miss, failure, etc. (FR-018).
- Ability/item cards: name, owner, plain-language effect, what changed (FR-019).
- Stat-stage cards: stat, direction, stage count, new stage, multiplier (FR-020).
- Field/status/weather/terrain/screen/hazard cards explain change and effect incl. residual damage/
  healing (FR-021).
- Switch/faint cards explain visible consequences in order (FR-022).
- Every card has exactly one summary sentence + expandable detail (FR-023).
- Any inferred statement visibly marked "Inferred"/"Estimated" via `inferred` + claim grounding
  (FR-024).
- **No hidden information** (FR-025): rules receive only revealed projection; tests audit claim
  sources.
- **Retrospective-only** (FR-025a): forbidden output classes (recommendations, best move/switch,
  damage ranges/speed comparisons/KO estimates for considered actions, win probabilities, unrevealed
  set predictions, team-preview opponent-type inference, threat alerts/highlights). Card schema has
  no fields for these; vocabulary/behavior audits in tests.
- Unrecognised event → `category: 'generic'` with raw server message, no disruption (FR-028).
- Feed: grouped by turn, hide/reopen, doesn't block controls, scrollable (FR-027).

## Reference Entry

Encyclopedic record for tooltips/reference cards (FR-026, FR-042).

| Field | Type | Notes |
|---|---|---|
| id | string | Stable key, e.g., `move:thunderbolt`, `ability:levitate`, `type:dragon`, `status:brn`, `weather:rain`, `terrain:electric`, `hazard:stealthrock`, `boost:atk` |
| kind | `'species' \| 'move' \| 'ability' \| 'item' \| 'type' \| 'status' \| 'weather' \| 'terrain' \| 'screen' \| 'hazard' \| 'boost' \| 'term'` | |
| name | string | Display name |
| description | string | Plain-language description from pinned dex (shared source) |
| properties | Record<string, string \| number> | e.g., move: type/category/power/accuracy/priority/target; ability/item: effect summary; type: matchup summary; boost: multiplier formula |
| dataVersion | DataVersion | Pinned data version: the `getDataVersion()` object (`DataVersion.pkmnDex`, `.pkmnSim`, `.clientPin`, `.generatedAt`), identical for every entry built from the same pinned packages (FR-042) |

Rules: built only from shared dex; same source as team builder; hover or keyboard focus opens card;
terms like STAB, hazards, screens, stat stages, Tera defined for novices.

## Battle History Entry

| Field | Type | Notes |
|---|---|---|
| id | string | Battle id or generated id |
| date | string (ISO 8601) | Displayed per Windows locale |
| format | string | `gen9monotype` |
| opponent | string | Opponent username only for this entry (no profile store) |
| result | `'win' \| 'loss' \| 'tie'` | |
| reason | string \| null | |
| teamUsed | { id: string; name: string; pokemon: { species: string; nickname?: string; shiny: boolean }[] } | Own-team snapshot (max six members) captured at battle start and updated from own-side reveals through the battle; history UI shows sprites, no team name |
| logPath | string | Relative path to `history/logs/<id>.log` |
| log | string (loaded, not stored in index.json) | Full raw standard Showdown log; loaded on demand from `logPath` (`history/logs/<id>.log`), never duplicated inside `history/index.json` |
| annotationsCache | optional derived | Coach feed recomputed from log when opened offline (same cards) |

**Rules** (FR-039–041):
- Every completed battle saved locally with date, format, opponent, result, team used, complete log.
- Reopenable offline with same coach cards grouped by turn (deterministic recomputation from log).
- Export standard Showdown log text file; delete entry / clear all history after confirmation;
  clearing history leaves teams and settings untouched.
- No cross-battle opponent info retained; no opponent profile/scouting entity exists (FR-050).

## Settings

| Field | Type | Notes |
|---|---|---|
| serverMode | `'official' \| 'local'` | Default official; local requires explicit URL |
| localServerUrl | string \| null | Only used when `serverMode = 'local'` |
| coachFeedVisible | boolean | Hide/reopen preference |
| battleAnimations | boolean | Lightweight CSS-only battle animation preference (default on; reduced-motion always disables) |
| lastTeamId | string \| null | |
| favoriteFormats | string[] | Normalized favorite format ids shown first in format pickers; default empty |
| localeFormat | derived | Dates/numbers follow Windows settings; rules/UI text English |
| dataVersion | derived: DataVersion | Same `getDataVersion()` object as `ReferenceEntry.dataVersion` (`DataVersion.pkmnDex`, `.pkmnSim`, `.clientPin`, `.generatedAt`); About displays all four fields |

**Rules**: Settings local JSON; no telemetry; only official Showdown endpoints or explicit local
server contacted (FR-043). About shows game data version (FR-042). Clear history does not touch
settings/teams (FR-041).

## Entity Relationships

```
Account Session (1) ── owns in-memory ── Battle (0..*)
Team (1) ── contains 1..6── PokemonSet
Team (1) ── has ── ValidationResult
Team (1) ── derives ── Team Study View
Team (0..*) ── referenced by ── Battle History Entry.teamUsed
Battle (1) ── contains ordered ── Battle Event (0..*)
Battle Event (N) ── explained by ── Coach Card (1..N, 1 card may reference multiple events)
Coach Card ── links ── Reference Entry (0..N)
Reference Entry ── built from ── Shared Dex (pinned @pkmn/dex)
Battle (ended) ── saved as ── Battle History Entry (1) ── points to ── raw log text
```

## Explicit Non-Entities (by design)

- No cross-battle Opponent Profile, scouting record, note, or lookup table (FR-050).
- No "current suggestion", "damage calc", "speed compare", "win probability", or "threat" entity/
  field anywhere (FR-025a).
- No game-data tables stored in app data (single shared dex only, FR-042/Principle II).

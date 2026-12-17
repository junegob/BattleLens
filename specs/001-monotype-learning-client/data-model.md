# Phase 1 Data Model — ShowdownEnhanced Monotype Learning Client

**Feature**: `001-monotype-learning-client` | **Date**: 2026-12-17

All entities are local TypeScript types; persistence is open JSON/Showdown-text files under the
app-data directory, except credentials in Windows Credential Manager. Game data (species, moves,
abilities, items, learnsets, type chart, format rules) is never stored in the data model — it is
read from the shared pinned dex (`coach/src/dex/`).

## Account Session

Represents the signed-in Showdown identity and connection state. Never tied to teams/history.

| Field | Type | Notes |
|---|---|---|
| username | string | Showdown username |
| credentialKey | string | Reference to Windows Credential Manager entry (`ShowdownEnhanced:<server>:<username>`); password never held in app state beyond login request |
| serverUrl | string | Official default (`wss://sim3.psim.us/showdown/websocket` + login endpoint) or configured local server |
| connectionState | `'connected' \| 'reconnecting' \| 'disconnected'` | `reconnecting` only while a user-requested attempt is in flight; no auto-retry loop |
| sessionId | string \| null | Current server session token/id for battle stream correlation |
| conflictNotice | string \| null | Plain-language concurrent-session notice when server ends session |

**Validation / rules**:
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
| sets | PokemonSet[] | 1–6 sets |
| validation | ValidationResult | Last validation status/messages |
| draft | boolean | True while unsaved edits exist |
| updatedAt | string (ISO 8601) | Local timestamp |
| showdownText | string | Serialized Showdown export text (source of truth for sets) |
| studySummary | (derived, not stored) | Computed by `coach/src/study/team-study.ts` |

**Persistence**: `teams/index.json` metadata + `teams/<id>.txt` text. Draft autosaved separately/
flagged so restart restores unsaved edits and leaving prompts confirmation (FR-029, FR-037).

**Validation / rules**:
- Add/edit/duplicate/rename/delete; all persist across restarts (FR-029).
- Team usable for queueing only if `validation.verdict === 'accepted'` (FR-034).
- Teams cannot be edited while queued or in battle (FR-007/edge case).
- Shared type controls eligibility display (species with primary or secondary type matching), but
  bans/exceptions are decided by validation (FR-033).
- Offline/signed-out use fully supported (FR-006, FR-008).
- Import/export round-trip lossless in Showdown text format (FR-035).
- Draft-state persistence survives app restart; external close/leave prompts (FR-037).

### PokemonSet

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
| evs | Record<Stat, number> | 0–252 each, total ≤ 510 (FR-032) |
| ivs | Record<Stat, number> | 0–31 each (Gen 9 standard) |
| derivedStats | Record<Stat, number> (derived) | Computed from base stats, level, nature, IVs, EVs; never stored as truth |

**Validation / rules**: EV violations prevented or flagged in editor; resulting stats shown for
chosen level/nature/IVs (FR-032). Move picker offers only learnable moves; ability picker only legal
abilities (FR-031).

## ValidationResult

| Field | Type | Notes |
|---|---|---|
| verdict | `'accepted' \| 'rejected' \| 'unvalidated' \| 'error'` | Authoritative verdict from server validator; client preview never contradicts server |
| messages | string[] | Server rejection reasons / plain-language summary |
| checkedAt | string (ISO 8601) | |
| source | `'server' \| 'local-preview'` | UI marks preview vs server verdict |

Rules: same accept/reasons as official validator (FR-034); server verdict wins; invalid teams cannot
queue; server unavailability yields `error` shown plainly (no queueing).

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
| players | { self: PlayerInfo; opponent: PlayerInfo } | Names only; no cross-battle profile retained |
| teamIds / teams | references | Self team snapshot used at queue; opponent team only as revealed in-stream |
| state | BattleStateProjection (live, derived) | From `@pkmn/client` + revealed projection |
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
| kind | string | Message type from `@pkmn/protocol` (e.g., `move`, `-damage`, `-boost`, `-ability`, `-item`, `-weather`, `-sidestart`, `switch`, `faint`, `turn`, raw/unknown) |
| actor | SideRef \| null | `{ side: 'self' \| 'opponent', slot?: string }` |
| target | SideRef \| null | |
| rawMessage | string | Original server message line(s) for faithful generic fallback / log |
| parsed | typed union (per `@pkmn/protocol`) | Minimal normalized fields required by rules |
| reportedEffects | typed effect list | Server-reported HP deltas, status, boosts, volatiles, faints, etc. |
| seq | number | Ordering within turn for stable display |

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
- Card appears automatically without interaction within 1 s of server messages (FR-016, SC-004).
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
| dataVersion | string | Pinned dex/data version |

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
| teamUsed | { id: string; name: string } | Snapshot ref/name |
| logPath | string | Relative path to `history/logs/<id>.log` |
| log | string (loaded) | Full raw standard Showdown log |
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
| lastTeamId | string \| null | |
| localeFormat | derived | Dates/numbers follow Windows settings; rules/UI text English |
| dataVersion | derived | Shown in About from pinned packages (`pkg` versions) |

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

# Contract: Coach Engine API (`coach/`)

Pure TypeScript package `@showdown-enhanced/coach`, no DOM/UI dependencies. Consumed by `app/` (live
and history replay) and `teambuilder/` (shared dex and study view).

## Exports

```ts
// @showdown-enhanced/coach
export interface CoachInput {
  /** Full or incremental raw battle log text as sent by the server for this player's session. */
  log: string;
  /** Format id, fixed 'gen9monotype' in v1. */
  format: 'gen9monotype';
}

export interface CoachResult {
  battle: BattleProjection;      // revealed-only visible battle state (@pkmn/client projection)
  cards: CoachCard[];            // ordered by turn/sequence
  turns: TurnGroup[];            // cards grouped by turn
  referenceEntries: ReferenceEntry[]; // entries referenced by cards
}

export function explainBattle(input: CoachInput): CoachResult;

/** Incremental API used during a live battle. Only processes new server messages. */
export function createCoachSession(format: 'gen9monotype'): {
  pushServerMessage(rawMessage: string): CoachCard[];
  getProjection(): BattleProjection;
  getLog(): string;
};
```

## Input rules
- `rawMessage` is one raw server message batch/line as received (room-scoped battle stream); parser is
  `@pkmn/protocol`. Unknown messages are accepted and produce `generic` cards.
- Input contains ONLY the player's own session battle stream. No out-of-band data, no team-preview
  opponent inference inputs beyond the stream's revealed team preview message.

## Guarantees
1. **Deterministic**: same input log → identical cards, ids, text, references (no randomness, time,
   network, or AI).
2. **Retrospective only**: no field or output may recommend, predict, or calculate unchosen actions,
   win probabilities, unrevealed opponent sets, or threats. Schema has no such fields.
3. **Revealed-info safe**: `BattleProjection` never contains opponent moves/ability/item/stats/team
   members not disclosed in the input stream.
4. **Summary-first**: every `CoachCard.summary` is a single plain-language sentence; numeric details
   only in `detail`/`claims.detail`.
5. **Inference marked**: for every inferred claim `groundedIn === 'inferred'` and card has
   `inferred: true`; visible marker rendered by UI.
6. **Ordered**: cards preserve event order; simultaneous/nested effects attributed to their cause.
7. **Graceful fallback**: unparseable/unknown messages yield a generic card containing the raw
   server message; no exception thrown; state unaffected.
8. **Performance**: `pushServerMessage` for a typical message batch completes < 100 ms; card render
   target < 1 s from arrival (SC-004).

## Types (see `data-model.md` for full fields)
- `CoachCard { id, eventIds, turn, title, summary, detail, claims, inferred, references, category, rawMessage?, side }`
- `BattleProjection` = revealed-only state of both actives, field conditions, remaining members, turn,
  timer, result.
- `ReferenceEntry` from shared dex (`@showdown-enhanced/coach/dex`).

## Shared Dex Subpath (`@showdown-enhanced/coach/dex`)

```ts
export function getDex(): Dex;                        // pinned @pkmn/dex Gen 9 (game data only)
export function getFormat(id: 'gen9monotype'): Format; // from pinned @pkmn/sim (formats live there, not in @pkmn/dex)
export function getSpecies(nameOrId: string): Species;
export function getMove(nameOrId: string): Move;
export function getAbility(nameOrId: string): Ability;
export function getItem(nameOrId: string): Item;
export function getTypeChart(): TypeChart;
export function getDataVersion(): DataVersion; // DataVersion from data-model.md: { pkmnDex, pkmnSim, clientPin, generatedAt }
export function previewValidateTeam(teamText: string, format: 'gen9monotype'):
  ValidationResult; // local advisory preview via @pkmn/sim TeamValidator; never authoritative

// Study flow (static own-team only; no opponent/battle params exist in signature)
export function computeTeamStudy(team: Team): TeamStudyView;
```

Notes: `@pkmn/dex@0.11.3` carries no format definitions or validator (verified), so format data
(`[Gen 9] Monotype` → `gen9monotype`) and the `TeamValidator` come from `@pkmn/sim@0.11.3` (MIT)
through this same wrapper, keeping one shared data module for coach and teambuilder. The
`@pkmn/sim` snapshot may lag the live server's banlist; `previewValidateTeam` is labelled
"Preview (not final)" and the server's verdict always wins (FR-034).

`ReferenceEntry.dataVersion` and `Settings.dataVersion` both hold the same `DataVersion` object
returned by `getDataVersion()` (single canonical shape; About displays its four fields).

## Format availability (FR-014)

- `getFormat('gen9monotype')` returns only the **pinned local definition** from `@pkmn/sim`
  (display name, ruleset, banlist; used for labels and advisory preview). It does NOT prove the
  live server currently offers the format.
- **Live availability** comes exclusively from the format list the server advertises to the
  client (the exact message flow and field carrying format ids is verified in M0 / task T011 and
  recorded in `docs/protocol-notes.md`). `protocol/stream.ts` extracts the advertised format ids
  from that message (raw message preserved); ids are matched by normalized format id
  (`gen9monotype`).
- The Lobby shows the format as available only when its id appears in the server-advertised list.
  If it is absent, the app shows "format unavailable" and MUST NOT queue for any other format.

## Rule-id manifest (canonical; used by registry-coverage tests — Constitution V)

`coach/src/rules/registry.ts` exports `RULE_IDS: readonly RuleId[]` listing every registered rule
id. Every entry in `RULE_IDS` MUST have at least one positive fixture (the rule fires) and one
negative fixture (it does not fire spuriously); a registry-coverage test fails when any id lacks
either. The v1 manifest of rule ids (adding a rule id requires updating this manifest and its
fixtures):

| Rule id | Fires when the server reports | Requirement |
|---|---|---|
| `move.damage` | a damaging move together with its reported damage/heal totals | FR-017 |
| `move.status` | a move that inflicts or cures a status condition | FR-017 |
| `move.boost` | a move that changes stat stages | FR-017, FR-020 |
| `move.fail` | a move failure (`-fail`, `cant`) | FR-012, FR-018 |
| `move.immune` | an immunity (`-immune`) | FR-018 |
| `move.miss` | a miss (`-miss`) | FR-018 |
| `move.protect` | a move blocked by Protect/Detect or similar | FR-018 |
| `ability.trigger` | an ability announcement/trigger (`-ability`) | FR-019 |
| `item.trigger` | an item announcement/trigger (`-item`, `-enditem`) | FR-019 |
| `boost.change` | stat-stage change outside a move card (`-boost`, `-unboost`) | FR-020 |
| `field.weather` | weather start/end (`-weather`) | FR-021 |
| `field.terrain` | terrain start/end (`-fieldstart`, `-fieldend`) | FR-021 |
| `field.hazard` | entry hazard added/removed (`-sidestart`, `-sideend`) | FR-021 |
| `field.screen` | screen set/ended | FR-021 |
| `field.tailwind` | Tailwind started/ended | FR-021 |
| `status.change` | status condition started, cured, or changed | FR-021 |
| `residual.endturn` | end-of-turn residual damage/heal | FR-012, FR-021 |
| `switch.in` | a switch-in and its visible consequences | FR-022 |
| `faint` | a faint | FR-022 |
| `turn.start` | a new turn | FR-016 |
| `battle.end` | battle end with winner and reason | FR-013, FR-022 |
| `generic.fallback` | any unrecognised/unclassifiable message | FR-028 |

## Prohibition invariants (tested)
- Rule functions receive `(event, revealedContext)` only; no "candidate action" parameter exists.
- Test suite scans all generated card text against forbidden vocabulary/patterns (e.g. "you should",
  "best move", "recommend", damage ranges for unchosen actions, win %, predicted set).
- Fixture test asserts no claim references an unrevealed opponent property.

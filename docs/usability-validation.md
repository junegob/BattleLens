# Novice Usability Validation Protocol and Rubric (T086, SC-006)

**Feature**: `001-monotype-learning-client` | **Status**: Protocol and materials complete — participant
sessions and results **pending developer execution**. No participant results have been recorded or
invented in this environment.

## Objective (SC-006)

Validate with **five first-time Monotype players** that:

1. Each participant can build a **legal six-Pokémon Monotype team** in the app in **under 5 minutes
   without external help** (no websites, guides, another client, or facilitator hints).
2. After each participant reads **one fixed coach card** explaining an opponent action, **at least
   80%** of the fixed three-question comprehension check is answered correctly — what the opponent
   did, why it had the effect it did, and what changed as a result — scored against the battle log
   using the rubric below.

Target totals: 5/5 participants build a legal team in < 5:00 unaided; at least 12 of 15 answers
(80%) correct across the five participants (and report per-participant and per-question results).

## Participant criteria and recruitment

- First-time Monotype players: have played Pokémon Showdown or Pokémon games before, but have never
  built a Monotype team and have not used ShowdownEnhanced before.
- Five participants (P1–P5); record only a participant code and relevant experience notes — no real
  names, account names, or other personal data.
- Minimum familiarity with Pokémon types/moves as assumed by the specification; participants do not
  need an existing Showdown account for the offline team-building task.

## Session environment and materials

Prepare a clean machine with:

- A production-like Windows build of ShowdownEnhanced with WebView2 available.
- App signed out and offline (no network) for the team-building task.
- A locally run Pokémon Showdown server at a loopback URL (for example
  `ws://localhost:8000/showdown/websocket`) optional for server validation parity, or use the app's
  built-in legality preview plus the team builder validation tests. The built team is checked as
  legal for Gen 9 Monotype (single shared type, 6 Pokémon, legal abilities/moves, EV limits
  respected).
- A stopwatch/timer controlled by the facilitator (not shown to pressure the participant; the
  limit is 5:00).
- The fixed comprehension fixture below, loaded in the app's Coach feed/History viewer or displayed
  from the saved fixture log; the participant reads the Intimidate card once and may keep it
  visible while answering.
- Blank observation sheet per participant with fields: participant code, start time, team saved
  time, elapsed time, legality result, assistance given (must be none for a pass), comprehension
  answers Q1–Q3, scores, debrief notes.
- A copy of the rubric and question key below for scoring against the battle log.

## Task 1 — Build a legal six-Pokémon Monotype team (under 5 minutes, unaided)

### Exact participant instructions

> "Using this app, build a legal team of six Pokémon that all share one chosen Monotype type, then
> save the team. Use only the app. You may choose any of the 18 types. You have up to five minutes.
> I cannot answer questions about how to use the app or about what makes a team legal."

### Facilitator protocol

1. Start the timer when the participant begins interacting with the Teams/Team Editor screen.
2. Do not provide hints, point at controls, or answer strategy/interface questions. If the
   participant asks a question, respond only: "Please use the app as you think best; I can't help
   with the task."
3. External help (another website/client, another person's instructions, or facilitator hints)
   invalidates the run as a pass — record "Assisted" and stop timing.
4. Stop the timer when the participant saves the six-Pokémon team or at 5:00, whichever is first.
5. Verify the saved team using the app's team-viewer/editor and legality check (and server
   validation if the local server is available):
   - exactly six Pokémon sets;
   - all six species have the team's chosen shared type (primary or secondary);
   - abilities are legal for their species and at most four legal Gen 9 moves per set;
   - each EV ≤ 252 and total EV ≤ 510; level/nature/IV fields valid;
   - validation verdict is accepted for Gen 9 Monotype (local preview may be used for offline
     verification; note if only preview was checked).
6. Record pass/fail and any legality reason for failure.

### Scoring rubric — team build

| Result                        | Criteria                                                                                                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **PASS**                      | Saved team is a legal six-Pokémon last-one-type (Monotype) team for Gen 9 Monotype **and** elapsed time is strictly under 5:00 **and** no external/facilitator help was given. |
| **FAIL — time**               | Legal team completed, but elapsed time ≥ 5:00.                                                                                                                                 |
| **FAIL — illegal**            | Team is not a legal six-Pokémon Monotype team (list the specific legality/validator failure).                                                                                  |
| **FAIL — assisted/abandoned** | Participant used external help, gave up, or could not complete within the limit.                                                                                               |

Record the exact elapsed time (`mm:ss`), the chosen type, and the validator verdict/messages.

## Task 2 — Fixed coach-card comprehension check

### Fixed fixture log

The facilitator loads this exact synthetic battle excerpt (the same fixture shape used by the
ability rule tests). It contains the server lines that produce the Intimidate card and the Attack
drop:

```text
|gametype|singles
|player|p1|PlayerA|1|
|player|p2|PlayerB|2|
|gen|9
|tier|[Gen 9] Monotype
|rated|
|clearpoke
|poke|p1|Pikachu, M|
|poke|p2|Gyarados, M|
|teampreview
|start
|switch|p1a: Pikachu|Pikachu, M|100/100
|switch|p2a: Gyarados|Gyarados, M|100/100
|turn|1
|-ability|p2a: Gyarados|Intimidate|boost
|-unboost|p1a: Pikachu|atk|1
```

The coach produces the following opponent ability card (verified by
`tests/coach/rules/ability.test.ts`):

- **Title**: Intimidate
- **Side/category badges**: Opponent · Ability
- **Summary**: "The opposing Gyarados's Intimidate activated; your Pikachu's Attack fell by one
  stage."
- **Expanded detail**: Owner Gyarados; Effect "lowers the Attack of opponents by 1 stage"; Stat
  Attack; Change -1 stage; New stage -1; Attack multiplier 0.67×.
- **Reference tooltip**: Intimidate (ability) and Attack (stat stage).

### Exact participant instructions

> "Read this coach card explaining the opponent's Gyarados. Then answer three questions about what
> happened in the battle log. You may look at the card while answering."

### Fixed three-question comprehension check and key

Score each question **1 = correct** or **0 = incorrect** (no partial credit; use the key below).
Each answer is scored against the battle log lines and the card's shared-dex reference text.

| #   | Question (read aloud/verbatim)   | Correct answer (1 point) — scoring key                                                                                                                                                                                      | 0-point answers                                                                                                         |
| --- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Q1  | **What did the opponent do?**    | Says the opponent's Gyarados activated its **Intimidate** ability (when it entered the field) and lowered Pikachu's Attack. Names Intimidate **and** the attack-lowering action/owner.                                      | Merely says "Gyarados switched in" without Intimidate/effect, says Pikachu did it, or names a different action/ability. |
| Q2  | **Why did it have that effect?** | Says Intimidate's effect **lowers the Attack of opposing Pokémon by one stage** (an ability effect, not a move/type matchup or item). Against the card detail/reference entry: "lowers the Attack of opponents by 1 stage". | Says it was a move, type effectiveness, held item, weather, or that Intimidate raises stats / does something else.      |
| Q3  | **What changed as a result?**    | Says **Pikachu's Attack fell by one stage** (new stage **-1**; Attack multiplier 0.67×/lowered attack). Against the log line `                                                                                              | -unboost                                                                                                                | p1a: Pikachu | atk | 1`. | Says HP/status/Defense/Speed changed, says Attack rose, gives wrong stage count/multiplier, or "nothing changed". |

Scoring rules:

- Total possible = 3 points per participant; 15 points across five participants.
- Pass threshold for SC-006: **≥ 12 / 15 correct (80%)**.
- Also report per-question totals and any participant scoring 0–1/3; record verbatim answer notes so
  a second reviewer can re-score against the log if needed.
- No unrevealed information should appear in the answer key or card; the fixture only reveals
  Gyarados's Intimidate and Pikachu's Attack drop.

## Session script

1. **Consent and briefing** (2 min): explain the study purpose (improving the learning client),
   that participation is voluntary, that no personal data is recorded, and that the facilitator
   cannot help with the tasks. Confirm the participant is a first-time Monotype player and has not
   used the app.
2. **Warm-up** (1 min): show the app's screen list briefly, but do not demonstrate the team editor
   or coach card controls.
3. **Task 1** (up to 5 min): run the team-build task using the exact instructions and protocol
   above; silently note any confusion, mis-clicks, or backtracking and elapsed time.
4. **Task 2** (3 min): load the fixed fixture card, read the exact instructions, let the participant
   read the card, ask Q1–Q3 in order, and record answers verbatim before scoring with the key.
5. **Debrief** (3 min): ask what was clear/confusing, whether any label/tooltip was missed, and any
   suggested fix. Do not coach answers during the comprehension check; debrief after scoring.
6. **Record results** in the tables below and note any defects/fixes in the fixes log.

## Results (to be completed by the developer after real sessions)

**Status: PENDING DEVELOPER EXECUTION — no sessions have been run in this environment. Do not
fabricate participant rows.**

| Participant | First-time Monotype? | Type chosen | Team complete? | Elapsed (mm:ss) | < 5:00? | Legal? | Assistance? | Task 1 result |
| ----------- | -------------------- | ----------- | -------------- | --------------- | ------- | ------ | ----------- | ------------- |
| P1          | Pending              |             |                |                 |         |        |             | Pending       |
| P2          | Pending              |             |                |                 |         |        |             | Pending       |
| P3          | Pending              |             |                |                 |         |        |             | Pending       |
| P4          | Pending              |             |                |                 |         |        |             | Pending       |
| P5          | Pending              |             |                |                 |         |        |             | Pending       |

| Participant | Q1 (what) | Q2 (why) | Q3 (result) | Score /3 | Notes / verbatim answers |
| ----------- | --------- | -------- | ----------- | -------- | ------------------------ |
| P1          | Pending   | Pending  | Pending     | Pending  |                          |
| P2          | Pending   | Pending  | Pending     | Pending  |                          |
| P3          | Pending   | Pending  | Pending     | Pending  |                          |
| P4          | Pending   | Pending  | Pending     | Pending  |                          |
| P5          | Pending   | Pending  | Pending     | Pending  |                          |

**Summary (to be filled after sessions):**

- Team-build passes: `__ / 5` (SC-006 target: 5/5 under 5:00 unaided and legal)
- Comprehension correct: `__ / 15` = `__%` (SC-006 target: ≥ 80%, i.e. ≥ 12/15)
- Overall SC-006: **Pending developer validation** (not yet evaluated)
- Reviewer/date: `________________`

## Defects and fixes log

Record every usability issue observed and the resulting code/doc change (or "no change — observation
only"):

| Observation                     | Participant(s) | Severity | Fix / decision | Verified? |
| ------------------------------- | -------------- | -------- | -------------- | --------- |
| Pending developer session notes |                |          |                |           |

## Review checklist for the developer running sessions

- [ ] Five eligible first-time Monotype participants recruited.
- [ ] App build prepared on Windows/WebView2; offline team builder tested.
- [ ] Fixed fixture log loaded and Intimidate card verified against `ability.test.ts`.
- [ ] Exact instructions read; no facilitator help given during Task 1.
- [ ] Team legality independently verified; elapsed times recorded.
- [ ] Q1–Q3 answers recorded before scoring and scored against the key/log.
- [ ] Tables above completed with real results (not fabricated); fixes logged.
- [ ] `docs/compliance-checklist.md` and README sign-off status updated with the outcome.

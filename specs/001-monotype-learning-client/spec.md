# Feature Specification: Battle Lens — Monotype Learning Client

**Feature Branch**: `001-monotype-learning-client`

**Created**: 2026-12-17

**Status**: Draft

**Input**: User description:

> I want a new Pokémon Showdown client focused on learning the game, with tooltips after an opponent does a move, explanations of abilities and what's happening. I need to focus on Monotype, so the teambuilder must be included, even exactly as is from Showdown. It should be a Windows desktop app (not a client-server web app) that connects to the official Pokémon Showdown server and uses SDD. Explanations must come from a rules engine — no AI at runtime. First playable milestone includes the teambuilder.
>
> Two non-negotiable constraints:
> - No advantage: the app gives no competitive edge and offers no decision support. It only provides more information about what is happening or what happened.
> - 100% compliant with Pokémon Showdown's rules (ToS) and protocol.

## User Scenarios & Testing *(mandatory)*

Battle Lens is a standalone Windows desktop client for Pokémon Showdown focused on learning Monotype. It lets a player build a legal Monotype team, play real Monotype ladder battles on the official server, and — after every opponent action — read a grounded, plain-language explanation of what happened and why. The journeys below are ordered by importance. Each is independently testable: the coach can be exercised against recorded battle logs without a live server, and the team builder can be exercised without playing a battle.

### User Story 1 - Understand what the opponent just did (Priority: P1)

A player who is new to Monotype is mid-battle. The opponent's Pokémon uses a move, activates an ability, or switches in under hazards. Immediately, the coach feed adds a card that says in plain language what the opponent did and why the result was what it was — move basics, type effectiveness, stat changes, ability and item effects, and the resulting change to the battle — with expandable detail for the numbers. The player can hover any ability, item, status, weather, hazard, or boost on screen to read what it does.

**Why this priority**: the coach is the product's reason to exist. It can be delivered and validated against recorded battle logs before live play or team building exist. The coach is strictly retrospective: it explains what has already happened and never recommends, predicts, or calculates what the player should do next.

**Independent Test**: load recorded real Monotype battle logs into the app (no network) and confirm that each opponent action produces the expected explanation card, with no unrevealed information shown and with inference clearly labelled.

**Acceptance Scenarios**:

1. **Given** a battle in progress, **When** the opponent's active Pokémon uses a damaging move, **Then** a coach card appears without user interaction naming the move, its type, category, power (when applicable), accuracy, priority and target, its effectiveness against the target, and the observable outcome (damage dealt, status or stat changes, faints).
2. **Given** the opponent's move is ineffective or fails, **When** the server reports immunity, protection, a miss, or failure, **Then** the card states the specific cause the server reported (for example, a type immunity, an ability immunity, Protect, or a missed accuracy check).
3. **Given** an opponent's ability or held item triggers visibly, **When** the server announces it, **Then** the card names the ability or item, its owner, what it does in plain language, and what changed because of it.
4. **Given** a stat stage, status condition, weather, terrain, screen, or entry hazard changes, **When** the server reports it, **Then** the card shows the change and explains its effect, including end-of-turn damage or healing.
5. **Given** a card contains a statement the app inferred rather than read from the server (for example, why one Pokémon moved before another), **When** the card is displayed, **Then** that statement is visibly marked as inferred or estimated.
6. **Given** the player hovers any visible move, ability, item, status, weather, terrain, hazard, boost, or type, **When** the tooltip opens, **Then** a reference card describes what it is and its relevant properties.
7. **Given** the server reports an event the coach does not recognise, **When** it occurs, **Then** a generic card shows the server's message without disrupting the rest of the feed, the battle state, or the controls.
8. **Given** it is the player's turn to choose an action, **When** the player looks at the coach feed, **Then** it contains only explanations of completed events and states already in effect — no recommended move or switch, no damage range, speed comparison, or knockout estimate for an action under consideration, no win probability, no prediction of the opponent's unrevealed set, and no threat alert pointing at what to do next.

---

### User Story 2 - Play a full Monotype battle on the official server (Priority: P1)

A player signs in with their Pokémon Showdown account, picks a saved team, joins the current Monotype singles ladder, plays a complete battle through team preview, move and switch choices, and sees the result and a summary, then can queue again.

**Why this priority**: real ladder battles are the point of the client and the source of material for the coach.

**Independent Test**: with a test account and a legal team, queue for the Monotype ladder, complete a battle using only the app's controls (or forfeit after the first turn), and verify the result and history entry. Connection loss and authentication failure can be tested independently.

**Acceptance Scenarios**:

1. **Given** the player has not signed in, **When** they sign in with a valid Showdown username and password, **Then** they are signed in and the session persists across app restarts — restored by exactly one automatic sign-in attempt on launch, with no retries — until they sign out.
2. **Given** the player is signed in with a legal saved team, **When** they choose that team and join the Monotype ladder queue, **Then** they are matched and shown team preview; they can cancel the queue before a match is found.
3. **Given** team preview is shown, **When** the player arranges their order and confirms, **Then** the battle begins and the player can choose a move, switch, or forced replacement each turn through the app's own controls.
4. **Given** a turn is in progress, **When** the player views the battle, **Then** both active Pokémon's species, HP, status, stat stages, revealed ability/item and Tera state, the turn number, remaining team members, and active field conditions (weather, terrain, hazards, screens) are visible.
5. **Given** the battle ends, **When** the result is announced, **Then** the player sees win, loss, or tie with the reason, the battle is stored in history, and they can queue again.
6. **Given** the player's credentials are wrong or the server is unreachable, **When** they attempt to sign in, **Then** a plain-language error explains the problem without echoing the password.
7. **Given** the connection drops during a battle, **When** the app notices, **Then** the connection state is shown with a recovery action and no tight automatic retry loop.
8. **Given** the same account is logged in elsewhere and the server ends this session, **When** that happens, **Then** the profile conflict is explained and the player can reconnect on demand.

---

### User Story 3 - Build a legal Monotype team in the app (Priority: P1)

A player creates a new team, picks its shared type, browses the Pokémon legal for that type, edits each set (ability, item, up to four legal moves, nature, EVs, IVs, Tera type), sees validation results identical to the official client's, saves it locally, and can import or export Showdown team text unchanged.

**Why this priority**: Monotype cannot be played without a legal Monotype team, and the user's first playable milestone requires the team builder.

**Independent Test**: create a six-Pokémon team of a single type in the editor, export it and import the text into the official Showdown client (or compare against its output), and verify the app accepts and rejects the same teams as the official validator for the current Monotype format.

**Acceptance Scenarios**:

1. **Given** the player opens the team builder, **When** they create a team and choose a shared type, **Then** they can add Pokémon that have that type (including as a secondary type) and are shown which species are legal for the format.
2. **Given** a set is being edited, **When** the player opens the move picker, **Then** only moves that species can legally learn in the format are selectable; illegal abilities are not offered.
3. **Given** the player edits EVs, **When** a change would exceed 252 in one stat or 508 in total, **Then** the editor prevents or flags it, and shows the resulting stat values for the chosen level, nature, and IVs.
4. **Given** a team is complete or incomplete, **When** the player validates it for the current Monotype format, **Then** the verdict is the same as the official validator's, with the same accept or the same reasons for rejection, and an illegal team cannot be used to queue.
5. **Given** Showdown-format team text from the official client, **When** the player imports it, **Then** the sets appear in the editor without loss; **When** the player exports, **Then** the text is accepted unchanged by the official client.
6. **Given** the player has several teams, **When** they view the team list, **Then** they can create, duplicate, rename, and delete teams, and all changes survive app restarts.
7. **Given** the player has unsaved edits, **When** they leave the editor or close the app, **Then** drafts autosave without a warning prompt, and the draft is not lost if the app restarts.
8. **Given** the player is offline or signed out, **When** they open the team builder, **Then** all team-building features remain fully usable.

---

### User Story 4 - Study my team's type matchups (Priority: P2)

Outside of a live turn, the player can open a study view for one of their own saved teams and see what its types mean in aggregate: which attacking types threaten the team and what the team's attack types cover. It is static reference material about the player's own team, not advice for a current battle, opponent, or turn.

**Why this priority**: it turns generic explanations into Monotype-specific learning, but the client is already useful without it.

**Independent Test**: open a saved team of a given type and verify the defensive and offensive type summaries against the type chart, and confirm the view contains no opponent-specific, turn-specific, or recommendation content.

**Acceptance Scenarios**:

1. **Given** a saved team, **When** the player opens its study view, **Then** they see, aggregated across the team's Pokémon and their types, which attacking types are super effective, resisted, or ineffective against the team, and which defender types the team's attack types hit super effectively or not at all.
2. **Given** the study view is open, **When** the player reads it, **Then** it describes only static type-chart facts about the player's team and contains no recommendation, no prediction about an opponent, and no reference to the current battle, turn, or opponent.
3. **Given** a battle is in progress, **When** the player is choosing an action, **Then** the study view is not surfaced automatically and no opponent-type inference, threat list, or lead suggestion is generated from team preview.

---

### User Story 5 - Review past battles and what I learned (Priority: P2)

Every completed battle is saved locally with its full log. The player can reopen any past battle, read the same coach annotations grouped by turn, export the log, and delete entries they do not want.

**Why this priority**: reviewing losses is where learning consolidates; it reuses the coach and history already needed by earlier stories.

**Independent Test**: after a battle ends, confirm a history entry exists with date, opponent, result, format, team used, and log; reopen it offline and verify the coach feed reproduces the same explanations.

**Acceptance Scenarios**:

1. **Given** a completed battle, **When** the player opens history, **Then** the battle appears with date, format, opponent, result, and team used, and its full log is stored locally.
2. **Given** a history entry, **When** the player opens it, **Then** they can step through the log with the same coach cards grouped by turn, without a network connection.
3. **Given** history entries exist, **When** the player exports a battle log, **Then** a standard Showdown log text file is produced; **When** they delete an entry or clear history, **Then** it is removed after confirmation.
4. **Given** the player wants a clean start, **When** they clear history, **Then** teams and settings are untouched.

---

### Edge Cases

- **Unrevealed information**: the coach must explain only what the battle log has revealed to the player; it must never expose information the player has not seen.
- **The player's turn**: between events the coach stays silent about what to do; no card, badge, or highlight may recommend an action, predict an outcome of an unchosen action, or warn about an unrevealed threat.
- **Moderation and punishments**: if the server mutes, locks, bans, or kicks the account, or signals a rate limit or timer warning, the app must surface the server's message faithfully, stop the affected action, and never retry to get around it.
- **Cross-battle information**: opponent details from one battle must never be carried into a later battle's explanations, suggestions, or notes, and no opponent profile or scouting record may be built.
- **Unrecognised events**: a protocol message or mechanic the coach has no rule for must degrade to a generic card and never crash, stall the feed, or desync the visible battle state.
- **Simultaneous and nested events**: one move can trigger weather, an ability, an item, a stat change, and residual damage in a single turn; cards must stay in event order and attribute each effect to the right cause.
- **Multi-hit, partial-damage, and percentage-healing moves**: outcome summaries must use the server's reported totals, not assumptions.
- **Battle ends by forfeit, disconnect, or timeout**: the result and reason must be recorded accurately in history.
- **Server restarts or protocol changes**: the app must show a clear connection error, keep local data intact, and never send malformed or repeated requests.
- **Format unavailable**: if the official Monotype ladder format is not available on the server, the app must say so clearly instead of queueing for a different format.
- **Editing while queued**: teams must not be changed underneath an active queue or battle.
- **Very long battles**: battles of 300 or more turns must remain responsive (battle controls respond within one second) and must not lose early turn cards.
- **Sign-out and account switch**: signing out must remove stored credentials; a different account must not see the previous account's session.
- **Clock and locale**: dates and numbers must follow the user's Windows settings, while rules text stays English.

## Requirements *(mandatory)*

### Functional Requirements

**Account and connection**

- **FR-001**: Users MUST be able to sign in with an existing Pokémon Showdown username and password; the app MUST NOT require a separate Battle Lens account.
- **FR-002**: Sign-in failures MUST be reported in plain language (for example wrong password, unregistered name, server unreachable) without ever echoing the password.
- **FR-003**: A signed-in session MUST persist across app restarts until the user signs out: on launch the app restores the session with exactly one sign-in attempt using stored credentials, with no retry on failure (the player then reconnects explicitly). Signing out MUST remove stored credentials from the machine.
- **FR-004**: The app MUST display a connection state that distinguishes connected, reconnecting, and disconnected, and a lost connection MUST present a recovery action without tight automatic retries.
- **FR-005**: When the server ends the session because the account signed in elsewhere, the app MUST explain the conflict and offer to reconnect only on demand.
- **FR-006**: Team building and reviewing saved battle history MUST work fully without sign-in and without a network connection.

**Playing Monotype on the official server**

- **FR-007**: Signed-in users MUST be able to select a saved team, join the queue for the current Gen 9 Monotype singles ladder format, see that they are queued, and cancel the queue before a match is found.
- **FR-008**: Team preview MUST show both teams and let the user set their order/lead and confirm before the first turn.
- **FR-009**: On each turn the user MUST be able to choose a legal move, a legal switch, or a forced replacement after a faint through the app's own controls, and the app MUST display the turn timer and any server rejection or timeout in plain language.
- **FR-010**: During battle the app MUST show, for both active Pokémon: species, HP as bar and percentage, status conditions, stat-stage changes, ability and item once revealed, and Tera state; and for the field: turn number, weather, terrain, entry hazards on each side, screens, and the remaining members of both teams.
- **FR-011**: A complete, scrollable battle log MUST be available during and after every battle.
- **FR-012**: Forfeiting MUST require confirmation, and an accidental or timed-out action MUST be explained in the log and coach feed.
- **FR-013**: When a battle ends, the app MUST show the result (win, loss, tie) and reason, store the battle in history, and offer to queue again.
- **FR-014**: If the official Monotype format is unavailable on the server, the app MUST say so and MUST NOT queue for a different format.
- **FR-015**: The app MUST NOT automate any gameplay action: queueing, team selection, preview confirmation, move selection, switching, forfeiting, and reconnecting all happen only in response to explicit user actions, and the app MUST NOT act on the player's behalf when a turn timer runs low or expires.

**The coach**

- **FR-016**: After every action and battle event reported by the server — the opponent's actions first, and also the player's own actions and end-of-turn effects — the app MUST add an explanation card to the coach feed without requiring user interaction; cards MUST appear within one second of the server's messages arriving for at least 95% of events (SC-004).
- **FR-017**: For every opponent move, the card MUST present the move's name, type, category, power (when applicable), accuracy, priority and target, its effectiveness against the target, and the observable outcome: damage dealt as HP and percentage, status inflicted or cured, stat changes, faints, and ability or item interactions.
- **FR-018**: When a move's outcome is shaped by immunity, protection, accuracy, or another stated cause, the card MUST name the specific cause reported by the server.
- **FR-019**: When an ability or held item is announced or visibly triggers, the card MUST show its name, owner, a plain-language description of its effect, and what changed as a result.
- **FR-020**: When a stat stage changes, the card MUST show the stat, direction, number of stages, the new stage, and the resulting multiplier.
- **FR-021**: When weather, terrain, screens, entry hazards, or status conditions change, the card MUST explain what changed and its effect, including end-of-turn residual damage or healing.
- **FR-022**: When an opponent switches or a Pokémon faints, the card MUST explain the visible consequences (switch-in triggers, hazard damage, ability announcements) in order.
- **FR-023**: Every card MUST lead with one plain-language summary sentence; numbers and calculation detail MUST be available in an expandable secondary section.
- **FR-024**: Any claim the app derived by inference rather than read from the server MUST carry a visible inferred or estimated marker; no inference may be presented as fact.
- **FR-025**: Explanations MUST NOT reveal hidden information: nothing about unrevealed moves, abilities, items, stats, or team members beyond what the server has disclosed to the player, and nothing beyond the battle stream the server provides for the player's own session.
- **FR-025a**: The coach MUST be retrospective only. It MUST NOT output, at any time: move or switch recommendations; "best move" or "correct switch" judgments; damage ranges, speed comparisons, or knockout estimates for actions the player is considering; win probabilities; predictions of the opponent's unrevealed set, moves, ability, item, or stats; opponent-type inference from team preview; or threat alerts and highlights directing the player's next action. Explaining why an action that already happened succeeded or failed is permitted.
- **FR-026**: Users MUST be able to open a reference card for any visible move, ability, item, status, weather, terrain, hazard, boost, or type by hovering or focusing it, showing its name, description, and key properties.
- **FR-027**: Users MUST be able to hide and reopen the coach feed; cards MUST NOT block battle controls; the feed MUST group cards by turn and keep the full battle accessible by scrolling.
- **FR-028**: An unrecognised or unclassifiable server event MUST produce a generic card containing the server's message, without affecting the rest of the feed, the battle state, or the controls.

**Team builder**

- **FR-029**: Users MUST be able to create, edit, duplicate, rename, and delete teams and see all saved teams in a list; every change MUST persist locally and survive app restarts.
- **FR-030**: The set editor MUST cover the same fields as the official Showdown team editor: species, nickname, gender, shininess, level (default 100), Tera type, ability, held item, up to four moves, nature, EV and IV values.
- **FR-031**: The move picker MUST offer only moves the species can legally learn in the format, and the ability picker only abilities the species can legally have.
- **FR-032**: EV editing MUST enforce the 252-per-stat and 508-total limits and MUST show the resulting stat values for the selected level, nature, and IVs.
- **FR-033**: The team builder MUST let the user choose the team's shared Monotype type and show which species are eligible (primary or secondary type), filtering or clearly flagging ineligible species; format bans and exceptions are decided by validation.
- **FR-034**: Before a team can be used to queue, the app MUST validate it with the same legality authority the official client uses and display the same accept verdict or the same rejection reasons; a rejected team MUST NOT be usable for queueing.
- **FR-035**: Users MUST be able to import teams from Showdown export text without loss and export teams as text that the official client accepts unchanged; a round trip MUST be lossless.
- **FR-036**: Users MUST be able to search and browse Pokémon by name or type and moves, abilities, and items by name inside the editor.
- **FR-037**: Unsaved editor changes MUST be protected: drafts autosave so leaving the editor or closing the app never prompts, and drafts survive an app restart.

**Monotype study material**

- **FR-038**: A saved team's study view MUST show, aggregated over the team's types, which attacking types are super effective, resisted, or ineffective against the team, and which defender types its attack types hit super effectively or not at all. The study view MUST be static reference material about the player's own saved team: it is reachable only outside battle, MUST NOT reference the current opponent or turn, and is subject to the retrospective-only prohibitions of FR-025a.

**Battle history**

- **FR-039**: Every completed battle MUST be saved locally with date, format, opponent, result, the team used, and the complete log.
- **FR-040**: A past battle MUST be reopenable offline with the same coach cards grouped by turn.
- **FR-041**: Users MUST be able to export a battle log as standard Showdown log text and delete individual entries or clear all history after confirmation, without affecting teams or settings.

**Data, privacy, and accessibility**

- **FR-042**: All game data shown (species, moves, abilities, items, learnsets, type chart, format rules) MUST correspond to the official Showdown data for the current generation and MUST display its data version in the app's about information.
- **FR-043**: The app MUST NOT collect telemetry or contact any host other than the official Pokémon Showdown endpoints, except a local Showdown server explicitly configured by the user for development or practice.
- **FR-044**: Credentials MUST be kept only in Windows' secure credential storage and MUST NOT appear in logs, files, error reports, or exported data.
- **FR-045**: All battle controls MUST be operable by keyboard alone with visible focus, colour MUST never be the sole carrier of meaning (effectiveness, stat changes, and status always carry text or a symbol), and text MUST scale with the Windows system text-size setting without clipping or losing access to controls.
- **FR-046**: All explanation text and interface text MUST be in English for this version.

**Showdown rules compliance**

- **FR-047**: The app MUST comply with Pokémon Showdown's published rules. It MUST NOT exploit bugs or undocumented behaviour, game the ladder (intentional losses, win-trading, battling own accounts), manipulate the turn timer, impersonate staff, or obtain any advantage the official client does not have.
- **FR-048**: The app MUST behave as an ordinary third-party client with one honest identity: it MUST send only documented protocol messages that are direct responses to explicit user actions (plus connection and login upkeep), identify itself with a recognizable client name and version where the protocol allows, and hold at most one active session for one account at a time.
- **FR-049**: Moderation and server controls MUST be surfaced and obeyed. Mutes, locks, bans, kicks, timer warnings, and rate limits MUST be displayed to the user in the server's own terms; the app MUST stop the affected action, back off instead of retrying, and MUST NOT reconnect, re-login, or switch accounts to get around a punishment or limit.
- **FR-050**: The app MUST NOT scrape or bulk-collect replays, ladder data, user lists, or other players' information, and MUST NOT build cross-battle opponent profiles, scouting notes, or lookup data. Only the user's own teams and battle history are retained; what was seen of an opponent in one battle MUST NOT influence later battles.
- **FR-051**: Room and battle messages shown by the app (including moderation notices and server broadcasts) MUST be rendered faithfully without filtering or alteration.
- **FR-052**: A compliance checklist mapped to Pokémon Showdown's published rules and protocol MUST be kept in the repository and completed for every release; any proposed feature whose compliance is ambiguous MUST be left unbuilt until resolved conservatively.
- **FR-053**: Game assets (sprites, data, reference text) MUST be loaded from official sources or used under their licence with attribution, and the app MUST NOT present itself as an official Pokémon Showdown product.

### Key Entities

- **Account Session**: the signed-in Showdown identity, its connection state, and its stored credential reference; not tied to any team or history data.
- **Team**: a named Monotype team bound to the current format, with a chosen shared type, one to six Pokémon Sets, its validation status and messages, a draft state, and its Showdown text form.
- **Pokémon Set** (data model: `PokemonSet`): species, nickname, gender, shininess, level, Tera type, ability, held item, up to four moves, nature, EVs, and IVs, plus derived stat values.
- **Battle**: a live or completed Monotype singles battle: format, both players, both teams, turn-by-turn history, current state, result and reason, and full log.
- **Battle Event**: one parsed server message with its turn, actor, action, targets, and reported effects; the input to the coach.
- **Coach Card**: an explanation attached to a battle event: one summary sentence, expandable detail, inferred markers, and links to Reference Entries.
- **Reference Entry**: the encyclopedic record of a species, move, ability, item, type, status, weather, terrain, or hazard, with its description and key properties.
- **Team Study View**: the static, own-team-only aggregated defensive and offensive type summary for a Team; never opponent-specific or turn-specific.
- **Battle History Entry**: a saved Battle summary pointing at its locally stored log.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A player can go from launching the app to finishing a Monotype ladder battle with a team built in the app, without opening another client or website.
- **SC-002**: On a fixture corpus of at least 25 real Gen 9 Monotype battles, at least 95% of opponent actions produce a specific (non-generic) coach card.
- **SC-003**: On the same corpus, 100% of factual claims in coach cards (move type, power, category, effectiveness, stat-stage changes, HP deltas) match the battle log.
- **SC-004**: Coach cards appear within 1 second of the triggering server message for 95% of events during live battles.
- **SC-005**: For a corpus of at least 30 teams spanning all 18 types, exported team text round-trips through import/export without any loss, and 100% of teams accepted by the app's validation are accepted by the official server (and rejected teams are rejected for the same reasons).
- **SC-006**: Five first-time Monotype players can each build a legal six-Pokémon team in under 5 minutes without external help; after each reads one coach card explaining an opponent action, at least 80% of them correctly answer a fixed three-question comprehension check — what the opponent did, why it had the effect it did, and what changed as a result — scored against the battle log using the rubric recorded in `docs/usability-validation.md`.
- **SC-007**: Across 50 consecutive battles, the app suffers zero crashes, zero lost teams, and zero lost history entries; a mid-battle disconnect never causes a duplicate or missing history entry.
- **SC-008**: During a complete journey, zero network requests reach non-Showdown hosts (outside an explicitly configured local server), and zero credentials appear in logs, files, or exports.
- **SC-009**: A manual and automated audit of the fixture corpus finds zero coach cards that mention information not yet disclosed in the battle.
- **SC-010**: On a typical laptop, the app reaches a usable main window within 3 seconds of launch.
- **SC-011**: A review of every coach card type and UI surface finds zero recommendations, predictions, damage or speed calculations for unchosen actions, win probabilities, opponent-set predictions, team-preview inference, or threat alerts; every statement in a card either restates a logged event or is a marked inference about a logged event.
- **SC-012**: The compliance checklist is complete for the release with zero open findings; a protocol audit confirms that every message the app sent to the server was triggered by an explicit user action or by connection/login upkeep, that the app identified itself honestly, and that no opponent data from one battle influenced another.

## Assumptions

- Target users are Windows 10/11 x64 users who already play (or want to learn) Monotype and have or can create a Pokémon Showdown account on the official website; account registration itself is done on the official site in this version.
- Only the current Gen 9 Monotype singles ladder format is in scope. National Dex Monotype, older generations, doubles, Random Battles, and other formats are out of scope.
- The official server's protocol, login flow, and team validation are publicly documented and available to third-party human-played clients; the app follows them as they currently exist and degrades gracefully if they change.
- Pokémon Showdown's rules are published at https://pokemonshowdown.com/rules (no separate terms-of-service document exists); compliance is interpreted against those rules, the protocol documentation, and moderators' discretion, always in the conservative direction.
- The coach is retrospective by design: it explains completed events and current state only. Decision-support features (recommendations, damage or speed calculators for planning actions, win probability, set prediction, real-time threat alerts) are intentionally excluded, not deferred.
- Legality verification available to the official client can be invoked by a standalone client; if a particular check only happens at queue time, the app still shows the server's final verdict from queueing.
- Team data, battle logs, and settings are small enough to store as local files without a database server.
- The official client is licensed AGPL-3.0 (the `@pkmn/*` packages are MIT). The project is therefore licensed AGPL-3.0, the vendored team editor code is used with attribution under that licence, and source availability is maintained for any distributed build; upstream changes are tracked deliberately.
- Explanations are produced by deterministic rules over logged events and pinned data; no AI or remote model is involved at runtime.
- A locally run Showdown server using the same protocol is available for development and practice; test fixtures are recorded from real battles and stripped of personal identifiers.
- English only for this version; date and number formatting follow Windows locale settings.
- Users have at least minimal familiarity with Pokémon types and moves; explanations define competitive terms (STAB, hazards, screens, stat stages, Tera) the first time they are relevant.

## Out of Scope *(v1)*

- Playing other formats (National Dex Monotype, older generations, doubles, Random Battles, other tiers).
- In-app account creation and settings (registration, password recovery, avatar/profile management), which remain on the official website.
- Tournaments, private messages beyond explicit room-invite notices, and other non-battle room flows. Joined public/group chat rooms are supported only through explicit room IDs, links, or invites, friend challenges are supported only through explicit challenge requests and responses, and spectating supports only active public battle rooms in read-only mode without saving them to History.
- Automated play of any kind, AI-generated explanations, and every form of decision support or competitive advantage: move or switch recommendations, "best move" advice, damage ranges or speed comparisons for actions being considered, knockout estimates, win probabilities, opponent set/EV prediction, opponent-type inference from team preview, real-time threat alerts, and cross-battle opponent scouting or note-taking.
- Practice or puzzle modes against scripted opponents; these may be proposed as a later feature.
- macOS, Linux, mobile, and browser-hosted versions; auto-update infrastructure.

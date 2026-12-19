# Battle Lens Compliance Checklist (FR-052, Principle VII)

Completed for every release; the contract source is
`specs/001-monotype-learning-client/contracts/compliance-checklist.md`, mirrored at
`docs/compliance-checklist.md`. A release MUST NOT ship with an unresolved finding. Ambiguous
features are not built until resolved conservatively.

Mapped to https://pokemonshowdown.com/rules and the Showdown protocol documentation.

**Validation record (2026-12-18)**: automated gates pass (`pnpm typecheck`, `pnpm lint`,
`pnpm format:check`, `pnpm test` 60 files / 522 tests, `pnpm build`, `pnpm test:coach` 23 files /
143 tests, `pnpm test:teambuilder` 8 files / 75 tests, `pnpm test:app` 20 files / 260 tests,
`pnpm test:compliance` 9 files / 44 tests; Rust `cargo check`, `cargo clippy --all-targets -- -D
warnings`, `cargo fmt --check`, `cargo test` 14/14 tests; `pnpm run audit` JS production audit
clean and Rust `cargo audit --file desktop/Cargo.lock` 0 vulnerabilities across 529 crates).
No unresolved code findings.
Manual validation items that cannot be executed in this environment are listed explicitly in the
evidence notes and in the Sign-off section; they are **not** claimed as passed.
**UI review (2026-12-18):** the application uses a plain desktop layout: left sidebar navigation,
a compact status bar, flat surfaces, small radii and no marketing hero or landing-page copy.
Signed-out users see a plain username/password form inside a small centered panel (no sidebar or
app navigation) with a connection warning/Reconnect control only when the connection is down and
an icon-only theme toggle in the top status bar; the panel keeps a fixed 23rem maximum width while typing, and the Saved account block appears
only for an actually saved session (not for text typed into the username field). Signed-in users get the sidebar and status bar, with Sign out in an account menu under the
username at the top right instead of in the sidebar; the theme toggle is icon-only. The battle screen fills the remaining viewport height so the Battle Log column stretches down independently of battle-box content changes and scrolls internally without resizing when the arena height changes; it uses a Pokémon-style arena with opponent/player HUDs, with the battle format label as the title (without a "Battle —" prefix), You vs Opponent player chips, spectator counter, and turn/team-preview chip moved into a compact battle info group in the very top application bar next to the account/theme controls instead of a separate battle header card,
sprite platforms and type-coloured move cards showing full inline details like the team builder
(type and category icons, power, accuracy, current/max PP, priority, type effectiveness against the opposing active Pokémon's current typing, an Immune marker in that same effectiveness spot when a status move is blocked by the opponent's typing or its revealed ability or item, and description); the active Pokémon boxes show an inline Tera crystal and type indicator beside the type only when the battle's format allows Terastallization (for example it is hidden under Terastal Clause in Gen 9 Monotype); an own active Pokémon panel whose request allows Mega Evolution and whose held item is a Mega Stone shows a Mega Evolution icon toggle at the top right of its sprite (only one active slot can be marked at a time, and the icon is absent when the Pokémon cannot Mega Evolve or lacks a Mega Stone) and sends the chosen move with the mega/megax/megay suffix when toggled on; all battle move cards share equal dimensions in the 2x2 grid regardless of description length, and moves sit merged inside the main battle box below the active arena with no separate Your moves heading or box, switching uses
the clickable bench Pokémon icons in the team strip (there is no separate Switch Pokémon box, only
a replacement prompt when a forced switch is required), and Battle chat is a collapsible widget docked
to the bottom window edge near the right side with a small right-edge gap, keeping the collapsed bar
as wide as the expanded panel with low-curvature corners, showing a compact red unread-message counter
while collapsed and new messages are present, expanding to let players exchange explicit battle-room
chat messages; a spectator counter in the battle header shows the number of
room users who are not players, with their names listed on hover/focus; both active Pokémon boxes span the full arena width and use the primary/secondary type-tinted gradient from the team selector; your bench strip is anchored to the left edge of your box and the opponent bench strip to the right edge of theirs, with a compact borderless hourglass Timer control inline at the left of the opponent bench row (full turn/total/grace details on hover/focus; clicking it explicitly starts or stops the battle timer with `/timer start` or `/timer stop`, and the displayed turn/total countdown decrements locally each second only while the player is choosing) and a compact borderless flag Forfeit control inline at the right of your bench row, with a small confirmation popover; the right side column beside the arena shows
field conditions grouped into compact unboxed Everyone (weather, terrain, field effects), Your side
(hazards, screens, Tailwind), and Opponent's side (hazards, screens, Tailwind) rows above the Battle Log
without a redundant Field heading or inner tile boxes, with hover/focus tooltips explaining every
condition row, showing Tailwind only on sides where it is active and Field effects (Trick Room,
Gravity, Wonder Room, Magic Room and other pseudo-weather) only while active, with no
remaining-Pokémon boxes there; revealed ability and item names keep their
full descriptions out of the battle box and show them only in hover/focus cards that layer above
adjacent arena rows so the card is never clipped, with ability and item detail tooltips rendered in
a body-level fixed layer clamped inside the viewport so arena scroll containers cannot cut them
off; the active Pokémon Item detail box spans wider
and keeps its icon/name content contained inside the card with min-width-safe single-line ellipsis
truncation so held item names such as Heavy-Duty Boots cannot overflow the box; item triggers from server
use/reveal lines update the active Item box, and consumed single-use or knocked-off items stay in the box greyed out until another item is acquired, and ability
reveals from activation, immunity, or other ability-sourced effect lines update the active Ability
box, including in History turn projections; the Battle Log
ignores battle-start metadata lines and folds field changes (hazards, screens, weather, terrain,
Tailwind) into the causing move/switch card instead of showing a duplicate field entry, while
residual healing or damage caused by a held item or ability folds into that trigger card instead of
adding a duplicate field card; hovering or focusing
your active Pokémon's sprite shows its computed stats (HP, Attack, Defense, Sp. Atk, Sp. Def, Speed
from its saved IVs, EVs, level and nature) as plain non-color-coded values, and
hovering or focusing the opponent's active sprite shows its speed range derived from its base Speed,
level and the full possible IV/EV/nature range (not shown for your own active); Battle Log mentions of
Pokémon, moves, items, abilities, types, statuses, field effects and other referenced terms are
inline links with the same hover/focus reference cards instead of a separate References list
(reference tooltips omit the data-version footer; data versions remain in Settings & About;
Pokémon tooltips show base stats as label/bar/value rows and possible abilities including hidden
abilities with their descriptions inline (no nested hover menu), and cards use official
type/category/item icons where available with tightly spaced type chips, and the Types row uses a
compact auto-width label column so its chips sit closely beside the Types label aligned with the
base-stat rows; move tooltips show the full dex mechanics description (including weather- and
item-dependent healing amounts for Morning Sun, Moonlight, and Synthesis) instead of only the
short teambuilder summary, battle move selection cards keep their equal-size inline summary,
show each move's type effectiveness against the opposing active Pokémon's current typing as a
color-coded multiplier glyph (0×, 0.5×, 2×, 4×, etc.) inline to the right of the move name,
using its Tera type when Terastallized and showing nothing for neutral or status moves, and open the same full move
reference card on hover or keyboard focus (with target, base PP, and Escape dismissal; reference
cards are pointer-transparent so moving across adjacent move cards closes or switches the tooltip
and never blocks selecting another card), and each
Pokémon card description shows a randomly selected
generation's English Pokédex flavor entry from the static
shared-dex table instead of a generated type sentence; tooltips are fixed to the
viewport above the chat widget and positioned before first paint so they neither flash at the
top-left nor get clipped by the Battle Log scroll box, and hover cards expand to fit their full
content without ever showing an internal scrollbar); the
the active battle screen fits the viewport without an outer page scrollbar, with the main column
scrollable without a visible scrollbar when needed and the Battle Log sidebar bottom-aligned with
the main battle box height so its box is never cut off, and raised clear of the collapsed docked
Battle chat bar so the log and its pager never sit underneath it; Battle Log defaults to turn pages in a
stable-height scroll viewport sized to the available sidebar space with icon-only
first/previous/next/last arrow controls placed below
the log content, automatically advances to the last page when new entries arrive (or scrolls to the
bottom in scrollable mode), has an icon-only view toggle (downward arrow for scrollable view, book
icon for turn pages) for the continuous list, an eye/eye-off icon toggle to hide or show the log, and
shows turns as group headings without separate
"A new turn begins." turn-marker cards;
active Pokémon status conditions appear as color-coded abbreviation icons beside the HP bar
(BRN/PSN/TOX/PAR/SLP/FRZ/CNF, no separate Status label row) with hover/focus explanations including
their percentage effects plus the next end-of-turn tick's HP damage or heal derived from the visible
max HP for Burn, Poison and Badly Poisoned (omitting the next-tick line for statuses with no tick
damage such as sleep, paralysis, freeze and confusion, with toxic stage tracked from logged poison
ticks and revealed or own abilities such as Magic Guard, Poison Heal and Heatproof reflected without
inferring unrevealed abilities); tiny team-icon
strips mirror each other above the opponent's box and below the player's box with species-specific
menu sprites, show an at-a-glance HP bar and status badge on every icon for the full own party and
for opponent members whose condition has been revealed (unrevealed opponent bench shows an unknown
HP bar and no status badge), show exact current/max HP only when the total HP is known and show just
the percentage otherwise (opponent/public `/100` percentage placeholders and request-less History
logs omit the fraction), keep fuller quick info on hover/focus, stat stages shown as a full-width row of colored +/- chips instead of a cramped detail cell, keep fainted members visible
in greyscale with an FNT badge, and clicking an available own bench icon performs the same
explicit switch action as the switch cards; doubles/multi-active battles show both active panels per side and select which active Pokémon is receiving move or switch choices by clicking that own Pokémon panel (highlighted as the selected Pokemon panel without a badge), with no repeated Pokémon name heading inside the move-selection box, keep the own team sprites left-aligned on the same row as the right-aligned Forfeit button for switching with no swap buttons, and let single-target moves select their target by clicking the target Pokémon panel or sprite on the main battlefield (all valid doubles targets: both opponents and the ally, excluding the user) with no targeting help text below the moves, clicking an own active Pokémon's inline Tera crystal and type indicator beside its type toggles Terastallization for that slot (only one active slot can be marked at a time) and sends the chosen move with the terastallize suffix, clicking the Mega Evolution icon at the top right of an own active Pokémon's sprite toggles Mega Evolution for that slot when the request grants it and the Pokémon holds a Mega Stone (only one active slot can be marked at a time, and the icon is absent otherwise) and sends the chosen move with the mega/megax/megay suffix, hovering or focusing a spread move highlights every Pokémon it will hit, team strip mon-info tooltips position as fixed floating cards clamped inside the battle arena box, move effectiveness markers name the Pokémon they are for, fainted active Pokémon are excluded from move choices and targets, unrevealed opponent team slots render as dashed ? placeholder sprites in the opponent party strip with no hover info card, and all per-slot choices are collected before sending one combined choice, with doubles forced replacement asking only for as many replacements as available bench Pokémon and sending `pass` for any spare forced slot when both actives faint with one replacement remaining; team preview lead selection shows own Pokémon nicknames as the main name with the species in smaller text beneath when they differ (falling back to the saved team set), ability names stay on one line without breaking mid-word, active Pokémon HUD panels anchor the sprite to the top left for the player and the top right for the opponent with sprites scaled inside their fixed sprite boxes so tall species never overflow into nearby HUD controls, with a single-row bottom details strip keeping the stat stages box (directly under the sprite), Ability box, and Item box aligned to the same top/bottom height in singles battles (mirrored for the opponent so Stat Stages stays under its sprite) and with stat stages chips stacked vertically in doubles battles, keep opponent and player active panels populated when a Pokémon changes form in place with a volatile form change such as Minior-Meteor (including updating the party strip and active slot), render fainted active panels in greyscale with their sprite animation stopped (static sprite) until they are swapped out and keep the Fainted badge inside the type/Tera area (regular types and inline Tera stay together on one non-wrapping row while the Fainted badge wraps inside the card when that row is too narrow) so it never overlaps outside the Pokémon box, align the player's Pokémon name and type block left next to the top-left sprite and the opponent's Pokémon name and type block to the top left with the level badge on the right before the top-right sprite, place each type directly below its name with matching alignment on a full-width type row beside the sprite so the regular type badges and inline Tera crystal icon plus Tera type badge stay aligned on the same row without wrapping, and keep that Tera indicator unlit/greyed until Terastallization is planned or active, with long names truncated by ellipsis, and in singles show status condition icons aligned with the HP bar for both sides (while doubles keeps the player's own status condition icons directly below the level badge), fielded active Pokémon headings and bench-strip tooltips show the nickname as the main name with the species in smaller text beneath when it differs, for both sides, and the player side is identified from the signed-in name on server player lines (with late first-request side discovery remapping prior switch events and resyncing displayed actives) so a p2 player's own and opponent Pokémon never appear swapped when leads are sent out; in doubles, move/target/hit/faint/status/boost/switch animations are tracked per active slot so they play only on the acting or targeted Pokémon (and both valid targets for spread moves); projectile, impact, and move-label overlays are contained in an arena stage wrapping only the opponent and player active rows (not the move controls) so attacks aimed at the player's Pokémon land on its panel in singles, with doubles projectile paths starting from the acting left/right slot and single-target impacts and outcome labels aligned to the targeted left/right active slot rather than the arena middle while spread/cleave moves show impacts on every hit target slot, and battle moves drive lightweight CSS-only retrospective
effects derived from already-logged events (attacker lunge, physical slash connecting at impact
versus special orb/burst versus status ring/wave, target flash/shake with delayed hit reaction,
target dodge with veering projectile for missed or immune (0x no-effect) moves, distinct
panel animations and callouts for missed turns from sleep, paralysis, or confusion self-damage
(Asleep/Paralyzed with "Can't move", Confused with "Hurt itself in confusion", while a confusion
check that still allows the move does not trigger it), field-targeting
moves resolved to the correct side even when a still/failed line omits the target ident, HP bar drain, faint fade/fall, a single
outcome pill near the target impact flare that combines the move name with any Miss, Critical Hit,
or No effect result and appears after the flare starts, lingering with a longer 1140ms
step/600ms impact flare so it can be read (all battle animation durations and delays are scaled 20% slower), status tint with pulse ring, stat-change sparkle, Protect shield overlay
with its name label, weather overlays for rain/sun/sand/snow/hail, and field overlays for terrain, hazards, screens, and Tailwind), queued
so each move in a turn plays in order one step at a time rather than simultaneously (multihit
moves repeat the move animation once per hit with each hit's HP change applied after its own
step), switches show the outgoing Pokémon sliding out with a "switched out" label and the
incoming Pokémon entering with a "switched in" label (preserving the logged shiny state of both
the outgoing and incoming sprites, including drag/replace wording, and playing post-upkeep
replacement switches at the end of their own History turn after that turn's residual effects,
with the fainted Pokémon kept on stage until the switch step and the replacement entering at its
switch-in HP before entry effects; initial lead switches do not animate), with
item triggers, weather effects, and end-of-turn residual damage/healing deferred to trailing steps (with multi-line server frames applied atomically so paired enditem/heal berry lines produce one item animation instead of a duplicate),
after both moves resolve (with their HP changes applied when those steps complete), damaging
knockouts play the hit/damage animation first so the Pok�mon drops to 0 HP and faints before its
separate faint fade/fall step, and the fainted Pok�mon stays on stage until a replacement's own
switch-in step (including live battles, where move, damage, faint, switch, and next-turn move
frames can arrive as separate updates and are staged in order), Substitute shows the cached official
substitute sprite with an in-place badge and create/block/break animations plus callouts, and active HP and faint/greyscale state staged per left/right slot and held until each slot's own step animation completes (for both live and history doubles playback, so HP bars no longer drop before moves play and an attacking Pokémon is not shown fainted when its target faints), Terastallized
Pok�mon light the inline Tera crystal and type badge beside their type, switch their displayed
type badges to the Tera type, and recolour the active panel background and border to that type;
when the window is unfocused, finding a battle or a new player turn requests OS taskbar attention
(Windows taskbar flash) and clears it on focus, a submitted move, switch, or team-preview choice
shows a Cancel action while waiting for the opponent (only when the server request allows cancel)
with the Cancel move/switch/choice button inline on the same waiting-status line as the selected move/switch/actions text
and restores the previous choice controls after the `/undo` command; the Chosen/selected actions summary with its Clear choices button renders below the move grid in both singles and doubles, and in doubles partial per-slot
choices can be cleared before all active slots are chosen, then both actions are sent together, active status
icons are applied or cleared only when the move/effect step that changed them completes, and the
status tint is timed to the effect's impact rather than the start of the step, with
move, target, Tera, and Mega selection controls remain locked (disabled, with the battle-controls region marked aria-busy) while queued animations are still playing and unlock only after the final animationend step (or immediately when animations are disabled or reduced motion is preferred); animationend-driven cleanup/advancement, no timer-driven animations or background sends (the battle timer's local countdown is display-only and never sends messages), no new assets or hosts, and no hidden-information inference; the
Battle animations toggle in Settings & About disables them and prefers-reduced-motion always
disables them; the battle
HUD, move cards, switch cards, team preview, lobby teams, editor roster tabs and type-study cards
are colour-coded by Pokémon type, and weather/terrain tiles by field effect. Type-coloured
gradients on Pokémon cards, roster chips, set tabs, battle panels and lobby teams blend the
Pokémon's primary and secondary type colours (single-type Pokémon use two tints of their
type) instead of fading to the neutral white/black surface. The team builder uses
the same game-style language: a party roster with sprite slots, type-framed party cards, a
summary-style Pokémon configuration window with portrait, type chips and level/ability/nature,
type-coloured move slots, and info-rich game-menu-style species/item/move lists where every result
card always shows its stats and reference text inline in single-column horizontal rows (species:
types, base stats, base stat total and
abilities; moves: type, category, power, accuracy, PP, priority and dex description; items:
effect description and fling power). The Import & export tab provides a full copy/paste Showdown workflow in one tall editable
transfer box that starts with the team's canonical Showdown text (empty for a new empty team):
Paste or a direct paste/typing replaces the box contents wholesale, Copy copies the box contents,
and a text-labelled Import button replaces the team's existing sets from the box (never appending);
import preserves all standard
Showdown set fields (including Happiness and Pokeball when present) and infers the shared type when
all imported Pokémon share one, while export uses Showdown's canonical serializer for pasting back
into Showdown. Text containing more than six sets is rejected with an inline error stating how many
sets were found and how many to remove. New teams start empty (no auto-created default set); Team
cards on the Teams screen show sprite tiles for each team member. Team names on the Teams list and in the team editor header are always-editable text boxes rather than
rename buttons. On launch, while saved settings/teams load and the saved session is restored from the
server, the window shows a neutral full-screen Battle Lens loading screen with a spinner instead of
flashing sign-in controls or app chrome. Selected and focused controls across the app use softer, low-contrast borders and thin translucent focus rings instead of heavy solid outlines, while background tinting and text weight continue to mark selection. The team editor header places an icon-only back arrow (aria-label "Back to teams") at the far
left of the box, then the team emblem, always-editable borderless team name and format controls in the same
box: a searchable format dropdown and, for Monotype, a searchable team-type dropdown. The closed
team-type dropdown shows only the selected type's official icon; its open menu has a search box
and type rows with icon + text (typo-tolerant matching included). Duplicate format
badges/labels and duplicate type badges were removed from the header and roster panel. The header
also offers a confirmed Delete team action; deleting the open team returns to the Teams list. Action buttons on team and history cards (open, analyze, duplicate, delete,
confirm/cancel, clear, discard, save, add/remove, paste/import/copy) use compact glyph-only
icons with aria-label and title tooltips, and History delete/clear-all confirmations open a
centered modal popup with Cancel and confirm buttons (Escape or clicking the backdrop closes it)
rather than an inline red confirmation box; each History card shows its result once in the
middle metadata row (no left emblem or top-right result badge), displays human-readable format
labels, shows the own-team snapshot as up to six larger Pokémon sprites with no team name or
"Team used:" label (and omits the section entirely when no snapshot is known), and
places its Open, Export log, and Delete icon buttons together on the right in line with the
entry text; History also provides a search box plus result and format filters with a result
count and clear-filters control. Species and item searches live in modal popups (the add-Pokémon popup and an item chooser opened
from the clickable current-item box), with no inline species or item search box on the main editor
page. Clicking a selected move opens a Replace move popup to swap that slot (already-selected moves
are omitted), and clicking the current-item box opens a Replace item popup when an item is set or
Choose an item when empty. Search popups have no close button; Escape, clicking the backdrop, or
selecting a result closes them. Popup surfaces are translucent with subtle blur and thin
low-contrast scrollbars. Species, move and item result rows are single full-row buttons, so
clicking anywhere on a result row selects it and disabled rows are disabled buttons. Species, move
and item popups show every matching result with no page limit inside the scrollable result list,
and species sprites load only as rows scroll into view. Search results remain open when the search
input loses focus, so clicking or dragging a result scrollbar does not dismiss the list. The move,
item, and species search boxes use Discord-style composable filters with caret-aware autocomplete
(filter keys, comparison operators, and values suggested as the query is typed; arrow keys plus
Tab/Enter or clicking accepts): moves can filter by type, physical/special/status category,
rules/effect text, and numeric comparisons (`>=`, `<=`, `>`, `<`, `=`) on power, accuracy, PP,
and priority; items can filter by rules/effect text; and Pokémon can filter by one or more types,
possible abilities, and base-stat comparisons (`hp`, `attack`/`atk`, `defense`/`def`,
`spatk`/`spa`, `spdef`/`spd`, `speed`/`spe`, `bst`), with free text matching names and rules text
for moves/items and names/types/abilities for species. Moves show a dashed-outline add slot with a centered plus when fewer than four
moves are set; clicking it opens a modal move-search popup instead of an inline search bar.
Added move cards show an official category icon followed by power, accuracy, PP, priority and the
dex effect description inline as plain stats text in the card itself, without boxed stat chips.
The editor Pokémon card is an ID-style summary: the sprite, large borderless nickname input
(with the species name as placeholder when no nickname is set, browser autocomplete/spellcheck
suggestions disabled, and content-based auto-sizing with room for descenders), with the species
name and type badges on a row directly below the nickname, plus top-right Copy (copies the
selected Pokémon as a single Showdown-format set) and Import from clipboard (replaces the selected
Pokémon with one parsed Showdown set, rejecting empty or multi-set clipboards with an inline
status; disabled while editing is locked) icon buttons; compact app-styled, icon-led controls
sit below instead of native browser chrome: a
borderless level box, gender dropdown with random/male/female/genderless icon option lines in the
same single-box style as the ability and nature dropdowns, a searchable Tera type dropdown whose
rows show icon + text while the closed control shows only the selected type icon (or Tera glyph for
None), ability dropdown with icon, a compact inline item control (no separate boxed background or
down-arrow glyph; hovering or focusing shows the item name/effect tooltip and clicking opens the
replace/choose item popup), and a star-icon Shiny toggle, all with custom chevrons. This Pokémon details card is the single type-coloured main box encompassing the identity
header, data controls, collapsible Stats & Nature section and type-coloured move cards, with no
outer editing-panel box. The unboxed Stats & Nature section has a down-arrow glyph in its header
(no nature/EV summary text), expands the main card, and holds a leaf-icon nature control with an
EV total counter beside it, base stats and result values, IV inputs and EV numeric boxes. While
collapsed, the section shows a single divider rather than a double bar. Expanded rows use compact,
aligned Stat/Base/EV/IV/Result columns with no stretched empty Base column. Each stat row has one
composite draggable bar joined directly to the final result value, color-coded (with a legend) for
where base stats, IVs, EVs and nature stop. Bars are scaled to the maximum achievable value for
that stat at the current level (31 IV, 252 EV, and beneficial nature where applicable), so a legal
maximum combination fills the bar to the very end. A visible EV handle on the bar makes dragging
evident; pointer dragging or keyboard arrows on the bar adjust that stat's EV while the handle
tracks the pointer. There is no dark end tick, so zero-EV stats end cleanly at their IV stop instead
of looking like a tiny EV segment.
Stats raised or lowered by the selected nature are highlighted with +/- marks, success/danger
colours and result numbers. EV editing caps each stat at 252 and the total at 508, and the bar caps
its maximum at the remaining total EV budget, so at a maxed total it can only be dragged left. Nature and ability are custom dropdowns whose
thicker option lines show the full +10%/-10% nature effect or ability description inline inside one
menu box; when closed, hovering or keyboard-focusing either control shows the same information in
a tooltip card. Escape or clicking outside closes them, and Gender, Tera Type and ability controls
carry no redundant native title hover text.
Each Pokémon tile in the Team roster has a subtle remove X at its top right; when the team has
fewer than six Pokémon, a dashed-outline add tile with a centered plus icon appears in the
roster grid alongside the tiles. On the two larger roster layouts, tiles show the Pokémon's
nickname where present (falling back to species) and its types; level is not shown in the roster.
At full-screen widths the roster fits six tiles on one line, smaller windows arrange tiles in two
rows of three, and the smallest window collapses to a single row of sprite-only tiles with the
number badge and text hidden.
Clicking the add tile opens a modal add-Pokémon popup with species search; choosing a species
adds the new tile and closes the popup.
Roster tiles can be reordered by pointer drag-and-drop (or Alt+Arrow keys on a focused tile); the
order sets the team order and lead. The roster has no "Team roster" heading or "Drag to reorder"
hint label above the tiles. Names and subtitles wrap instead of clipping in the larger layouts;
roster and portrait sprites are constrained inside fixed square frames with
contain scaling so tall species sprites stay inside their boxes. Picker rows use plain names and
plain inline stat text without nested inner boxes or chips, Stats & Nature rows are separated by
lines rather than individually boxed. Analyze is condensed into a Team overall section and a By
Pokémon section: the team overview shows a two-column Weaknesses grid prioritized by how many
members each super-effective attack affects and by severity, then a balanced three-part strip for
attacks resisted by all, ineffective against all, and the neutral count, with a note that team-wide
results apply only when every member shares them; offensive coverage is grouped by team attack type
in balanced grid cards. Per-Pokémon cards resolve nicknames to their species sprites, stretch to
equal row heights, and show each member's types with compact Weak to, Resists and Immune to chips.
Team-level tabs above the roster and editor switch between Team editor, Import & export, and
Analyze (the renamed static type analysis view); Import & export and Analyze apply to the whole
team rather than the selected Pokémon. Saving a team automatically runs server validation when signed in (the separate Validate button
and manual Preview action were removed). A green check next to Save shows validated status; a failed
validation shows a red ! icon next to Save and opens a comic-style bubble listing the server
errors (clicking the red ! reopens them, and editing clears stale validation status). Pokémon sprites also appear in team-preview and
switch cards, the lobby saved-team party strips (all team-member sprites, not just the lead),
species search results, the study
team strip and member lists, and species reference cards; every sprite URL is resolved by
`@pkmn/img`, fetched on demand from the allowlisted Showdown image host, and cached locally in the
app-data `sprite-cache` folder for reuse (no sprite files are bundled or redistributed). Official
Showdown type icons (`Icons.getType`, `/sprites/types/<Type>.png`) are used for type badges,
emblems, shared-type labels and move-type tags through the same on-demand cache path (text
fallbacks remain while an icon is loading), and no icon files are bundled. Hovering or
keyboard-focusing a Pokémon's type badge group (active battle panels and History viewer,
team preview, team editor set card, Teams list shared type, and Analyze member cards) opens a
body-level fixed tooltip card showing the combined type-combo Weak to (with 2×/4× multipliers),
Resists (with 0.25×/0.5× multipliers), Immune to, and Strong against matchups from the pinned
dex chart; the same card opens on pointer hover over type badges in species picker cards and
lobby team options (hover-only span triggers so buttons are never nested inside buttons or
labels); the card is keyboard accessible, clamps inside the viewport, is not clipped by battle
scroll containers, and closes on pointer leave, blur, or Escape. Back
sprites are used only for your own active Pokémon on the battle
field; opponents and every other screen (team builder, teams list, lobby, team analysis, reference
cards, team preview and switch cards) use front sprites. Sets marked Shiny use Showdown's shiny
sprite variants in the editor roster and portrait, Teams cards, Lobby lead icon, and Analyze party
strip and member lists; team preview, active battle HUDs, and switch cards also use
shiny sprites when the server details mark the Pokémon shiny, through the same allowlisted
on-demand sprite cache. Official Showdown item icons (`Icons.getItem`,
`/sprites/itemicons-sheet.png`) are cropped from the shared item sheet and shown in the
selected-item box, item search result cards and the revealed battle Item detail; the selected-item
box and revealed battle Item detail show the item's effect description (and fling power when
applicable) inline. The sheet is fetched on demand and cached through the same allowlisted sprite
cache, with no item icon files bundled. Official Showdown move-category icons
(`/sprites/categories/{Physical,Special,Status}.png`) are used in selected move boxes and move
search result cards through the same on-demand allowlisted sprite cache, with no category icon
files bundled. Settings & About is split into Application and About tabs: Application holds
Appearance, Battle animations, and a collapsed-by-default "Show advanced" details box containing
the server-mode/local-server-URL selection, while About holds version/game data, licence and
attribution, and Showdown links. Theme preference is
persisted as System, Light or Dark (top-bar toggle plus Appearance settings); dark mode uses
neutral black surfaces with amber chrome accents and light mode uses bright surfaces. Multiple
Format selection covers the full Showdown mode catalog: the Teams screen, team editor header and
Lobby use an overhauled grouped format picker with server-provided sections/columns, generation
tabs (`All`, Gen 9 through Gen 1 where present; generation detection uses the explicit `[Gen N]`
prefix or the single digit after `gen`, so formats such as `gen91v1` and `gen92v2doubles` stay in
Gen 9), search across names/ids/sections, a favorite star toggle on every option with favorites
persisted in `settings.json` and pinned in a Favorites section, keyboard selection, and the last selected mode persisted as `lastFormatId` in `settings.json` so the Lobby restores that mode on launch instead of always defaulting to Gen 9 Monotype (server-only saved modes restore once the server format list advertises them, and saved teams load without replacing a pinned last mode). Local
team-builder options come from all pinned `@pkmn/sim` formats across generations
and modes (singles, doubles, randomized/factory, National Dex, 1v1/2v2, Free-For-All, OMs), while
the Lobby also lists and queues server-advertised modes outside the local catalog (such as
Champions or Pet Mods) using the server's `|formats|` names, sections, columns, and flag bitmask,
so they remain selectable and server-validated instead of disappearing. Monotype keeps its
shared-type selector in the team header and eligibility filtering; other formats allow every
species. Validation uses the team's format, random/preset formats queue without a team, and
unsupported or unadvertised formats stay unavailable. Each
saved-team entry in the Lobby includes an edit pencil shortcut that opens that team in the editor
(disabled while queued or in battle). The Lobby has no Queue checklist sidebar; its single-column
page ends with a bottom-right Start queue button anchored to the bottom of the window (or queued
status with Cancel queue while searching), the ended battle result has a Queue again button that
re-queues the same battle's format and team and then returns to the Lobby so the searching status
and Cancel queue control are visible (showing queueing/queued status, disabling repeat clicks, and
surfacing any queue error on the result panel), plus a Rematch button that sends the explicit
friend-challenge forms to the opponent in the battle's format using the battle team (with sending,
sent, and server-error feedback on the result panel; hidden while spectating), without the former ready-to-search helper sentence, team preview shows both teams and lets the player pick only which Pok�mon leads (one lead in singles, two ordered leads in doubles; the rest keep their team order, then Confirm lead/leads sends the order), and battle rooms resumed from a reconnect/replay stream without a start line leave team preview as soon as any non-team-preview request (including wait requests) or turn/move/switch/effect line arrives, so an ongoing battle never stays stuck on team preview, and battle rooms use their room-id format with the format-generic retrospective
coach. The left sidebar header shows the logo and a larger, centered Battle Lens name with no
tagline; below it are a single Play entry (opens the Lobby, and switches to Battle with the
battle live indicator while a battle is in progress, returning to the battle screen when clicked),
Teams (opens the team list with an expandable mode tier containing only modes that have saved
teams; clicking a mode expands its saved-team list with the team's own name and opening a team
opens the editor), and History (opens saved battle history); Settings is anchored to the bottom of
the sidebar, with no server-status or license footer section below it. There are no Lobby, Battle, or
Battle Log sidebar items, no Play/Review/Account
section labels, no standalone Team editor or History viewer item, and a classic three-line menu
icon in the sidebar header collapses the menu to an icon-only rail (with accessible labels/titles)
and expands it again. History list cards and the History viewer header colour-code format names as badges by format family (Monotype, Random, Doubles, Singles, Other Metagames) so saved modes are distinguishable at a glance, with format badges kept on one horizontal line aligned with the other metadata values in fixed metadata columns across every card (badges truncate only if space runs out). The repository keeps only the two landscape README captures under
`docs/screenshots/` (`battle-populated.png` and `team-editor-populated.png`, 1600×1000); per-screen
loading/empty/error/populated screenshots were development troubleshooting artifacts and were
removed from the committed repository.

## A. Protocol & identity

- [x] Every outgoing protocol message is listed in `contracts/desktop-ipc.md` inventory and
      triggered by an explicit user action or connection/login upkeep only (automated audit of send
      call sites).

  **Evidence:** `tests/compliance/protocol-inventory.test.ts` — "builds only documented message
  forms and never queues another format", "lists every outgoing message form in the audited
  inventory and the desktop IPC contract", "contains only documented protocol commands in
  app/coach/teambuilder source", "has no timers or background loops that send messages, and never
  auto-sends on construction", "keeps wsSend call sites limited to the transport/IPC boundary and
  audited action paths", and "keeps local server settings changes free of automatic reconnect or
  sign-in calls". Inventory lives in `app/src/net/showdown-client.ts` (`OUTGOING_MESSAGE_INVENTORY`:
  `/trn`, `/utm` + `/search <format>`, `/utm null` + `/search <format>` (random formats; also clears any previously uploaded team), `/cancelsearch`, `/utm` + `/vtm <format>`,
  `<battleId>|/undo |<rqid>` (explicit cancel while waiting for the opponent),
  `<battleId>|/choose team`, `/choose move` (with target locations, mega/megax/megay suffix when Mega Evolution is toggled on, and terastallize suffix where needed) and `/choose switch` (comma-separated per-slot actions in doubles, with `pass` for a spare forced slot), `/forfeit`, `/timer start`/`/timer stop` explicit battle timer toggle from the timer control, `/leave`, and
  `<battleId>|<message text>` explicit battle-room chat, `|/join <roomId>` explicit room join,
  `|/pm <username>, /invite <roomId>` explicit room invite, `<roomId>|<message text>` explicit
  joined-room chat, and the explicit friend-challenge/rematch forms `|/utm <packedTeam or null>` +
  `|/challenge <username>, <format>` (Lobby Play a friend panel, opened
  `battlelens://challenge/<username>` link, and ended-battle Rematch button),
  `|/accept <username>`, `|/reject <username>`, and
  `|/cancelchallenge <username>`, and `|/cmd roomlist <format>,<minElo>,<usernamePrefix>`
  explicit Spectate list query); the contract table was updated to the exact command forms.
  Spectate roomlist responses are handled by `app/src/state/spectate.ts` (`SpectateStore`,
  `parseSpectateRoomListLine`) and tested by `tests/app/spectate.test.ts` and
  `tests/app/spectate-ui.test.tsx`; the list query is sent only on Spectate screen open,
  Refresh, or filter apply/clear (no polling timer); its Format filter reuses the shared grouped
  format picker (server sections/columns, generation tabs, favorite format stars, and an
  All formats option), and spectated battles set a read-only
  `spectate` flag that suppresses play controls and History saved entries.
  Friend challenge state is handled by `app/src/state/challenges.ts` (`ChallengesStore`,
  `parseUpdateChallengesLine`, `parseChallengePmLine`), tested by `tests/app/challenges.test.ts`
  and `tests/app/challenges-ui.test.tsx`; Battle Lens challenge links
  (`battlelens://challenge/<username>`) are built and parsed locally there
  (`buildChallengeShareLink`, `parseChallengeDeepLink`), and opening a challenge link is the
  explicit user action for the resulting challenge messages with no timers or background retries;
  ended-battle rematch planning lives in
  `app/src/state/rematch.ts` (same opponent, format, and validated team resolution) and is tested
  by `tests/app/rematch.test.ts` and `tests/app/battle-ui.test.tsx`; Room invites and
  room links are handled by `app/src/state/rooms.ts` (`RoomsStore`, `parseRoomInput`,
  `parseRoomInviteLine`, `splitRoomBlocks`), tested by `tests/app/rooms.test.ts` and
  `tests/app/rooms-ui.test.tsx`; opening a `battlelens://room/<roomid>` link is the explicit user
  action for the resulting `/join`, with no timers or background retries. Chat messages must be non-empty single lines of at most 300 characters and
  cannot start with a slash, so chat text can never become a protocol command. Team validation messages live only in
  `teambuilder/src/validation.ts`; its timeout callback only resolves an error result and contains
  no send. The only app `setInterval` is in `app/src/state/update-manager.ts` for automatic signed
  updater manifest checks; it sends no Showdown protocol messages and is explicitly allowlisted in
  `tests/compliance/protocol-inventory.test.ts`.

- [x] App identifies itself honestly (`Battle Lens/<version>` User-Agent / client identifier
      where protocol allows); does not impersonate staff or the official client.

  **Evidence:** `desktop/src/commands/login.rs` sends `User-Agent: Battle Lens/<version>`;
  `desktop/src/commands/ws.rs` sets the WebSocket upgrade `User-Agent` from `clientName` and
  `clientVersion`; `app/src/net/showdown-client.ts` exports `CLIENT_NAME` (`Battle Lens`) and
  `CLIENT_VERSION` (`0.1.7`); `app/src/state/session.ts` passes them to `wsConnect`.
  `tests/app/session.test.ts` asserts connect options and login form fields;
  `tests/app/local-server-scenario.test.ts` asserts `userAgent: 'Battle Lens/0.1.7'` on the
  local loopback mock login request; `docs/protocol-notes.md` records the honest-identity decision
  (no query-string client identifier exists in the protocol).

- [x] Only documented protocol messages/endpoints used; no undocumented behavior or bug
      exploitation.

  **Evidence:** `tests/compliance/protocol-inventory.test.ts` (above); `docs/protocol-notes.md`
  records M0 verification against upstream `PROTOCOL.md` and pinned client commit
  `1926a241109d15260626dbdb1aa3dd6edc976a54` (live-verified 2026-12-17); host allowlist and no
  direct network API scan in `tests/compliance/host-allowlist.test.ts`; `tests/app/ipc.test.ts`
  confirms the only Tauri IPC commands used are the documented wrappers.

- [x] At most one active session per account; no multi-account support or simultaneous connections.

  **Evidence:** `desktop/src/commands/ws.rs` enforces one connection (`already_connected` if
  `connecting` or `active_id` is set); `app/src/state/session.ts` has a single `pending` auth flow
  and account-switch cleanup; `tests/app/session.test.ts` covers concurrent-session conflict,
  account-switch isolation, and sign-out; `tests/app/local-server-scenario.test.ts` signs in a
  second WebSocket session and asserts the first receives the `nametaken` conflict with no automatic
  re-login; `tests/compliance/faithful-rendering.test.ts` — "surfaces kick and concurrent-session
  notices using the server wording".

- [x] Login uses documented `challstr` + `POST https://play.pokemonshowdown.com/api/login` (or the
      explicitly configured local server's login endpoint); assertion sent via `/trn`.

  **Evidence:** `desktop/src/commands/login.rs` (`OFFICIAL_LOGIN_URL`, form fields `name`, `pass`,
  `challstr`, loopback-only local login URL, assertion validation); `docs/protocol-notes.md`;
  `tests/app/session.test.ts` sign-in/form-fields/`/trn` assertions; `tests/app/ipc.test.ts` IPC
  mapping; `tests/app/local-server-scenario.test.ts` real loopback HTTP login + `/trn` flow.
  **Pending manual validation:** live official-server account sign-in smoke test with a real
  account (not executed here).

## B. No automation / no advantage

- [x] No automatic queueing, team selection, preview confirm, move/switch choice, or forfeit;
      timers never trigger actions on the player's behalf (FR-015). The only automatic sign-in is
      the single launch-restore attempt for the saved session (at most once per app launch, no
      retries, FR-003); after any failure, disconnect, kick, or conflict there is no automatic
      re-login (FR-049).

  **Evidence:** `tests/compliance/protocol-inventory.test.ts` — no `setInterval`/`setTimeout` in `app/src`
  outside the signed updater, no construction-time sends, only explicit client method calls emit
  messages, and settings saves
  never reconnect/sign in; `tests/app/session.test.ts` covers launch-restore once/no retry, failure
  leaves `disconnected`, and no auto sign-in after disconnect/kick/conflict;
  `tests/app/battle.test.ts` confirms only explicit actions send; `tests/app/battle-ui.test.tsx`
  covers controls and forfeit confirmation; `tests/app/local-server-scenario.test.ts` asserts
  `connectCount` stays unchanged after disconnect/conflict and after waiting;
  `tests/app/settings-about.test.tsx` confirms saving settings emits no `ws_connect` or `login`.

- [x] No reconnect/retry tight loops; backoff on errors/rate limits; user-initiated reconnect only.

  **Evidence:** `desktop/src/commands/ws.rs` has no reconnect loop; `app/src/state/session.ts`
  requires explicit `reconnect()` or a single launch restore; `tests/app/session.test.ts` covers
  retry/rate-limit/conflict/no-auto-retry; `tests/app/local-server-scenario.test.ts` waits after
  drop/conflict and asserts no new connections; Login failure maps rate limits to the plain-language
  "Wait a moment before trying again." in `plainLanguageLoginError` (tested in
  `tests/app/session.test.ts`).

- [x] Coach is retrospective-only: forbidden output audit (recommendations, best move/switch,
      damage/speed/KO estimates for considered actions, win probability, unrevealed set prediction,
      team-preview inference, threat alerts) passes with zero findings (SC-011).

  **Evidence:** `tests/coach/prohibitions.test.ts` (forbidden vocabulary, schema keys, rule arity,
  claim sources, hidden-info fixtures); `tests/coach/compose.test.ts`;
  `tests/compliance/corpus-audit.test.ts` — "contains zero recommendation, prediction, or
  decision-support vocabulary in any card or reference text" over synthetic fixtures (all rule
  positive/negative fixtures plus comprehensive/stress logs) and every local sanitized log when
  present; `tests/compliance/english-copy.test.ts` scans generated card/reference text;
  `tests/app/team-study.test.tsx` audits static study content; `tests/app/team-builder` UI has no
  advice surfaces. No forbidden fields exist in `CoachCard`, `CardClaim`, or `CoachResult`.

- [x] No hidden-information leakage: coach input/projection contains only revealed stream data
      (SC-009).

  **Evidence:** `tests/coach/prohibitions.test.ts` — "never mentions unrevealed opponent abilities
  or items before the server reveals them", revealed-info boundary tests;
  `tests/coach/protocol.test.ts` revealed-projection tests;
  `tests/compliance/corpus-audit.test.ts` — "never leaks unrevealed opponent abilities or items in
  synthetic hidden-info fixtures" and claim-source audit over the full corpus;
  `coach/src/protocol/battle-tracker.ts` projection has no unrevealed fields.

- [x] No ladder gaming, win-trading, automatic timer manipulation, or own-account battling features exist.

  **Evidence:** `tests/compliance/protocol-inventory.test.ts` (only queue/search/cancel/validate/
  choose/forfeit/timer start-off/leave, explicit room join/invite/chat, and explicit friend
  challenge/accept/reject/cancelchallenge documented commands; no lookup/ladder-gaming or
  automatic timer messages); `tests/app/battle.test.ts` timer display updates never send and only
  the explicit `toggleTimer()` action emits `/timer start`/`/timer stop`; `tests/app/battle-ui.test.tsx`
  and `tests/app/battle-timer.test.tsx` cover the timer text and local countdown (including current
  Showdown timer formats, pending "On" state, and no fabricated "-s" values); source review of
  `app/src/screens/` shows no such features. **Manual review
  note:** final UI/release review should confirm no hidden or non-inventoried affordances.

## C. Moderation & server controls

- [x] Mutes, locks, bans, kicks, timer warnings, rate limits rendered faithfully in server's terms;
      affected action stopped; no evasion/account switch.

  **Evidence:** `tests/app/session.test.ts` moderation notice/blocking/error mapping/no account
  switch/conflict tests; `tests/app/battle.test.ts` blocked actions under moderation;
  `tests/compliance/faithful-rendering.test.ts` — "retains session broadcasts, chat, popups, and
  moderation notices verbatim without filtering", "surfaces kick and concurrent-session notices
  using the server wording", "renders moderation notices and room chat faithfully while omitting
  raw logs from the battle screen", "renders session conflict and moderation notices
  faithfully on the SignIn screen"; `tests/app/battle-ui.test.tsx` moderation notice and disabled controls; timer warnings
  displayed from `TimerState` only (with the local display-only countdown).

- [x] Room/battle messages (including moderation notices/broadcasts) rendered faithfully without
      filtering or alteration (FR-051).

  **Evidence:** `tests/compliance/faithful-rendering.test.ts` (all five tests, covering raw
  `<b>`/`&`/quotes/chat/`|raw|`/`|c:|`/`|message|`/`|popup|`/`|error|`/plain text and `<pre>` log
  equality); `app/src/state/session.ts` and `app/src/state/battle.ts` store raw lines
  verbatim; the Battle screen intentionally omits the raw log panel, displays battle-room chat
  in the collapsible floating Battle chat widget (with explicit user-submitted chat lines), and
  surfaces server notices as notice cards in the Battle Log (`app/src/screens/CoachFeed.tsx`,
  `coach/src/rules/engine.ts`, `tests/coach/rules/notice.test.ts`) while rejections remain in the
  Server response panel; there is no separate Server notices box. The Battle history list exports
  each saved battle's full
  stored server log as standard Showdown text; neither the History viewer nor the Battle screen
  displays the raw log in-app. `app/src/screens/HistoryViewer.tsx` reuses the Battle view provider
  layout (active Pokémon boxes, bench strips, field panel, Battle Log, and turn stepping controls)
  with its header showing the back arrow inline with the saved-battle title, readable format label,
  and own-team snapshot sprites instead of a team name, and no result emblem,
  without the move controls or chat; saved doubles battles show both left/right active panels per side
  with per-slot displayed HP staging, slot-targeted projectile/impact animations, post-upkeep
  replacement switches staged independently in their own slot, the own bench strip filled out to all
  six saved team members from the history entry snapshot when the saved log omits the opening team
  list, switch outgoing labels and opening
  lead tracking keyed per left/right slot (with each turn starting from the Pokémon fielded at the
  start of that turn before in-turn switches), and no fake switch animation for the opening two
  lead switches per side; the own-team snapshot is saved on the battle history entry at
  battle start and filled in from own-side reveals through the battle if not everything is known
  (`app/src/state/battle.ts`, `app/src/state/history.ts`); stepping turns replays the stored log so the board reflects
  that turn's active Pokémon, HP, boosts, benches, and field instead of the final fainted state
  (player side is identified from the saved opponent name), ending the turn with its logged
  post-upkeep replacement switch and entry effects while keeping the turn's own active Pokémon
  staged until the switch step so a fainted Pokémon never regains HP, and the Battle Log fills the available
  viewport height beside the board; the History viewer's Battle Log also defaults to turn pages
  synced to the selected turn, with the same pager and view toggle; moving to a turn also queues and plays that turn's battle
  animations sequentially (respecting the animations toggle and reduced-motion preference),
  resetting displayed HP/status to that turn's pre-animation stage (or switch-in HP for a Pokémon
  entering during the turn) so stepping backward never keeps a later turn's stage. Battle
  Log cards omit raw server protocol lines and
  raw "Server message" detail rows from the UI (card data and the saved raw log stay intact).

- [x] Disconnect/session-conflict/server-restart states surfaced plainly with recovery action;
      local data intact; no malformed/repeated requests.

  **Evidence:** `tests/app/session.test.ts` connection states/conflict/reconnect;
  `tests/app/local-server-scenario.test.ts` disconnect mid-battle, no auto-retry, explicit
  reconnect, conflict notice; `tests/app/ui-shell.test.tsx` covers the top status-bar
  `ConnectionStatus` (hidden while connected, explicit Reconnect action, moderation-disabled state,
  and reconnecting indicator only when the connection is down); `tests/app/battle-ui.test.tsx` asserts Sign-in, Lobby, and Battle
  screens contain no duplicate connection readouts, recovery panels, or per-screen Reconnect
  buttons (all connection info and reconnect are handled from the top status bar, including the
  signed-out auth top bar); `tests/app/soak.test.ts`
  50-battle local/mock soak with mid-battle disconnects, duplicate end/disconnect signals, zero
  crashes, zero lost teams/history, and exactly one history entry per battle;
  `tests/app/ipc.test.ts` rejects malformed paths before IPC; `tests/app/battle.test.ts` preserves
  malformed/unknown protocol lines without desync.

## D. Data handling / privacy

- [x] Only official Showdown endpoints (or explicitly configured local server) contacted; automated
      host-allowlist check passes (SC-008, FR-043).

  **Evidence:** `tests/compliance/host-allowlist.test.ts` — no non-Showdown host URLs in
  app/coach/teambuilder/desktop source, no direct browser network APIs (`fetch`, `XMLHttpRequest`,
  `new WebSocket`), CSP confinement to local assets plus official Showdown image hosts, Tauri
  capability confinement to event/window/update permissions plus `deep-link:default` for the
  `battlelens` custom room and challenge link scheme (including
  `core:window:allow-request-user-attention` for unfocused battle/turn taskbar flashing, verified by
  `tests/app/battle-attention.test.tsx`), `tauri-plugin-deep-link` + single-instance deep-link
  registration in `desktop/src/main.rs`/`Cargo.toml` with local-only scheme parsing in
  `app/src/state/rooms.ts` and `app/src/state/challenges.ts` (no external network), signed GitHub Releases updater
  endpoint/pubkey configuration, desktop `ws.rs`/`login.rs`/`links.rs` allowlist assertions
  (`rundll32` on Windows, `xdg-open` on Linux), and official endpoint defaults plus loopback-only
  local URL validation;
  `tests/app/settings-about.test.tsx` validates local URL scheme/host/credentials;
  `tests/app/ipc.test.ts`; `desktop/tauri.conf.json` CSP has `connect-src ipc:
http://ipc.localhost` only; the vendored parser/serializer and its shared-dex shims contain no
  network APIs or remote URLs (`tests/teambuilder/vendor.test.ts`).

- [x] No telemetry, analytics, or crash reporting; only the signed update manifest is checked
      periodically.

  **Evidence:** `tests/compliance/host-allowlist.test.ts` - "declares no telemetry or analytics and
  pins only the official Tauri updater and process plugins" (scans all workspace `package.json`
  files) and no direct network APIs; CSP `connect-src`; no analytics calls in source;
  `tests/app/settings.test.ts` only persists the documented settings fields. The signed Tauri
  updater checks `latest.json` automatically at startup and every 30 minutes
  (`app/src/state/update-manager.ts`, `AUTOMATIC_UPDATE_CHECK_INTERVAL_MS`) and only flags an
  available version in the Settings navigation and top bar; it never downloads or installs until
  the user chooses **Download and install** in **Settings & About → Application → Updates**.
  Manual **Check for updates** remains available. `tests/app/update-manager.test.tsx` covers boot
  and 30-minute checks, silent failures, no automatic download/install, cleanup, and disabled
  automatic checks; `tests/app/settings-about.test.tsx` covers automatic-flag display and
  idle/checking/up-to-date/available/downloading/ready/error states plus the non-Tauri fallback;
  `tests/app/sidebar-nav.test.tsx` and `tests/app/ui-shell.test.tsx` verify update flags in the
  expanded/collapsed navigation and shell.

- [x] Credentials stored only in the operating system credential store (Windows Credential Manager
      or Linux Secret Service); secret scan of files/logs/exports finds zero credential material
      (FR-044, SC-008).

  **Evidence:** `tests/compliance/secrets.test.ts` - "never writes passwords or login assertions
  into settings, teams, session meta, history, logs, exports, or errors", "redacts server-echoed
  passwords from login failures and session state", "contains no credential-like material in the
  committed source or local fixture logs"; `tests/app/session.test.ts` password-never-exposed and
  redaction tests; `desktop/src/commands/credentials.rs` uses `keyring` with the platform backend
  only (Windows Credential Manager on Windows; persistent kernel-keyring + Secret Service on Linux
  via `linux-native-sync-persistent`/`crypto-rust`; secret never returned in errors);
  `desktop/src/commands/login.rs` redacts password echoes (Rust unit tests pass via `cargo test`,
  14/14 tests including `never_echoes_the_password_in_failures_or_server_messages` and
  `redacts_unicode_password_echoes_without_panicking`; TS/compliance scans cover the same
  invariants here).

- [x] No scraping/bulk collection of replays/ladder/user lists/other players' info (FR-050).

  **Evidence:** `tests/compliance/host-allowlist.test.ts` (no replay/ladder hosts outside
  allowlisted Showdown image/login/ws endpoints, no direct network APIs);
  `tests/compliance/protocol-inventory.test.ts` (no replay/population/user-list protocol commands;
  only queue/search/cancel/validate/battle controls); no such features in `app/src/screens/` or
  `coach/src/` (source review). **Manual review note:** confirm no out-of-scope fetch is added in
  future changes.

- [x] No cross-battle opponent profile, scouting notes, or lookup data; per-battle opponent isolation
      tested (SC-012).

  **Evidence:** `tests/compliance/opponent-isolation.test.ts` — "isolates opponent state and coach
  explanations between consecutive battles", "stores only per-entry opponent display names, never
  profiles, scouting notes, or lookup data", "strips any extra opponent profile fields from
  persisted history entries"; `tests/app/history.test.ts` and `tests/app/history-ui.test.tsx`
  history isolation; `app/src/state/history.ts` fixed entry schema; `data-model.md` explicit
  non-entities.

  **Recent opponents list:** `app/src/state/recent-players.ts` stores only a local
  `recent-players.json` list of challenge-partner user ids, display names, and a local favorite
  flag (max 20; updated only from explicit incoming/outgoing challenge updates and explicit favorite
  toggles; no notes, profiles, battle history, or lookup data). Favorites are sorted first and are
  evicted only after non-favorites when trimming to the cap.
  `tests/app/recent-players.test.ts` verifies sanitization drops extra fields, favorites
  persistence/ordering, and path traversal rejection; `tests/app/challenges-ui.test.tsx` covers
  favorite toggling, quick rematch, and remove actions.

- [x] Only user's own teams, history, settings stored locally in open human-readable formats.

  **Evidence:** `tests/app/settings.test.ts` JSON settings persistence;
  `tests/teambuilder/store.test.ts` teams index JSON + Showdown text + drafts;
  `tests/app/history.test.ts` history index JSON + raw log files, clear/delete not touching
  teams/settings, and offline replay import parsing/persistence/idempotency;
  `tests/app/history-ui.test.tsx` covers the Import replay modal (paste/file input, errors, status);
  `tests/app/recent-players.test.ts` recent-players.json persistence (including the local
  favorite flag) and confined path; `tests/compliance/secrets.test.ts` verifies no credentials in those files;
  `teambuilder/vendor/VENDOR.md` and `data-model.md` document storage paths.

## E. Assets, attribution & licence

- [x] Sprites/data/reference text from official sources or used under licence with attribution;
      `VENDOR.md` records source repo/commit/licence/files/modifications; pinned `@pkmn/*` versions
      recorded and shown in About.

  **Evidence:** `tests/teambuilder/vendor.test.ts` byte-for-byte upstream `battle-teams.ts` and
  `LICENSE` hashes, provenance fields, exact vendor inventory, and no-CDN/no-remote-URL check for
  the active shims;
  `tests/compliance/licensing-accessibility.test.ts` - "documents every vendored file and additive
  shim in VENDOR.md" and "keeps pinned @pkmn/* package versions and their MIT licence notices
  intact"; `tests/app/settings-about.test.tsx` displays all four `DataVersion` fields from
  `getDataVersion()` plus client version and attribution; `coach/src/dex/` is the single shared dex;
  `teambuilder/vendor/VENDOR.md` lists the single unmodified upstream module (`battle-teams.ts`),
  its licence, and the two shared-dex shims; `tests/coach/reference.test.ts` reference entries come from the shared
  dex with identical dataVersion. Species Pokédex flavor text is a generated static table
  (`coach/src/dex/species-flavor.json`, 12,652 English entries for 1,025 species numbers grouped by
  generation) produced from PokeAPI's pinned CSV export (`PokeAPI/pokeapi` commit
  `b5b860c21d16c158c53cf5a26bc576fac17ea1e9`, BSD-3-Clause) by `tools/generate-species-flavor.mjs`,
  attributed in `README.md` with the BSD-3-Clause notice retained in
  `coach/src/dex/SPECIES_FLAVOR_LICENSE`; it is read locally through
  `getSpeciesFlavorGenerations()` with no
  runtime host or request, and `ReferenceCard` picks a random-generation entry as UI-derived text
  so coach cards and `ReferenceEntry.properties` stay free of unrevealed ability names
  (`tests/coach/dex.test.ts` generation/form filtering; `tests/app/coach-feed.test.tsx` hover card
  behavior).

- [x] Root `LICENSE` is AGPL-3.0; `VENDOR.md` records the AGPL-3.0 upstream licence and copyright
      for every vendored `smogon/pokemon-showdown-client` file; `@pkmn/*` MIT notices are intact.

  **Evidence:** `LICENSE` (GNU Affero General Public License v3.0); `teambuilder/vendor/LICENSE`
  (verbatim upstream AGPL-3.0, checked by `tests/teambuilder/vendor.test.ts`); `VENDOR.md` contains
  `AGPL-3.0`, upstream repo/commit, copyright `Guangcong Luo`, and every file/shim;
  `tests/compliance/licensing-accessibility.test.ts` checks workspace package licences
  (`AGPL-3.0-only`/`AGPL-3.0`) and installed `@pkmn/*` `package.json` `license: MIT` plus MIT
  notice in their `LICENSE`/`README.md`.

- [x] Complete corresponding source is published / offered with every distributed binary
      (AGPL-3.0 source-availability obligation, Constitution Principle II).

  **Evidence:** repository contains all `coach/`, `teambuilder/`, `app/`, and `desktop/` sources,
  `teambuilder/vendor/` plus shims, `teambuilder/vendor/LICENSE`, and `pnpm-lock.yaml` (checked by
  `tests/compliance/licensing-accessibility.test.ts` and `tests/teambuilder/vendor.test.ts`);
  `README.md` has a "Licence and source availability (AGPL-3.0)" section stating the distributor
  obligation to publish/offer complete corresponding source with every binary. **Release
  evidence (2026-12-18):** GitHub Release
  [`v0.1.0`](https://github.com/junegob/BattleLens/releases/tag/v0.1.0) was published by the
  release workflow with Windows (NSIS setup `.exe`, `.msi`, portable `.exe`/`.zip`), Linux
  (`AppImage`, `.deb`, `.rpm`), updater signatures/`latest.json`, and `SHA256SUMS.txt`; the release
  notes link to this repository as the complete corresponding source for every binary.
  **Release evidence (2026-12-18, v0.1.1):** GitHub Release
  [`v0.1.1`](https://github.com/junegob/BattleLens/releases/tag/v0.1.1) was published by run
  [`50321185653`](https://github.com/junegob/BattleLens/actions/runs/50321185653) with the same
  Windows and Linux artifact set, updater signatures, merged `latest.json` (version `0.1.1` for
  `windows-x86_64*` and `linux-x86_64*`), and combined `SHA256SUMS.txt`; its notes link to this
  repository as the complete corresponding source and describe the Random Battle queue fix.
  **Release evidence (2026-12-18, v0.1.2):** GitHub Release
  [`v0.1.2`](https://github.com/junegob/BattleLens/releases/tag/v0.1.2) was published by run
  [`50340406116`](https://github.com/junegob/BattleLens/actions/runs/50340406116) with the Windows
  and Linux artifact set (including portable Windows `.exe`/`.zip`), updater signatures, merged
  `latest.json` (version `0.1.2` for `windows-x86_64*` and `linux-x86_64*`), and combined
  `SHA256SUMS.txt`; its release notes link to this repository as the complete corresponding source
  and contain the v0.1.2 changelog.
  **Release evidence (2026-12-18, v0.1.3):** GitHub Release
  [`v0.1.3`](https://github.com/junegob/BattleLens/releases/tag/v0.1.3) was published by run
  [`50399389649`](https://github.com/junegob/BattleLens/actions/runs/50399389649) with the Windows
  and Linux artifact set (including portable Windows `.exe`/`.zip`), updater signatures, merged
  `latest.json` (version `0.1.3` for `windows-x86_64*` and `linux-x86_64*`), and combined
  `SHA256SUMS.txt`; its release notes link to this repository as the complete corresponding source
  and contain the v0.1.3 changelog.
  **Release evidence (2026-12-19, v0.1.4):** GitHub Release
  [`v0.1.4`](https://github.com/junegob/BattleLens/releases/tag/v0.1.4) was published by run
  [`50413831408`](https://github.com/junegob/BattleLens/actions/runs/50413831408) with the Windows
  and Linux artifact set (including portable Windows `.exe`/`.zip`), updater signatures, merged
  `latest.json` (version `0.1.4` for `windows-x86_64*` and `linux-x86_64*`), and combined
  `SHA256SUMS.txt`; its release notes link to this repository as the complete corresponding source
  and contain the v0.1.4 changelog.
  **Release evidence (2026-12-19, v0.1.5):** GitHub Release
  [`v0.1.5`](https://github.com/junegob/BattleLens/releases/tag/v0.1.5) was published by run
  [`50483576356`](https://github.com/junegob/BattleLens/actions/runs/50483576356) with the Windows
  and Linux artifact set (including portable Windows `.exe`/`.zip`), updater signatures, merged
  `latest.json` (version `0.1.5` for `windows-x86_64*` and `linux-x86_64*`), and combined
  `SHA256SUMS.txt`; its release notes link to this repository as the complete corresponding source
  and contain the condensed v0.1.5 changelog.
  **Release evidence (2026-12-19, v0.1.6):** GitHub Release
  [`v0.1.6`](https://github.com/junegob/BattleLens/releases/tag/v0.1.6) was published by run
  [`50488123213`](https://github.com/junegob/BattleLens/actions/runs/50488123213) with the Windows
  and Linux artifact set (including portable Windows `.exe`/`.zip`), updater signatures, merged
  `latest.json` (version `0.1.6` for `windows-x86_64*` and `linux-x86_64*`), and combined
  `SHA256SUMS.txt`; its release notes link to this repository as the complete corresponding source
  and contain the v0.1.6 changelog.
  **Release evidence (2026-12-19, v0.1.7):** GitHub Release
  [`v0.1.7`](https://github.com/junegob/BattleLens/releases/tag/v0.1.7) was published by run
  [`50497054185`](https://github.com/junegob/BattleLens/actions/runs/50497054185) with the Windows
  and Linux artifact set (including portable Windows `.exe`/`.zip`), updater signatures, merged
  `latest.json` (version `0.1.7` for `windows-x86_64*` and `linux-x86_64*`), and combined
  `SHA256SUMS.txt`; its release notes link to this repository as the complete corresponding source
  and contain the v0.1.7 changelog.
  **Release changelog (future releases):** `CHANGELOG.md` holds per-version change entries;
  `.github/workflows/release.yml` extracts the matching version section with
  `tools/release-notes.mjs` and uses it as the GitHub Release body with a short source-offer footer,
  then rewrites the `latest.json` notes with the changelog-only output so the in-app update
  changelog contains only changes. `tests/compliance/release-changelog.test.ts` verifies the
  current-version entry exists, contains change bullets (not download lists), and is wired into
  the release workflow.
  **Pending manual verification:** launch/install the published Windows and Linux packages and
  confirm the release-page source link and checksums on a clean machine.

- [x] App does not present itself as an official Pokémon Showdown product; README carries the
      non-affiliation disclaimer.

  **Evidence:** `tests/compliance/licensing-accessibility.test.ts` asserts the exact README
  disclaimer sentence; `app/src/screens/SettingsAbout.tsx` shows the non-affiliation disclaimer
  and attribution; `tests/app/settings-about.test.tsx` asserts "not affiliated with, endorsed by, or
  sponsored by"; README disclaimer names Battle Lens as unofficial/fan-made and lists Pokémon
  Showdown, Smogon, Nintendo, Creatures Inc., GAME FREAK inc., and The Pokémon Company.

- [x] WebView loads no remote scripts, styles, or frames; remote content is limited to official
      Showdown image endpoints for sprites/icons (CSP allowlist) and the login page fallback
      (Constitution Platform Constraints).

  **Evidence:** `tests/compliance/host-allowlist.test.ts` parses `desktop/tauri.conf.json` CSP:
  `default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `frame-src 'self'`,
  `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, and `connect-src ipc:
http://ipc.localhost`; `img-src` allows local `'self'` and `blob:` (object URLs for locally cached
  sprite blobs) plus remote hosts exactly `https://play.pokemonshowdown.com` and
  `https://pokemonshowdown.com` (stricter than allowing any login-page frame; no remote frames are
  loaded); no direct network APIs in app/coach/teambuilder source;
  `tests/teambuilder/vendor.test.ts` confirms the vendored parser and shared-dex shims use no
  CDN/remote script or remote URLs; the editor-era network stubs were removed in cleanup.
  Sprite/icon images are not stored in the repository or bundled in the app: `@pkmn/img` only
  computes allowlisted URLs (species sprites and `/sprites/types/<Type>.png` type icons),
  `desktop/src/commands/sprites.rs` validates that URLs use HTTPS,
  host `play.pokemonshowdown.com`, path `/sprites/`, and `.png`/`.gif` only (no redirects, 5 MB cap)
  before downloading once into `<app-data>/sprite-cache` for local reuse; the WebView loads cached
  bytes as local blob URLs and falls back to the allowlisted remote URL if caching is unavailable.
  `tests/app/ui-shell.test.tsx`, `tests/app/type-icons.test.tsx`, `tests/app/ipc.test.ts`,
  `tests/compliance/host-allowlist.test.ts`,
  and Rust unit tests cover the cache/allowlist path; README and Settings & About state the
  artwork-rights/unofficial disclaimer.

## F. Testing & gates

- [x] TypeScript typecheck passes.

  **Evidence:** `pnpm typecheck` (2026-12-18): `coach`, `app`, and `teambuilder` all ran
  `tsc --noEmit` Done with zero errors.

- [x] Lint/format passes.

  **Evidence:** `pnpm lint` (2026-12-18): ESLint exits 0 with zero errors/warnings;
  `pnpm format:check` (2026-12-18): Prettier reports "All matched files use Prettier code style!".

- [x] Dependency vulnerability audits pass before release.

  **Evidence:** `pnpm run audit` (2026-12-18) runs `tools/audit-deps.mjs`: `pnpm audit --prod`
  reports "No known vulnerabilities found" for JS production dependencies, and `cargo audit
--file desktop/Cargo.lock` (cargo-audit 0.23.0, 1662 RustSec advisories, 529 crate dependencies)
  exited 0 with no vulnerabilities; `package.json` exposes `audit`, `audit:js`, and `audit:rust`
  scripts as repeatable pre-release gates.

- [x] Unit + component tests pass (loading/empty/error/populated states covered).

  **Evidence:** `pnpm test` (2026-12-18): 60 test files passed, 522 tests passed; screen state
  tests in `tests/app/battle-ui.test.tsx`, `coach-feed.test.tsx`, `team-builder.test.tsx`,
  `team-study.test.tsx`, `history-ui.test.tsx`, `settings-about.test.tsx`,
  `update-manager.test.tsx`, `sidebar-nav.test.tsx`, `ui-shell.test.tsx`;
  `tests/app/local-server-scenario.test.ts`; `tests/app/soak.test.ts`;
  `tests/compliance/licensing-accessibility.test.ts` verifies the two landscape README
  screenshots (Battle and Team Builder).

- [x] Coach fixture corpus (≥25 real Gen 9 Monotype battles, PII stripped) passes with **every
      registered rule** (each rule id in `coach/src/rules/registry.ts`) having at least one positive
      and one negative fixture, verified by a registry-coverage check; ≥95% specific cards; factual
      claims match log (SC-002/003, Constitution V).

  **Evidence:** local git-ignored corpus in this environment has 33 `.log` files (32 real sanitized
  battles + labelled 320-turn derived stress fixture); `pnpm test:coach` (2026-12-18) 21 files / 137
  tests passed; `tests/coach/rules/registry-coverage.test.ts` verifies every canonical rule id has
  positive + negative fixtures and exact manifest match; `tests/coach/replay.test.ts` asserts ≥95%
  specific cards, move-card counts, 100% factual claim audit, determinism, 320-turn stress, and
  local corpus ≥25; `tests/coach/fixtures.test.ts` PII/sanitization/provenance checks;
  `tests/coach/prohibitions.test.ts`; clean-checkout synthetic coverage in
  `tests/compliance/corpus-audit.test.ts` and `tests/coach/fixtures/stress.ts`.

- [x] Team import/export golden tests (≥30 teams across 18 types) and server validation parity pass
      (SC-005).

  **Evidence:** 31 team fixtures (30 legal across all 18 types + intentional `edge-illegal.txt`)
  under `tests/fixtures/teams/`; `pnpm test:teambuilder` (2026-12-18) 8 files / 75 tests passed
  including `tests/teambuilder/import-export.test.ts` golden round-trips,
  `tests/teambuilder/validation.test.ts` local preview/server labelling + exact queue gate, and
  `tests/teambuilder/offline-parity.test.ts`; `tests/app/team-builder.test.tsx`;
  `tests/app/local-server-scenario.test.ts` server-sourced validation/queue flow. **Pending manual
  validation:** live official-server validator parity check with real teams (not executed here;
  local preview and bounded local/mock server flow pass).

- [x] `cargo check` + `cargo clippy` pass when desktop shell changed.

  **Evidence:** static source audits in `tests/compliance/host-allowlist.test.ts` cover desktop
  `ws.rs`/`login.rs`/`links.rs` allowlists, CSP, and capabilities. **PASS (2026-12-18, validation
  run):** on this workstation with Rust stable + MSVC, `cargo check --manifest-path desktop/Cargo.toml`,
  `cargo clippy --manifest-path desktop/Cargo.toml --all-targets -- -D warnings`,
  `cargo fmt --manifest-path desktop/Cargo.toml --check`, and
  `cargo test --manifest-path desktop/Cargo.toml` all exited 0 (14 Rust tests passed). **Launch
  smoke PASS (2026-12-17):** with Cargo on PATH, `pnpm tauri dev` from the repository root built the
  frontend via the `beforeDevCommand` (`pnpm build`, `cwd: ../app`), compiled the desktop crate and
  launched `battle-lens-desktop.exe` successfully. **Release build PASS (2026-12-18):** local
  `pnpm tauri build` produced signed NSIS/MSI artifacts (MSI/NSIS `.sig` files generated from the
  updater key). **GitHub Actions release pipeline PASS (2026-12-18):** run
  [`50312827455`](https://github.com/junegob/BattleLens/actions/runs/50312827455) built the Windows
  job on `windows-latest` and the Linux job on `ubuntu-22.04` (with the Linux keyring backend and
  `xdg-open` link handler), attached NSIS/MSI/`.exe`/`.zip` and AppImage/`.deb`/`.rpm` artifacts,
  merged `latest.json` entries for `windows-x86_64` and `linux-x86_64`, generated combined
  `SHA256SUMS.txt`, and published release `v0.1.0` only after both jobs succeeded. **GitHub
  Actions release pipeline PASS (2026-12-18, v0.1.1):** run
  [`50321185653`](https://github.com/junegob/BattleLens/actions/runs/50321185653) built both
  platform jobs, attached portable Windows artifacts, merged `latest.json` for version `0.1.1`,
  generated `SHA256SUMS.txt`, and published `v0.1.1` only after both jobs succeeded. **GitHub
  Actions release pipeline PASS (2026-12-18, v0.1.2):** run
  [`50340406116`](https://github.com/junegob/BattleLens/actions/runs/50340406116) built both
  platform jobs, attached portable Windows artifacts, merged `latest.json` for version `0.1.2`,
  generated `SHA256SUMS.txt`, and published `v0.1.2` only after both jobs succeeded. **GitHub
  Actions release pipeline PASS (2026-12-18, v0.1.3):** run
  [`50399389649`](https://github.com/junegob/BattleLens/actions/runs/50399389649) built both
  platform jobs, attached portable Windows artifacts, merged `latest.json` for version `0.1.3`,
  generated `SHA256SUMS.txt`, and published `v0.1.3` only after both jobs succeeded. **GitHub
  Actions release pipeline PASS (2026-12-19, v0.1.4):** run
  [`50413831408`](https://github.com/junegob/BattleLens/actions/runs/50413831408) built both
  platform jobs, attached portable Windows artifacts, merged `latest.json` for version `0.1.4`,
  generated `SHA256SUMS.txt`, and published `v0.1.4` only after both jobs succeeded. **GitHub
  Actions release pipeline PASS (2026-12-19, v0.1.5):** run
  [`50483576356`](https://github.com/junegob/BattleLens/actions/runs/50483576356) built both
  platform jobs, attached portable Windows artifacts, merged `latest.json` for version `0.1.5`,
  generated `SHA256SUMS.txt`, and published `v0.1.5` only after both jobs succeeded. **GitHub
  Actions release pipeline PASS (2026-12-19, v0.1.6):** run
  [`50488123213`](https://github.com/junegob/BattleLens/actions/runs/50488123213) built both
  platform jobs, attached portable Windows artifacts, merged `latest.json` for version `0.1.6`,
  generated `SHA256SUMS.txt`, and published `v0.1.6` only after both jobs succeeded. **GitHub
  Actions release pipeline PASS (2026-12-19, v0.1.7):** run
  [`50497054185`](https://github.com/junegob/BattleLens/actions/runs/50497054185) built both
  platform jobs, attached portable Windows artifacts, merged `latest.json` for version `0.1.7`,
  generated `SHA256SUMS.txt`, and published `v0.1.7` only after both jobs succeeded. **Pending
  manual checks:** interactive GUI walkthrough on Windows and Linux, installed-package and live
  signed-update check against a newer release, system text-size scaling/screen-reader check, and
  official-server flows.

- [x] UI accessibility check: keyboard-only operation, visible focus, non-colour-only meaning,
      system text scaling without clipping (FR-045).

  **Evidence:** component/keyboard tests: `tests/app/coach-feed.test.tsx` (keyboard focus/Escape
  tooltip, hide feed, virtualization), `tests/app/battle-ui.test.tsx` (keyboard-only controls,
  visible focus CSS, text/symbol meaning), `tests/app/team-study.test.tsx`,
  `tests/app/team-builder.test.tsx`, `tests/app/history-ui.test.tsx`, and
  `tests/app/settings-about.test.tsx` (keyboard/focusable/form labels);
  `tests/compliance/licensing-accessibility.test.ts` — "keeps visible focus, scalable text,
  accessible roles, and keyboard tooltips in source" (global `:focus-visible` outline,
  `text-size-adjust: 100%`, `overflow-wrap: anywhere`, no fixed-px font sizes, skip link, ARIA
  roles/labels, no non-interactive div/span click handlers, no `role="listbox"` misuse).
  Accessibility audit (T083) fixes are recorded below. **Pending manual validation:** Windows system
  text-size scaling check and screen-reader/browser spot check on the packaged Tauri/WebView2 build
  (requires an interactive GUI session, so it is not automated here).

- [x] Screenshots included for UI changes.

  **Evidence:** two landscape 1600×1000 PNGs under `docs/screenshots/` are embedded in `README.md`
  for the primary workflows: `battle-populated.png` (Battle and retrospective Battle Log) and
  `team-editor-populated.png` (Team Builder). Other per-screen loading/empty/error/populated
  captures were development troubleshooting artifacts and are not committed. Existence, PNG
  signature, dimensions ≥800×600, landscape aspect ratio, and README references are verified by
  `tests/compliance/licensing-accessibility.test.ts`; animation cues remain evidenced by component
  tests rather than static frames.

- [x] No dead code/unimported vendored files; docs updated.

  **Evidence:** `tests/teambuilder/vendor.test.ts` checks the unmodified `battle-teams.ts` hash,
  shim wiring, exact active file inventories under `teambuilder/vendor/` and
  `teambuilder/src/vendor-shims/`, and absence of editor-era leftovers;
  `tests/compliance/licensing-accessibility.test.ts` verifies every file under
  `teambuilder/vendor/` and every local shim is listed in `VENDOR.md`; `pnpm typecheck`,
  `pnpm lint`, and `pnpm build` pass; documentation updated: `README.md` (overview, build/run/test
  commands, licence source-availability note, disclaimer, status/manual-pending notes),
  `docs/usability-validation.md`, `docs/compliance-checklist.md`, `docs/protocol-notes.md`,
  `teambuilder/vendor/VENDOR.md`, and `specs/.../contracts/desktop-ipc.md` inventory. **Cleanup
  note:** the unused upstream editor, picker, tooltip, search, and panel modules and their
  editor-only shims, bridge, wrapper, browser-global polyfill, and CSS were removed; only the
  parser/serializer imported by `teambuilder/src/teams.ts` and its two shared-dex shims remain.

## Accessibility audit results (T083)

Audited all files in `app/src/screens/` and `app/src/components/` for visible focus, keyboard-only
operation, tooltips, ARIA labels/roles, non-colour-only meaning, and text scaling.

Fixes applied:

- `app/src/screens/TeamEditor.tsx`: replaced misused `role="listbox"` picker containers with
  `role="group"` (buttons remain keyboard focusable), replaced the tab pattern lacking tabpanels
  with `role="group"` + `aria-pressed` on set buttons, and added `role="group"` for derived stats.
- `app/src/screens/HistoryList.tsx`: added the labelled per-entry Export log button for the full
  saved server log; `app/src/screens/HistoryViewer.tsx` keeps accessible turn-stepping controls and
  reuses the accessible Battle board/field/Battle Log components.
- `app/src/main.tsx`: added a keyboard "Skip to main content" link targeting `#main-content`.
- `app/src/styles/base.css`: added `text-size-adjust: 100%`, `overflow-wrap: anywhere` on body,
  and visible focus styling for the skip link; verified no fixed-pixel font sizes; existing global
  `:focus-visible` outline and reduced-motion rule retained.
- Connection warnings and Reconnect are centralized in the top status bar (`ConnectionStatus`) and
  hidden while connected, available on both the signed-in workspace and signed-out auth shell, with
  disconnection/reconnecting shown only when the connection goes down and the disconnected pill
  becoming an accessible Reconnect button disabled during moderation; duplicate connection pills,
  recovery panels, and Sign-in connection labels/Reconnect buttons were removed.
- Verified existing accessibility features: text/symbol labels for connection, battle result,
  history result, study categories, inferred badge and stat stages; `role="progressbar"` with
  `aria-label` on HP bars; `role="tooltip"` + `aria-describedby` + focus/blur/Escape handling;
  fieldsets/legends and labels for form controls; `role="status"`/`role="alert"` for loading/error
  announcements.

Development state screenshots (`coach-feed-*`, `team-study-*`, `settings-about-*`
loading/empty/error/populated) were used during troubleshooting and removed from the committed
repository; only the two landscape README screenshots remain under `docs/screenshots/`.
**Manual check pending:** Windows system text-size scaling and screen-reader verification on the
packaged desktop build.

## Quickstart Scenario validation (T087)

- **Scenario 1 — Coach against recorded logs (no network)**: PASS for automated gates.
  `pnpm test:coach` passed (21 files / 137 tests). Local corpus in this environment has 33 logs (32
  real sanitized + 320-turn derived stress); clean-checkout synthetic fixtures cover every rule.
  `tests/coach/replay.test.ts`, `fixtures.test.ts`, `prohibitions.test.ts`,
  `rules/registry-coverage.test.ts`, and `tests/compliance/corpus-audit.test.ts` verify ≥95%
  specific cards, 100% factual claim audit, no hidden info, unknown-event generic fallback, and
  identical offline replay.
- **Scenario 2 — Team builder offline**: PASS for automated gates. `pnpm test:teambuilder` passed
  (8 files / 75 tests) and `tests/app/team-builder.test.tsx` passes; 30 legal fixtures across all 18
  types + edge fixture golden round-trip; Monotype eligibility, legal move/ability pickers, EV/IV
  limits/stats, import/export, drafts, persistence, CRUD, and automatic draft save on leave covered. Manual
  desktop launch/restart/import-into-official-client check pending developer.
- **Scenario 3 — Legality parity with official validator**: PASS for automated/local-preview and
  local/mock server gate (`tests/teambuilder/validation.test.ts`, `offline-parity.test.ts`,
  `tests/app/local-server-scenario.test.ts`); local-preview acceptance never enables queueing and
  only server-sourced acceptance does. **Pending manual validation:** live official-server validator
  parity comparison with real teams/account.
- **Scenario 4 — Sign-in, queue, and play on a Monotype battle**: PASS for local loopback mock
  server (`tests/app/local-server-scenario.test.ts`: sign-in/failure redaction/queue+cancel/team
  preview/win+forfeit/disconnect recovery/concurrent conflict/sign-out;
  `tests/app/session.test.ts`, `battle.test.ts`, `battle-ui.test.tsx`); 50-battle soak PASS
  (`tests/app/soak.test.ts`: zero crashes, zero lost teams/history, idempotent history on mid-battle
  disconnects). **Pending manual validation:** real official-server account sign-in and complete
  ladder battle (no real account or official-server interaction in this environment).
- **Scenario 5 — History and study**: PASS automated (`tests/app/history.test.ts`,
  `history-ui.test.tsx`, `team-study.test.tsx`, `tests/coach/team-study.test.ts`): offline replay
  parity, export standard log, delete/clear confirmations preserve teams/settings, static own-team
  study view restrictions and content audit.
- **Scenario 6 — Tooltips, accessibility, privacy, compliance**: PASS automated for tooltip
  focus/hover/Escape (`tests/app/coach-feed.test.tsx`), keyboard/ARIA/colour-independent meaning,
  About data version/settings (`tests/app/settings-about.test.tsx`), compliance host/secret/
  protocol/faithful/opponent/corpus/copy/licensing audits (`pnpm test:compliance`), launch proxy
  performance <3 s (`tests/app/performance.test.tsx`), 320-turn responsiveness/performance tests
  (`tests/coach/performance.test.ts`, `tests/app/performance.test.tsx`), and README screenshots.
  **Pending manual validation:** Windows/Linux system text-size scaling and screen reader on the
  packaged desktop app and real-official-server manual checks.

## Sign-off

| Release                                                    | Date       | Reviewer                                                                             | Open findings                                                                             | Pending manual validation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v0.1.0 (automated gates complete; manual sign-off pending) | 2026-12-18 | Automated gates + GitHub Actions release pipeline; developer manual sign-off pending | 0 code findings, dependency audits clean; v0.1.0 published with Windows + Linux artifacts | Live official-server login/queue/battle and validator parity smoke checks; interactive desktop GUI walkthrough and installed-package/launch/signed-update verification on Windows and Linux; system text-size scaling and screen-reader manual check; T086 five-participant usability sessions (`docs/usability-validation.md` protocol/rubric complete, results pending developer execution); binary/source-offering verification on a clean machine (release notes link the complete corresponding source: https://github.com/junegob/BattleLens) |
| v0.1.1 (automated gates complete; manual sign-off pending) | 2026-12-18 | Automated gates + GitHub Actions release pipeline; developer manual sign-off pending | 0 code findings, dependency audits clean; v0.1.1 published with Windows + Linux artifacts | Live official-server login/queue/battle and validator parity smoke checks; interactive desktop GUI walkthrough and installed-package/launch/signed-update verification on Windows and Linux; system text-size scaling and screen-reader manual check; T086 five-participant usability sessions (`docs/usability-validation.md` protocol/rubric complete, results pending developer execution); binary/source-offering verification on a clean machine (release notes link the complete corresponding source: https://github.com/junegob/BattleLens) |
| v0.1.2 (automated gates complete; manual sign-off pending) | 2026-12-18 | Automated gates + GitHub Actions release pipeline; developer manual sign-off pending | 0 code findings, dependency audits clean; v0.1.2 published with Windows + Linux artifacts | Live official-server login/queue/battle and validator parity smoke checks; interactive desktop GUI walkthrough and installed-package/launch/signed-update verification on Windows and Linux; system text-size scaling and screen-reader manual check; T086 five-participant usability sessions (`docs/usability-validation.md` protocol/rubric complete, results pending developer execution); binary/source-offering verification on a clean machine (release notes link the complete corresponding source: https://github.com/junegob/BattleLens) |
| v0.1.3 (automated gates complete; manual sign-off pending) | 2026-12-18 | Automated gates + GitHub Actions release pipeline; developer manual sign-off pending | 0 code findings, dependency audits clean; v0.1.2 published with Windows + Linux artifacts | Live official-server login/queue/battle and validator parity smoke checks; interactive desktop GUI walkthrough and installed-package/launch/signed-update verification on Windows and Linux; system text-size scaling and screen-reader manual check; T086 five-participant usability sessions (`docs/usability-validation.md` protocol/rubric complete, results pending developer execution); binary/source-offering verification on a clean machine (release notes link the complete corresponding source: https://github.com/junegob/BattleLens) |
| v0.1.4 (automated gates complete; manual sign-off pending) | 2026-12-19 | Automated gates + GitHub Actions release pipeline; developer manual sign-off pending | 0 code findings, dependency audits clean; v0.1.4 published with Windows + Linux artifacts | Live official-server login/queue/battle and validator parity smoke checks; interactive desktop GUI walkthrough and installed-package/launch/signed-update verification on Windows and Linux; system text-size scaling and screen-reader manual check; T086 five-participant usability sessions (`docs/usability-validation.md` protocol/rubric complete, results pending developer execution); binary/source-offering verification on a clean machine (release notes link the complete corresponding source: https://github.com/junegob/BattleLens) |
| v0.1.5 (automated gates complete; manual sign-off pending) | 2026-12-19 | Automated gates + GitHub Actions release pipeline; developer manual sign-off pending | 0 code findings, dependency audits clean; v0.1.5 published with Windows + Linux artifacts | Live official-server login/queue/battle and validator parity smoke checks; interactive desktop GUI walkthrough and installed-package/launch/signed-update verification on Windows and Linux; system text-size scaling and screen-reader manual check; T086 five-participant usability sessions (`docs/usability-validation.md` protocol/rubric complete, results pending developer execution); binary/source-offering verification on a clean machine (release notes link the complete corresponding source: https://github.com/junegob/BattleLens) |
| v0.1.6 (automated gates complete; manual sign-off pending) | 2026-12-19 | Automated gates + GitHub Actions release pipeline; developer manual sign-off pending | 0 code findings, dependency audits clean; v0.1.6 published with Windows + Linux artifacts | Live official-server login/queue/battle and validator parity smoke checks; interactive desktop GUI walkthrough and installed-package/launch/signed-update verification on Windows and Linux; system text-size scaling and screen-reader manual check; T086 five-participant usability sessions (`docs/usability-validation.md` protocol/rubric complete, results pending developer execution); binary/source-offering verification on a clean machine (release notes link the complete corresponding source: https://github.com/junegob/BattleLens) |
| v0.1.7 (automated gates complete; manual sign-off pending) | 2026-12-19 | Automated gates + GitHub Actions release pipeline; developer manual sign-off pending | 0 code findings, dependency audits clean; v0.1.6 published with Windows + Linux artifacts | Live official-server login/queue/battle and validator parity smoke checks; interactive desktop GUI walkthrough and installed-package/launch/signed-update verification on Windows and Linux; system text-size scaling and screen-reader manual check; T086 five-participant usability sessions (`docs/usability-validation.md` protocol/rubric complete, results pending developer execution); binary/source-offering verification on a clean machine (release notes link the complete corresponding source: https://github.com/junegob/BattleLens) |

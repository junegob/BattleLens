# Changelog

## [Unreleased]

- Added a Copy link button to the Play a friend panel that shares a one-click `battlelens://challenge/<username>` link; opening it in Battle Lens sends a challenge to the link owner using your selected Lobby format and team (with a pending notice until you are signed in and connected).
- Added a Leave room button to each joined room on the Lobby home screen, and ensured leaving an opened room returns to the Lobby home screen.
- Moved every hover/focus tooltip into a top-most body-level overlay layer so tooltips can no longer appear underneath panels, sticky bars, modals, chat, or other components.
- Fixed stuck battle hover tooltips: move-card tooltips dismiss on click or when controls lock for animations, and battle tooltips across Pokemon panels, type badges, field effects, team strips, timer, spectators, and Battle Log dismiss when the pointer leaves their trigger even after battle updates replace or disable it.
- Greyed out the original type badges when Terastallization replaces them: planned Tera dims the overridden type, and Terastallized Pokémon show their new Tera type with the original base type(s) greyed beside it.
- Fixed Judgment displaying as Normal in move cards, own-move hover, own details, and move tooltips; it now resolves to the holder's Plate or Arceus forme type (for example Rock for Arceus-Rock with Stone Plate).
- Added own Pokémon move lists to the active Pokémon and team-strip hover cards from your own request data (including random battles), and a right-click > Details context menu on your own active and bench Pokémon to open a full details dialog with moves, stats, ability, item, and Tera type.
- Added a hover tooltip showing the full name when a Pokémon nickname is truncated with an ellipsis in doubles panels.
- Changed the Spectate Refresh button icon from an eye to the classic circular refresh arrow.
- Delayed the battle result panel until queued final animations finish so the last hit and faint play before the battle is shown as ended.
- Removed the unnecessary outer page scrollbar on the Play screen in fullscreen by dropping the extra bottom page padding below the sticky action bar.
- Changed the Spectate screen Format filter to use the same grouped, searchable format picker as Play, including server sections, generation tabs, favorite format stars, and an All formats option.
- Fixed Terastallized Pokémon becoming an empty fainted copy after follow-up wait or forced-switch requests (such as after an opponent's faint or a Flip Turn switch), which made your own Pokémon show the fainted/death state in live battles and History replay.
- Renamed the Recent friends list to Recent opponents and added per-opponent favorites: star or unstar any recent opponent to pin favorites at the top; favorites persist locally in recent-players.json and are kept ahead of newer non-favorites.
- Added a Rematch button on the ended battle result panel that sends an explicit Showdown challenge to the opponent in the same format using your server-validated team for that battle, with sending, sent, and server-error feedback.
- Changed Queue again on the ended battle result panel to return to the Lobby after queueing so the searching status and Cancel queue control are visible.

## [0.1.4] - 2026-12-19

- Fixed the battle timer parsing current Showdown timer messages ("sec this turn / sec total / sec grace"): opponent public timer notices no longer create an empty timer showing "-s"; the timer now shows "On" while waiting for the player's countdown and displays the real turn/total seconds and grace state when it arrives.
- Added a Spectate section under Play: filter and refresh active public Showdown battles, join as a read-only spectator without saving to History, see the currently watched battle, and return to it or the Spectate list. Spectated battles use spectator chat and hide play controls.
- Added Import replay in History: paste a Showdown replay log or choose a .log/.txt file, automatically detect the format, players, result, and revealed team preview, save it locally, and open it in the existing History viewer. Duplicate imports are detected by content/header id.
- Added a persistent local Recent friends list in the Play a friend panel, populated from players you challenge or who challenge you, with quick Challenge and Remove actions.
- Added friend challenges in the Lobby: challenge an online Showdown player in the selected server-advertised challenge format with a server-validated team (or random format), accept or reject incoming challenges, cancel outgoing challenges, and show server popup errors.
- Added Showdown room sharing and invites in the Lobby: incoming room-invite notices, joining rooms by room ID or link, copyable room IDs for Discord, and sending Showdown room invites to players.
- Added a Room screen for joined chat rooms with copyable room ID and Battle Lens room link, room chat log, and explicit message sending.
- Added the `battlelens://room/<roomid>` custom URL protocol with desktop registration and single-instance handling so room links open Battle Lens and join the room directly.

## [0.1.3] - 2026-12-18

- Fixed live doubles animation staging: per-slot HP bars and faint/greyscale state now update only when each move's animation step completes instead of dropping before moves play or showing the wrong Pokémon as fainted.
- Fixed reconnecting to an ongoing battle after a crash leaving the app on team preview when the resumed stream lacked a start line.
- Kept the Fainted badge inside the Pokémon box by letting it wrap under the non-wrapping type/Tera row when the active panel is too narrow.
- Moved the Chosen/Clear choices summary box below the move grid in both doubles and singles.
- Filled the History viewer's own-team bench strip from the saved six-member team snapshot when a saved log does not include the opening team list.
- Fixed doubles turn replays starting from end-of-turn actives or using another slot's Pokémon as the switch-out label; History now stages each turn from its starting actives and tracks switch predecessor species per left/right slot.
- Slowed all battle animations (move, hit, faint, status, switch, item, weather, field, and step lifecycle cues) by 20%.
- Removed the spurious switch animation shown when starting a saved doubles replay, since all four opening lead switches are battle setup rather than in-battle switches.
- Fixed History playback for doubles battles: both active Pokémon per side, per-slot HP staging across turns, left/right-targeted animations, and post-upkeep replacements in the correct slot.
- Fixed consumed berries animating twice in live battles by applying each multi-line server message atomically before deriving animation steps.
- Locked move, target, and Tera selection until queued battle animations finish, so actions cannot be chosen while the turn is still animating.
- Kept the Cancel move/switch/choice button inline with the waiting-status and selected move/switch/actions text instead of wrapping it onto a separate line.
- Aligned doubles battle animations to the acting and targeted left/right active slots, with spread/cleave moves showing impacts across every hit slot instead of a single middle hit.
- Fixed doubles battles where an opponent Pokémon changing form in place (such as Minior-Meteor) could leave an empty "No active Pokémon" panel and hide that Pokémon from the party strip.
- Removed the "Battle —" prefix from the battle title in the top bar so it shows just the format label.
- Scoped attack projectile, impact, and move-label overlays to the active Pokémon rows instead of the whole arena box, so hits on the player's Pokémon no longer land low over the move controls in singles.
- Let the Battle Log side column fill the remaining viewport height instead of sizing to the battle box, so it extends further down and stays stable when the arena content resizes.
- Moved the battle format title, You vs Opponent chips, spectator counter, and Turn/Team preview chip from the battle-screen header into the compact top application bar beside the account and theme controls.
- Moved the Fainted badge onto the type/Tera badge row so it no longer increases the header height and pushes the type row down.
- Rebalanced the singles detail row to give Stat Stages the widest flexible column and shrink the Ability card.
- Fixed the Stat Stages card overlapping the Ability and Item cards by removing its leftover full-row grid span.
- Aligned status condition icons with the HP bar for both sides in singles battles (doubles keeps own status icons under the level badge).
- Arranged the Stat Stages, Ability, and Item boxes into one aligned bottom details row in singles battle panels (mirrored to keep Stat Stages under the opponent sprite, and stacked appropriately in doubles).
- Fixed singles active panels occasionally showing the player's and opponent's Pokémon swapped when Pokémon are sent out: the player side is now identified from the signed-in username on player lines before the first request, late side discovery remaps prior events, and displayed actives resync to the corrected snapshot.
- Contained active Item card content so long item names ellipsize inside the card instead of overflowing its border.
- Kept the Tera type crystal/badge aligned on the same row as the regular type badges by giving the type line its own full-width row beside the sprite.
- Made the ended-battle Queue again button re-queue the same format/team in place instead of clearing the battle and navigating to the Lobby, with busy/queued/error feedback on the result panel.
- Stacked stat-stage chips vertically inside the sprite-side stat stages box during doubles battles.
- Contained large / tall battle sprites inside their fixed sprite boxes so they no longer overflow into neighboring HUD controls such as stat stages or the panel edge.
- Reworked battle HUD headers so names and types align left next to each side's sprite area, opponent level sits right before its sprite, and the separate Tera detail box was replaced by an inline Tera crystal/type indicator beside the types that stays unlit until planned or activated.
- Greyed out consumed single-use items and knocked-off items in the active Item box instead of hiding them, preserving the item name and icon.
- Fixed doubles forced-replacement UI asking for two replacements when both active Pokémon fainted but only one bench Pokémon remained; only available replacements are requested and any spare forced slot is sent as `pass`.
- Fainted active Pokémon boxes now stay greyscale and their animated sprites freeze on a static frame until the Pokémon is swapped out.
- Rearranged battle HUD headers: own sprites anchor top left and opponent sprites top right, level badges sit on the opposite horizontal side, names/types are centered between them, and long names truncate with ellipses.
- Removed the "Choosing moves" / "Choosing replacement" badge box from the selected own Pokemon panel (the panel highlight remains).
- Removed the doubles forced-replacement helper lines ("Choose a replacement for each fainted active slot." and "Click a team sprite above to send in a replacement.").
- Removed the native "Choose moves for …" hover title from own-panel selection buttons so it no longer interferes with battle tooltips.
- Removed the hover info card from unknown `?` opponent team-strip placeholders.
- Anchored Pokémon names and info blocks to the top of their battle panel boxes.
- Fixed doubles battle animations targeting both active slots: lunge, hit, dodge, faint, status, boost, item, and switch effects are now tracked per active slot so only the acting or targeted Pokémon animate (spread moves target each valid slot).
- Kept team-strip Pokémon info tooltips inside the battle arena box with fixed floating positioning clamped to the arena bounds.
- Removed the repeated Pokémon name heading from the doubles move-selection box.
- Unrevealed opponent team slots now show dashed `?` placeholder sprites in the opponent party strip instead of being omitted.
- On the player's own active Pokémon panel, the level badge now sits next to the Pokémon name anchored right with the status condition icons directly below it.
- The Lobby now restores the last game mode selected (`lastFormatId` in `settings.json`) on launch instead of always defaulting to Gen 9 Monotype, including server-advertised modes once the server format list arrives.
- Clicking an own active Pokémon's Tera box now toggles Terastallization for that slot in singles and doubles (only one slot can be marked per turn) and sends the move choice with the Showdown `terastallize` suffix.
- Anchored active Pokémon sprites to the top of their battle HUD panels and moved the stat stages box directly underneath them to save vertical space.
- Aligned the own team sprites with the Forfeit button on the same Battle row (team sprites left, Forfeit right).
- Doubles battle controls now select the acting Pokémon by clicking its own active panel (highlighted as the choice target) instead of tabs, keep team sprites left-aligned and Forfeit right-aligned, and remove the targeting hint box below moves; targets are chosen directly on the battlefield panels.
- Doubles controls now place the own team sprites directly under the active Pokémon tabs for switching (removing the inline swap buttons), and move targets are chosen by clicking the target Pokémon panel/sprite on the main battlefield instead of a button list.
- Removed the "Select a server-validated team and make sure this format is available to start the queue." helper text from the Lobby.
- Fixed doubles battle controls: active Pokémon are selected with tabs, single-target moves offer all three doubles targets (both opponents and the ally), hovering a spread move highlights every target it hits, effectiveness markers name the Pokémon they apply to, and fainted active Pokémon can no longer select moves (including when only one Pokémon remains).
- Fixed History metadata columns shifting between cards and long format badges overlapping adjacent metadata by using fixed aligned columns and truncating only when a badge runs out of room.
- Kept History format badges on one horizontal line and aligned them with the other metadata values in each history card and viewer header.
- Colour-coded saved battle formats in History list cards and the History viewer header as labelled badges by format family (Monotype, Random, Doubles, Singles, and Other Metagames).
- Ability names in battle HUD panels, tooltips, reference lists, and editor controls no longer wrap or split across lines.
- Fixed doubles battles stalling or breaking: both active slots are now parsed and shown per side, moves and switches are collected per active slot and sent as one comma-separated Showdown choice with required target locations (`+1`/`+2` for foes, `-1`/`-2` for allies), doubles forced-replacement arrays are supported for one or both slots, and doubles team preview selects two ordered leads.
- Enlarged the History team-used sprites, removed the "Team used:" label from History cards and viewer headers, and omitted the team section entirely when the team snapshot is unknown instead of showing "Unknown".
- Fixed the format picker generation tabs treating formats like `[Gen 9] 1v1` (`gen91v1`) and `[Gen 9] 2v2 Doubles` (`gen92v2doubles`) as Gen 91/92 (or other multi-digit generations) by reading only the single generation digit or explicit `[Gen N]` prefix.
- Added favorite formats: star or unstar any format in the grouped format picker; favorites are saved in `settings.json` and shown in a Favorites section at the top of the picker.
- Overhauled the format selector into a grouped, searchable picker with server-provided section/column layout, generation tabs, and full flag parsing; expanded the local format catalog from 27 Gen 9 singles modes to all pinned `@pkmn/sim` formats (Gen 1-9 singles, doubles, randomized/factory, National Dex, 1v1/2v2, Free-For-All, and other modes), and Lobby/team building now accept server-advertised modes outside the local catalog such as Champions and Pet Mods.
- Made the information in History list entries easier to read with larger titles, metadata labels and values, reason text, and team sprites.
- Fixed live battle animation ordering when a knockout arrives in separate server frames: the move and hit/damage animations now finish before the faint animation, and a queued replacement switch and next-turn moves wait for their own steps instead of showing the replacement early or playing the faint animation on it.

## [0.1.2] - 2026-12-18

- Removed the unused vendored Showdown team editor, picker, tooltip, search, and panel modules along with their editor-only shims, bridge, wrapper, browser-global polyfill, and CSS; only the unmodified `battle-teams.ts` Showdown text parser/serializer and its minimal shared-dex shims remain vendored.
- Removed the "Preview (not final): only a team accepted by the server validator can start the queue." note from the lobby; the queue button remains disabled until a server-validated team is selected.
- Battle and History HP labels now show the exact `current/max` HP only when the Pokémon's total HP is known (such as your own request data); otherwise they show just the percentage instead of an out-of-100 fraction.
- The team builder Pokémon details card now has top-right Copy and Import from clipboard actions for individual Showdown-format Pokémon sets.
- Team builder move, item, and species search now accepts composable Discord-style filters with autocomplete: moves by type, physical/special/status category, rules text, and stat comparisons (`>=`, `<=`, `>`, `<`, `=` for power, accuracy, PP, and priority); items by rules text; and Pokémon by one or more types, possible abilities, and base-stat comparisons (`hp`, `attack`, `defense`, `spatk`, `spdef`, `speed`, `bst`).
- Reworked History: each card shows the result only once in its metadata row, displays readable format names, places the Open, Export, and Delete buttons together on the right in line with the entry text, and replaces the team name with small sprites for all six Pokémon from an own-team snapshot saved at battle start and kept updated through the battle as members are revealed.
- Hovering or focusing a Pokémon's type badges now shows what the single type or dual type combo is weak to, resists, is immune to, and strong against (including combined 4× and 0.25× matchups).
- Submitted moves, switches, and team-preview choices can now be canceled with the Showdown `/undo` command while waiting for the opponent, restoring the choice controls.
- The app now flashes its Windows taskbar button (and requests attention on other platforms) when a battle is found or a new turn is waiting for your action while the window is unfocused, clearing when you return to the window.
- Terastallized Pok�mon now show a highlighted Tera type box with a crystal and type badge, replace their displayed type badges with the Tera type, and tint the active panel background and border to that type.
- Added Substitute visuals: a Substitute sprite and in-place badge on the active panel, create/block/break animations with status callouts, and Battle Log lines for creating, blocking with, and breaking a Substitute.
- Battle Log end-of-turn healing now names Leech Seed instead of saying "an end-of-turn effect".
- Moved battle server notices into the Battle Log as notice cards and removed the separate Server notices box.
- Fixed battle animations for damaging knockouts: the hit/damage animation resolves first so the Pok�mon drops to 0 HP and faints, then the faint animation plays, and any replacement switches in afterward.
- Added automatic update checks at startup and every 30 minutes; they only flag when a newer signed version is available and never download or install it automatically.
- Release notes now come from this changelog, and the Updates panel labels them as the changelog.

## [0.1.1] - 2026-12-18

- Fixed Random Battle and other random formats getting stuck queued after a team was validated or used in the same session; the client now resets the uploaded team before searching.

## [0.1.0] - 2026-12-18

- Initial Windows and Linux desktop release: offline team builder, Showdown lobby and battles, retrospective Battle Log, offline battle history viewer, and signed in-app updates from GitHub Releases.

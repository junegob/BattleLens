# Changelog

## [Unreleased]

### Fixes

- Closing the app with a draft team no longer shows a confirmation popup.

## [0.1.7] - 2026-12-19

### Features

- Added Mega Evolution: an own Pokémon holding a Mega Stone shows a Mega toggle at the top right of its sprite when the request allows it.

### Fixes

- Battle timer now counts down and its control starts or stops it.
- Status move cards now show Immune vs an opponent when it blocks the move.
- Reformatted the own Pokémon details dialog with a type-tinted header and balanced grids.
- Stat boost effects now animate after the move name in battle and replay.
- Removed the pencil icon from team entries in the sidebar.

## [0.1.6] - 2026-12-19

### Features

- Saved teams now has Discord-style filters for multiple Pokémon, format, and validity.
- Sidebar teams are color-coded by type and format chevrons sit to the right of format names.

### Fixes

- Fixed new teams with zero Pokémon being unable to open the Add Pokémon picker.
- Team builder now saves drafts automatically on leave with no unsaved-changes warning.

## [0.1.5] - 2026-12-19

### Features

- Copy link in Play a friend shares one-click `battlelens://challenge/<username>` challenges.
- Leave room button added to Lobby joined rooms; leaving an opened room returns home.
- Own Pokémon hover cards list moves, and right-click Details opens the full set dialog.
- Truncated Pokémon nicknames show a full-name hover tooltip.
- Spectate Refresh uses a circular arrow icon.
- Battle result panel waits for final queued animations to finish.
- Spectate Format filter uses the grouped, searchable format picker.
- Recent opponents add persistent favorite stars pinned above other entries.
- Rematch button on ended battles challenges the opponent with the same team.
- Queue again returns to Lobby after queueing so Cancel queue remains visible.

### Fixes

- Tooltips render in a top-most overlay layer above all other components.
- Battle tooltips dismiss on click, control lock, and pointer-away updates.
- Overridden base type badges grey out while Terastallization is planned or active.
- Judgment resolves to the holder's Plate or Arceus forme type instead of Normal.
- Removed the extra outer page scrollbar on the fullscreen Play screen.
- Fixed Terastallized Pokémon becoming empty fainted copies after follow-up requests.

## [0.1.4] - 2026-12-19

### Features

- Added Spectate: list active public battles, watch read-only, and never save History.
- Added History import for Showdown replays and .log or .txt files with duplicate detection.
- Added friend challenges, incoming accept/reject, cancel, and Recent opponents.
- Added room sharing, invites, room chat, and the Room screen.
- Added `battlelens://room/<roomid>` links that open Battle Lens and join the room.

### Fixes

- Fixed battle timer parsing for current Showdown messages and real countdown values.

## [0.1.3] - 2026-12-18

### Features

- Doubles battles show both active slots, per-slot animations, ordered leads, and comma-separated choices.
- Redesigned battle HUD with aligned sprites, type/Tera row, inline Tera toggle, and top-bar battle info.
- Fainted actives freeze in greyscale; consumed and knocked-off items grey out in place.
- Battle Log side column fills the remaining viewport height; Queue again requeues in place.
- History viewer fills own bench sprites from the saved team and shows format badges and readable cards.
- Favorite formats persist in `settings.json`; the format picker is grouped, searchable, and server-driven.
- Lobby restores the last selected format on launch.
- Battle animations slowed by 20%.

### Fixes

- Fixed live doubles animation ordering, split knockout frames, and doubled berry animations.
- Fixed doubles replays starting from the wrong actives or switch labels.
- Fixed doubles forced-replacement requests when only one bench Pokémon remained.
- Fixed form changes in place hiding an opponent's active panel.
- Fixed own and opponent panels occasionally swapping sides in singles.
- Fixed History metadata column alignment and long format badge overlap.
- Fixed format generation tabs misreading formats like `gen91v1` as Gen 91.
- Fixed overflowing sprites and items, wrapping ability names, and badge alignment.
- Locked move, target, and Tera controls while battle animations finish.
- Removed duplicate summary boxes, extra helper text, title prefix, and stray setup switches.

## [0.1.2] - 2026-12-18

### Features

- Team builder adds Copy and Import set actions, Discord-style search filters, and rich hover tooltips.
- Type badges show full single and dual-type matchup charts on hover or focus.
- Players can cancel submitted choices with Showdown /undo while waiting.
- Battle and History HP labels show exact current/max HP only when max HP is known.
- History cards show format labels, aligned actions, and team sprites.
- Terastallized Pokémon show a highlighted Tera type badge replacing their displayed types.
- Added Substitute sprite, badge, animations, callouts, and Battle Log lines.
- Automatic signed update checks run at startup and every 30 minutes; releases label the changelog.

### Fixes

- Fixed damaging knockout animation order so hit, faint, and replacement play in sequence.
- Fixed random formats sticking in queue after a team was used; the client now clears it first.
- Moved server notices into the Battle Log and removed unused vendored editor code.

## [0.1.1] - 2026-12-18

### Fixes

- Fixed random formats getting stuck queued after team validation or use.

## [0.1.0] - 2026-12-18

### Features

- Initial Windows and Linux desktop release with team builder, Lobby, battles, Battle Log, History, and signed updates.

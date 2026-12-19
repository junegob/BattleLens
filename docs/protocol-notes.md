# Protocol Notes (M0 Verification)

**Verified**: 2026-12-17
**Sources**: `smogon/pokemon-showdown` `PROTOCOL.md` (master, live docs) and pinned
`smogon/pokemon-showdown-client` commit `1926a241109d15260626dbdb1aa3dd6edc976a54`
(`play.pokemonshowdown.com/src/client-connection.ts`, `client-main.ts`, `panel-mainmenu.tsx`,
`panel-teambuilder-team.tsx`, `battle-teams.ts`, `login-popup.ts`, `pokemonshowdown.com/js/login.tsx`).

## WebSocket connection and client identity

- Official WebSocket endpoint: `wss://sim3.psim.us/showdown/websocket`
  (raw WebSocket; SockJS fallback is `https://sim3.psim.us/showdown`).
- The official client connects to `wss://<host><prefix>/websocket` with no client id query
  parameter in `PROTOCOL.md` or the pinned client source. There is no documented query-string client
  identifier handshake.
- Honest identity is therefore carried by:
  - `User-Agent: Battle Lens/<version>` on the Rust login POST and on the Rust WebSocket
    upgrade request (`ws_connect` sends the client name/version as `User-Agent`).
  - `Battle Lens` client name/version shown in Settings/About.
- Server-to-client framing: `>ROOMID\n|TYPE|DATA...`; the `>ROOMID` marker and its newline may be
  omitted for lobby/global messages. Empty lines are ignored. A message line not starting with `|`
  is raw room text and must be preserved as-is.
- Client-to-server messages: `ROOMID|TEXT` (room id may be blank for global commands such as
  `/utm`, `/search`, `/trn`, `/challstr`). `TEXT` may contain newlines.

## Login (`/api/login`) and authentication

- On connect the server sends `|challstr|CHALLSTR`. `CHALLSTR` can contain `|` characters.
- Login is an HTTP POST to `https://play.pokemonshowdown.com/api/login` (or the configured local
  server's login endpoint) with form fields:
  - `name=<USERNAME>`
  - `pass=<PASSWORD>`
  - `challstr=<CHALLSTR>`
- Response shape: starts with `]` followed by a JSON object (some proxies/preformatted responses may
  omit the leading `]`; parse with `text.startsWith(']') ? text.slice(1) : text`).
  Relevant JSON fields observed in the pinned official login form (`pokemonshowdown.com/js/login.tsx`):
  - `status`: `'password-required'`, `'google-required'`, `'signed-in'`, or `'guest'`
  - `curuser`: `{ username: string, loggedin: boolean, ... }`
  - `assertion`: string used in the `/trn` command
  - `actionerror`: server error message when login fails
  - Successful password login returns `status: 'signed-in'` (or `'guest'` for unregistered names) with
    `assertion` and `curuser`.
  - A request without `pass` may return `status: 'password-required'`.
- After receiving `assertion`, the client sends (roomless global command):
  - `|/trn USERNAME,0,ASSERTION`
- Login assertion validation used by the official client:
  - Reject assertions containing `<`, `\r`, or `\n`.
  - `;` means password required; `;;` followed by text is an error string; `;;@gmail` means Google
    required.
  - Otherwise send `/trn <name>,0,<assertion>`.
- After login the server sends
  `|updateuser|USER|NAMED|AVATAR|SETTINGS`, where `NAMED` is `1` for a registered account and
  `0` for a guest. Failures/conflicts are surfaced via `|nametaken|USERNAME|MESSAGE`.

## Team selection/upload, queueing, and validation

- Teams are sent over the protocol in **packed team format** (see upstream `sim/TEAMS.md`; packed by
  the team text serializer in the team-builder package).
- Ladder search (official client `panel-mainmenu.tsx` `doSearch`):
  1. Send `|/utm <PACKED_TEAM>` (upload team for this search; `null` is allowed only for formats
     with preset/random teams and is not used for `gen9monotype`).
  2. Send `|/search gen9monotype` (upstream sends `/search ${format}`, i.e. a space before the format
     id).
  - If the team is invalid, the server sends `|popup|` with the validation errors and the search
    does not take effect.
- Explicit validation (official client teambuilder `TeamRoom.clientCommands['validate']`):
  1. Send `|/utm <PACKED_TEAM>`
  2. Send `|/vtm <FORMAT_ID>` (for v1: `/vtm gen9monotype`)
  - The server returns validation results as `|popup|` messages (plain-text lines separated by
    `||` newlines): a valid team yields `Your team is valid for <format>.`; an invalid team yields
    `Your team was rejected for the following reasons:` followed by `- <reason>` lines. The server
    verdict is authoritative and gates queueing.
- Cancel search: `|/cancelsearch`.
- Friend challenge flow (implemented in Battle Lens's Lobby "Play a friend" panel and the
  ended-battle Rematch button; never automatic):
  - Send: `|/utm <PACKED_TEAM>` then `|/challenge USERNAME, FORMAT`; for random/preset formats
    upload `|/utm null` instead of a team. The format must be advertised with `challengeShow`
    (flag bit 4) and team formats require a server-validated team. Rematch sends the same forms
    for the battle's own format against the opponent and reuses the battle's validated team (or
    another server-validated team for that format when the original is unavailable).
  - Accept: `|/utm <PACKED_TEAM>` (or `|/utm null`) then `|/accept USERNAME`. Reject:
    `|/reject USERNAME`. Cancel an outgoing challenge: `|/cancelchallenge USERNAME`.
  - Challenge state is received in two forms depending on server version: the documented global
    `|updatechallenges|JSON` (`challengesFrom` maps userid to format id; `challengeTo` is
    `{to, format}` or null), and/or PM updates
    `|pm|SENDER|RECEIVER|/challenge FORMAT|TEAMFORMAT|MESSAGE|ACCEPT|REJECT` sent to both users,
    with a bare `/challenge` PM when the challenge is cleared. The PM form was verified in server
    master `71f3f3178ae50583272f9686a29c6c3a877f3e6f` (`server/ladders-challenges.ts`,
    `server/ladders.ts`) and client commit `1926a24` (`panel-mainmenu.tsx`, `panel-chat.tsx`);
    `app/src/state/challenges.ts` handles both forms.
  - A successful accept creates the battle room through the normal server room init; validation,
    blocking, throttle, and other challenge failures arrive as global `|popup|` messages.

## Server-advertised format list (`|formats|`)

- Message: `|formats|FORMATSLIST` (a global/lobby message).
- `FORMATSLIST` is a `|`-separated list. Each `FORMAT` token is a format display name, optionally
  followed by comma flags:
  - `,#` = random/preset teams
  - `,,` = search-only
  - `,` = challenge-only
  - newer encoding uses a trailing `,<hex-code>` bitmask (for example `[Gen 9] Monotype,0`, where
    bit 1 = preset/random teams, bit 2 = searchable, bit 4 = challengeable, bit 8 = tournament,
    bit 16 = level 50, bit 32 = partner, bit 64 = best-of default, bit 128 = Tera preview default,
    and bit 256 = item clause default); the official client strips the trailing comma code before
    deriving the format id.
  - `,LL` marks a local-ladder server and is not a format.
- Sections are introduced by a token `,<column-number>` (or an empty token) followed by the section
  title token, which is not a format (for example `,1|Ladders|`).
- The format id is derived from the display name by lowercasing and stripping all non-alphanumeric
  characters (`[Gen 9] Monotype` -> `gen9monotype`). The server's advertised list is the sole source
  of live format availability; the local `@pkmn/sim` format definition is only a pinned advisory
  definition.
- The raw `|formats|` message is preserved by `coach/src/protocol/stream.ts`;
  `parseAdvertisedFormats`/`extractAdvertisedFormats` return normalized entries with names,
  sections, columns, and flags, while `extractAdvertisedFormatIds` returns normalized ids. If the
  currently selected format is absent from the list the app shows it unavailable and disables
  queueing; the player can explicitly choose another advertised format.

## Room invites, room joining, and Battle Lens room links

- Showdown has no dedicated room-invite message type: a room invite is an ordinary private
  message whose text is `/invite <roomid>`. Commands were verified in server master
  `71f3f3178ae50583272f9686a29c6c3a877f3e6f` (`server/chat-commands/core.ts`,
  `server/chat.ts`, `server/private-messages/index.ts`, `server/rooms.ts`,
  `server/users.ts`) and client behavior in pinned commit
  `1926a241109d15260626dbdb1aa3dd6edc976a54` (`panel-mainmenu.tsx`, `battle-log.ts`,
  `panels.tsx`, `panel-chat.tsx`); the current `PROTOCOL.md` does not document this command.
- Outgoing room invite (the official client's DM/global form):
  `|/pm USERNAME, /invite ROOMID`. In a room, the official client instead sends
  `<roomid>|/invite USERNAME`. The server resolves the room, checks the recipient's
  `blockInvites` setting, checks that the recipient is not already in the room, and for
  modjoined/invite-only rooms attempts `/roomvoice USERNAME` before sending the PM.
- Server-to-client invite (sent to both sender and recipient):
  `|pm|<senderIdentity>|<receiverIdentity>|/invite <roomid>`. Identities may include rank
  symbols; the room id is lowercase letters/digits/hyphens (Showdown `toRoomid`).
  The official client handles `|pm|`, creates/reuses the DM room, and renders the `/invite`
  text as a notice with a `[Join <roomid>]` button. There is no server-side pending room-invite
  list or accept/reject step; joining the room is the acceptance.
- Joining a room uses the global command `|/join <roomid>`. On success the server sends
  `><roomid>\n|init|chat\n|title|TITLE\n|users|COUNT,...\n|:|TIMESTAMP\n...` followed by
  room-scoped chat lines `|c:|TIMESTAMP|USER|MESSAGE` or `|c|USER|MESSAGE` (and possible
  `|raw|`/`|html|` notices). Failures arrive as
  `><roomid>\n|noinit|joinfailed|MESSAGE` (for example invite-only),
  `|noinit|nonexistent|MESSAGE`, or `|noinit|namerequired|MESSAGE`; `|deinit|` means the
  room was left or expired.
- Recipients can opt out with `/blockinvites [rank]` / `/unblockinvites`
  (`settings.blockInvites`); the server also rejects PMs matching `^<<.*>>$` when blocked.
- Battle Lens adds a desktop custom URL protocol for sharing rooms directly:
  `battlelens://room/<roomid>` (with `battlelens://join/<roomid>` accepted as an alias).
  It is registered through `tauri-plugin-deep-link` plus
  `tauri-plugin-single-instance` (feature `deep-link`), with the `battlelens` scheme in
  `desktop/tauri.conf.json` and runtime `register_all()` on Windows/Linux so installed and
  portable builds receive links. Link parsing is purely local (no network request); opening a
  link is the explicit user action that sends `|/join <roomid>` once signed in and connected.
  Room IDs shown by Battle Lens are lowercase letters/digits/hyphens and can be copied directly
  for Discord; pasted Showdown room URLs (`https://play.pokemonshowdown.com/<roomid>`) are
  also parsed locally without fetching.
- Battle Lens adds a second custom URL protocol for one-click friend challenges:
  `battlelens://challenge/<username>` (Showdown username 1-20 letters, digits, underscores, or
  hyphens). Link parsing is purely local (no network request); opening a link is the explicit
  user action that navigates to the Lobby and sends the documented `|/utm <packedTeam or null>`
  then `|/challenge <username>, <format>` messages once signed in and connected, using the
  receiving player's selected Lobby format and server-validated team. Pending challenge links
  wait in the Play a friend panel while signed out or disconnected; no timers or background
  retries occur.

## Spectating public battles (Spectate)

- Public battle list query: the official client's `BattlesRoom.refresh` sends
  `/cmd roomlist FORMAT,MINELO,USERPREFIX` (roomless wire form
  `|/cmd roomlist ,,` for the default unfiltered list). Verified in server master
  `71f3f3178ae50583272f9686a29c6c3a877f3e6f` (`server/chat-commands/core.ts` `crq`/`roomlist`,
  `server/rooms.ts` `getBattles`) and client commit
  `1926a241109d15260626dbdb1aa3dd6edc976a54` (`panel-battle.tsx` `BattlesRoom`,
  `panel-mainmenu.tsx` `roomlist` query response handling).
- The server replies with the global message `|queryresponse|roomlist|JSON` where `JSON` is
  `{"rooms":{"<battle-roomid>":{"p1":"Alice","p2":"Bob","minElo":1500}}}` (or
  `"minElo":"tour"` for tournament battles; `minElo` may be absent for unrated battles).
  Only active, non-private battle rooms with both players are listed, capped at 100.
- Joining as a spectator uses the normal global `|/join <battle-...>` command. The server sends
  the battle room init and full log (`>battle-...\n|init|battle\n|title|...\n...`), with no
  `|request|` for spectators. Battle Lens opens it with a read-only spectator BattleStore
  (no move/switch/forfeit/team-preview controls, no queue-again action, and no History entry).
  Join failures arrive as `>battle-...\n|noinit|joinfailed|MESSAGE` (for example private or
  invite-only battle rooms).
- Battle Lens sends the roomlist query only for an explicit action: first opening the Spectate
  screen while connected, pressing Refresh, or applying/clearing filters. There is no polling
  timer or background loop.

## Timer and battle lifecycle messages

- `|inactive|TIME_MESSAGE` messages carry server timer/grace info; `|inactiveoff|` turns the timer
  off. The server state is display-only and never acted on automatically; the local countdown
  decrements only while the player is choosing. Clicking Battle Lens's battle timer control sends
  the official client's explicit `<battleId>|/timer start` or `<battleId>|/timer stop` room
  command (start when inactive, stop when active) and never sends automatically. Current Showdown sends the
  player's private countdown as
  `|inactive|Time left: N sec this turn | M sec total | G sec grace` (the grace part is omitted
  when zero; the older unitless `|inactive|Time left: N | M | G` is also accepted), public
  countdowns as `|inactive|<Player> has N seconds left.`, timer on/off/request notices such as
  `|inactive|Battle timer is ON: ...`, and `|inactiveoff|` when disabled. Only the player's own
  side updates the public countdown; opponent/spectator public timer lines never create a timer
  with missing values, and an active timer with a pending countdown displays as on until the
  private `Time left:` line arrives.
- `|win|USERNAME` and `|tie` report the battle result. `|request|` carries the player's own request
  JSON including `side.id` (`p1`/`p2`) and own team details. Own `side.pokemon` entries (moves, stats, ability, item, Tera type, level) are projected into
  the player's own `ownTeam` details for own-Pokemon hover and details views only; opponent
  projections never include these request payloads.
  When a Pokémon is Terastallized, current server requests set `terastallized` but may omit the
  `, tera:<type>` suffix from `details`; `coach/src/protocol/battle-tracker.ts` normalizes that
  suffix before passing the request to `@pkmn/client` so the Terastallized active Pokémon is not
  replaced by an empty 0/0 fainted copy (which previously showed the player's own Pokémon as
  fainted after a follow-up wait or forced-switch request, such as after an opponent's faint or a
  Flip Turn switch).
- Mega Evolution requests set `canMegaEvo` (or `canMegaEvoX`/`canMegaEvoY` in formats that expose
  distinct formes) on the active-slot request when the Pokémon can Mega Evolve. The move-choice suffix
  is `mega`, `megax`, or `megay`. Battle Lens shows the Mega Evolution toggle only when the request
  grants Mega Evolution and the active Pokémon's request item is a Mega Stone (so item-less Rayquaza
  and already Mega Evolved Pokémon do not show it). Server `detailschange` and `-mega` lines update
  the forme, ability, and sprite.

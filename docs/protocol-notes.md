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
- Challenge flow (not used for ladder queueing, documented for completeness):
  `|/utm <PACKED_TEAM>` then `|/challenge USERNAME, FORMAT`; `|/accept USERNAME` also needs a
  preceding `/utm`.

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

## Timer and battle lifecycle messages

- `|inactive|TIME_MESSAGE` messages carry server timer/grace info; `|inactiveoff|` turns the timer
  off. The timer is display-only and never acted on automatically.
- `|win|USERNAME` and `|tie` report the battle result. `|request|` carries the player's own request
  JSON including `side.id` (`p1`/`p2`) and own team details.

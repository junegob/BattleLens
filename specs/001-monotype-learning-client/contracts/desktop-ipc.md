# Contract: Desktop Shell IPC (`desktop/` Tauri v2 commands)

Rust is a thin capability layer; all game logic/protocol parsing/explanation rules live in
TypeScript. The frontend calls these commands via `@tauri-apps/api/core invoke` and listens to
events via Tauri event channel.

**Naming**: the camelCase names shown below are the TypeScript wrapper API exposed to the app
(`app/src/net/ipc.ts`, task T017). Each maps 1:1 to a Rust `#[tauri::command]` function whose
snake_case name is what the wrapper passes to `invoke` (e.g. `storageRead` → `storage_read`,
`wsConnect` → `ws_connect`, `credentialsStore` → `credentials_store`, `openExternal` → `open_external`).
The wrapper is the only place that calls `invoke`; tasks name the Rust functions.

## Commands

### Credentials (`commands/credentials.rs`)
```ts
// Windows Credential Manager only; value never returned to app state except transiently on sign-in
credentialsStore(server: string, username: string, password: string): Promise<void>
credentialsLoad(server: string, username: string): Promise<string | null> // only for the single launch-restore attempt (FR-003) or an explicit user-initiated reconnect/sign-in
credentialsDelete(server: string, username: string): Promise<void>
```
- Errors are plain-language codes (e.g., `credential_not_found`, `credential_access_denied`); never
  include secret material.
- Sign-out MUST call `credentialsDelete`.

### Login (`commands/login.rs`)
```ts
login(input: {
  serverMode: 'official' | 'local';
  localLoginUrl?: string;
  username: string;
  password: string;
  challstr: string;
}): Promise<{
  ok: true; assertion: string;
} | {
  ok: false;
  reason: 'invalid_credentials' | 'unregistered' | 'rate_limited' | 'moderated' | 'network_unreachable' | 'server_error';
  serverMessage?: string; // sanitized server message, no password echo
}>
```
- POSTs form fields `name`, `pass`, `challstr` to `https://play.pokemonshowdown.com/api/login`
  (documented in PROTOCOL.md; verified live 2026-12-17) or the configured local endpoint, with
  `User-Agent: Battle Lens/<version>`. Response starts with `]` followed by JSON; assertion
  is `data.assertion` on `status: 'signed-in' | 'guest'`, errors are `data.actionerror` / status
  mapping (verified in M0 against upstream login form and recorded in `docs/protocol-notes.md`).
- Password is held only for the request; never logged, written, or returned. Error mapping must never
  echo the password (FR-002, FR-044).
- Invoked only on explicit user sign-in, an explicit reconnect action, or the single launch-restore
  sign-in attempt (FR-003: at most one credential sign-in attempt per app launch using the stored
  credential; no retry on failure — the user reconnects explicitly).

### WebSocket Bridge (`commands/ws.rs`)
```ts
wsConnect(opts: { url: string; clientName: string; clientVersion: string }): Promise<void>
wsSend(message: string): Promise<void>   // one documented protocol line per explicit user action or login upkeep
wsDisconnect(): Promise<void>
```
Events emitted to frontend:
- `ws:open` — connection opened
- `ws:message` — `{ text: string }` raw server message text (batched lines as received)
- `ws:close` — `{ code: number; reason: string }`
- `ws:error` — `{ message: string }` sanitized

Rules:
- Exactly one active connection at a time; `wsConnect` rejects if already connected.
- No automatic reconnect or retry loop. Automatic sign-in happens only once, at app launch, to
  restore the saved session (FR-003). After any failure, disconnect, kick, or conflict, reconnect
  and login happen only on explicit user action (`wsDisconnect` then `wsConnect`), with optional
  user-initiated backoff guidance.
- Sets honest client identity: `User-Agent`/handshake identifier `Battle Lens/<version>` where
  protocol allows (FR-048).
- Allowed host check: only official Showdown host(s) or the explicitly configured local server URL;
  reject others (FR-043).
- `wsSend` is called only from explicit user action handlers or connection/login upkeep (`/trn`
  assertion after login, join/leave battle room as directed by server? — only documented upkeep
  messages; every battle/queue action maps to a user gesture). Audit hook logs message type (not
  content secrets) for compliance tests.

### Storage (`commands/storage.rs`)
```ts
storageRead(relPath: string): Promise<string | null>
storageWrite(relPath: string, contents: string): Promise<void>   // atomic temp+rename
storageList(relDir: string): Promise<string[]>
storageDelete(relPath: string): Promise<void>
storageAppDataDir(): Promise<string>
```
- Paths constrained to app-data root (reject `..`/absolute). Used for `teams/`, `history/`, `settings.json`, and `recent-players.json` (challenge partner ids, display names, and a local favorite flag only).
- No credentials ever written via storage.

### Links (`commands/links.rs`)
```ts
openExternal(url: string): Promise<void> // allowlist: https://pokemonshowdown.com/* and rules/account pages only
```

### Deep links (room and challenge links)
- Custom protocol: `battlelens://room/<roomid>` (canonical share link; `battlelens://join/<roomid>` is accepted as an alias). Room IDs are lowercase letters, digits, and hyphens (1-80 characters), validated in the frontend before any protocol message is sent.
- Registered desktop scheme `battlelens` in `desktop/tauri.conf.json > plugins.deep-link.desktop.schemes`, with `tauri-plugin-deep-link` + `tauri-plugin-single-instance` (feature `deep-link`) in the desktop shell and runtime `register_all()` on Windows/Linux so installed and portable builds both receive links. The frontend wrapper `subscribeDeepLinks` in `app/src/net/ipc.ts` uses `@tauri-apps/plugin-deep-link` (`getCurrent` + `onOpenUrl`), gated by the `deep-link:default` capability permission.
- Opening a room link is the explicit user action: once signed in and connected, Battle Lens sends the documented `|/join <roomid>` message and opens the Room screen. If the user is signed out or disconnected, the room link stays pending in the Lobby until a session is available; no timer retries or background joins occur. Showdown room URLs (`https://play.pokemonshowdown.com/<roomid>`) pasted into the Lobby room field are parsed locally and never fetched.
- Custom protocol also supports one-click friend challenge links: `battlelens://challenge/<username>` (Showdown username of 1-20 letters, digits, underscores, or hyphens, validated locally). Opening a challenge link is the explicit user action: Battle Lens navigates to the Lobby and, once signed in and connected, sends the documented `|/utm <packedTeam or null>` then `|/challenge <username>, <format>` messages using the recipient's selected Lobby format and server-validated team. If signed out, disconnected, or still launching, the challenge link stays pending in the Play a friend panel until a session is available; no timers or background retries occur.

### App lifecycle
- Close request event: frontend can veto close when unsaved team edits exist, show confirmation prompt
  (FR-037). Implemented via Tauri window close-requested handling.

## Capability confinement (`desktop/capabilities/default.json`)
- Only the commands above are exposed; no arbitrary shell, filesystem, HTTP, or fs-plugin access.
- CSP: local assets only; no remote scripts; sprite/image loading allowlisted to official Showdown
  image endpoints (and local server when configured).

## Outgoing protocol message inventory (compliance-audited)
| Message | Trigger |
|---|---|
| `|/trn <name>,0,<assertion>` | Explicit sign-in/reconnect (login upkeep) |
| Battle room join as instructed by server/lobby protocol | Explicit "Join ladder queue" / accept battle? (queue command only) |
| `|/utm <packedTeam>` then `|/search <format>` | Explicit join queue click for a team format (format chosen from server-advertised supported formats) |
| `|/utm null` then `|/search <format>` | Explicit join queue click for a random format (clears any previously uploaded team, then searches without a team) |
| `|/cancelsearch` | Explicit cancel queue click |
| `|/utm <packedTeam>` then `|/vtm <format>` | Explicit "Validate team" action for the team's format |
| `<battleId>|/undo |<rqid>` | Explicit cancel choice click while waiting for the opponent (when the server request allows cancel) |
| `<battleId>|/choose team <order>` | Explicit team preview order confirm |
| `<battleId>|/choose move <1-4>[, move <1-4> [+N/-N target] [mega/megax/megay] [terastallize]]` | Explicit move selection (comma-separated actions for all active slots in doubles, with target location where required, mega/megax/megay suffix when Mega Evolution is toggled on, and terastallize suffix when Tera is toggled on) |
| `<battleId>|/choose switch <1-6>[, switch <1-6> / pass]` | Explicit switch or forced replacement (comma-separated actions for all forced slots in doubles; `pass` fills a forced slot when no bench replacement remains) |
| `<battleId>|/forfeit` | Confirmed explicit forfeit |
| `<battleId>|/timer start` or `<battleId>|/timer stop` | Explicit battle timer toggle from the battle timer control (start when inactive, stop when active) |
| `<battleId>|/leave` | Connection upkeep after battle end (visual only, no gameplay effect) |
| `<battleId>|<message text>` | Explicit battle-room chat message from the Battle chat box (single line, no leading slash) |
| `|/join <roomId>` | Explicit Join room action from a room ID, Showdown room link, or `battlelens://room/<roomid>` link |
| `|/pm <username>, /invite <roomId>` | Explicit Send invite action from the Lobby rooms panel (official Showdown room-invite PM form) |
| `<roomId>|<message text>` | Explicit chat message from a joined room chat box (single line, no leading slash) |
| `|/utm <packedTeam or null>` then `|/challenge <username>, <format>` | Explicit Challenge player action from the Lobby Play a friend panel, opened `battlelens://challenge/<username>` link, or the ended-battle Rematch button |
| `|/utm <packedTeam or null>` then `|/accept <username>` | Explicit Accept challenge action for an incoming friend challenge |
| `|/reject <username>` | Explicit Reject incoming challenge action |
| `|/cancelchallenge <username>` | Explicit Cancel outgoing challenge action |
| `|/cmd roomlist <format>,<minElo>,<usernamePrefix>` | Explicit Spectate screen open/Refresh or Apply filters action for the public battle list |

No other messages are sent. The inventory is mirrored in `docs/compliance-checklist.md` and tested.

M0 verification items (to be pinned to exact protocol strings against the upstream client source
and the live server before the protocol layer is implemented): the team-selection/upload step
that precedes `|/search <format>` (team choice is not implied by the bare search line on the
official client), the exact `/utm` team-validation flow, and the login response shape.

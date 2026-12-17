# Contract: Desktop Shell IPC (`desktop/` Tauri v2 commands)

Rust is a thin capability layer; all game logic/protocol parsing/explanation rules live in
TypeScript. The frontend calls these commands via `@tauri-apps/api/core invoke` and listens to
events via Tauri event channel.

## Commands

### Credentials (`commands/credentials.rs`)
```ts
// Windows Credential Manager only; value never returned to app state except transiently on sign-in
credentialsStore(server: string, username: string, password: string): Promise<void>
credentialsLoad(server: string, username: string): Promise<string | null> // only for explicit user-initiated reconnect/sign-in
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
  `User-Agent: ShowdownEnhanced/<version>`. The exact response shape (assertion extraction) is
  confirmed in M0 against the upstream client's login code.
- Password is held only for the request; never logged, written, or returned. Error mapping must never
  echo the password (FR-002, FR-044).
- Invoked only on explicit user sign-in or explicit reconnect action.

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
- No automatic reconnect, retry loop, or auto-login. Reconnect only on explicit user action
  (`wsDisconnect` then `wsConnect`), with optional user-initiated backoff guidance.
- Sets honest client identity: `User-Agent`/handshake identifier `ShowdownEnhanced/<version>` where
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
- Paths constrained to app-data root (reject `..`/absolute). Used for `teams/`, `history/`, `settings.json`.
- No credentials ever written via storage.

### Links (`commands/links.rs`)
```ts
openExternal(url: string): Promise<void> // allowlist: https://pokemonshowdown.com/* and rules/account pages only
```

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
| `|/search gen9monotype` | Explicit join queue click |
| `|/cancelsearch` | Explicit cancel queue click |
| Team choice / preview order / move / switch / forfeit confirmation | Explicit user control action |
| Team validation request message (per protocol/upstream client) | Explicit "Validate team" action or pre-queue explicit action |
| `/leave` / room leave on battle end | Connection upkeep per documented protocol (visual only, no gameplay effect) |

No other messages are sent. The inventory is mirrored in `docs/compliance-checklist.md` and tested.

M0 verification items (to be pinned to exact protocol strings against the upstream client source
and the live server before the protocol layer is implemented): the team-selection/upload step
that precedes `|/search gen9monotype` (team choice is not implied by the bare search line on the
official client), the exact `/utm` team-validation flow, and the login response shape.

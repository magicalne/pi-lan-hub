# Protocol

The node serves the browser directly.

## Envelope shape

WebSocket messages use versioned envelopes:

```json
{
  "v": 1,
  "type": "session.upsert",
  "ts": 1710000000000,
  "payload": {}
}
```

## Primary browser messages

- `bootstrap` — includes device list, visible sessions, cached timelines, commands, and optional `stt` capability snapshot; HTTP and websocket bootstrap use the same projected tab view
- `device.upsert`
- `session.upsert`
- `session.remove`
- `session.snapshot`
- `session.event`
- `command.record`
- `command.result`

## HTTP surfaces

- `GET /api/bootstrap` — browser bootstrap state projected to one visible tab session per project cwd, excluding archived sessions
- `GET /api/sessions` — one visible tab session per project cwd, excluding archived sessions
- `GET /api/sessions/:id`
- `GET /api/sessions/:id/helpers`
- `POST /api/sessions/:id/attach`
- `POST /api/sessions/:id/detach`
- `POST /api/sessions/:id/prompt`
- `POST /api/sessions/:id/abort`
- `POST /api/sessions/:id/model`
- `GET /api/stt/config` — browser-facing STT availability and limits
- `POST /api/stt/transcribe` — raw audio upload proxied to local `dictation`

`GET /api/bootstrap` and `GET /api/sessions` are tab-oriented browser APIs.
The websocket `bootstrap` envelope uses the same projected state shape.
If multiple saved sessions exist for the same project, they expose only the most recently created non-archived session for that project.

## STT surfaces

### `GET /api/stt/config`

Returns a browser-safe snapshot:

- `enabled`
- `provider`
- `reachable`
- `lastCheckedAt`
- `maxDurationSec`
- `maxBytes`
- `acceptedMimes`

The same shape may also appear as optional `stt` on the bootstrap payload.

### `POST /api/stt/transcribe`

Accepts raw audio bytes with `Content-Type: audio/*` or `application/octet-stream` and returns either:

```json
{ "ok": true, "text": "...", "rawText": "...", "language": "English", "durationMs": 1234, "provider": "dictation" }
```

or:

```json
{ "ok": false, "error": "..." }
```

The node deliberately strips sensitive upstream `dictation` fields before returning the response to the browser.

## Session helpers

`GET /api/sessions/:id/helpers` returns helper data for the attached session. Read-only sessions return `requiresAttach: true` and empty helper arrays.

For attached sessions the response includes:

- model options from the attached pi RPC runtime (`get_available_models`), with the current model marked from `get_state`
- native pi commands supported by the browser RPC bridge
- prompt-template and extension slash commands discovered by pi RPC `get_commands`
- skill commands discovered by pi RPC `get_commands`

## Model helper options

Model options include:

- `provider`
- `modelId`
- `label`
- `contextWindow`
- `reasoning`
- `selected`
- optional `selectable`
- optional `settingsRef`
- optional `unavailableReason`

When `enabledModels` is configured in `settings.json`, helper options are narrowed to that scoped list order. Exact settings references that do not exist in the current pi RPC runtime may still appear as disabled entries with `settingsRef` and `unavailableReason` so the browser can explain why they cannot be selected.

A model not available in the current pi RPC runtime must not be made selectable; the browser must not issue a model-switch command for a disabled option.

## Native pi commands

The browser still posts composer text to `POST /api/sessions/:id/prompt`. The node parses drafts that start with a supported native pi command and dispatches the mapped RPC command instead of sending a normal LLM prompt.

Supported mappings:

| Slash command | RPC command |
| --- | --- |
| `/new` | `new_session` |
| `/compact [instructions]` | `compact` |
| `/name <name>` | `set_session_name` |
| `/session` | `get_state` + `get_session_stats` |
| `/fork <entry-id>` | `fork` |
| `/clone` | `clone` |
| `/export [file]` | `export_html` |
| `/abort` | `abort` |

Unsupported interactive TUI-only commands such as `/resume`, `/tree`, `/settings`, `/hotkeys`, and `/share` return a clear error.

When `/new`, `/fork`, or `/clone` moves the attached RPC runtime to a session file that has not appeared in `SessionManager.listAll()` yet (for example an empty new session before the first prompt is persisted), the node publishes an attached live session record from RPC state. Once the file appears in the session folder, the normal filesystem snapshot replaces that live projection.

## Important note

The old hub<->node protocol is gone.
The source of truth now stays inside the node process plus local session files.

See `packages/protocol/src/` for the source of truth.

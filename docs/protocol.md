# Protocol

The node serves the browser directly.
A single node may project multiple local harness homes in one UI, starting with OMP and legacy `pi`.
OMP remains the default harness, with legacy `pi` config and CLI aliases retained for migration.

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

- `bootstrap` — includes device list, visible sessions, cached timelines, and commands; HTTP and websocket bootstrap use the same projected tab view and may include `meta.canRestart` when remote restart is supported
- `device.upsert`
- `session.upsert`
- `session.remove`
- `session.snapshot`
- `session.event`
- `command.record`
- `command.result`

## HTTP surfaces

- `GET /api/bootstrap` — browser bootstrap state projected to one visible tab session per project cwd and harness, excluding archived sessions
- `GET /api/sessions` — one visible tab session per project cwd and harness, excluding archived sessions

`SessionRecord` payloads include a `harness` object with:

- `id` — stable harness identifier such as `omp` or `pi`
- `label` — UI-facing harness label such as `OMP` or `pi`
- `GET /api/sessions/:id`
- `GET /api/sessions/:id/helpers`
- `POST /api/sessions/:id/attach`
- `POST /api/sessions/:id/detach`
- `POST /api/sessions/:id/prompt`
- `POST /api/sessions/:id/abort`
- `POST /api/sessions/:id/model`
- `POST /api/sessions/:id/thinking`
- `POST /api/node/restart` — explicit confirmed restart request for the current node process when the runtime supports it

## Node runtime capability

`bootstrap.meta.canRestart` is optional.

- `true` means the current process knows how to relaunch itself on the same port after an explicit restart request
- omitted means remote restart is unavailable for this node process

`POST /api/node/restart` requires explicit confirmation in the request body:

```json
{ "confirmRestart": true }
```

Successful responses return `202 Accepted`:

```json
{ "ok": true, "restarting": true }
```

## Session helpers

`GET /api/sessions/:id/helpers` returns helper data for the attached session. Read-only sessions return `requiresAttach: true` and empty helper arrays.

For attached sessions the response includes:

- model options sourced from `settings.json` model preferences and reconciled against the attached agent RPC runtime (`get_available_models` + `get_state`)
- `thinkingLevels`, the current model's supported reasoning levels using the runtime's own availability rules
- native agent commands supported by the browser RPC bridge
- prompt-template and extension slash commands discovered by agent RPC `get_commands`
- skill commands discovered by agent RPC `get_commands`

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

When `enabledModels` is configured in `settings.json`, helper options are driven by that scoped list order and do not fall back to a generic runtime-supported model list. If there is no scoped list, the configured default provider/model may seed the helper list before any runtime fallback.

Settings references that do not exist in the current agent RPC runtime may still appear as disabled entries with `settingsRef` and `unavailableReason` so the browser can explain why they cannot be selected.

A model not available in the current agent RPC runtime must not be made selectable; the browser must not issue a model-switch command for a disabled option.

## Thinking-level switching

`POST /api/sessions/:id/thinking` accepts:

```json
{ "level": "high" }
```

Allowed levels follow agent RPC mode:

- `off`
- `minimal`
- `low`
- `medium`
- `high`
- `xhigh`

The helpers response only exposes the levels supported by the current attached model. `xhigh` appears only when the current model explicitly supports it.

## Native agent commands

The browser still posts composer text to `POST /api/sessions/:id/prompt`. The node parses drafts that start with a supported native agent command and dispatches the mapped RPC command instead of sending a normal LLM prompt.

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

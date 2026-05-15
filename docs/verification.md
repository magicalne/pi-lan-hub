# Verification

Run the full verification suite with:

```bash
bun run verify
```

Included gates:

- `bun run lint`
- `bun run typecheck`
- `bun run test:unit`
- `bun run test:integration`
- `bun run test:tmux`
- `bun run test:e2e`

## Current priorities

### Unit

Cover:

- protocol fixtures
- shared browser reducer behavior
- project-tab selection and ordering helpers
- label trimming helpers
- browser connection / websocket reconnect behavior
- STT unit coverage for `DictationClient` and `SttRuntime`

### Integration

Cover with real node-server HTTP requests:

- session discovery from seeded session files
- project-tab list/bootstrap projection
- websocket bootstrap parity with HTTP bootstrap projection
- session detail fetch
- API error mapping for not-found vs conflict cases
- attach / detach
- native pi command dispatch through the prompt route (`/compact` at minimum, `/new` when session switching is in scope)
- prompt send
- model switching
- abort
- disk refresh after file updates
- `GET /api/stt/config`
- `POST /api/stt/transcribe`, including upstream error mapping and MIME rejection

### Browser automation

Cover on a phone-sized viewport:

- session drawer and one-tab-per-project behavior
- attach flow
- native pi command helper visibility and insertion
- slash command insertion
- skill insertion
- model switch, including scoped/enabled-model filtering from `pi` settings when applicable
- collapsed prompt trigger and prompt bottom sheet
- explicit attach confirmation before prompting from read-only sessions
- prompt send
- failed prompt keeps the draft and renders an inline prompt-sheet error
- stop button
- reconnecting status after websocket interruption when covered by a deterministic harness
- status bar rendering
- short-viewport prompt-sheet reachability and visible chat-history area
- STT mic button states: enabled, inline disabled reason, insecure-context/file-upload fallback, transcript insertion after upload

Use DOM assertions first.
Use screenshots for visual spot checks and milestone evidence.

### tmux smoke

`bun run test:tmux` remains in the repo for isolated legacy helper verification.
Never run those tests against the user’s normal tmux server.

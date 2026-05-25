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
- project-tab selection and ordering helpers, including per-project+harness grouping
- label trimming helpers
- browser connection / websocket reconnect behavior
- config parsing for neutral `agent*` fields plus legacy `pi*` aliases
- model helper sourcing through the OMP `Settings` API and harness metadata projection

### Integration

Cover with real node-server HTTP requests:

- session discovery from seeded OMP + legacy `pi` session files
- project-tab list/bootstrap projection, including duplicated cwd entries when harnesses differ
- websocket bootstrap parity with HTTP bootstrap projection
- session detail fetch
- API error mapping for not-found vs conflict cases
- restart capability exposure and confirmed restart request handling when a fake lifecycle is injected
- attach / detach
- native agent command dispatch through the prompt route (`/compact` at minimum, `/new` when session switching is in scope)
- prompt send
- model switching with settings-driven model sources
- thinking-level switching through the dedicated session route
- abort
- disk refresh after file updates

### Browser automation

Cover on a phone-sized viewport:

- session drawer and one-tab-per-project+harness behavior, with visible harness labels
- attach flow, including harness-specific confirmation copy
- native agent command helper visibility and insertion
- slash command insertion through the full-screen helper picker
- skill insertion through the full-screen helper picker
- model switch, including settings-driven sourcing from OMP settings and unavailable-entry rendering when applicable
- thinking-level switch through the full-screen picker, including x-high visibility only when the current model supports it
- collapsed prompt trigger and prompt bottom sheet
- explicit attach confirmation before prompting from read-only sessions
- prompt send
- no duplicate visible assistant streaming cards while a prompt is still running
- failed prompt keeps the draft and renders an inline prompt-sheet error
- node-actions entrypoint visibility on mobile when restart is supported
- stop button
- reconnecting status after websocket interruption when covered by a deterministic harness
- status bar rendering
- short-viewport prompt-sheet reachability and visible chat-history area

Use DOM assertions first.
Use screenshots for visual spot checks and milestone evidence.

### tmux smoke

`bun run test:tmux` remains in the repo for isolated legacy helper verification.
Never run those tests against the user’s normal tmux server.

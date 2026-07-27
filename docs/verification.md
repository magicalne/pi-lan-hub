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
- project grouping, runtime-entry selection, and label trimming helpers
- browser connection / websocket reconnect behavior
- config path resolution plus parsing for TOML runtime-catalog fields, neutral `agent*` fields, legacy `pi*` aliases, and `workspaceDir`
- model helper sourcing through the OMP `Settings` API and runtime metadata projection
- project-entry protocol schemas and workspace path validation helpers

### Integration

Cover with real node-server HTTP requests:

- session discovery from seeded OMP + legacy `pi` session files
- project-first bootstrap projection, including one top-level project row per cwd with runtime entries beneath it
- websocket bootstrap parity with HTTP bootstrap projection
- session detail fetch
- project-entry bootstrap for `workspaceDir`, supported runtimes, and grouped recent projects
- project-entry directory browsing within `workspaceDir`
- open existing cwd and reuse the current visible project+runtime entry without changing its control state
- open existing cwd with no prior visible runtime entry and create+attach a new one
- create a new directory and start an attached session there
- invalid path, workspace escape, and duplicate-folder error mapping
- restart capability exposure and confirmed restart request handling when a fake lifecycle is injected
- attach / detach
- native agent command dispatch through the prompt route (`/compact` at minimum, `/new` when session switching is in scope)
- prompt send
- model switching with settings-driven model sources
- thinking-level switching through the dedicated session route
- abort
- legacy JSON config boot compatibility plus TOML config boot with CLI overrides
- disk refresh after file updates

### Browser automation

Cover on a phone-sized viewport:

- project drawer shows one project row when the same cwd has both OMP and pi sessions
- runtime sublist / switcher exposes OMP and pi entries with visible runtime labels
- drawer-level `Open project` action
- empty-state `Open existing project` / `Create new project` actions
- existing-folder flow reuses the visible latest entry for the selected `project + runtime`
- existing-folder flow for an unseen runtime entry creates a new attached session
- new-folder flow creates a directory and lands on the new attached session
- runtime choice remains visible through project-entry flows
- reused existing sessions keep their original attach/read-only safety state
- attach flow, including runtime-specific confirmation copy
- native agent command helper visibility and insertion
- slash command insertion through the full-screen helper picker
- skill insertion through the full-screen helper picker
- model switch, including settings-driven sourcing from OMP settings and unavailable-entry rendering when applicable
- thinking-level switch through the full-screen picker, including x-high visibility only when the current model supports it
- inline composer visibility for attached sessions without a sheet tap
- busy mode switch between `Steer` and `Follow-up` beside the inline composer
- explicit attach confirmation before prompting from read-only sessions
- prompt send
- no duplicate visible assistant streaming cards while a prompt is still running
- failed prompt keeps the draft and renders an inline composer error
- node-actions entrypoint visibility on mobile when restart is supported
- stop button
- reconnecting status after websocket interruption when covered by a deterministic harness
- status bar rendering
- short-viewport composer reachability and visible chat-history area
- no page-level horizontal scrolling during project-entry flows

Use DOM assertions first.
Use screenshots for visual spot checks and milestone evidence.

### tmux smoke

`bun run test:tmux` remains in the repo for isolated legacy helper verification.
Never run those tests against the user’s normal tmux server.

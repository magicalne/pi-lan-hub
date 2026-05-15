---
name: node-hub-ui-testing
description: Verify new pi-lan-hub features across the node, hub, and web UI. Use when a change touches the extension bridge, hub/node flows, tmux behavior, protocol schemas, demo fixtures, or mobile UX.
compatibility: Bun workspace; tmux required for tmux smoke tests; Playwright Chromium required for UI e2e.
---

# Node / Hub / UI Testing

Use this skill when you add or change a feature and need to prove it works end-to-end in `pi-lan-hub`.

If the user passed arguments after `/skill:node-hub-ui-testing`, treat them as the feature or bug summary and build the test plan around that scope.

## Read first

Before choosing tests, read:

1. `AGENTS.md`
2. `PLAN.md`
   - verification strategy
   - UI spec
   - delivery phase / acceptance criteria relevant to the change
3. `docs/verification.md`
4. area-specific code and tests you are touching

## Repo invariants to preserve

- Use **Bun only**
- Never use `npm` or `pnpm`
- Do **not** run tmux smoke tests against the user’s normal tmux server
- Prefer DOM assertions over screenshot-only checks for UI verification
- Structured extension data is the source of truth for session semantics
- tmux is the source of truth for terminal visual state
- Queue counts in v1 are best-effort

## Step 1: Build a verification matrix

Map the change to the surfaces it affects.

### Protocol / shared state changes

Update and verify:

- `packages/protocol/src/*`
- `packages/shared/src/*`
- `tests/fixtures/protocol/*`
- `tests/unit/*`

Run:

```bash
bun run test:unit
```

### Hub / node / extension bridge changes

Update and verify:

- `apps/hub/src/*`
- `apps/node/src/*`
- `extensions/pi-lan-hub.ts`
- `tests/integration/*`

Run:

```bash
bun run test:integration
```

### tmux behavior changes

Update and verify:

- `apps/node/src/tmux.ts`
- tmux-related hub/node flows
- `tests/tmux/*`

Run:

```bash
bun run test:tmux
```

### Web UI / mobile UX changes

Update and verify:

- `apps/web/src/*`
- demo states / fixtures that drive the UI
- `tests/e2e/*`

Run:

```bash
bun run test:e2e
```

## Step 2: Do targeted checks first

Run the smallest relevant checks before full verification.

Typical progression:

```bash
bun run typecheck
bun run test:unit
bun run test:integration
bun run test:tmux
bun run test:e2e
```

If only one surface changed, start there first.

Examples:

- protocol-only change → `bun run test:unit`
- node routing / command dispatch change → `bun run test:integration`
- tmux discovery / paste change → `bun run test:tmux`
- mobile layout / composer change → `bun run test:e2e`

## Step 3: Update automated coverage with the feature

When you change behavior, add or update tests in the same change.

### For node / hub features

Prefer integration tests that cover:

- node startup and reconnect
- hub registration and session visibility
- command dispatch and error handling
- legacy pane attach behavior
- degraded / fallback behavior

### For UI features

Prefer deterministic checks over screenshots:

- add or keep stable `data-testid` hooks
- assert text, button states, tab visibility, dialogs, and scroll behavior via DOM
- update demo state if the UI needs new states to be testable

### For tmux features

Use an isolated socket/server only, for example:

```bash
tmux -L pi-lan-hub-test -f /dev/null new-session ...
```

Never point smoke tests at the user’s normal tmux server.

## Step 4: Run a manual end-to-end smoke when needed

Use this when a feature spans node, hub, and UI together.

### Start the services

```bash
bun run dev:hub
bun run dev:node
```

Open the browser using the tokenized hub URL printed by the hub, for example:

```text
http://localhost:8347/<ADMIN_TOKEN>
```

### Manual smoke checklist

1. open the hub on a phone-sized viewport
2. confirm the session list is readable with no horizontal scrolling
3. start or connect a real `pi` session in tmux
4. confirm the session appears automatically
5. open the session detail view
6. verify `Timeline`, `Terminal`, and `Details` tabs
7. verify the composer transport label and status banners
8. send a normal prompt if idle
9. send `Steer` / `Follow-up` if busy
10. if fallback applies, verify the warning / confirmation UX
11. if terminal behavior changed, verify the snapshot or polling mirror

See [references/manual-smoke.md](references/manual-smoke.md) for a fuller checklist.

## Step 5: Finish with full repo verification

Before declaring the feature done, run:

```bash
bun run verify
```

This must pass cleanly.

## Step 6: Record what was verified

In your final response or change summary, report:

- what changed
- which tests were added or updated
- which commands were run
- whether manual smoke was performed
- any known limits or best-effort areas

## Quick decision guide

- **Changed schema, envelopes, reducers, fixtures?** → unit tests
- **Changed node startup, bridge, prompt routing, persistence, or hub API?** → integration tests
- **Changed tmux discovery, capture, or fallback paste?** → tmux smoke tests
- **Changed layout, auth UX, tabs, composer, dialogs, or mobile behavior?** → e2e + DOM assertions
- **Changed multiple surfaces?** → targeted tests first, then `bun run verify`

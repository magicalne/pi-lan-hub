# Manual smoke checklist

Use this checklist when a feature spans the node, hub, and web UI together.

## Service startup

- start hub with `bun run dev:hub`
- start node with `bun run dev:node`
- confirm the hub prints a tokenized local URL like `http://localhost:8347/<ADMIN_TOKEN>`
- open the URL in a mobile-sized browser viewport

## Session visibility

- confirm device groups render
- confirm session cards are compact and readable on phone width
- confirm no core screen has horizontal scrolling
- confirm sign-out is visible and usable

## Live structured session checks

With a real `pi` session in tmux:

- session appears automatically in the hub
- selecting the session opens detail view cleanly
- timeline opens near the latest activity
- streaming assistant text updates without breaking layout
- status and capability badges look correct
- `Details` tab shows expected metadata

## Prompting checks

When idle:

- `Normal` prompt can be sent
- success or failure feedback is visible

When busy:

- `Steer` works
- `Follow-up` works
- invalid normal-send behavior is blocked or explained

## Terminal / tmux checks

- `Terminal` tab shows a snapshot or polling mirror
- refresh works when supported
- if tmux fallback is available, warning text is explicit before send
- fallback confirmation is reachable and usable on mobile

## Legacy pane checks

- legacy attach dialog opens
- pane list loads
- attaching a pane creates a visible legacy session
- terminal snapshot appears for the legacy session
- fallback prompt path is clearly marked as degraded

## Recovery / auth checks

- browser reconnect recovers state after refresh
- sign-out clears local auth state and returns to `/`
- tokenized path entry works: `/<ADMIN_TOKEN>`

## Evidence to capture

Prefer concise textual evidence:

- commands run
- tests that passed
- DOM assertions performed
- any warnings, degraded cases, or best-effort areas

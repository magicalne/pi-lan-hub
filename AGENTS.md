# AGENTS.md

## Purpose

`pi-lan-hub` is now a **node-only**, LAN-first, mobile-friendly control surface for local agent sessions on a single Mac.

Run one node on each Mac you care about.
There is **no central hub server** anymore.
Each node serves its own API + web UI and reads the local session folders for the configured runtime set.
Current runtime support is OMP and legacy `pi` only; Codex / Claude Code remain future extension points.
A single node may browse both local runtime homes on the same Mac under one project-first UI.
Attachments and prompt control must use the selected runtime session's own RPC runtime.

## Read this first

Before making non-trivial changes, read:

1. `AGENTS.md` (this file)
2. `PLAN.md`
3. `docs/ui.md`
4. `docs/verification.md`

If implementation decisions drift from the plan, update the docs in the same change.

## Mandatory toolchain

- Use **Bun only** for this repo.
- Never use `npm`.
- Never use `pnpm`.
- Use `bun install` for dependencies.
- Use `bun run ...` for repo scripts.

## Core architecture invariants

Keep these rules unless the plan is intentionally revised:

- Topology: **one node per Mac**, no hub.
- Runtime model: one node may project both configured OMP and legacy `pi` session catalogs, but control must stay scoped to the selected session's runtime/home.
- Project identity: one visible project per canonical cwd, with runtime-specific OMP / pi entries beneath it.
- Primary read paths: local harness session folders, defaulting to `~/.omp/agent/sessions/` plus legacy `~/.pi/agent/sessions/`, read via official session APIs and JSONL parsing only.
- Primary control path: node-owned harness RPC subprocesses, default `omp --mode rpc` for OMP sessions and `pi --mode rpc` for legacy `pi` sessions, attached explicitly for control.
- Project-entry browse/create flows are scoped to configured `workspaceDir` on that node.
- Do **not** write to agent session JSONL files directly.
- Persisted session JSONL is the source of truth for saved history and metadata.
- RPC events from the attached agent subprocess are the source of truth for live state only while a session is attached.
- Keep LAN usage simple; there is no admin-token flow in v1.

## Non-negotiable implementation rules

- Do **not** write to agent session JSONL files.
- Remote prompting must use the configured agent RPC command, not direct JSONL writes.
- Project-entry browse/create requests must stay inside configured `workspaceDir`.
- Read-only vs attached state must be obvious in the UI before a prompt is sent.
- Any takeover risk must be surfaced plainly in the UI.
- Keep the node server small and direct; do not reintroduce hub-style aggregation layers.
- Prefer neutral `agent*` config/CLI naming in code and docs; keep legacy `pi*` names only as transition aliases where compatibility requires them.

## UI change workflow

Before making any UI/UX change, update the PRD/spec docs first so implementation follows an explicit written decision.

At minimum for UI work, update the relevant product docs before or alongside the code change:

- `PLAN.md`
- `docs/ui.md`
- any other affected spec/protocol/deployment docs

Do not treat the UI as the place where product decisions are invented first.
Document the intended behavior in the PRD/spec, then implement the UI to match.

## UI rules

The UI should remain:

- mobile-first
- dark mode by default
- compact, readable, and touch-friendly
- focused on quick session selection and safe prompting

Important UX expectations:

- left sidebar of project rows
- exactly one visible project row per canonical cwd
- each project row exposes runtime-specific OMP / pi entries beneath it
- choose the most recently created **non-archived** session for each project+runtime entry
- hide archived sessions from the project list entirely
- active runtime entries tinted purple, inactive runtime entries gray
- active projects first, then sort by the newest visible runtime-session creation time
- drawer-level `Open project` entrypoint plus empty-state `Open existing project` / `Create new project` actions
- project entry uses a full-screen mobile sheet and makes it explicit that folder selection happens on the node machine
- existing-folder project entry reuses the current visible `project + runtime` entry when present; otherwise it creates and auto-attaches a new runtime session there
- new-project v1 is directory creation plus session start only
- chat history as the main surface
- markdown rendering with readable code blocks
- user messages visually distinct from assistant/tool/system entries
- sticky bottom prompt composer for attached sessions
- helper affordances for stop, model switch, slash commands, and skills
- dense, low-profile status bar at the bottom
- no horizontal scrolling on core mobile screens

## Verification rules

Verification is part of implementation, not a final cleanup step.

Expected root commands:

- `bun run lint`
- `bun run typecheck`
- `bun run test:unit`
- `bun run test:integration`
- `bun run test:tmux`
- `bun run test:e2e`
- `bun run verify`

When touching specific areas:
- protocol/state changes -> update schemas, fixtures, and unit tests
- node/session-folder/RPC/project-entry flows -> update integration tests
- UI changes -> update browser tests and mobile-oriented fixture/demo behavior
- tmux helpers -> keep isolated tmux smoke tests on a dedicated socket only

## Browser automation guidance

For UI verification:

- prefer DOM-based assertions over screenshot-only checks
- use screenshots for visual spot checks or milestone evidence
- keep stable `data-testid` hooks on critical UI elements
- keep deterministic fixture/demo states for browser automation

The project skill `node-hub-ui-testing` remains appropriate for node + UI verification even after the hub removal.

## Legacy tmux safety rules

- Never run tmux smoke tests against the user’s normal tmux server.
- Use a dedicated test socket/server, e.g. `tmux -L pi-lan-hub-test -f /dev/null ...`.
- Clean up test sessions and sockets after tests finish.
- tmux is legacy utility surface only, not the main UX.

## OMP / agent runtime integration notes

When working on agent runtime integration, read the installed OMP docs referenced in `PLAN.md`, especially the RPC, session, SDK, model, and skills docs.

Key assumptions in the current architecture:

- `SessionManager.listAll()` and `SessionManager.open()` enumerate and read local sessions
- `omp --mode rpc --session <file>` is the default headless control path; legacy environments may override the command explicitly
- RPC commands `prompt`, `steer`, `follow_up`, `abort`, and `set_model` are the intended control APIs
- live RPC events drive attached-session state
- model helper sourcing uses the OMP `Settings` API

## Keep these files in sync

When they exist, keep these aligned with code changes:

- `PLAN.md`
- `AGENTS.md`
- `docs/ui.md`
- `docs/verification.md`
- `docs/protocol.md`
- `docs/deployment.md`
- protocol fixtures under `tests/fixtures/`

If a change affects architecture, UX, or verification strategy, update the docs in the same change.

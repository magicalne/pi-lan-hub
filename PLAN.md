# PLAN.md

## 1. Project summary

`pi-lan-hub` is now a **node-only** LAN control surface for `pi` sessions.

Run a node on each Mac.
Open that node in the browser.
Browse the local session folder, attach to a session when you want control, and send prompts through `pi --mode rpc`, which runs the same coding-agent control layer used by terminal integrations.

There is **no central hub server** anymore.

## 2. Final architecture decision

### Chosen topology

- one **node server** per Mac
- no hub
- no browser auth token in v1
- LAN-only / trusted-network usage

### Why

The extra hub layer was unnecessary for the actual workflow.
The useful part of the product is already local on each Mac:

- session history is in `~/.pi/agent/sessions/`
- control is available through `pi --mode rpc`
- the browser only needs one node at a time to read and control those sessions

Removing the hub reduces:

- routing complexity
- auth/token complexity
- duplicated state
- persistence/cache code
- deployment steps

## 3. Core architecture

```text
Phone / Browser
        |
        | HTTP + WebSocket
        v
+-----------------------------+
|          pi-node            |
|-----------------------------|
| session reader              |
| - SessionManager.listAll()  |
| - SessionManager.open()     |
| - filesystem polling        |
|-----------------------------|
| session controller          |
| - pi --mode rpc subprocess |
| - explicit attach/detach    |
| - prompt / steer / follow_up |
| - abort / setModel          |
+-----------------------------+
```

### Source of truth

- persisted history and metadata: local session JSONL files, read through `SessionManager`
- live attached state: RPC events from the node-owned `pi --mode rpc` subprocess
- after RPC session-changing commands such as `/new`, an attached live session projection may be shown before the empty session file is visible in `SessionManager.listAll()`; persisted JSONL replaces it once available
- browser state: cache only

### Non-negotiable rule

Do **not** write to `pi` session JSONL files directly.

## 4. Goals

### v1 goals

1. Read all local `pi` sessions on the Mac.
2. Show one visible tab per project cwd, using the most recently created non-archived session.
3. Let the user explicitly attach to a session for control.
4. Send prompts through pi RPC mode with:
   - `normal`
   - `steer`
   - `followUp`
5. Stop the current agent loop from the web UI.
6. Switch models and thinking levels from the web UI for attached sessions.
7. Expose native pi slash commands, prompt-template slash commands, extension commands, and skills as composer helpers.
8. Support optional voice prompting through the local `dictation` service, inserting the transcript into the composer without auto-send.
9. Keep the UI comfortably usable on mobile.
10. Let trusted-LAN users request a node restart from the web UI when the node is running from the CLI or launcher entrypoint.

### Non-goals for v1

1. Cross-Mac aggregation in one server process.
2. Hub/node routing.
3. Token-based browser auth.
4. Terminal mirroring as a primary surface.
5. Direct writes to session JSONL.

## 5. `pi` capabilities used

Validated against the installed `pi` docs:

- `SessionManager.listAll()` and `SessionManager.open()` for reading saved sessions
- `pi --mode rpc --session <file>` for explicit control attachment
- RPC `prompt`, `steer`, and `follow_up` commands
- RPC `abort` for stop
- RPC `set_model` for model switching
- RPC `set_thinking_level` for reasoning-depth switching
- RPC `get_available_models` plus `get_state` for the model/thinking helper list
- RPC `get_session_stats` for dense status-bar data
- RPC `get_commands` for extension commands, prompt templates, and skills
- Native RPC command mapping for browser-entered pi slash commands:
  - `/new` -> `new_session`
  - `/compact [instructions]` -> `compact`
  - `/name <name>` -> `set_session_name`
  - `/session` -> `get_state` + `get_session_stats`
  - `/fork <entry-id>` -> `fork`
  - `/clone` -> `clone`
  - `/export [file]` -> `export_html`
  - `/abort` -> `abort`

## 6. Node server responsibilities

The node server owns both the API and the web UI.

### Read path

- scan `~/.pi/agent/sessions/`
- open each session with `SessionManager`
- derive timeline, model, thinking level, token usage, preview text, and metadata
- keep polling for updates

### Control path

- attach to a saved session only when the user asks
- keep RPC subprocess/controller state per attached session
- stream live message/tool updates to the browser over WebSocket
- allow:
  - attach
  - detach
  - prompt
  - abort
  - set model
  - set thinking level
  - restart the current node process when started from the CLI or launcher entrypoint

## 7. Browser API

### HTTP

- `GET /api/health`
- `GET /api/bootstrap` - browser bootstrap projected to one non-archived session tab per project cwd
- `GET /api/sessions` - project-tab list only, one non-archived session per project cwd
- `GET /api/sessions/:id`
- `GET /api/sessions/:id/helpers` - includes models, supported thinking levels, native pi commands, prompt-template / extension slash commands, and skills for attached sessions
- `POST /api/sessions/:id/attach`
- `POST /api/sessions/:id/detach`
- `POST /api/sessions/:id/prompt` - sends normal / steer / follow-up prompts, or dispatches supported native pi slash commands when the text starts with one
- `POST /api/sessions/:id/abort`
- `POST /api/sessions/:id/model`
- `POST /api/sessions/:id/thinking`
- `POST /api/node/restart` - restart the current node process after explicit confirmation when the runtime supports it
- `GET /api/stt/config`
- `POST /api/stt/transcribe`

### WebSocket

- `GET /ws/browser`
- sends bootstrap on connect, including optional STT capability snapshot when configured
- pushes session snapshots, session updates, session events, and command results

## 8. Data model

### Session record

A session record should include at least:

- session identity and file path
- cwd and project name
- session name
- model and thinking level
- read-only vs attached state
- live busy state
- token/cost/context metrics for the status bar
- preview text
- warnings

### Session helpers

For attached sessions expose:

- settings-driven model choices reconciled against the current RPC runtime
- supported thinking levels for the current attached model, following pi's own reasoning-level availability rules
- native pi commands supported by RPC mode (`/new`, `/compact`, `/name`, `/session`, `/fork`, `/clone`, `/export`, `/abort`)
- prompt-template slash commands and extension commands discovered by `get_commands`
- skills

## 9. UI spec

### Main layout

#### Desktop / tablet

- left sidebar = session tabs
- main pane = chat history + composer + status bar

#### Mobile

- left sidebar becomes a drawer
- chat history remains the main surface
- composer is collapsed by default and opens as a bottom sheet when needed
- read-only sessions show an `Attach to prompt` action before any prompt box is available
- no horizontal scrolling on core screens

### Session tabs

Rules:

- use project name as the main tab label
- collapse multiple sessions from the same project cwd into one tab
- choose the most recently created non-archived session for that tab
- archived sessions do not appear in the tab list
- trim long names to a fixed width
- active tabs are purple
- inactive tabs are gray
- active tabs first
- then sort by `createdAt` descending

### Chat history

Rules:

- this is the main surface
- show multiple roles: user, assistant, tool, system/status
- render markdown
- render fenced code blocks readably
- user messages must be visually distinct
- scroll to bottom when switching tabs

### Prompt composer

Rules:

- mobile defaults to a collapsed bottom prompt trigger so chat review stays primary
- a compact node-actions entrypoint should expose restart when the runtime supports it; restart must require explicit confirmation and rely on browser reconnect after the brief restart gap
- attached sessions open a bottom command sheet with a multiline input
- desktop/tablet may keep the same command sheet interaction or present it as a larger composer surface
- `Send` button must stay reachable in short mobile viewports
- mode switcher for `Normal`, `Steer`, `Follow-up`
- helper UI for:
  - stop current loop
  - switch model
  - switch thinking level
  - native pi slash commands
  - prompt-template / extension slash commands
  - skills
  - voice prompt upload / recording when STT is configured
- helper pickers for model, thinking, slash commands, and skills should use dedicated large-selection surfaces rather than cramped inline lists
- read-only state must be obvious before send
- on plain LAN HTTP from phones, in-page browser mic capture may be unavailable; the UI must explain the browser-managed audio-upload fallback inline instead of pretending recording stays inside the page
- read-only sessions require an explicit attach confirmation that explains RPC control / takeover risk

### Status bar

Rules:

- fixed at the bottom under the composer
- small, dense, information-rich text
- show useful session data such as:
  - cwd / branch
  - token totals
  - context usage / remaining
  - model
  - thinking level
  - queue counts
  - control state

## 10. Security / exposure

v1 is intentionally simple:

- no admin-token browser auth
- node is expected to run on a trusted LAN
- private-IP-only restriction may remain enabled by default

Important rule:

- the UI must still make attach/takeover implications clear before prompting

## 11. Verification strategy

Verification is mandatory.

### Required commands

- `bun run lint`
- `bun run typecheck`
- `bun run test:unit`
- `bun run test:integration`
- `bun run test:tmux`
- `bun run test:e2e`
- `bun run verify`

### What to verify

#### Unit

- protocol fixtures
- shared browser state reducer
- project-tab selection, ordering, and label trimming helpers

#### Integration

- real node server requests over HTTP
- session discovery from seeded session files
- attach / detach
- prompt dispatch
- model switching
- abort
- disk refresh after session-file changes

#### Browser / e2e

- mobile layout
- session drawer/tabs with one visible tab per project
- attach flow
- native pi command helper insertion and dispatch (`/compact`, `/new`)
- slash command helper insertion
- skill helper insertion
- model switching
- thinking-level switching
- prompt send
- stop button
- status bar visibility and density

#### tmux smoke

tmux is no longer a primary product surface, but isolated smoke tests remain for legacy helper coverage.
Never point them at the user’s normal tmux server.

## 12. Delivery status

### Step 1 — inspect repo and current architecture

- status: done

### Step 2 — collapse hub + node into node-only server APIs

- status: done

### Step 3 — redesign UI around tabs, chat, composer, and status bar

- status: done in code, verify with browser automation

### Step 4 — remove hub/auth leftovers and update docs/tests

- status: done in code, verify all references are removed

### Step 5 — full verification

- status: required before sign-off

## 13. References

Installed `pi` docs already used by this plan:

- `docs/rpc.md`
- `docs/sdk.md` (for `SessionManager` read-path APIs)
- `docs/session.md`
- `docs/skills.md`
- `docs/models.md`

The node should stay close to those official APIs rather than inventing custom session semantics.

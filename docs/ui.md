# UI

The UI is mobile-first, dark by default, and built around a single node. The mobile experience is review-first: the chat timeline gets the screen, while prompting appears only when the user explicitly opens the bottom command sheet.

In-product wording should stay mostly runtime-neutral (`agent`, `session`, `RPC`, `command`). Runtime labels such as `OMP` and `pi` should appear as explicit metadata in the project drawer, selected-session chrome, status bar, and attach/prompt safety copy. Current runtime support is OMP and legacy `pi` only; other runtimes remain future extension points.

## Primary surfaces

- project drawer / desktop sidebar of project rows with runtime entries
- project-entry sheet for opening existing folders or creating a new project folder
- chat history as the main pane
- collapsed bottom prompt trigger for mobile review mode
- prompt bottom sheet for attached sessions
- dense bottom status bar
- compact node-actions entrypoint for device-level actions such as restart

## Project drawer

Rules:

- use project name as the main label
- show exactly one project row per canonical cwd
- expose OMP and `pi` runtime entries beneath each project row
- choose the most recently created non-archived session for each project+runtime entry
- keep runtime labels visible so same-project OMP / pi entries remain distinguishable
- hide archived sessions from the drawer entirely
- trim long names
- active runtime entries are purple
- inactive runtime entries are gray
- active projects sort first
- then sort projects by the newest visible runtime-session creation time
## Project entry

Rules:

- the drawer header exposes `Open project`
- when no visible runtime session is selected, the empty state exposes `Open existing project` and `Create new project`
- project entry uses a full-screen mobile sheet (desktop may render it as a large panel/dialog)
- folder browsing and directory creation stay inside configured `workspaceDir`
- copy must say the selected folder is on the node machine
- runtime selection must remain visible before opening or creating a session
- recent projects are grouped by project, with runtime-specific OMP / pi shortcuts
- opening an existing folder with a visible `project + runtime` entry switches directly to that runtime session and preserves its attached/read-only state
- opening an existing folder without a prior visible runtime entry creates a new saved session there and auto-attaches
- creating a new folder creates the directory only, then starts a fresh attached session there
- success returns the user to the normal chat surface with the correct project row and runtime entry selected

## Chat history

Rules:

- render mixed user / assistant / tool / system entries
- render markdown
- render code blocks readably
- user messages must look distinct
- tool entries should be compact and expandable where possible
- assistant partial streaming placeholders should not fan out into multiple visible cards while a turn is still in progress; live progress should rely on tool/status surfaces, then show the final assistant turn once it completes
- thinking blocks should be labeled clearly as `Thinking`
- system/status entries should be low-profile inline events
- scroll to the bottom when opening another session tab

## Composer

Rules:

- on mobile, keep the composer collapsed by default so message review remains comfortable
- open prompting in a bottom sheet from the `+ New prompt`, `Steer agent`, or `Attach to prompt` action
- expose a separate node-actions sheet for device-level actions so restart is reachable from a phone without terminal access
- keep the send action reachable in the sheet, including on short mobile viewports
- support prompt send with `Normal`, `Steer`, and `Follow-up`
- expose helpers for stop, model switch, thinking-level switch, native agent slash commands, prompt-template / extension slash commands, and skills inside the prompt sheet
- native command choices should include supported RPC-backed agent commands such as `/new`, `/compact`, `/name`, `/session`, `/fork`, `/clone`, `/export`, and `/abort`
- drafts that start with a supported native command should execute the mapped agent RPC command instead of being sent as normal prompt text
- unsupported interactive TUI commands such as `/resume`, `/tree`, `/settings`, `/hotkeys`, and `/share` should fail with clear copy instead of silently prompting the model
- failed prompt, stop, detach, or model-switch actions in the prompt sheet must keep the current draft intact and show the error inline instead of silently clearing the composer
- model choices should be sourced from `settings.json` model preferences (`enabledModels`, or the configured default model when no scoped list exists)
- model choices exposed by the current agent RPC runtime should be reconciled against the settings list; settings entries that are unavailable at runtime must remain visible but not selectable
- thinking-level choices should follow the runtime's own availability rules for the current model, including x-high only when the model explicitly supports it
- model switching should open a dedicated large-selection surface instead of a cramped inline helper list; on mobile this should expand to a full-screen picker with large touch targets and clear unavailable reasons
- slash commands and skills should use the same full-screen picker pattern as model and thinking selection instead of inline dropdown blocks
- make read-only vs attached state obvious before sending

## Attach / takeover safety

Rules:

- read-only sessions use an `Attach to prompt` bottom action rather than an editable prompt box
- attaching requires an explicit confirmation sheet that explains the selected harness RPC control path and takeover risk
- attached sessions can open the prompt sheet directly
- busy sessions expose `Stop` and default prompt mode toward `Steer`

## Status bar

Rules:

- low-profile, dense, smaller text
- render as a single compact line, not stacked multi-line rows
- show useful session details such as cwd, branch, harness, token totals, context usage, model, thinking level, queue counts, and control state
- thinking level should remain visible in the compact status line so the current reasoning depth is obvious after switching
- the status line may truncate visually, but it must not create page-level horizontal scrolling

## Mobile behavior

- session sidebar becomes a drawer
- project entry becomes a full-screen sheet from the drawer or empty state
- prompt composer becomes a bottom sheet
- the default state prioritizes reading session messages
- no core-screen horizontal scrolling
- chat history must retain visible reading space even when the prompt sheet is open
- touch targets remain comfortable
- reconnect state should be visible after node/websocket interruption and recover automatically without requiring a manual page refresh
- when remote restart is supported, the UI should expose an explicit restart confirmation sheet and let the automatic reconnect path recover the session list after the brief downtime
- conversation-strip is hidden on mobile (the app header carries project identity); it remains on desktop for in-pane cwd/branch context
- prefer DOM-verifiable structure over screenshot-only styling assertions

Implementation lives in `apps/web/src/`.

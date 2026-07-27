# UI

The UI is mobile-first, dark by default, and built around a single node. The mobile experience is review-first: the chat timeline gets the screen, while prompting appears only when the user explicitly opens the bottom command sheet.

Visual identity and density follow `docs/prd/08-visual-identity-and-density.md`: flat surfaces, one solid violet accent (never gradients), 14px base type, hairline borders, no kickers/blur/pill stacks. Copy and interaction fixes follow `docs/prd/09-ux-clarity-and-copy.md`: no meta copy describing the UI, no duplicated command text, safety copy stays explicit.

In-product wording should stay mostly runtime-neutral (`agent`, `session`, `RPC`, `command`). Runtime labels such as `OMP` and `pi` should appear as explicit metadata in the project drawer, selected-session chrome, status bar, and attach/prompt safety copy. Current runtime support is OMP and legacy `pi` only; other runtimes remain future extension points.

## Primary surfaces

- project drawer / desktop sidebar of project rows with runtime entries
- project-entry sheet for opening existing folders or creating a new project folder
- chat history as the main pane
- inline prompt composer docked under the chat for attached sessions
- dense bottom status bar
- compact node-actions entrypoint for device-level actions such as restart

## Project drawer

Rules:

- use project name as the main label
- no subtitle sentences or sorting kickers above the project list
- show exactly one project row per canonical cwd
- expose OMP and `pi` runtime entries beneath each project row
- choose the most recently created non-archived session for each project+runtime entry
- keep runtime labels visible so same-project OMP / pi entries remain distinguishable
- hide archived sessions from the drawer entirely
- trim long names
- state renders as a small colored dot + plain text, not filled pills
- active runtime entries use the violet accent (dot + selected wash + left rail)
- inactive runtime entries are gray
- active projects sort first
- then sort projects by the newest visible runtime-session creation time
- recent-project rows give the runtime label its own gap; never collide with session names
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
- user messages must look distinct: right-aligned flat accent-wash bubble
- assistant messages render flush-left without card chrome; spacing separates turns
- tool entries should be compact one-line rows, expandable where possible
- assistant partial streaming placeholders should not fan out into multiple visible cards while a turn is still in progress; live progress should rely on tool/status surfaces, then show the final assistant turn once it completes
- thinking blocks should be labeled clearly as `Thinking`
- system/status entries should be low-profile inline events
- scroll to the bottom when opening another session tab

## Composer

Rules (per `docs/prd/10-inline-prompt-composer.md`):

- attached sessions render a persistent inline composer in the bottom dock; there is no prompt bottom sheet
- the composer input is a growing textarea (1–4 rows) with a state-aware placeholder; `Enter` sends, `Shift+Enter` inserts a newline
- idle agents show no mode UI: send always dispatches `Normal`
- busy agents show a segmented `Steer | Follow-up` switch above the input (default `Steer`) and a stop button beside Send
- a compact chip row above the input exposes `/ Commands`, `Skills`, the current model, the current thinking level, and `Detach`
- expose a separate node-actions sheet for device-level actions so restart is reachable from a phone without terminal access
- keep the send action reachable, including on short mobile viewports
- native command choices should include supported RPC-backed agent commands such as `/new`, `/compact`, `/name`, `/session`, `/fork`, `/clone`, `/export`, and `/abort`
- drafts that start with a supported native command should execute the mapped agent RPC command instead of being sent as normal prompt text
- unsupported interactive TUI commands such as `/resume`, `/tree`, `/settings`, `/hotkeys`, and `/share` should fail with clear copy instead of silently prompting the model
- the draft persists while composing and across streaming-state flips; it clears only after a successful send or a session switch
- failed prompt, stop, detach, or model-switch actions must keep the current draft intact and show an inline `composer-error` instead of silently clearing the composer
- helper insertions land in the inline draft and return focus to the input
- model choices should be sourced from `settings.json` model preferences (`enabledModels`, or the configured default model when no scoped list exists)
- model choices exposed by the current agent RPC runtime should be reconciled against the settings list; settings entries that are unavailable at runtime must remain visible but not selectable
- thinking-level choices should follow the runtime's own availability rules for the current model, including x-high only when the model explicitly supports it
- model switching should open a dedicated large-selection surface instead of a cramped inline helper list; on mobile this should expand to a full-screen picker with large touch targets and clear unavailable reasons
- slash commands and skills should use the same full-screen picker pattern as model and thinking selection instead of inline dropdown blocks
- picker rows render a command title once; the insert text appears as dim mono only when it differs
- picker kind labels (`NATIVE`, `SLASH`) are plain dim text, not filled badges
- picker descriptions are short user-facing lines; never meta copy describing the UI itself
- make read-only vs attached state obvious before sending

## Attach / takeover safety

Rules:

- read-only sessions use an `Attach to prompt` bottom action rather than an editable prompt box; the attach CTA itself carries the read-only warning (amber accent) instead of a separate warning strip
- attaching requires an explicit confirmation sheet that explains the selected harness RPC control path and takeover risk; safety copy stays explicit and complete
- attached sessions can prompt directly from the inline composer
- busy sessions expose `Stop` and default prompt mode toward `Steer`

## Status bar

Rules:

- low-profile, dense, smaller text (11px mono)
- render as a single compact line, not stacked multi-line rows
- show useful session details such as cwd, branch, harness, token totals, context usage, model, thinking level, queue counts, and control state
- thinking level should remain visible in the compact status line so the current reasoning depth is obvious after switching
- on narrow viewports, token counts and timestamps collapse visually (full text stays in DOM and `title`), and remaining segments shrink with per-segment ellipsis in priority order — project path first, model last — so the line never truncates to mid-word gibberish
- the status line may truncate visually, but it must not create page-level horizontal scrolling

## Mobile behavior

- session sidebar becomes a drawer
- project entry becomes a full-screen sheet from the drawer or empty state
- the prompt composer stays inline at the bottom of the chat on every viewport
- the default state prioritizes reading session messages
- no core-screen horizontal scrolling
- opening the on-screen keyboard (a height-only viewport change) must never close the session drawer, blur the focused search input, or reset its draft; only width changes (rotation, window resize) may re-evaluate the drawer breakpoint
- chat history must retain visible reading space while the inline composer is focused, including with the on-screen keyboard
- touch targets remain comfortable
- reconnect state should be visible after node/websocket interruption and recover automatically without requiring a manual page refresh
- when remote restart is supported, the UI should expose an explicit restart confirmation sheet and let the automatic reconnect path recover the session list after the brief downtime
- conversation-strip is hidden on mobile (the app header carries project identity); it remains on desktop for in-pane cwd/branch context
- prefer DOM-verifiable structure over screenshot-only styling assertions

Implementation lives in `apps/web/src/`.

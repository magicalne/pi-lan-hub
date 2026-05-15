# UI

The UI is mobile-first, dark by default, and built around a single node. The mobile experience is review-first: the chat timeline gets the screen, while prompting appears only when the user explicitly opens the bottom command sheet.

## Primary surfaces

- session drawer / desktop sidebar of project tabs
- chat history as the main pane
- collapsed bottom prompt trigger for mobile review mode
- prompt bottom sheet for attached sessions
- dense bottom status bar

## Session tabs

Rules:

- use project name as the main label
- show exactly one tab per project cwd
- choose the most recently created non-archived session for that project tab
- hide archived sessions from the tab list entirely
- trim long names
- active tabs are purple
- inactive tabs are gray
- active tabs sort first
- then sort by session creation time

## Chat history

Rules:

- render mixed user / assistant / tool / system entries
- render markdown
- render code blocks readably
- user messages must look distinct
- tool entries should be compact and expandable where possible
- system/status entries should be low-profile inline events
- scroll to the bottom when opening another session tab

## Composer

Rules:

- on mobile, keep the composer collapsed by default so message review remains comfortable
- open prompting in a bottom sheet from the `+ New prompt`, `Steer agent`, or `Attach to prompt` action
- keep the send action reachable in the sheet, including on short mobile viewports
- support prompt send with `Normal`, `Steer`, and `Follow-up`
- expose helpers for stop, model switch, native pi slash commands, prompt-template / extension slash commands, skills, and voice input when STT is configured inside the prompt sheet
- native command choices should include supported RPC-backed pi commands such as `/new`, `/compact`, `/name`, `/session`, `/fork`, `/clone`, `/export`, and `/abort`
- drafts that start with a supported native command should execute the mapped pi RPC command instead of being sent as normal prompt text
- unsupported interactive TUI commands such as `/resume`, `/tree`, `/settings`, `/hotkeys`, and `/share` should fail with clear copy instead of silently prompting the model
- failed prompt, stop, detach, or model-switch actions in the prompt sheet must keep the current draft intact and show the error inline instead of silently clearing the composer
- model choices should respect `pi` scoped/enabled models from `settings.json` when configured
- model choices exposed by the current pi RPC runtime should be shown clearly; unavailable choices must not be made selectable
- make read-only vs attached state obvious before sending
- when STT is configured, show the mic affordance inline with the composer; on plain LAN HTTP where in-page mic capture is unavailable, explain the fallback inline and let the browser/OS handle audio capture before upload

## Attach / takeover safety

Rules:

- read-only sessions use an `Attach to prompt` bottom action rather than an editable prompt box
- attaching requires an explicit confirmation sheet that explains pi RPC control and takeover risk
- attached sessions can open the prompt sheet directly
- busy sessions expose `Stop` and default prompt mode toward `Steer`

## Status bar

Rules:

- low-profile, dense, smaller text
- render as a single compact line, not stacked multi-line rows
- show useful `pi`-style session details such as cwd, branch, token totals, context usage, model, thinking level, queue counts, and control state
- the status line may truncate visually, but it must not create page-level horizontal scrolling

## Mobile behavior

- session sidebar becomes a drawer
- prompt composer becomes a bottom sheet
- the default state prioritizes reading session messages
- no core-screen horizontal scrolling
- chat history must retain visible reading space even when the prompt sheet is open
- touch targets remain comfortable
- reconnect state should be visible after node/websocket interruption and recover automatically without requiring a manual page refresh
- prefer DOM-verifiable structure over screenshot-only styling assertions

Implementation lives in `apps/web/src/`.

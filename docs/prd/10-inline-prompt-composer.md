# PRD 10 — Inline Prompt Composer

Status: **IMPLEMENTED & verified** — `bun run verify` green; busy/idle/
read-only states, Enter-to-send, helper insertion, attach focus, and
failed-send draft retention all exercised live at 390×844 and 1280×800.

## Why this exists

Prompting is the primary action of the app, but it lives behind a pop-up:
tap `+ New prompt` / `Steer agent` → wait for a bottom sheet → focus a
textarea → send → sheet closes. Every prompt costs two extra taps and a
context switch, the chat is obscured while composing, and re-reading
history mid-draft means abandoning the sheet. Chat products solved this
years ago: **the composer is part of the conversation, not a dialog.**

PRD 05 designed the bottom-sheet composer when the app was review-first
with prompting as an exception. Usage says prompting is the norm. This PRD
replaces the sheet with an inline composer docked under the chat timeline.

## Rules (binding)

### Composition

- Attached sessions render a persistent inline composer in the bottom dock:
  status bar → helper chip row → (busy-only mode switch) → input row.
- The composer input is a single-line-start textarea that grows to four
  rows, then scrolls internally. Placeholder follows state:
  `Message the agent…` (idle), `Steer the running agent…` (busy, steer),
  `Queue a follow-up…` (busy, follow-up).
- `Enter` sends; `Shift+Enter` inserts a newline. Send is disabled while
  the draft is empty or a send is in flight.

### Mode selection

- **Idle agent:** no mode UI at all. Send always dispatches `normal`.
- **Busy agent:** a segmented `Steer | Follow-up` switch appears above the
  input (default `Steer`) and a stop button appears beside Send. Send
  dispatches the switched mode.
- The switch appears/disappears with `isStreaming`; a draft-in-progress is
  never reset by streaming state changes.

### Draft & error behavior

- Draft persists while composing, survives helper insertions and streaming
  flips, and is cleared only after a successful send or a session switch
  (composer is keyed by `sessionInstanceId`).
- A failed send, stop, detach, model, or thinking action keeps the draft
  and shows an inline error under the composer (`composer-error`); nothing
  is silently cleared.
- Slash-command and skill helpers insert their text into the inline draft
  and return focus to the input.

### Helper access

- A compact chip row above the input exposes: `/ Commands`, `Skills`,
  current model, current thinking level, and `Detach`. Chips open the same
  full-screen pickers as before — those dialogs are pickers, not the
  composer, and are unchanged in behavior.
- The status bar already mirrors model + thinking, so chips are triggers,
  not state readouts.

### Read-only sessions

- Read-only sessions keep the existing amber attach CTA (`Read-only —
  attach to prompt`) in place of the composer; the attach confirmation
  sheet with full takeover-risk copy is unchanged.
- After a confirmed attach, the composer appears inline and receives focus
  (the user just declared intent to prompt).

### Removed surface

- The `PromptSheet` bottom sheet, the `+ New prompt` / `Steer agent`
  compose pill, and the sheet-specific testids (`prompt-trigger`,
  `prompt-sheet`, `sheet-stop`, `prompt-sheet-error`) are deleted. The
  persistent RPC-mode safety line is dropped from the dock; takeover
  safety copy stays in the attach sheet where it matters.

## Acceptance

- Mobile 390×844: attached session shows the composer without any tap;
  send works via button and Enter; busy shows Steer/Follow-up switch +
  stop; read-only shows the attach CTA.
- Failed prompt keeps the draft and renders `composer-error` inline.
- Helper insertion lands in the inline draft with focus returned.
- No prompt bottom sheet exists; chat remains fully visible while composing.
- `bun run verify` green with the e2e spec updated to the inline flow.

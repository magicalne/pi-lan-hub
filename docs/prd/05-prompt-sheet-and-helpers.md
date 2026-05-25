# PRD 05 — Prompt Sheet & Helpers

## Why this matters

The prompt sheet is where the user actually sends prompts. It currently
works but has rough edges on mobile:

- The textarea is large but the helper chips, mode row, and panels add
  enough vertical content that on short viewports the **Send button can
  feel out of reach**.
- The Detach and Send buttons sit side-by-side at the bottom — the
  destructive-ish Detach is the same height/weight as Send.
- Helper panels (commands / skills / model) appear inline above the action
  row, which **pushes Send further down** when expanded.
- Mode row labels (Normal / Steer / Follow-up) are clear but the active
  state could be more obviously a "segmented control" (iOS / Android
  pattern users already recognize).

## Goals

1. **Send always reachable.** The send action sits in a sticky footer row
   that does not get pushed by helper panels (those scroll inside the
   sheet body).
2. **Segmented control** look for mode row, with a sliding-ish active
   pill background and clear contrast.
3. **Helper panels are scrollable lists** inside the sheet body, not
   pushing the action row.
4. **Detach demoted** to a small text-link / chip in the sheet header
   area (not bottom). Send remains the primary CTA, full-width on mobile.
5. **Model chip** shows the current model label and a subtle ⏷ chevron.
6. **Stop in sheet** stays visible when the session is busy; remains
   `helper-chip danger` style.
7. **Native agent commands** (`/new`, `/compact`, `/name`, `/session`, `/clone`,
   `/fork`, `/export`, `/abort`) appear in the command helper before
   prompt-template / extension commands. Selecting one inserts slash text, but
   sending a draft that starts with a supported native command dispatches the
   matching agent RPC command instead of treating it as an LLM prompt.
8. **Slash + Skill stacking**: inserting one keeps existing trigger order
   `/<cmd> /skill:<skill>` (verified by existing e2e test).
9. **Harness cue stays visible**: the sheet header and safety copy name the selected harness (`OMP`, `pi`, etc.) so the user always knows which runtime will receive the prompt.

## Non-goals

- File attachments / image inputs.
- Voice input.
- Interactive TUI-only built-ins such as `/resume`, `/tree`, `/settings`,
  `/hotkeys`, or `/share`; the browser should reject these with a clear
  unsupported-command message rather than pretending they ran.
- Inline preview of skills / commands beyond their existing description.

## ASCII

```text
┌──────────────────────────────────┐
│ ─────                            │  ← sheet handle
│ Attached            Detach   ×   │  ← head row; Detach as text link
│ New prompt                       │
│ ┌──────────────────────────────┐ │
│ │ Agent RPC mode — stop or     │ │
│ │ steer a busy loop first.     │ │
│ └──────────────────────────────┘ │
│ ┌─────────┬───────┬────────────┐ │
│ │ Normal  │ Steer │ Follow-up  │ │  ← segmented
│ └─────────┴───────┴────────────┘ │
│ Normal starts a new prompt…      │
│ ┌──────────────────────────────┐ │
│ │ Ask agent to inspect,        │ │
│ │ refactor, or continue…       │ │
│ │                              │ │
│ └──────────────────────────────┘ │
│ /Commands  Skills  gpt-5.4 ⏷    │  ← helper chips
│ /new  /compact [instructions]    │  ← native agent commands in command panel
│ /review  /skill:browser-tools    │
│ (helper panel slides up here,    │
│  scrolls inside)                 │
├──────────────────────────────────┤  ← sticky footer
│                       Send ↑     │
└──────────────────────────────────┘
```

## Behaviour details

- The sheet uses `display: flex; flex-direction: column` with a scrollable
  middle and a `position: sticky` (or non-scrolling flex child) footer.
- Detach moves to the head row as a small `helper-chip` (still keeps
  `data-testid="detach-session"`).
- Mode row remains semantic buttons with `aria-pressed` on the active one.
- Helper panels:
  - keep `data-testid="slash-helper-list"`, `data-testid="skill-helper-list"`,
    `data-testid="model-helper-list"`.
  - command helper renders an "Agent native commands" section first when the
    attached RPC runtime exposes native command dispatch.
  - native command options insert their slash form into the textarea, but the
    node parses drafts that start with those commands and calls RPC commands
    (`new_session`, `compact`, `set_session_name`, `get_state`, `fork`,
    `clone`, `export_html`, `abort`) directly.
  - render in a max-height container with overflow auto if many items.
- Send button:
  - full width on mobile, fixed-min-width on desktop,
  - keeps `data-testid="composer-send"`,
  - still `disabled` until the textarea has non-empty trimmed content.
- Stop chip remains `data-testid="sheet-stop"`.

## Acceptance

- e2e: `await expect(page.getByTestId("composer-send")).toBeInViewport()`
  passes (Send remains reachable in the initial sheet view at 390×700).
- Command helper shows native `/new` and `/compact` entries above prompt
  templates / extension commands.
- Sending `/compact [instructions]` while attached calls agent RPC `compact`
  rather than the normal `prompt` command.
- Sending `/new` while attached calls agent RPC `new_session`; the visible project
  tab moves to the newly-created attached session immediately, even when the
  empty session has not appeared in the filesystem listing yet.
- After clicking `/review` and `browser-tools`, the textarea value
  contains `\/review .*\/skill:browser-tools `.
- Selecting GPT-5.4 in the model helper updates status bar to show
  `github-copilot/gpt-5.4`.
- All other tests in `app.spec.ts` pass unmodified.

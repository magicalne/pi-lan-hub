# PRD 09 — UX Clarity, Copy & Operated-UI Bug Fixes

Status: **IMPLEMENTED & verified** — every B/I item below was reproduced and
re-checked live at 390×844 and 1280×800; `bun run verify` green. B9 covers
the default-session/drawer mismatch found while operating the UI.

## Why this exists

Operating the current UI (mobile 390×844, desktop 1280×800, demo node)
surfaced concrete bugs and copy problems that make the app feel broken or
condescending in daily use. Each item below was reproduced live, not inferred
from code. PRD 08 owns visuals; this PRD owns behavior, copy, and the bug
list. Fixes land together but are enumerated separately so each is verifiable.

## Copy rules (binding)

1. **No meta copy.** The UI never describes its own design ("…with the same
   full-screen picker style as model selection", "Large touch targets,
   full-screen browsing, and clear disabled reasons…"). Descriptions tell the
   user what *they* can do, in ≤1 line, or are deleted.
2. **No restating kickers.** A small-caps row that restates the heading under
   it (`COMMAND HELPERS` above `Slash commands`) is deleted, not restyled.
3. **Safety copy stays explicit.** The attach-confirmation sheet keeps its
   takeover-risk explanation in full; density never shortens safety text.
4. **Specific beats punchy.** Button labels say the action (`Attach and
   prompt`, `Steer`, `Stop`), helper text says the consequence.

## Bug list (each reproduced by operating the UI)

### B1 — Project-entry recent rows: runtime label collides with session name

Recent-project rows render `OMPpush-flow · 3m ago · attached` — the runtime
label is flush against the session name with no gap, and `Continue attached`
wraps into a cramped two-line stack.
**Fix:** runtime label becomes its own 11 px caps element with an 8 px gap;
row becomes a two-line flex layout (name+time line, runtime+state line);
`Continue attached` moves to a right-aligned 12 px dim label that never wraps.

### B2 — Helper/command rows duplicate the command text

Each slash-command row shows the command twice: bold `/new` with a mono
`/new` echo directly under it.
**Fix:** render the title once (14 px semibold); show `insertText` as 12 px
dim mono *only when it differs from the title*; description stays 12 px.

### B3 — Picker descriptions are PRD copy, not user copy

Commands picker: "Browse native agent commands, prompt templates, and
extension commands with the same full-screen picker style as model
selection." Model picker: "Large touch targets, full-screen browsing, and
clear disabled reasons for unavailable models."
**Fix:** commands → "Insert a command into your draft."; model →
"Unavailable models stay visible but cannot be selected."; thinking →
"Reasoning depth for the current model." Lead blocks keep their titles
(`Models from settings.json`, `Reasoning depth` — e2e contract).

### B4 — Status bar truncates into gibberish on mobile

At 390 px the status line renders `/tmp/e2e… | ctx … | BUS… | 0. | github-… |
thi…` — every segment clipped mid-word, no information survives.
**Fix:** curated mobile form (see PRD 08 status-bar section): per-segment
ellipsis, token counts/timestamps visually collapsed below 640 px, full text
preserved in DOM + `title`. Segments shrink in priority order: project path
abbreviates first, model last.

### B5 — Header shows two stacked status pills

`connected` + `read-only`/`busy` as two filled pills steal header width and
duplicate dock information.
**Fix:** one compact indicator: colored dot + `connected`; session state as a
dot + short word, both plain text. Pills' text stays in DOM (e2e contract).

### B6 — Model list renders `selected` twice for the current model

The current-model lead card *and* the matching list row both show a
`selected` pill.
**Fix:** selected state appears once — as a check + accent tint on the list
row. The lead card states the current model value without a badge.

### B7 — Prompt sheet explains the mode twice

The busy info box and the segmented control's `mode-description`
("Steer sends guidance into the active agent loop.") restate each other.
**Fix:** keep the mode description under the segmented control (it changes
with the mode); delete the static restating line from the info box; the info
box keeps only session state + safety-relevant facts.

### B8 — Drawer chrome wastes vertical space

`Sessions` + subtitle sentence (wraps 3 lines on mobile) + kicker
(`ACTIVE FIRST · RECENT NEXT`) consume ~110 px before the first project row.
**Fix:** subtitle and kicker deleted; header row becomes `Sessions` (16 px) +
actions; search input drops to 36 px.

### B9 — App opens on a session that is not the top drawer entry

Default selection used the flat `selectSessionTabs` order (latest-created
active session), while the drawer uses `selectProjectSummaries`
(active-project-first, activity-weighted). Once session file mtimes drift
apart from creation times (any node running longer than one poll cycle), the
opened session no longer matches the top drawer row — the app could boot
into a read-only session while an attached busy session sits at the top of
the drawer.
**Fix:** default selection derives from `projects[0].runtimes[0]` (the exact
top drawer entry), falling back to the first flat session. The opened
session and the top drawer row are always the same entry.

### B10 — Session drawer closes when the mobile keyboard opens

Tapping the drawer's search input opened the on-screen keyboard, which fires
a height-only `resize`; App's resize handler ran
`setDrawerOpen(window.innerWidth >= 900)` unconditionally, slamming the
drawer shut and blurring the input. The user typed blind into a closed
drawer. Reproduced deterministically: dispatching any `resize` event (even
with unchanged dimensions) closed the open drawer.
**Fix:** the resize handler only re-evaluates the drawer breakpoint when the
viewport *width* actually changes; height-only changes (keyboard open/close,
browser chrome collapsing) leave drawer state, focus, and drafts untouched.

## Interaction fixes riding along

### I1 — Compose CTA carries the read-only warning

The separate `⚠ Read-only — attach to send prompts.` strip above the status
bar is removed; the attach CTA itself carries the warning (amber surface,
`⚠` icon, label `Read-only — attach to prompt`). No test or fixture
references the `readonly-strip` testid, so the element is deleted rather
than kept mounted.

### I2 — Desktop parity

- Drawer becomes an always-visible sidebar ≥ 280 px; the `×` close button is
  hidden on desktop (it closes nothing there).
- Conversation strip keeps cwd/branch context on desktop only (already hidden
  on mobile); it loses its duplicate state pills (state lives in the dock).
- Chat column max-width 860 px centered; user bubble still right-aligned.

## Acceptance

- Every B-item above verified by DOM assertion or screenshot at 390×844.
- No picker contains the phrases "full-screen picker style", "Large touch
  targets", or "clear disabled reasons".
- Status line is a single non-wrapping line at 320–390 px with visible
  ellipsis on shrunk segments.
- `bun run verify` green; e2e strings preserved.

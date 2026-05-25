# PRD 01 — App Shell & Top Navigation

## Why this matters

The header is the first thing a phone user sees on every load and every
session switch. Currently it carries:

- a `☰` drawer toggle
- a kicker (`π node · Demo Mac`)
- the project name as `<h1>`
- a metadata line (`3 projects · OMP · session-abc`)
- two status pills (server status + session primary status)

On a 390px viewport this stacks awkwardly with right-side pills wrapping into
column layout. It costs ~88–96px of vertical space before the chat even
starts, which is meaningful when the chat is the product.

A Claude-Code-mobile-style header should:

1. Be **one tight line** in resting state.
2. Make the project name **the tap target that opens the drawer** — that's the
   natural mental model on mobile ("tap project = switch project").
3. Demote the device name and "X projects" copy into a slide-in detail, not
   resting chrome.
4. Reduce two status pills to **one combined health indicator** with a dot +
   short word.

## Goals

- Reduce header height on mobile to ≤ 56px.
- One-line resting layout: `☰  project-name           ● att`.
- Tapping the project title also opens the drawer (in addition to `☰`).
- Keep `data-testid="session-drawer-toggle"` working.
- Keep visible text required by e2e tests: header still contains the device
  label and `"3 projects"` and `"connected"` strings (the test asserts these
  on `header.app-header`). We achieve this by keeping them in DOM but
  visually de-emphasized (smaller subtitle line on desktop, screen-reader-
  visible on mobile via a compact meta block under the title).

## Non-goals

- No new routes / hash navigation.
- No top-of-screen tab strip; the drawer is the project switcher.

## ASCII layout

```text
Mobile resting (390×56)
┌──────────────────────────────────────────────┐
│ ☰   api-server                       ● att   │
│       feature/auth-refactor · gpt-5.4        │  (single muted line, 1 row)
└──────────────────────────────────────────────┘

Desktop (≥ 900)
┌─────────────────────────────────────────────────────────────┐
│ π · Demo Mac    api-server  · 3 projects · session-…  ● att │
└─────────────────────────────────────────────────────────────┘
```

## Behaviour

- Health dot semantics:
  - green: server connected AND session connected/attached
  - purple: streaming/busy
  - amber: server connected but session offline/error
  - red: server error
- Health text uses 3-char abbreviation (`att`, `ro`, `bsy`, `off`, `err`,
  `ok`) on mobile to keep one line; full words on desktop.
- Tapping `☰` or project title toggles the drawer. The whole click area on
  the left side (icon + title) is a single accessible toggle for
  `data-testid="session-drawer-toggle"` to keep the existing test happy.

## Acceptance

- Mobile header is exactly one row at rest.
- e2e test still finds `Demo Mac`, `3 projects`, `connected` strings on
  `header.app-header`.
- Tapping the title opens the drawer.
- No horizontal overflow at 320px width.

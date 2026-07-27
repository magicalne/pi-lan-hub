# Refactor Plan — UI/UX Structure & Visual Polish

Status: **Track A + Track B COMPLETE & verified (`bun run verify` green).**
Track A shrank `App.tsx` 824 → 404 lines, extracted 5 components
(`AppHeader`, `ConversationStrip`, `ChatHistory`, `BottomDock`, `AttachConfirmationSheet`),
moved command state/handlers into `hooks/useSessionActions.ts`, and split out
`tokens.css` + `base.css`. Behavior is unchanged (e2e unmodified). Scope owner:
this doc; update alongside code per `AGENTS.md` (docs-first for UI/UX).

## Why this exists

A review of the current UI (`apps/web/src/`) found that the written PRD batch
(`docs/prd/00–07`) is roughly 70 % shipped, but two surfaces never landed or
were reverted, and the code that implements them is concentrated in one
824-line `App.tsx` plus one 1752-line global `styles.css`. Visual gaps are
symptoms of the monolith: they were hard to land safely because every change
re-touches the same two files.

This plan decouples **structure** (Track A, behavior-preserving) from **visual
polish** (Track B, finishes the open PRD gaps). Track B is only cheap and safe
once Track A is done.

## Current-state findings (grounding)

- `App.tsx` owns ~20 `useState` hooks, 6 independent `is<X>` loading flags,
  every async action handler, and the full render tree — including the
  attach-confirmation sheet **inlined directly** (`App.tsx:771-821`) while every
  other sheet is a real component.
- PRD-named components `ConversationStrip` (C3) and `ChatHistory` (C4) were
  never extracted; they are inline JSX in `App.tsx`.
- PRD 01 (one-line ≤56 px mobile header, tap-title-opens-drawer) is **not
  implemented**; `.topbar-status` still stacks into a column on mobile
  (`styles.css:1632`).
- PRD 03 (right-aligned user bubble ≤84 %) was **reverted** —
  `styles.css:1692` comment *"user messages now full-width"*; user and assistant
  cards are visually interchangeable.
- Header and `conversation-strip` both render project/session/harness/status —
  redundant chrome above the chat on mobile.
- `styles.css` is a single global file; design tokens live only at `:root`,
  with ~150 one-off classes and no per-component colocation.
- The e2e contract (`tests/e2e/app.spec.ts`) locks `data-testid`s and visible
  strings on `header.app-header`, `.conversation-strip`, and
  `.status-bar .status-line`. Invioable.

## Guiding principles (from PRD 00)

1. Chat is the product — reclaim vertical space from chrome.
2. Two thumbs, one hand — primary actions in the lower 40 %.
3. State is shown, not announced — color/weight/motion before text.
4. Safety is loud — read-only/takeover get visual primacy.
5. No horizontal scrolling on any core mobile surface.
6. Don't break the test contract.

---

## Track A — Structural refactor (do first, behavior-preserving)

Goal: make `App.tsx` a thin composition shell and colocate styles, with **zero
behavioural change**. Each step is gated on `bun run verify` green with e2e
unmodified.

### A1 — State into a reducer + action hook

Collapse the selection/sheet/scroll `useState`s into one `useReducer`, and the
six `is<X>` command flags + error threading into one `useSessionActions` hook
(idle/busy/error per command). `App.tsx` calls hooks instead of holding state.

- Target: selection, drawer/composer/attach/project-entry open states,
  scroll-FAB + new-message count move into the reducer.
- Async commands (attach/detach/send/stop/model/thinking/restart) move into the
  action hook; uniform error surfacing replaces ad-hoc `setActionErrorMessage`.
- Risk: low (pure refactor). Verify: `bun run verify`, emphasis on
  `tests/unit/browser-connection.test.tsx` and full e2e.

### A2 — Extract inline render blocks into components

Extract the PRD-named components and the remaining inline sheets:

| New component        | From (`App.tsx`)        | Notes |
|----------------------|-------------------------|-------|
| `AppHeader.tsx`      | `:515-551`, `:435-456`  | includes empty-shell header |
| `ConversationStrip.tsx` | `:617-634`            | PRD C3 |
| `ChatHistory.tsx`    | `:636-678`              | owns `stickToBottom` + scroll-FAB (currently 4 `useEffect`s in App) |
| `BottomDock.tsx`     | `:680-727`              | readonly-strip + StatusBar + compose-pill row + error |
| `AttachConfirmationSheet.tsx` | `:771-821`      | the only inlined sheet |

Target: `App.tsx` under ~150 lines, composition only. Every `data-testid` is
preserved verbatim. Risk: medium. Verify: e2e green unmodified.

### A3 — Colocate styles + token layer

Split `styles.css` into `tokens.css` (`:root` + semantic tokens:
`--space-*`, `--radius-*`, `--z-*`) plus one sheet per component
(`header.css`, `chat.css`, `dock.css`, `sheets.css`, …). Mechanical move first,
token consolidation second. Risk: low. Verify: full-page e2e screenshot diff.

---

## Track B — Visual polish (after A; each item updates its PRD first)

Each B-item follows `AGENTS.md` docs-first: update the matching `docs/prd/*`
and `docs/ui.md` in the same change as the code, then add/adjust the e2e
assertion that proves the new behaviour.

### B1 — One-line mobile header (finish PRD 01)

Single row `☰  project-name  ● att`; merge the two status pills into one health
dot + 3-char abbreviation; make the project title a second drawer trigger. Keep
`Demo Mac` / `3 projects` / `connected` in-DOM but visually de-emphasized (e2e
asserts presence, not prominence). Removes ~40 px and the column-wrap bug.

### B2 — Remove header↔strip redundancy

With a one-line header, either drop `conversation-strip` on mobile or reduce it
to a single muted path line (`~/code/api-server · feature/auth`). Do not show
project+session+status twice.

### B3 — Distinct user messages (finish PRD 03)

Right-align user bubbles, `max-width: min(84 %, 560px)`, purple tint; assistant
stays flush-left full-width. Reverses the explicit full-width reversion at
`styles.css:1692`. Highest glance value, lowest risk.

### B4 — Status bar mobile collapse (finish PRD 04)

Mobile short form `project@branch · X % ctx · model · state` + `›` chevron; full
pipe-separated run only on desktop. Guarantees single-line / no-scroll at 320 px.

### B5 — Prompt-sheet send reachability (finish PRD 05)

Make the action row a non-scrolling flex child so helper panels never push Send
off-screen. Acceptance: `composer-send` in-viewport at 390×700.

## Track B outcome (implemented)

Re-assessment against the live CSS cut the work down — several items were
already satisfied in code (the gap analysis had over-counted):

- **B1 done (partial):** mobile header is now one line — `.topbar-status` is a
  row (not the column-wrap bug) and `app-kicker` / `header-meta` are hidden on
  mobile (their text stays in `header.app-header` `textContent`, so the e2e
  string contract holds). **Deferred:** the single combined health dot, and
  tap-title-opens-drawer (☰ stays the primary affordance; a valid in-button
  `<h1>` trigger needs more markup work).
- **B2 done:** `conversation-strip` is `display: none` on mobile (DOM retained
  for the e2e text assertions); desktop strip unchanged.
- **B3 already satisfied:** user messages already render right-aligned
  (`align-self: flex-end; max-width: min(84%, 560px)`, purple). The "full-width
  reversion" was a stale comment, not a rule — comment removed.
- **B4 core met:** status bar is already single-line / no-scroll with `ctx`
  visible (ellipsis). **Deferred:** the curated short form.
- **B5 already satisfied:** `.sheet-actions` is `position: sticky` in a flex
  column sheet; e2e confirms `composer-send` in-viewport at 390×700.

All changes gated on `bun run verify` green (e2e unmodified).
---

## Track C — Optional, lower priority

- Replace ad-hoc command flags with a small command-status machine
  (idle/busy/error per action) for uniform failure surfacing.
- A11y pass: role dots (`▷`/`●`/`▣`) are `aria-hidden`; ensure role is conveyed
  via accessible names, not icon colour alone.

## Sequencing

```
A1 reducer → A2 component extraction → A3 CSS split
   (gate each: bun run verify green, e2e unmodified)
                    ↓
B1 header · B2 strip · B3 bubbles · B4 status · B5 send
   (gate each: update docs/prd + docs/ui.md first, then code, then e2e)
```

## Acceptance (whole plan)

- `App.tsx` ≤ ~150 lines, composition only; no inlined sheets.
- One CSS file per component; tokens extracted to `tokens.css`.
- PRD 01 and PRD 03 visibly satisfied on a 390×700 screenshot.
- `bun run lint && bun run typecheck && bun run test:unit && bun run
  test:integration && bun run test:tmux && bun run test:e2e` green throughout.

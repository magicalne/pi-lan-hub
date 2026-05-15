# PRD 04 — Bottom Dock & Status Bar

## Why this matters

The bottom dock is where almost every interaction starts on mobile. Today:

- The status bar is one monospaced line of `·`-separated tokens. It is
  technically accurate but glance-hostile.
- The prompt trigger is a big filled "primary button" labeled `+ New prompt`
  / `Attach to prompt` / `Steer agent`. It looks like a one-shot CTA, not a
  chat composer.
- `Stop` shares the same row as the trigger and is the same height — for
  busy sessions this is OK, but for non-busy sessions the dock can feel
  unbalanced.

Claude Code mobile uses a **soft compose pill**: a rounded input-shaped
button that says "Message…" with a small icon for send. Tapping expands the
composer. We want the same affordance, adjusted for our three-mode model
and read-only-vs-attached states.

The status bar should be a glanceable strip with **visual groups**, not a
long mid-dotted run. Same information, better hierarchy.

## Goals

1. Compose pill replaces the prominent primary button.
   - Idle attached: `+  New prompt`
   - Streaming attached: `~  Steer agent` (purple-tinted)
   - Read-only: `↘  Attach to prompt` (amber-tinted, hints at the
     confirmation sheet)
2. Stop button becomes a small circular icon button at the right of the
   pill row (`⏻`) shown only when streaming.
3. Status bar groups tokens with subtle pipe separators between groups,
   uses bolder color for the active control state, and dims numeric tail.
4. Single line, single row, with `…` truncation; **never** a stacked layout.
5. Error banner stays directly under the dock and is reachable.

## Non-goals

- No inline mini-keyboard composer; the full composer lives in the sheet
  (preserves the "review-first" mobile philosophy).
- No voice input button (out of scope).

## ASCII

```text
Mobile dock (resting, attached, idle)
┌───────────────────────────────────────────────┐
│ api-server@main · 23% ctx · gpt-5.4 · att ✓   │  ← status (compact, grouped)
│ ┌─────────────────────────────────────┐       │
│ │  +  New prompt                       │       │
│ └─────────────────────────────────────┘       │
└───────────────────────────────────────────────┘

Mobile dock (streaming, attached)
┌───────────────────────────────────────────────┐
│ api-server@main · 23% ctx · gpt-5.4 · busy ●  │
│ ┌──────────────────────────────┐  ┌──┐        │
│ │  ~  Steer agent              │  │⏻ │        │
│ └──────────────────────────────┘  └──┘        │
└───────────────────────────────────────────────┘

Mobile dock (read-only)
┌───────────────────────────────────────────────┐
│ api-server@main · 23% ctx · gpt-5.4 · ro      │
│ ┌─────────────────────────────────────┐       │
│ │  ↘  Attach to prompt                 │       │
│ └─────────────────────────────────────┘       │
└───────────────────────────────────────────────┘
```

## Status bar grouping

Order, grouped (`·` within group, `|` between groups):

```
[ project@branch ] | [ ↑in ↓out Ttotal $cost ] | [ ctx X%/W/rem ] | [ state queue ] | [ model thinking ] | [ rel time ]
```

Mobile collapses to: `project@branch · X% ctx · model · state` plus a
right-aligned chevron `›` indicating more details available on tap.

Tapping the status bar (already a `<button>`) opens an expanded sheet (not
in scope here — for v1 the click is a no-op except for native focus, but
the visual `›` invites future detail expansion). For now the click handler
is kept as-is; we just adjust styling and copy.

## Acceptance

- `data-testid="status-bar"`, `data-testid="status-bar-line"`,
  `data-testid="bottom-dock"`, `data-testid="composer-stop"` continue to
  work.
- `data-testid="prompt-trigger"` (attached) and `data-testid="attach-session"`
  (read-only) still resolve to the compose pill button.
- Status bar remains a single line at all viewport widths down to 320px
  (no page-level horizontal scroll, internal `text-overflow: ellipsis`).
- e2e assertion `await expect(page.locator(".status-bar .status-line")).toHaveCount(1)`
  still holds.
- e2e assertion `status-bar-line` contains `"ctx"` still holds.

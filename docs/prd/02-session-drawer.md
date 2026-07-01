# PRD 02 — Session Drawer

## Why this matters

On mobile the drawer is the **only** way to switch projects. The current
implementation is functional but the tab cards are tall (104px min-height),
contain four lines of text each (title, subtitle, path, metrics), and look
visually similar whether active or inactive — only a small purple rail
differentiates them.

A "vibing" user is scanning, not reading. They need:

1. A clear active project at a glance (one big purple card).
2. A scannable list of other projects (compact rows, ~64px tall).
3. The most decision-relevant signal up front: **project name + harness + control state
   + last activity**. Model and context numbers belong in the status bar,
   not in every tab.

## Goals

- The drawer header exposes a secondary `Open project` action without hiding search or session density.
- Active project keeps the rich look (purple gradient, full metadata for the selected runtime entry).
- Inactive project rows stay compact while still exposing runtime-specific OMP / pi entries.
- Search input remains; loses focus ring noise.
- Drawer has a clear close affordance and tap-outside-to-close (already in place).
- One project row per canonical cwd, with one visible runtime entry per project+runtime.
- When no visible project/runtime entry is selected, the app should route the user into project entry instead of showing a dead-end empty state.

## Non-goals

- Reordering / pinning UI.
- Archive / unarchive controls.

## ASCII

```text
┌──────────────────────────────────┐
│ Projects      Open project    ×  │
│ One project row per cwd          │
│ ┌──────────────────────────────┐ │
│ │ 🔍  Search sessions...        │ │
│ └──────────────────────────────┘ │
│ ╔══════════════════════════════╗ │
│ ║ api-server                   ║ │
│ ║ ├ OMP   attached · 2m ago    ║ │  ← selected runtime, purple
│ ║ └ pi    read-only · 12m ago  ║ │
│ ╚══════════════════════════════╝ │
│ ┌──────────────────────────────┐ │
│ │ mobile-app                   │ │
│ │ └ OMP   read-only · 1h ago   │ │
│ └──────────────────────────────┘ │
└──────────────────────────────────┘
```

## Behaviour

- The drawer head includes a secondary `Open project` action that opens the full-screen project-entry sheet.
- Selected project rows use `.session-tab.selected.active-card`; the selected runtime entry inside that row carries the purple active styling.
- Non-selected project rows stay compact while still listing their runtime entries.
- Runtime entries use title + runtime/control pills + a compact meta line such as `sessionName · relativeTime`.
- The list stays grouped by project and active-first; filtered and unfiltered states use the same runtime-entry layout.
- Selecting a runtime entry closes the drawer on mobile (existing behaviour).
- When there is no visible project/runtime entry to show, the app exposes `Open existing project` and `Create new project` actions instead of a dead-end message.

## Acceptance

- The first project row contains the selected runtime entry and is visually distinct.
- Runtime labels keep same-project OMP / pi entries distinguishable in the drawer and accessible names.
- `data-testid="session-tabs-sidebar"` continues to wrap the drawer list.
- `data-testid` `session-tab-{instanceId}` remains on each runtime entry.
- The drawer exposes `data-testid="open-project"` for the primary project-entry action.
- The empty state exposes `data-testid="open-existing-project"` and `data-testid="create-project"`.
- No horizontal scrolling at 320px viewport.

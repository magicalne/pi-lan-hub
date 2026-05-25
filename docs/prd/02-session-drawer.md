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

- Active tab keeps the rich look (purple gradient, full metadata).
- Inactive tabs become compact 2-line rows: project name + subtle meta.
- Search input remains; loses focus ring noise.
- Drawer has a clear close affordance and tap-outside-to-close (already in
  place).
- One tab per project cwd and harness (enforced by `selectSessionTabs`).

## Non-goals

- Reordering / pinning UI.
- Archive / unarchive controls.

## ASCII

```text
┌──────────────────────────────────┐
│ Sessions                       × │
│ One non-archived tab per pair   │
│ ┌──────────────────────────────┐ │
│ │ 🔍  Search sessions...        │ │
│ └──────────────────────────────┘ │
│ ACTIVE                           │
│ ╔══════════════════════════════╗ │
│ ║│ api-server   OMP    attached║ │  ← purple gradient, taller
│ ║│ OMP · feature/auth          ║ │
│ ║│ ~/code/api-server           ║ │
│ ╚══════════════════════════════╝ │
│ RECENT                           │
│ ┌──────────────────────────────┐ │
│ │ api-server          pi  ● ro │ │  ← same project, different harness
│ │ legacy-review · 12m ago      │ │
│ └──────────────────────────────┘ │
│ ┌──────────────────────────────┐ │
│ │ mobile-app          OMP ● ro │ │
│ │ 1h ago · ~/code/mobile-app   │ │
│ └──────────────────────────────┘ │
└──────────────────────────────────┘
```

## Behaviour

- Selected tab uses `.session-tab.selected.active-card`, expanded to 5 rows
  of metadata (project, harness pill, control pill, branch+model, path, last activity).
- Non-selected tabs use compact 2-row layout: title + harness/control pills +
  meta line `sessionName · relativeTime · short path`.
- Group headers (`ACTIVE`, `RECENT`) are tiny uppercase kickers.
- When filtered (search non-empty), no group headers shown; flat list with
  same compact rows.
- Selecting closes the drawer on mobile (existing behaviour).

## Acceptance

- The first `.session-tab` is the active one and visually distinct.
- Harness labels keep same-project tabs distinguishable in the drawer and accessible names.
- `.session-tab` continues to apply to all rows.
- `data-testid="session-tabs-sidebar"` continues to wrap all tabs.
- `data-testid` `session-tab-{instanceId}` remains on each tab.
- No horizontal scrolling at 320px viewport.

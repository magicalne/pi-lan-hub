# PRD 07 — Project Entry & Session Creation

## Why this matters

Today the product can only show work that already exists as a saved agent session.
That is fine for review, but it breaks the first step of real use from a phone:
opening a project that has never been touched by `OMP`/`pi` on this node yet, or
creating a new project folder and starting there immediately.

The drawer already owns project switching. It should also own **project entry**:

1. open an existing project folder on the node machine,
2. continue the latest visible session when that `project + runtime` entry already exists,
3. start a fresh attached runtime session when it does not,
4. create a new folder inside the configured workspace root and start there.

This keeps the product project-first without weakening attach/read-only safety or runtime ownership.

## Goals

- Add a drawer-level `Open project` action.
- Add empty-state actions for `Open existing project` and `Create new project`.
- Scope browse/create flows to a configured `workspaceDir` on the node.
- Make runtime choice explicit before opening or creating a session.
- Show recent projects as one row per project, with OMP / pi runtime shortcuts beneath each row.
- For an existing folder with a visible `project + runtime` entry, jump straight to that entry and preserve its current control state.
- For an existing folder without a visible `project + runtime` entry, create a new saved session and auto-attach.
- For a new folder, create the directory only, then create and attach a session there.
- Land the user in the resulting project row and runtime entry immediately.

## Non-goals

- Project scaffolding, templates, or language presets.
- A history picker for older sessions of the same `project + runtime` entry.
- A broad filesystem browser outside the configured workspace root.
- Silent attach/takeover of an existing read-only session.

## Product decisions locked for v1

- Existing-folder flow **reuses** the current visible/latest runtime entry when one already exists for the selected `project + runtime`.
- Starting a brand-new session for an already-known `project + runtime` stays out of this picker flow; users can still use the in-session `/new` escape hatch.
- New folders are directory creation plus session start only.
- Folder selection happens on the node machine, not on the phone.

## Entry points

- Drawer header secondary action: `Open project`
- Empty state primary actions:
  - `Open existing project`
  - `Create new project`

## ASCII

```text
Drawer
┌──────────────────────────────────┐
│ Projects              Open project│
│ One project row per cwd          │
│ ┌──────────────────────────────┐ │
│ │ 🔍  Search sessions...        │ │
│ └──────────────────────────────┘ │
│ ACTIVE / RECENT projects …       │
└──────────────────────────────────┘

Project entry sheet
┌──────────────────────────────────┐
│ ─────                            │
│ Project entry                 ×  │
│ Folders below are on Demo Mac    │
│ [ Existing folder ][ New folder ]│
│ Runtime                          │
│ [ OMP ] [ pi ]                   │
│ Workspace                        │
│ ~/Workspace/client-work          │
│ [ Up ] [ Use this folder ]       │
│ Recent projects                  │
│ ┌──────────────────────────────┐ │
│ │ api-server                   │ │
│ │ [ OMP continue ] [ pi open ] │ │
│ └──────────────────────────────┘ │
│ Directories                      │
│ ┌──────────────────────────────┐ │
│ │ mobile-app      Start new    │ │
│ └──────────────────────────────┘ │
└──────────────────────────────────┘

New folder mode
┌──────────────────────────────────┐
│ Project entry                 ×  │
│ [ Existing folder ][ New folder ]│
│ Runtime                          │
│ [ OMP ] [ pi ]                   │
│ Parent folder                    │
│ ~/Workspace/client-work          │
│ Project name                     │
│ [ onboarding-portal           ]  │
│ Will create on Demo Mac:         │
│ ~/Workspace/client-work/…        │
│ [ Create folder and start ]      │
└──────────────────────────────────┘
```

## Existing-folder flow

1. User opens the project-entry sheet.
2. User selects a runtime.
3. User browses within `workspaceDir` or uses a recent project shortcut.
4. User confirms the current folder.
5. If a visible project row already has an entry for the selected `project + runtime`:
   - close the sheet,
   - switch to that runtime entry,
   - preserve read-only vs attached state exactly as-is.
6. If no visible runtime entry exists:
   - create a saved session file for that cwd+runtime,
   - attach via that runtime's RPC command,
   - publish/select the resulting project row and runtime entry,
   - close the sheet.

## New-folder flow

1. User opens the project-entry sheet in `New folder` mode.
2. User selects a runtime.
3. User browses to the parent directory within `workspaceDir`.
4. User enters a folder name.
5. The node creates the directory.
6. The node creates a saved session for that new cwd and auto-attaches.
7. The UI switches to the resulting project row and runtime entry, then returns to the normal chat surface.

## Validation and error states

### Existing folder

- Attempt to browse or open outside `workspaceDir` → clear error, no navigation.
- Missing or unreadable directory → clear error, no session created.
- Existing visible runtime entry found → reuse it without forcing attach.

### New folder

- Blank name → inline validation.
- `.` / `..` / path separators → inline validation.
- Duplicate folder name → inline error from the node.
- Parent outside `workspaceDir` → reject.
- Directory creation succeeds but session attach fails → keep the folder; surface
  the session-start error plainly.

## Safety and copy rules

- Copy must explicitly say the selected path is **on the node machine**.
- Runtime name must remain visible in the sheet, result copy, and returned drawer entry.
- Reused read-only sessions stay read-only until the user explicitly attaches.
- Newly-created sessions auto-attach because the user explicitly requested a new interactive runtime session.

## Acceptance

- The drawer exposes `Open project` without hiding search or the project list.
- When no visible project/runtime entry is selected, the app exposes `Open existing project` and `Create new project` actions instead of a dead-end empty state.
- Browsing and creation stay inside `workspaceDir`.
- Selecting an existing known project/runtime returns to the existing visible runtime entry without changing its control state.
- Selecting an unseen existing folder creates and attaches a new runtime session there.
- Creating a new folder creates the directory and lands on the new attached runtime session.
- The sheet remains usable on a 390×700 viewport with no page-level horizontal
  scrolling.

# PRD 00 — Mobile-First Web UI Overhaul (Overview)

## Why this exists

`pi-lan-hub`'s web UI is the **primary remote control surface** for local agent
coding-agent sessions. Today most "vibing" happens away from the desk: phone in
hand on a sofa, walking around, or in a meeting between code pushes.

The current UI works on desktop but still **feels like a desktop layout
shrunken down**:

- The header is busy and steals vertical space that the chat needs.
- Message cards look identical regardless of role; "you vs the agent" doesn't pop.
- The status bar is dense but glance-unfriendly — a single mid-dotted run of
  numbers.
- The bottom composer trigger looks like a primary CTA button rather than the
  thumb-reach "compose pill" people now expect from chat apps.
- Streaming, busy, read-only states are signalled mostly with text pills, not
  motion or weight.

Claude Code's mobile experience is the reference: **chat-first**, generous
breathing room for the timeline, a low-profile composer pill at the bottom, and
glanceable session state. We are not cloning it — we are matching its
ergonomics for the runtime-neutral read-first / attach-on-demand model.

## Outcome

After this overhaul a phone user can:

1. Open the app and immediately see the most recent project's chat.
2. Glance at status (project, harness, branch, control state, model, context %) in one
   visual sweep — without parsing a long line of `· · ·` separators.
3. Open an existing project or create a new folder from the drawer without leaving the
   phone.
4. Switch projects and OMP / pi runtime entries in two thumb taps via a left drawer.
5. Tell at a glance which messages are theirs vs the agent's vs a tool call.
6. Compose, steer, or attach using a single bottom pill that expands into a
   reachable sheet.
7. Know when the agent is thinking (live indicator, not just a "streaming"
   pill).
8. Trust the safety story: read-only sessions never look like editable ones,
   and attach takes an explicit, well-explained step.

## Scope

In-scope (this PRD batch):
Current runtime support in this batch is OMP and legacy `pi` only.


- App shell and top navigation (PRD 01)
- Session drawer (PRD 02)
- Chat timeline & message cards (PRD 03)
- Bottom dock + status bar (PRD 04)
- Prompt sheet & helper panels, including supported native agent command dispatch through the existing prompt route (PRD 05)
- Attach/takeover safety & read-only states (PRD 06)
- Project entry + session creation (PRD 07)

Out of scope:

- Cross-Mac aggregation or hub features (architecturally out per `PLAN.md`).
- Terminal mirroring.
- Auth/token flows.
- Project scaffolding, templates, or language presets.
- Runtime expansion beyond OMP and legacy `pi` in the project-first drawer (for example Codex / Claude Code).

## Design principles

1. **Chat is the product.** Anything that isn't chat must yield vertical space.
2. **Two thumbs, one hand.** Primary actions live in the lower 40% of the
   viewport.
3. **State is shown, not announced.** Color, weight, motion before text.
4. **Safety is loud.** Read-only and takeover risk get visual primacy when
   relevant; never hide behind small pills.
5. **No horizontal scrolling** on any core mobile surface.
6. **Don't break the test contract.** All existing `data-testid` hooks survive;
   visible-text contracts in `tests/e2e/app.spec.ts` continue to hold.

## High-level layout

```text
Mobile portrait (≤ 640px)
┌──────────────────────────────────┐
│ ☰  project-name           ● att  │  ← App header (one line, tap project=drawer)
├──────────────────────────────────┤
│ project-name      [ attached ]   │  ← Conversation strip (subtle)
│ ~/code/api-server                │
├──────────────────────────────────┤
│                                  │
│   ● agent  "Looking at auth.ts…" │
│                                  │
│            you  "fix the bug" ▷  │  ← user bubble right-aligned
│                                  │
│   ▣ tool   shell · 230ms         │
│                                  │
│   ● agent  "Patched 3 lines"     │  ← chat-history (main surface)
│                                  │
│                                  │
├──────────────────────────────────┤
│ api-server@main · 23% ctx · gpt5 │  ← Status bar (compact, grouped)
│ ┌──────────────────────────────┐ │
│ │  +  New prompt          ⏻    │ │  ← compose pill (sheet trigger)
│ └──────────────────────────────┘ │
└──────────────────────────────────┘
        ▲ scroll-to-bottom FAB shown when not pinned

Compose sheet (mobile)
┌──────────────────────────────────┐
│ ─────                            │
│ Attached · New prompt         ×  │
│ [ Normal | Steer | Follow-up ]   │
│ ┌──────────────────────────────┐ │
│ │ Ask agent to inspect,        │ │
│ │ refactor, or continue…       │ │
│ └──────────────────────────────┘ │
│  / Commands   Skills   gpt-5.4   │
│  Detach                Send ↑    │
└──────────────────────────────────┘
```

```text
Desktop (≥ 900px)
┌────────────────┬─────────────────────────────────────────────┐
│  Sessions      │  project · attached · branch · ctx · model  │
│  ┌──────────┐  │  ─────────────────────────────────────────  │
│  │ active ● │  │                                             │
│  │ mobile-… │  │   chat-history                              │
│  └──────────┘  │                                             │
│  ┌──────────┐  │                                             │
│  │ api-svr  │  │                                             │
│  └──────────┘  │                                             │
│  ┌──────────┐  │  ─────────────────────────────────────────  │
│  │ pkg-utils│  │  status line                                │
│  └──────────┘  │  [ +  New prompt                       ⏻ ]  │
└────────────────┴─────────────────────────────────────────────┘
```

## Component map

| ID  | Component                  | PRD |
|-----|----------------------------|-----|
| C1  | AppShell / AppHeader       | 01  |
| C2  | SessionDrawer / SessionTab | 02  |
| C3  | ConversationStrip          | 03  |
| C4  | ChatHistory                | 03  |
| C5  | MessageCard (user / asst)  | 03  |
| C6  | ToolCard                   | 03  |
| C7  | InlineEvent (status/system)| 03  |
| C8  | StreamingIndicator         | 03  |
| C9  | ScrollToLatestFab          | 03  |
| C10 | StatusBar                  | 04  |
| C11 | ComposePill / BottomDock   | 04  |
| C12 | PromptSheet                | 05  |
| C13 | ModeSelector               | 05  |
| C14 | HelperChips + HelperPanel  | 05  |
| C15 | AttachConfirmation         | 06  |
| C16 | ReadOnlyBanner             | 06  |
| C17 | ProjectEntrySheet / DirectoryPicker | 07  |

## Success criteria

- Mobile (390×700) screenshot shows ≥ 60% of viewport dedicated to chat once
  scrolled past the first message.
- A new user can identify, at a glance with no copy reading, which messages
  are theirs vs the assistant's.
- Status bar communicates project, control state, context %, and model with
  visual separators not just middots, in one line, no horizontal scrolling.
- A phone user can open an existing folder or create a new project folder inside
  `workspaceDir` and land on the correct project row and runtime entry.
- All Playwright tests in `tests/e2e/app.spec.ts` pass.
- Lint + typecheck + unit + integration + e2e suites green.

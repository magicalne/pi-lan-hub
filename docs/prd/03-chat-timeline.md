# PRD 03 — Chat Timeline & Messages

## Why this matters

The chat history is **the product**. Right now:

- User and assistant messages use very similar cards. The user gradient is
  subtle; on a phone in sunlight they look interchangeable.
- All messages span 100% width, which is fine for assistant output but makes
  user messages look like assistant blocks.
- Tool entries are collapsible but visually heavy and dominate scrolling.
- There's no "agent is thinking" indication beyond a streaming pill in the
  message header.
- There's no way to jump back to the latest message when the user has
  scrolled up — common while reviewing during a long generation.
- Inline status notes are centered pills but blend with the dark background.

We want a Claude-Code-mobile feel: assistant messages flush-left, user
messages right-aligned bubble, tool calls as low-key inline cards.

## Goals

1. **Distinct roles**: user = right-aligned purple bubble (≤ 84% width); asst
   = full-width with no border on mobile, subtle border on desktop; tool =
   collapsed compact card; status/system = ghost inline event.
2. **Streaming indicator**: pulsing dot + "thinking" mini-line on an
   assistant message marked `partial`.
3. **Scroll-to-latest FAB** appears in the chat history when the user has
   scrolled away from the bottom; tapping snaps to bottom and re-pins the
   stickToBottom state.
4. **Better empty state**: not "No chat history yet." plain text — a small
   illustration-less but humanized empty block explaining what happens when
   the agent runs.
5. **Markdown remains readable**: code blocks keep horizontal scroll inside
   their own container (no page-level overflow).

## Non-goals

- No reactions, edits, copy-message-to-clipboard chip (could be a follow-up).
- No avatar images (use textual role tag).

## ASCII

```text
┌──────────────────────────────────┐
│  ● agent                         │
│  Looking at auth.ts and finding  │
│  the misconfigured middleware.   │
│                                  │
│  ▣ shell · done · 230ms      ▾  │  ← collapsed tool card
│                                  │
│                       you  ▷    │
│      ┌─────────────────────────┐ │
│      │ fix the bug             │ │  ← right-aligned bubble
│      └─────────────────────────┘ │
│                                  │
│  ● agent ◌ ◌ ◌ thinking…         │  ← streaming dots
│  Patched 3 lines in              │
│  src/auth/middleware.ts          │
│                                  │
│  · attached at 12:01 ·          │  ← inline event
└──────────────────────────────────┘

    ▲ Latest (3)            ← FAB shown when scrolled up
```

## Behaviour

- Tool card: shows by default collapsed with title, tool name, status,
  duration if available, and `▾` chevron; expanding reveals the markdown
  body. Status pill stays.
- User bubbles: right-aligned with `align-self: flex-end`, max-width `min(84%, 560px)`.
- Streaming: if `item.kind === 'assistant_message' && item.partial`, show
  three small dots before the text and a subtle pulse.
- FAB: a small purple chip `▲ Latest (n)` where n is messages since
  un-stuck. Tap → smooth scrollTo bottom and re-pin.
- Empty state: card with `No messages yet.` + helper hint
  `Attach to send your first prompt.` (and when already attached:
  `Use + New prompt to get the agent working.`).

## Acceptance

- `data-testid="chat-history"` still wraps the scrollable area.
- `data-testid` `message-user_message`, `message-assistant_message`, and
  `tool-message` still set on the relevant entries.
- Code blocks do not cause page-level horizontal scroll on mobile.
- e2e test `expect chatHistoryBox.height > 140` continues to hold (we are
  reducing chrome, increasing this number).

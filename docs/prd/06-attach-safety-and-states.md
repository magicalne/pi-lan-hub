# PRD 06 — Attach / Takeover Safety & Read-Only States

## Why this matters

Agent sessions can be controlled by a terminal user simultaneously with the
web UI. If a phone-bound user accidentally takes over an in-flight terminal
session they can disrupt the workflow. The current UI handles this with:

- an attach confirmation sheet
- a `controlState` pill in tabs and the conversation strip

But on mobile a quick tap on `Attach to prompt` followed by `Attach and
prompt` is only two taps from disruption, and the visual difference
between read-only and attached states is subtle.

We want: **read-only state is loudly different, attach takes a clear,
deliberate, well-explained second step.**

## Goals

1. Read-only state has a small **amber strip** above the bottom dock that
   says: "Read-only — attach to send prompts." This must always be present
   when `controlState !== 'attached'`.
2. Compose pill in read-only state uses an amber tint (PRD 04).
3. Attach confirmation sheet keeps its current copy explaining the selected harness
   RPC control path and takeover risk (the e2e test asserts on that copy: "Attach
   to this session?" and "prompts require explicit control"). We polish
   the typography and add a small icon-led warning row.
4. After attach, the read-only strip disappears and the dock returns to
   its normal purple compose pill.

## Non-goals

- No "are you sure?" double-confirmation for prompts after attach.
- No per-prompt takeover analysis.

## ASCII

```text
Read-only dock
┌───────────────────────────────────┐
│ ⚠  Read-only — attach to prompt   │  ← amber strip
│ api-server@main · 23% ctx · ro    │
│ ┌──────────────────────────────┐  │
│ │  ↘  Attach to prompt          │ │  ← amber pill
│ └──────────────────────────────┘  │
└───────────────────────────────────┘

Attach sheet
┌───────────────────────────────────┐
│ ─────                              │
│ Read-only session            ×     │
│ Attach to this session?            │
│ ┌───────────────────────────────┐  │
│ │ ⚠  This node will attach by    │  │
│ │ spawning the configured agent  │  │
│ │ in RPC mode for the saved      │  │
│ │ session.                       │  │
│ │                                │  │
│ │ If another controller is       │  │
│ │ active, attaching may affect…  │  │
│ └───────────────────────────────┘  │
│           Cancel  |  Attach and    │
│                      prompt        │
└───────────────────────────────────┘
```

## Acceptance

- Read-only strip is rendered above the status bar when
  `controlState !== 'attached'`.
- `data-testid="attach-confirmation"` and `data-testid="attach-confirm"`
  continue to exist and operate.
- Copy strings asserted by e2e ("Attach to this session?", "prompts
  require explicit control") remain present.
- After successful attach, the strip is removed and the compose pill
  reflects the attached idle state.

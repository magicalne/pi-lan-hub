# PRD 08 — Visual Identity & Density Redesign

Status: **IMPLEMENTED & verified** — `bun run verify` green, slop scanner
reports zero un-pinned hits, mobile/desktop/wide screenshots confirm each
surface below.

## Why this exists

A kill-ai-slop audit (scanner + manual triage on mobile 390×844 and desktop
1280×800) found the current UI fails its primary job — reading and controlling
agent sessions from a phone:

- **Oversized type and padding.** Body text renders at 16–20 px with 14–20 px
  card padding; a phone shows ~2.5 message cards per screen. The bottom dock
  (readonly strip + status bar + giant CTA) burns ~180 px before any chat.
- **Gradient pile-up.** Violet→purple gradients on user bubbles, primary
  buttons, selected cards and picker rows; radial "atmosphere" gradients on
  the page background (kill-ai-slop tells 01 + 06, 25+ confirmed hits).
- **Kicker rows everywhere** (tell 10): `PROJECT ENTRY · FOLDERS ON DEMO MAC`,
  `COMMAND HELPERS`, `MODEL SELECTION`, `ACTIVE FIRST · RECENT NEXT`, …
- **Badge & pill spam**: two header status pills, `NATIVE`/`SLASH`/`insert`/
  `selected`/`200K context`/`reasoning`/`tap to switch` pills stacked on
  single rows.
- **Glassmorphism** (`backdrop-filter: blur` on 6 surfaces, tell 19) and an
  oversized 70 px drawer shadow (tell 20).
- **Mono font for UI labels** (tell 33) instead of code/paths only.

The accent violet itself is **not** slop: `AGENTS.md` mandates purple as the
active-runtime signal. What is slop is rendering it as gradients on every
surface. This PRD keeps one violet accent and strips everything else back.

## Design principles (binding)

1. **Chat is the product** — chrome yields vertical space to the timeline.
2. **One accent, flat.** Violet `#8b5cf6` appears as a solid color on exactly:
   selected states, the active runtime signal, the primary action. Never a
   gradient, never two accents in one surface.
3. **Hierarchy from scale and space** — 3 font sizes, 2 weights, whitespace.
   No kickers, no color-coded words, no pill stacks.
4. **Signals, not badges** — state shown as a small colored dot + plain text.
   Filled pills are reserved for nothing; interactive chips look like buttons.
5. **Solid surfaces** — flat backgrounds, 1 px hairline borders, 8 px radius,
   no blur, no atmosphere, shadows never larger than the element.
6. **Mono is data** — monospace for code, paths, model IDs, the status line.
   Never for UI labels.
7. **Density serves reading** — 14 px base type on all viewports; a phone
   shows ≥2× the content it does today.

## Token system (new `tokens.css`)

### Type scale

| Token          | Size | Use |
|----------------|------|-----|
| `--fs-title`   | 16px | sheet titles, header project name |
| `--fs-body`    | 14px | chat text, buttons, list rows, inputs |
| `--fs-small`   | 12px | meta rows, timestamps, secondary labels |
| `--fs-micro`   | 11px | status line, runtime/state labels |

Line-height 1.45 body / 1.3 title. Weights: 400 regular, 600 semibold only.

### Spacing scale

`--s1: 4px  --s2: 8px  --s3: 12px  --s4: 16px  --s5: 24px`
Card padding: `--s3` (mobile) / `--s3`–`--s4` (desktop). Section gaps `--s4`.

### Radius / borders / elevation

- `--radius: 8px` everywhere; `--radius-sm: 6px` for chips/inputs.
- Hairline `--border: rgba(255,255,255,.08)`; hover `--border-strong`.
- No `backdrop-filter` anywhere. Scrim: `rgba(0,0,0,.55)` solid.
- Elevation: sheets/drawer `0 8px 24px rgba(0,0,0,.4)` max; cards none.

### Color

- `--bg: #0b0d10` flat (no gradient), `--surface: #12151a`,
  `--surface-2: #181c23`, `--surface-3: #1f242d`.
- `--accent: #8b5cf6`, `--accent-ink: #c4b5fd` (text-on-dark accent),
  `--accent-wash: rgba(139,92,246,.12)` (selected row tint).
- Semantic: `--ok: #34d399`, `--warn: #fbbf24`, `--danger: #f87171` — used as
  dot/text color only, never as filled backgrounds except the 12% wash forms.

## Surface-by-surface decisions

### Header (mobile + desktop)

- One line, 44 px: `☰` · project name (semibold 16 px, tap opens drawer on
  mobile) · health dot + `connected` · `↻` node-actions icon.
- The session primary state (`busy` / `read-only`) renders as a colored dot +
  small text, not a filled pill. Both status texts stay in the DOM (e2e
  contract) — visually merged into the compact indicator.
- Kicker (`π node · Demo Mac`) and meta (`3 projects · pi · legacy-review`)
  stay in the DOM for the e2e contract but are visually hidden (`sr-only`).
- Desktop keeps the same one-line header; sidebar carries the project list.

### Project drawer / sidebar

- Drawer subtitle sentence ("One non-archived tab per project and harness.")
  is deleted. `ACTIVE FIRST · RECENT NEXT` kicker is deleted.
- Project row: name (14 px semibold) + path (12 px dim mono, truncated).
- Runtime entry: state dot (violet attached, green idle-attached, gray
  read-only) + runtime label (`OMP`/`pi`, 11 px caps dim) + session name +
  relative time. No filled pills; the active/selected entry uses
  `--accent-wash` + 2 px accent left rail. Inactive = gray text, per AGENTS.md.
- Drawer opens as a flat solid panel, no blur, tight shadow.

### Chat timeline

- User message: right-aligned, `max-width: min(84%, 560px)`, flat
  `--accent-wash` surface with 1 px accent-ish border, 12 px padding, 14 px
  text. No gradient, no heavy border-radius asymmetry.
- Assistant message: flush-left, full-width, **no card chrome** (no border,
  no fill) — separated by whitespace. Hierarchy from spacing, not boxes.
- Tool entries: single-line compact rows (12 px dim), expandable.
- Meta row (`You`/`Assistant` · state · time): 11–12 px dim; state rendered
  as text, not a pill.
- System events: centered inline 11 px dim text, no pill.

### Bottom dock

- **Two rows total**: status line + CTA row (~76 px). The separate
  `readonly-strip` warning row is merged into the CTA: on read-only sessions
  the attach button itself carries the warning (amber accent, label
  `Read-only — attach to prompt`). The `readonly-strip` testid stays in the
  DOM (visually merged) for the e2e/unit contract.
- Compose pill: solid `--accent` (attached) / solid amber surface
  (read-only) / accent with busy state; 40 px tall, 8 px radius, 14 px
  semibold label. No gradient, no giant glow.
- Stop button: 40 px square icon button, danger tint on hover.

### Status bar

- Single line, 11 px mono, `status-line` element preserved.
- Segments keep full text in DOM (e2e asserts `ctx`, branch, model,
  thinking). Mobile curation: token counts and timestamp collapse into a
  `status-tail` that is visually hidden below 640 px; project/ctx/state/
  harness/model/thinking segments shrink with per-segment ellipsis so the
  line never wraps and never truncates to gibberish mid-word without
  ellipsis styling.

### Sheets & pickers

- No kicker rows. Sheet head: 16 px semibold title + `×` close.
- Sheet descriptions: ≤1 short user-facing line, or deleted. Meta copy that
  describes the UI itself ("…with the same full-screen picker style as model
  selection") is deleted (see PRD 09).
- List rows: flat `--surface`, hairline border, 12 px padding; selected row =
  `--accent-wash` + accent text check; unavailable rows = dim + plain-text
  reason (no pill).
- Kind labels (`NATIVE`/`SLASH`) become plain 11 px dim text, not filled
  badges. `insert` actions become small ghost buttons, not pills.
- Primary actions: solid `--accent`, 40 px, 8 px radius, no gradient.

### Buttons & chips (global)

- Primary: solid accent, white text. Secondary/ghost: transparent + hairline
  border. Danger: `--danger` text/border, never filled red unless confirming
  a destructive action.
- Helper chips in the prompt sheet (model / thinking / commands / skills /
  stop) are 32 px ghost buttons with 12 px labels, no filled pills.
- Focus rings: 2 px `--accent` outline, visible on keyboard focus.

## Acceptance

- `node .pi/skills/kill-ai-slop/scripts/scan.mjs apps/web/src` reports no
  un-ignored hits for tells 01, 06, 10, 19, 20, 33 (intentional keeps are
  pinned with `deslop-ignore` + reason).
- Mobile 390×844: header ≤48 px; bottom dock ≤96 px; ≥5 session rows visible
  in drawer; user/assistant messages visually distinct at a glance.
- No core-screen horizontal scrolling; status line single-line at 320 px.
- All existing e2e strings and `data-testid`s remain in the DOM.
- `bun run verify` green.

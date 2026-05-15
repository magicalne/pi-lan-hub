# Test matrix

## If you changed protocol or shared state

Files often touched:

- `packages/protocol/src/*`
- `packages/shared/src/*`
- `tests/fixtures/protocol/*`
- `tests/unit/*`

Run:

```bash
bun run typecheck
bun run test:unit
```

## If you changed hub or node flow

Files often touched:

- `apps/hub/src/*`
- `apps/node/src/*`
- `extensions/pi-lan-hub.ts`
- `tests/integration/*`

Run:

```bash
bun run typecheck
bun run test:integration
```

## If you changed tmux behavior

Files often touched:

- `apps/node/src/tmux.ts`
- `tests/tmux/*`

Run:

```bash
bun run typecheck
bun run test:tmux
```

## If you changed UI / mobile UX

Files often touched:

- `apps/web/src/*`
- `packages/shared/src/demo.ts`
- `tests/e2e/*`

Run:

```bash
bun run typecheck
bun run test:e2e
```

## If you changed more than one layer

Run the targeted suites first, then:

```bash
bun run verify
```

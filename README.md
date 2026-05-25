# pi-lan-hub

LAN-first, mobile-friendly web control surface for local agent sessions, with OMP as the default runtime.

## What changed

This project is now **node-only**.

- run one node on each Mac
- open that node directly from your phone or browser
- browse local session history from the local harness session folders, default `~/.omp/agent/sessions/` plus legacy `~/.pi/agent/sessions/`
- attach to a session when you want harness RPC control

There is **no hub server** anymore.

## Runtime defaults and compatibility

- New installs default to `omp` and `~/.omp/agent`.
- One node can project both OMP and legacy `pi` session history when those harness homes exist side-by-side.
- Attach, prompt, and helper flows use the selected session's own harness runtime (`omp` for OMP sessions, `pi` for legacy `pi` sessions).
- Existing `pi` installs can still be targeted with `--agent-command "$(which pi)"` and `--agent-dir ~/.pi/agent`.
- Legacy CLI aliases `--pi-command` and `--pi-agent-dir` remain accepted during the transition.

## Quick start

1. Install dependencies:
   - `bun install`
2. Start the node:
   - `bun run dev:node`
3. Open the node in a browser:
   - `http://localhost:8347`
4. For live web development, optionally run the Vite UI in another terminal:
   - `bun run dev:web`
   - it binds to `0.0.0.0:5173` and proxies `/api` + `/ws` to the node on `127.0.0.1:8347`
5. From a phone on the same LAN, open either:
   - `http://<mac-lan-ip>:8347` for the node-served built UI
   - `http://<mac-lan-ip>:5173` for the Vite dev UI
6. Browse local sessions.
7. Attach to a session before sending prompts.
8. Run the doctor command if something looks wrong:
   - `bun run doctor`
9. Run the full verification suite before shipping changes:
   - `bun run verify`

## Useful commands

- `bun run dev:node`
- `bun run dev:web`
- `bun run build`
- `bun run build:launcher`
- `bun run verify`
- `bun run doctor`

## Binary launcher

This repo builds a compiled launcher binary at:

- `apps/node/dist/pi-lan-hub-launcher`

Build it together with the production web UI:

```bash
bun run build
```

Run the stable binary service:

```bash
./apps/node/dist/pi-lan-hub-launcher \
  --repo-root "$PWD" \
  --port 8347 \
  --agent-command "$(which omp)" \
  --node-command "$(which node)"
```

On first start, the compiled launcher stages the matching `@oh-my-pi/pi-natives` addon from the checkout under `--repo-root` into `~/.omp/natives/<version>/`, so keep `bun install` current in that repo before launching it.

Useful launcher flags:

- `--data-dir <path>` for an isolated service state directory
- `--host <host>` to override bind address
- `--web-dist <path>` to point at a different built UI directory
- `--agent-dir <path>` for isolated test sessions
- `--label <text>` and `--poll-interval-ms <ms>` for node tuning
- `--allow-public` to disable the private-LAN guardrail
- `--no-rpc-extensions` to start agent RPC without extensions

If your `omp` command is a Node script, for example `#!/usr/bin/env node` under `~/.bun/bin/omp`, and your Node runtime comes from `fnm`, `nvm`, or another shell-only setup, pass `--node-command` so the launcher can resolve it reliably.

If you are still targeting a legacy `pi` install, use `--agent-command "$(which pi)" --agent-dir ~/.pi/agent` or the legacy `--pi-*` aliases.

## Dev workflow

Dev keeps the old two-process model:

1. node server
2. web dev server

Use ports different from the stable launcher instance.
For example, if the binary is using `8347`, use `8348` for dev node and `5173` for dev web:

```bash
bun run apps/node/src/cli.ts --port 8348 --agent-command "$(which omp)"
PI_NODE_URL=http://127.0.0.1:8348 bun run --cwd apps/web dev -- --host 0.0.0.0 --port 5173
```

## Current product shape

- left sidebar with one session tab per project
- markdown chat history
- sticky prompt composer with stop/model/thinking/slash/skill helpers
- full-screen mobile-friendly model and thinking pickers sourced from the current runtime plus `settings.json`
- full-screen helper pickers for slash commands and skills
- trusted-LAN node restart action for CLI/launcher-managed nodes
- dense bottom status bar
- mobile-first dark UI

## Project skill

This repo includes a project-local Pi skill for feature verification:

- `/skill:node-hub-ui-testing`

It helps future agents choose the right unit, integration, tmux, e2e, and manual smoke checks for changes that touch the node and UI.

Read `PLAN.md` for the current architecture and `AGENTS.md` for repo rules.

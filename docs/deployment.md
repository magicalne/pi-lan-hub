# Deployment

## Node

Run one node on each Mac that hosts OMP or other supported agent work:

```bash
bun run dev:node
```

Default config path:

- `~/Library/Application Support/pi-lan-hub/node.json`

Typical browser URL:

- local: `http://localhost:8347`
- phone on same LAN: `http://<mac-lan-ip>:8347`

Important behavior:

- reads local sessions from the configured primary harness folder and its side-by-side peers when present, default `~/.omp/agent/sessions/` plus legacy `~/.pi/agent/sessions/`
- serves the web UI directly
- attaches harness RPC control only when requested, using the selected session's own harness runtime
- keeps all control actions scoped to the selected session's harness

Optional testing override:

- `--agent-dir <path>` points the node at an alternate primary harness directory for isolated testing

## Runtime selection

OMP is the default runtime.

- default command: `omp`
- default agent home: `~/.omp/agent`
- legacy `pi` sessions are auto-discovered when `~/.pi/agent` sits alongside the configured OMP home
- if you still need legacy `pi` as the primary harness, pass `--agent-command "$(which pi)" --agent-dir ~/.pi/agent`
- legacy aliases `--pi-command` and `--pi-agent-dir` remain accepted during the transition
- run multiple nodes only when you need isolated non-sibling harness homes or separate LAN endpoints

## Binary launcher

Build the production web UI plus the compiled launcher binary:

```bash
bun run build
```

Output binary:

- `apps/node/dist/pi-lan-hub-launcher`

Run the stable long-running service:

```bash
./apps/node/dist/pi-lan-hub-launcher \
  --repo-root "$PWD" \
  --port 8347 \
  --agent-command "$(which omp)" \
  --node-command "$(which node)"
```

On first start, the compiled launcher stages the matching `@oh-my-pi/pi-natives` addon from the checkout under `--repo-root` into `~/.omp/natives/<version>/`, so keep `bun install` current in that repo before launching it.

This binary is the stable daily-use entrypoint.
When you want to roll out an update, build a new binary and restart it.

When the node is running from the CLI or launcher entrypoint, the web UI can also request a restart of that process on the same port. This is intended for trusted-LAN use from a phone when terminal access is inconvenient.

### Useful launcher flags

- `--repo-root <path>` - checkout containing `node_modules` and `apps/`
- `--data-dir <path>` - isolated config/data dir for that launcher instance
- `--host <host>` - bind host, default `0.0.0.0`
- `--port <port>` - node port
- `--web-dist <path>` - built web assets directory used by the node server
- `--agent-command <path>` - explicit agent executable path
- `--node-command <path>` - explicit `node` path for shebang resolution
- `--agent-dir <path>` - alternate agent dir for isolated testing
- `--label <text>` - override node label
- `--poll-interval-ms <ms>` - polling override
- `--allow-public` - disable private-IP-only browser restriction
- `--no-rpc-extensions` - start agent RPC without extensions

Legacy aliases:

- `--pi-command <path>` - compatibility alias for `--agent-command`
- `--pi-agent-dir <path>` - compatibility alias for `--agent-dir`

### Runtime path notes

If `omp` is installed somewhere unusual, pass `--agent-command /absolute/path/to/omp`.

If that `omp` entrypoint is a Node script using `#!/usr/bin/env node`, also pass `--node-command /absolute/path/to/node` so the launcher can resolve Node even outside your interactive shell setup.

If you are still targeting legacy `pi`, point `--agent-command` and `--agent-dir` at the legacy install and session home instead of changing the node UI behavior.

### Service data directories

By default the launcher uses:

- `~/Library/Application Support/pi-lan-hub/services/stable`

Override with `--data-dir` if you want a custom location.

## Dev workflow

Dev keeps the older two-process flow:

```bash
bun run apps/node/src/cli.ts --port 8348 --agent-command "$(which omp)"
PI_NODE_URL=http://127.0.0.1:8348 bun run --cwd apps/web dev -- --host 0.0.0.0 --port 5173
```

Use ports different from the stable launcher service so you can keep daily use online while testing new work locally.

## Web development server

For live UI development, run the node and Vite dev server in separate terminals:

```bash
bun run dev:node
bun run dev:web
```

The Vite dev server binds to `0.0.0.0:5173` so it can be opened from a phone on the same LAN:

- `http://<mac-lan-ip>:5173`

It proxies browser API and WebSocket traffic to the node at `http://127.0.0.1:8347` by default. If your node uses another URL, set `PI_NODE_URL`:

```bash
PI_NODE_URL=http://127.0.0.1:9000 bun run dev:web
```

## Network note

There is no admin-token browser flow in v1.
Run the node only on a trusted LAN.
Private-IP-only restriction can remain enabled by default, and phone access expects the phone to be on a private LAN address range.

If the phone cannot connect:

1. confirm the Mac and phone are on the same network/VLAN
2. open `http://<mac-lan-ip>:8347/api/health` or `http://<mac-lan-ip>:5173` from the phone
3. check the macOS firewall prompt/settings for Bun or Node
4. ensure the dev server is not bound to localhost-only

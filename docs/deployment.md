# Deployment

## Node

Run one node on each Mac that hosts `pi` work:

```bash
bun run dev:node
```

Default config path:

- `~/Library/Application Support/pi-lan-hub/node.json`

Typical browser URL:

- local: `http://localhost:8347`
- phone on same LAN: `http://<mac-lan-ip>:8347`

Important behavior:

- reads local sessions from `~/.pi/agent/sessions/`
- serves the web UI directly
- attaches pi RPC control only when requested

Optional testing override:

- `--pi-agent-dir <path>` points the node at an alternate `pi` agent directory for isolated testing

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
  --pi-command "$(which pi)" \
  --node-command "$(which node)"
```

This binary is the stable daily-use entrypoint.
When you want to roll out an update, build a new binary and restart it.

### Useful launcher flags

- `--repo-root <path>` - checkout containing `node_modules` and `apps/`
- `--data-dir <path>` - isolated config/data dir for that launcher instance
- `--host <host>` - bind host, default `0.0.0.0`
- `--port <port>` - node port
- `--web-dist <path>` - built web assets directory used by the node server
- `--pi-command <path>` - explicit `pi` executable path
- `--node-command <path>` - explicit `node` path for `pi` shebang resolution
- `--pi-agent-dir <path>` - alternate agent dir for isolated testing
- `--label <text>` - override node label
- `--poll-interval-ms <ms>` - polling override
- `--allow-public` - disable private-IP-only browser restriction
- `--no-rpc-extensions` - start pi RPC without extensions

### Runtime path notes

If `pi` is installed somewhere unusual, pass `--pi-command /absolute/path/to/pi`.

If that `pi` entrypoint is a Node script using `#!/usr/bin/env node`, also pass `--node-command /absolute/path/to/node` so the launcher can resolve Node even outside your interactive shell setup.

### Service data directories

By default the launcher uses:

- `~/Library/Application Support/pi-lan-hub/services/stable`

Override with `--data-dir` if you want a custom location.

## Dev workflow

Dev keeps the older two-process flow:

```bash
bun run apps/node/src/cli.ts --port 8348 --pi-command "$(which pi)"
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

## Voice input on LAN HTTP

Voice prompting uses the local `dictation` service through the node:

- browser uploads audio to `POST /api/stt/transcribe`
- node forwards it to local `dictation`
- transcript is inserted into the composer for review

Important browser limitation:

- **in-page mic recording** uses `getUserMedia()` + `MediaRecorder`
- those APIs require a **secure context** (`https://`, `localhost`, or `127.0.0.1`)
- a phone visiting `http://<mac-lan-ip>:8347` is **not** a secure context

So on plain LAN HTTP from a phone, pi-lan-hub cannot force in-page recording.
The browser fallback is a file/capture input, which usually opens the OS recorder or audio picker:

- Android Chrome / Brave: usually opens the system recorder flow
- iOS Safari: usually opens Files / Voice Memos style picker flow

This is expected browser behavior, not a pi-lan-hub page.

If you want to use voice prompting on LAN HTTP today, the supported behavior is:

1. tap the mic/upload affordance
2. record or pick audio through the browser / OS flow
3. let pi-lan-hub upload that file to `dictation`
4. review the transcript in the composer before sending

## Network note

There is no admin-token browser flow in v1.
Run the node only on a trusted LAN.
Private-IP-only restriction can remain enabled by default, and phone access expects the phone to be on a private LAN address range.

If the phone cannot connect:

1. confirm the Mac and phone are on the same network/VLAN
2. open `http://<mac-lan-ip>:8347/api/health` or `http://<mac-lan-ip>:5173` from the phone
3. check the macOS firewall prompt/settings for Bun or Node
4. ensure the dev server is not bound to localhost-only

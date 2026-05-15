# PRD — Voice prompting via the local `dictation` service

Status: **accepted / implemented v1**.

This document rolls back the experimental HTTPS / browser-flag redesigns and describes the behavior that actually ships today:

- when the browser exposes in-page microphone capture, pi-lan-hub records in-page and uploads the audio blob to the node
- when the browser does **not** expose in-page microphone capture, pi-lan-hub falls back to audio-file upload via the browser's capture picker
- on plain `http://<lan-ip>:8347` from a phone, that fallback usually means the browser opens the system recorder or audio picker

That last point is not a product preference. It is a browser platform constraint and is documented explicitly in §3.

The STT backend in v1 is fixed to **`dictation`** running on the same Mac, typically at `http://127.0.0.1:47832`.

---

## 1. Goals and non-goals

### Goals

- Add a mic affordance to the prompt composer for attached sessions.
- Keep the flow mobile-friendly and review-first: transcript is inserted into the textarea, never auto-sent.
- Proxy all STT traffic through the node so the browser never sees the `dictation` token.
- Work on the local Mac and from phones on the same LAN.
- Degrade gracefully when the browser cannot do in-page recording or when `dictation` is offline.

### Non-goals

- Forcing in-page mic recording on plain LAN HTTP from a normal mobile browser.
- TLS setup, self-signed cert management, Tailscale, or browser-flag onboarding as part of this feature.
- Streaming partial transcripts.
- Cloud STT providers in v1.
- Auto-send after transcription.
- Writing anything directly into `pi` session files.

---

## 2. User stories

1. **Secure-context / localhost path**: as a user on localhost or another secure context, I hold the mic button, speak, release, and see the transcript inserted into the composer.
2. **LAN HTTP phone path**: as a phone user on plain `http://<lan-ip>:8347`, I can still record audio and upload it for transcription, even if the browser must hand me off to the OS recorder first.
3. **Offline path**: as a user with `dictation` offline, I see a clear inline reason instead of a broken mic.
4. **Safety path**: as a user, nothing is auto-sent; I review the transcript before sending it to `pi`.

---

## 3. Important platform constraint: why plain HTTP cannot do in-page mic capture

This is the core constraint that shaped the shipped design.

### 3.1 The two browser audio paths

On a phone browser there are only two relevant paths for voice capture:

| Path | Browser API | Works on plain LAN HTTP? | UX |
| --- | --- | --- | --- |
| In-page recording | `navigator.mediaDevices.getUserMedia()` + `MediaRecorder` | **No** | We fully control the UI inside the page. |
| File/capture upload | `<input type="file" accept="audio/*" capture="user">` | **Yes** | The browser usually hands off to the OS recorder or audio picker. |

### 3.2 What browsers block

The in-page mic APIs are restricted to **secure contexts**.
That means they work on:

- `https://...`
- `http://localhost`
- `http://127.0.0.1`

A phone visiting `http://192.168.x.x:8347` is **not** in a secure context, so browsers normally block `getUserMedia()` there.

### 3.3 Why we cannot "just capture the audio file in-page"

Saving an audio file after recording is easy.
The blocker is **capturing microphone audio in the page at all**.

On plain LAN HTTP, the browser does not expose the in-page mic APIs. Without those APIs, the page has no way to start or stop recording itself, show a real waveform tied to the live mic stream, or keep the user inside the page during capture.

The only browser-supported fallback is the file/capture input, and that path belongs to the browser / OS, not to pi-lan-hub.

### 3.4 Consequence for pi-lan-hub

On plain `http://<lan-ip>:8347` from a phone, pi-lan-hub can do one of two honest things:

1. show the in-page mic UI only when the browser actually supports it
2. otherwise fall back to file/capture upload and explain why

That is what the current implementation does.

If true in-page recording on a phone over LAN HTTP is ever required without browser security exceptions, the solution is **not** a different web API; it would require either:

- a secure origin
- a browser-specific trust/flag workaround
- or a native/mobile wrapper

Those are outside this rolled-back PRD.

---

## 4. Browser-side behavior

### 4.1 Availability model

The composer mic behavior depends on two conditions:

- **browser support** for `MediaRecorder` + `getUserMedia`
- **STT reachability** from the node (`/api/stt/config`)

Current behavior:

| Condition | UI behavior |
| --- | --- |
| `stt.enabled=false` | mic button hidden |
| supported + reachable | in-page hold-to-record button |
| unsupported/insecure + reachable | fallback upload button with inline hint |
| supported + unreachable | disabled mic with inline reason |
| unsupported/insecure + unreachable | disabled/unavailable state with inline reason |

### 4.2 In-page recording path

When the page can use `MediaRecorder`:

- the mic button supports hold-to-talk
- `pointerdown` starts recording
- `pointerup` stops and uploads
- dragging off the button arms cancel; release cancels
- recording shorter than 300 ms is rejected with `Hold to record`
- max duration is 60 s
- resulting audio blob is uploaded to `/api/stt/transcribe`
- returned transcript is inserted into the composer at the caret
- the user still presses the normal send button manually

### 4.3 Fallback upload path

When in-page capture is unavailable, the web UI falls back to a hidden file input:

```html
<input type="file" accept="audio/*" capture="user">
```

Current user-visible behavior:

- inline hint: `No HTTPS — upload a recording instead`
- mic button still appears, but it opens the browser's audio capture / picker flow
- after the browser returns an audio file, pi-lan-hub uploads it to `/api/stt/transcribe`
- transcript is inserted into the composer the same way as the in-page path

Expected mobile behavior:

- **Android Chrome / Brave**: usually opens the system sound recorder app/page
- **iOS Safari**: usually opens Files / Voice Memos style picker UX

This hand-off is expected. It is the browser's fallback path, not a custom pi-lan-hub screen.

### 4.4 Inline states and copy

Current inline states in `MicButton`:

- recording: timer + `release to send` / `release to cancel`
- processing: `Transcribing…`
- error: inline error chip
- insecure fallback hint: `No HTTPS — upload a recording instead`
- disabled reason: `Voice input needs HTTPS or localhost` or `Dictation service offline (run \`dictation serve\`)`

### 4.5 Transcript insertion

On success:

- insert `text` at the current textarea caret
- preserve surrounding draft text
- keep the transcript in the composer for review
- do **not** auto-send

---

## 5. Node-side behavior

### 5.1 Config

Node config lives in `~/Library/Application Support/pi-lan-hub/node.json`.

STT config shape in v1:

```jsonc
{
  "stt": {
    "enabled": true,
    "provider": "dictation",
    "dictation": {
      "baseUrl": "http://127.0.0.1:47832",
      "token": null,
      "requestTimeoutMs": 120000,
      "healthTtlMs": 30000,
      "maxBytes": 5242880,
      "maxDurationSec": 60
    }
  }
}
```

Notes:

- `provider` is fixed to `dictation` in v1
- the node holds the token; the browser never receives it
- if `stt` is omitted, the runtime falls back to the default local `dictation` URL

### 5.2 HTTP endpoints

#### `GET /api/stt/config`

Returns browser-facing STT capability info:

```jsonc
{
  "enabled": true,
  "provider": "dictation",
  "reachable": true,
  "lastCheckedAt": 1731600000000,
  "maxDurationSec": 60,
  "maxBytes": 5242880,
  "acceptedMimes": ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/x-wav", "audio/aac", "audio/flac"]
}
```

The same `stt` snapshot is also included in browser bootstrap when available.

#### `POST /api/stt/transcribe`

Request shape in the current implementation:

- method: `POST`
- body: raw audio bytes
- content type: any `audio/*` or `application/octet-stream`
- query: optional `?correct=true|false`, default `true`

Behavior:

1. validate content type and size
2. forward bytes to `dictation` at:
   - `POST ${baseUrl}/transcribe?insert=false&correct=<...>`
3. project only safe fields back to the browser

Success response:

```jsonc
{
  "ok": true,
  "text": "Hello there.",
  "rawText": "hello there",
  "language": "English",
  "durationMs": 1432,
  "provider": "dictation"
}
```

Failure response:

```jsonc
{ "ok": false, "error": "dictation unreachable: ECONNREFUSED" }
```

The node does **not** forward sensitive `dictation` response fields such as file paths or context blobs.

### 5.3 Why proxy through the node

- keeps the `dictation` token server-side
- keeps `dictation` loopback-only
- avoids CORS and LAN exposure of the dictation service
- keeps logging and redaction in one place

---

## 6. Protocol additions

Relevant protocol shape in `packages/protocol/src/stt.ts`:

```ts
export const SttConfigSchema = z.object({
  enabled: z.boolean(),
  provider: z.string(),
  reachable: z.boolean(),
  lastCheckedAt: z.number().int().nonnegative(),
  maxDurationSec: z.number().int().positive(),
  maxBytes: z.number().int().positive(),
  acceptedMimes: z.array(z.string()),
});
```

`BootstrapState` includes an optional `stt` field so the browser can render the mic immediately after bootstrap.

---

## 7. Files involved

Implemented files for this feature:

| File | Purpose |
| --- | --- |
| `packages/protocol/src/stt.ts` | STT protocol schemas |
| `packages/protocol/src/entities.ts` | bootstrap includes optional `stt` |
| `packages/shared/src/config.ts` | node STT config schema |
| `packages/shared/src/state.ts` | preserves prior `stt` state if a websocket bootstrap omits it |
| `apps/node/src/stt/dictation-client.ts` | `dictation` health + transcribe proxy |
| `apps/node/src/stt/runtime.ts` | STT snapshot and MIME/health policy |
| `apps/node/src/server.ts` | `/api/stt/config`, `/api/stt/transcribe`, bootstrap STT inclusion |
| `apps/node/src/service.ts` | websocket bootstrap extras support |
| `apps/web/src/useVoiceRecorder.ts` | in-page recording + upload logic |
| `apps/web/src/MicButton.tsx` | mic UI, disabled reasons, file-upload fallback |
| `tests/unit/stt.test.ts` | unit coverage for `DictationClient` and `SttRuntime` |
| `tests/integration/stt-transcribe.test.ts` | node HTTP integration coverage |
| `tests/e2e/demo-node.ts` | fake dictation server for browser tests |
| `tests/e2e/stt-mic.spec.ts` | browser coverage for mic UI and fallback upload |

---

## 8. Verification

### Unit

`tests/unit/stt.test.ts` covers:

- `DictationClient.health()` success and offline cases
- auth header forwarding
- response projection from `dictation`
- `{ ok: false, error }` mapping
- timeout handling
- `SttRuntime.snapshot()` health reporting
- MIME acceptance rules

### Integration

`tests/integration/stt-transcribe.test.ts` covers:

- `GET /api/stt/config`
- `POST /api/stt/transcribe` happy path
- auth header forwarding to `dictation`
- stripping sensitive response fields
- unsupported content type → `415`
- upstream `dictation` error → `502`

### Browser automation

`tests/e2e/stt-mic.spec.ts` covers:

- mic enabled when browser supports `MediaRecorder` and STT is reachable
- fallback upload path when `MediaRecorder` / `getUserMedia` are unavailable
- end-to-end transcript insertion into the composer
- deterministic fake `MediaRecorder` happy path

Browser tests drive the hidden file input directly; they do not try to automate the OS recorder UI.

---

## 9. Product decision summary

The shipped v1 design is intentionally conservative:

- **prefer** in-page recording when the browser truly allows it
- **fall back** to file/capture upload when the browser does not
- explain the limitation inline instead of pretending the browser can do something it cannot

This is the correct behavior for a LAN-first web UI running on plain HTTP.

If future product direction changes and true in-page phone recording becomes mandatory on LAN, that decision should be tracked as a **new** PRD with one of these explicit prerequisites:

- secure origin support
- browser-specific trust/flag setup
- or a native companion/wrapper

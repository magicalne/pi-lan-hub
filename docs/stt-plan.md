# STT (Speech-to-Text) Plan

Status: **proposal**, no code changes yet.
Owner: pi-lan-hub node + web UI.
Scope: let users dictate prompts in the mobile/web UI and have them transcribed before being sent to `pi` via RPC.

This plan covers:

1. Provider landscape (researched).
2. Provider abstraction in the node.
3. Audio capture in the browser.
4. UI/UX for "press to record".
5. Configuration, permissions, and security.
6. Rollout phases.

---

## 1. Provider landscape

We want to support **three families** of STT, all behind one common interface. The user picks which one to use in settings; the node performs the actual call.

### 1.A Apple native (on-device, macOS only)

Modern macOS ships excellent on-device speech recognition. We can drive it from a Bun/Node child process via existing CLI wrappers, so we don't have to write Swift in v1.

Options:

- **`hear`** (`sveinbjornt/hear`) — Homebrew-installable CLI wrapping `SFSpeechRecognizer`. Reads audio from stdin or a file, prints text. Mature, simple, perfect for v1.
- **Apple `SpeechAnalyzer` / `SpeechTranscriber`** (macOS 26 / "Apple Intelligence" stack) — fastest path on Apple Silicon, on-device, multi-language. No first-party CLI yet, but third-party wrappers exist; we can also write a tiny Swift helper later.
- **MacWhisper `mw` CLI**, **Spokenly CLI**, **exectx/dictation** — third-party apps with CLI bridges. Useful if a user already has them, but we should not require them.

Recommendation: v1 supports `hear` as the "Apple native" backend (auto-detect via `which hear`), with a path to add a native Swift helper later for `SpeechAnalyzer`.

Pros: free, offline, private, no API keys, no network.
Cons: macOS-only (fine — node already runs on Mac); user must `brew install hear` and grant Speech Recognition + Microphone permissions to the binary.

### 1.B Local open-source models

Run an inference engine on the same Mac as the node. Audio is uploaded from browser → node → local engine → text.

Options ranked for Apple Silicon:

- **`whisper.cpp`** — most portable, Metal backend, easy to ship, well-known. Good default.
- **`mlx-whisper`** (Apple MLX) — ~2–3x faster than `whisper.cpp` on M-series in current benchmarks. Python install.
- **WhisperKit** (Argmax, Swift/CoreML) — lowest latency, but Swift-only integration.
- **Lightning-Whisper-MLX** — reported ~10x speedup over vanilla whisper for streaming.
- **`faster-whisper`** (CTranslate2) — Python, CPU/GPU; works but not Apple-optimized.
- **Parakeet** (NVIDIA NeMo, English-only) — fastest English-only path via Core ML port.
- **Qwen-Audio / Qwen2-Audio-ASR** — viable via `transformers` or vLLM, heavier setup, multilingual; offer as a power-user option.

Recommendation: v1 supports two local backends behind a common adapter:

1. **`whisper.cpp`** (default local) — small/medium/large model selectable. We shell out to the `whisper-cli` (or `main`) binary.
2. **`mlx-whisper`** (fast local) — `python -m mlx_whisper` invocation; opt-in.

Models are pulled from Hugging Face on first use and cached under `~/.pi-lan-hub/stt/models/`. We do **not** bundle weights.

Pros: free, offline, private, full control of model.
Cons: setup cost (binary or `pip install`), disk space, cold-start latency.

### 1.C Third-party API providers

For users who want zero local setup. The node calls a cloud API with the user-supplied key.

Free-tier-friendly options researched:

- **Groq** — `whisper-large-v3` and `whisper-large-v3-turbo`. Generous free tier (rate-limited), extremely fast (sub-second for short clips). **Best default cloud provider.** OpenAI-compatible API shape.
- **OpenAI** — `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe`. Paid only, but ubiquitous keys.
- **Deepgram** — Nova-3, low latency, $200 free credit. Custom JSON API.
- **AssemblyAI** — free hours/month, English-strong.
- **Gladia** — free tier, OpenAI Whisper backend hosted.
- **ElevenLabs Scribe** — newer, high accuracy, free tier.
- **Cloudflare Workers AI** — `@cf/openai/whisper`, very cheap, free daily quota.
- **Azure / Google Cloud / AWS Transcribe** — enterprise, not free-tier friendly.

Recommendation for v1: ship adapters for **Groq**, **OpenAI**, and **Deepgram**. Groq is the default cloud option because of its free tier and speed. Add an **"OpenAI-compatible"** generic adapter so users can point at any Whisper-style endpoint (LM Studio, vLLM, OpenRouter, Gladia in OpenAI-compat mode, etc.) without code changes.

Pros: no local setup, best accuracy on hard audio (large-v3).
Cons: needs API key, audio leaves the LAN, free tiers have rate limits.

### 1.D Browser-only fallback (bonus, not a "provider")

`window.SpeechRecognition` (Web Speech API):

- Works on Chrome/Edge and Safari iOS 14.5+ (with caveats).
- No network audio upload from us — Safari/Chrome stream to Apple/Google.
- Quality and behavior vary; iOS Safari requires a user gesture.

Treat this as a special "browser" provider implemented entirely client-side. Useful when the node has nothing configured and the user just wants something to work. Mark as "best-effort, browser-controlled".

### 1.E Summary matrix

| Provider              | Family    | Offline | macOS-only | Key needed | Default for |
| --------------------- | --------- | ------- | ---------- | ---------- | ----------- |
| `hear` (Apple SR)     | native    | yes     | yes        | no         | privacy     |
| Apple SpeechAnalyzer  | native    | yes     | yes        | no         | future      |
| whisper.cpp           | local OSS | yes     | no         | no         | local def.  |
| mlx-whisper           | local OSS | yes     | yes (AS)   | no         | speed       |
| Qwen-Audio (advanced) | local OSS | yes     | no         | no         | power user  |
| Groq                  | cloud     | no      | no         | yes        | cloud def.  |
| OpenAI                | cloud     | no      | no         | yes        | -           |
| Deepgram              | cloud     | no      | no         | yes        | -           |
| OpenAI-compatible     | cloud     | no      | no         | yes        | flexibility |
| Web Speech API        | browser   | no      | no         | no         | fallback    |

---

## 2. Provider abstraction (node side)

New package: `packages/stt/`.

Common interface (sketch, not code yet):

```
interface SttProvider {
  id: string;                     // "apple-hear" | "whisper-cpp" | "mlx-whisper" | "groq" | "openai" | "deepgram" | "openai-compat" | "browser"
  label: string;                  // human label
  capabilities: {
    streaming: boolean;           // true if it can emit partials
    needsApiKey: boolean;
    offline: boolean;
    languages: "auto" | string[]; // "auto" = model decides
  };
  transcribe(input: SttRequest): Promise<SttResult>;
  transcribeStream?(input: SttRequest): AsyncIterable<SttPartial>;
}

interface SttRequest {
  audio: { format: "webm" | "ogg" | "wav" | "mp3" | "mp4"; data: Buffer | ReadableStream };
  language?: string;              // ISO code, or undefined for auto
  prompt?: string;                // bias text (Whisper-style)
  sampleRateHz?: number;
}

interface SttResult { text: string; durationMs: number; provider: string; raw?: unknown }
```

Concrete adapters in v1:

- `apple-hear.ts` — spawns `hear -d -i <wavfile>`; converts WebM→WAV via `ffmpeg` (or `afconvert`, which is built-in on macOS) before calling.
- `whisper-cpp.ts` — spawns `whisper-cli -m <model.gguf> -f <wavfile> -otxt`.
- `mlx-whisper.ts` — spawns `python -m mlx_whisper <wavfile> --model <id>`.
- `groq.ts` — POST `https://api.groq.com/openai/v1/audio/transcriptions`, multipart form, `model=whisper-large-v3-turbo` by default.
- `openai.ts` — POST `https://api.openai.com/v1/audio/transcriptions`.
- `deepgram.ts` — POST `https://api.deepgram.com/v1/listen`, query params for model/language.
- `openai-compat.ts` — same shape as `openai.ts` but with a user-provided base URL + model id.
- `browser.ts` — no node side; UI renders text directly and posts plain text to the prompt endpoint.

Selection logic:

- Node loads `stt.config.json` (see §5).
- `GET /api/stt/providers` returns enabled providers and their capabilities so the UI can render the picker and show "browser" only when nothing else is configured.
- `POST /api/stt/transcribe` accepts an audio blob plus `providerId` and returns `{ text }`.
- `POST /api/stt/stream` (later) opens a WebSocket for partials.

Audio normalization helper:

- Browser sends `audio/webm;codecs=opus` (Chrome/Android) or `audio/mp4` (iOS Safari).
- Node has one helper `toWav16kMono(input)` using `ffmpeg` (already easy to require) or macOS `afconvert`. All adapters consume the normalized WAV.

---

## 3. Browser audio capture

- Use `navigator.mediaDevices.getUserMedia({ audio: true })`.
- Use `MediaRecorder` with the first supported MIME from:
  1. `audio/webm;codecs=opus` (Chrome/Firefox/Android)
  2. `audio/mp4;codecs=mp4a.40.2` (iOS Safari)
  3. `audio/ogg;codecs=opus` (fallback)
- Chunk every 250 ms (for future streaming), keep blobs in memory.
- On stop, assemble blob, POST as multipart to `/api/stt/transcribe?providerId=...`.
- Show RMS-based level meter using `AudioContext` + `AnalyserNode` for the waveform animation.
- Require **HTTPS or localhost** for mic permission. Document that LAN access from phones needs either `https://` via a local cert or `http://localhost` tunneling. Already covered by existing deployment doc — extend it.

Permissions on iOS:
- The mic request must happen inside a user gesture (the press-to-record button).
- Lock-screen / background recording is **not** supported; the tab must stay foreground.

---

## 4. UI/UX: press-to-record

### 4.1 Placement

In the bottom prompt composer of an attached session:

```
[ text input .................................. ] [ 🎙 ] [ ➤ ]
```

The mic button sits between the textarea and the send button. Same height as send. Same dark/purple theme.

### 4.2 Interaction modes

Two modes, user-selectable in settings, default = **hold-to-talk**:

1. **Hold-to-talk (push-to-talk)**
   - `pointerdown` on mic → start recording.
   - Visual: button turns purple, expands slightly, waveform appears across the composer, timer "0:03".
   - `pointerup` / `pointercancel` / `pointerleave` → stop, transcribe.
   - If recording < 300 ms → discarded, show toast "hold to record".
   - Haptics: `navigator.vibrate(10)` on start and stop where supported.

2. **Tap-to-toggle**
   - First tap starts recording, button shows red square stop icon.
   - Second tap stops and transcribes.
   - Same waveform/timer.

Both modes share:

- Long-press shows a small popover with: provider chooser, language chooser, "cancel".
- Swipe-up on the button while recording → **cancel** (discard audio). Mirrors WhatsApp/iMessage muscle memory.
- After transcription:
  - Insert text at current caret position in textarea (do NOT auto-send).
  - Show a thin "✨ transcribed via Groq · 1.2s" status line above the composer for 2 s.
  - "Undo" affordance to remove the last insertion.
- Errors render inline ("mic blocked", "no provider configured", "transcription failed: ...") with a "retry" button.

### 4.3 States

| State        | Mic icon         | Composer hint                       |
| ------------ | ---------------- | ----------------------------------- |
| idle         | 🎙 outline       | "Message…"                          |
| requesting   | 🎙 spinner       | "Allow microphone access"           |
| recording    | ⏺ filled, pulse  | waveform + `0:00` timer             |
| processing   | ⏳ spinner       | "Transcribing via {provider}…"      |
| error        | ⚠️ red           | error message + retry               |
| unavailable  | 🚫 dimmed        | reason tooltip                      |

### 4.4 Empty/unconfigured state

If no provider is configured **and** the browser fallback is unavailable, the mic button is disabled with a tooltip "Configure STT in Settings". Settings shows a one-click test for each provider.

### 4.5 Accessibility

- Button has `aria-label="Hold to record voice prompt"`, updates to "Stop recording" while active.
- `aria-live=polite` region announces "Recording started", "Transcribing", "Inserted N words".
- Respect `prefers-reduced-motion`: drop the pulse animation, keep a color change.

### 4.6 Mobile-specific

- Bottom composer stays sticky; while recording the keyboard collapses (we `blur()` the textarea on `pointerdown`).
- Safe-area insets respected so the button isn't under the home indicator.
- No horizontal scroll. Waveform clips inside the existing composer width.

---

## 5. Configuration, permissions, security

### 5.1 Config file

New `~/.pi-lan-hub/stt.config.json`:

```jsonc
{
  "defaultProvider": "groq",
  "providers": {
    "apple-hear": { "enabled": true },
    "whisper-cpp": { "enabled": false, "modelPath": "...", "binary": "whisper-cli" },
    "mlx-whisper": { "enabled": false, "model": "mlx-community/whisper-large-v3-mlx" },
    "groq": { "enabled": true, "apiKey": "${GROQ_API_KEY}", "model": "whisper-large-v3-turbo" },
    "openai": { "enabled": false, "apiKey": "${OPENAI_API_KEY}", "model": "gpt-4o-mini-transcribe" },
    "deepgram": { "enabled": false, "apiKey": "${DEEPGRAM_API_KEY}", "model": "nova-3" },
    "openai-compat": { "enabled": false, "baseUrl": "", "apiKey": "", "model": "" }
  }
}
```

Keys may be inline or `${ENV_VAR}` references. Never log keys. Redact in API responses (return `hasKey: true/false` only).

### 5.2 Permissions

- macOS Speech Recognition permission for whichever binary (`hear`, etc.) drives the engine — first-run dialog is OS-driven.
- Browser mic permission per origin. Document the LAN HTTPS setup in `docs/deployment.md`.

### 5.3 Security

- LAN-only origin checks already apply to the prompt API; the same checks apply to `/api/stt/*`.
- Audio is not persisted to disk by default. If a debug flag is set, store under `~/.pi-lan-hub/stt/debug/` with a 24h TTL.
- API keys never sent to the browser. Browser sees only provider id + capabilities + `hasKey` boolean.

---

## 6. Rollout phases

### Phase 1 — MVP (single provider, single mode)

- Browser: `MediaRecorder` capture, hold-to-talk only, insert into textarea.
- Node: `/api/stt/transcribe` with two adapters: **Groq** (cloud default) and **`hear`** (local default).
- ffmpeg-based WAV normalization.
- Settings UI for API key + default provider.

### Phase 2 — More providers

- `whisper.cpp` + `mlx-whisper` adapters and model management UI.
- `openai`, `deepgram`, `openai-compat` adapters.
- Provider chooser in the long-press popover.

### Phase 3 — UX polish

- Tap-to-toggle mode option.
- Swipe-up cancel gesture.
- Waveform meter, haptics, undo, reduced-motion path.
- Browser Web Speech API fallback provider.

### Phase 4 — Streaming + extras

- WebSocket streaming transcription with partials shown live in the textarea.
- Language picker, custom prompt bias (Whisper "initial_prompt").
- Auto-send option ("dictate and send") guarded by a confirm-on-first-use.
- Optional: per-session vocabulary (filenames in the project, model names) injected as bias prompt to improve coding-term accuracy.

---

## 7. Open questions

1. Do we want auto-send-after-transcribe at all, given the "no surprise prompts" rule in `AGENTS.md`? Default off; require explicit opt-in.
2. Should the node ship `ffmpeg` as a dependency or require `brew install ffmpeg`? Lean: require it, document it; `afconvert` is a macOS-only fallback.
3. Should we add a `whisper.cpp` server-mode (long-running HTTP) instead of per-request spawn for latency? Yes in Phase 2.
4. Native Swift helper for `SpeechAnalyzer` — defer until Apple's CLI story stabilizes; `hear` is enough for v1.

---

## 8. Cross-doc updates needed when implementing

- `AGENTS.md` — add STT module note and "no audio persisted by default" rule.
- `PLAN.md` — add STT as an explicit feature track.
- `docs/ui.md` — composer screenshots / states for the mic button.
- `docs/protocol.md` — `/api/stt/*` shapes.
- `docs/deployment.md` — `ffmpeg`, `hear`, optional model setup, HTTPS-on-LAN for mic.
- `docs/security.md` — STT audio + key handling.
- `docs/verification.md` — STT unit tests (provider adapters with mocked subprocess/HTTP), integration test for `/api/stt/transcribe` with a tiny fixture WAV, browser test for the mic button states using a fake `MediaRecorder`.

import { expect, test } from "@playwright/test";

/**
 * Verifies the voice-prompt mic button (docs/stt-prd.md).
 *
 * Two failure modes diagnosed from real-world use:
 *   1. insecure context on a LAN IP -> `navigator.mediaDevices` undefined
 *      -> useVoiceRecorder.supported=false -> button disabled.
 *   2. dictation service offline -> bootstrap reports reachable=false
 *      -> button disabled.
 *
 * Plus the happy path: supported + reachable -> button enabled,
 * pointerdown/up records, server responds, transcript inserted into the textarea.
 */

async function openComposer(page: import("@playwright/test").Page) {
	await page.goto("/");
	await expect(page.locator("header.app-header")).toContainText("Demo Mac");
	// Make sure we're on the attached mobile-app session so `prompt-trigger` is present.
	await page.getByTestId("session-drawer-toggle").click();
	await page.getByRole("button", { name: /mobile-app.*push-flow/i }).click();
	await expect(page.getByTestId("prompt-trigger")).toBeVisible();
	await page.getByTestId("prompt-trigger").click();
	await expect(page.getByTestId("prompt-sheet")).toBeVisible();
}

test("mic button is enabled when stt is configured and the browser supports MediaRecorder", async ({ page }) => {
	await openComposer(page);
	const mic = page.getByTestId("stt-mic");
	await expect(mic).toBeVisible();
	// Chromium under Playwright provides MediaRecorder + getUserMedia and treats 127.0.0.1
	// as a secure context, so the demo (with fake dictation reachable) should enable the button.
	await expect(mic).toBeEnabled();
	await expect(page.getByTestId("mic-disabled-reason")).toHaveCount(0);
});

test("mic button falls back to file upload when MediaRecorder is unavailable", async ({ page, context }) => {
	// Strip MediaRecorder/getUserMedia BEFORE any script runs so useVoiceRecorder starts as unavailable.
	await context.addInitScript(() => {
		(window as unknown as { MediaRecorder?: unknown }).MediaRecorder = undefined;
		try {
			Object.defineProperty(navigator, "mediaDevices", {
				configurable: true,
				get: () => undefined,
			});
		} catch {
			// ignore
		}
	});
	await openComposer(page);
	const mic = page.getByTestId("stt-mic");
	await expect(mic).toBeVisible();
	await expect(mic).toBeEnabled();
	await expect(page.getByTestId("mic-fallback-hint")).toContainText(/upload a recording/i);

	// Drive the hidden file input directly; we cannot drive the OS picker from Playwright.
	const fileInput = page.getByTestId("stt-file-input");
	const transcribeResponse = page.waitForResponse(
		(res) => res.url().includes("/api/stt/transcribe") && res.request().method() === "POST",
	);
	await fileInput.setInputFiles({
		name: "voice-memo.m4a",
		mimeType: "audio/mp4",
		buffer: Buffer.from([0, 0, 0, 32, 102, 116, 121, 112, 77, 52, 65, 32]),
	});
	const response = await transcribeResponse;
	expect(response.ok()).toBeTruthy();
	const body = await response.json();
	expect(body.ok).toBe(true);

	const composer = page.getByTestId("composer-input");
	await expect(composer).toHaveValue(/Hello from the demo dictation stub/);
});

test("mic button records, uploads, and inserts transcript into composer", async ({ page, context }) => {
	// Stub MediaRecorder + getUserMedia with a deterministic blob.
	await context.addInitScript(() => {
		class FakeStream {
			getTracks() {
				return [{ stop() {} }];
			}
		}
		Object.defineProperty(navigator, "mediaDevices", {
			configurable: true,
			value: {
				getUserMedia: async () => new FakeStream() as unknown as MediaStream,
			},
		});
		class FakeMediaRecorder extends EventTarget {
			state: "inactive" | "recording" = "inactive";
			mimeType: string;
			static isTypeSupported() {
				return true;
			}
			constructor(_stream: unknown, opts?: { mimeType?: string }) {
				super();
				this.mimeType = opts?.mimeType ?? "audio/webm";
			}
			start(_slice?: number) {
				this.state = "recording";
				const blob = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], { type: this.mimeType });
				setTimeout(() => {
					this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: blob }));
				}, 5);
			}
			stop() {
				if (this.state === "inactive") return;
				this.state = "inactive";
				setTimeout(() => this.dispatchEvent(new Event("stop")), 5);
			}
			override addEventListener(type: string, listener: EventListener): void {
				super.addEventListener(type, listener);
			}
		}
		// @ts-expect-error - install fake constructor.
		window.MediaRecorder = FakeMediaRecorder;
	});

	await openComposer(page);
	const mic = page.getByTestId("stt-mic");
	await expect(mic).toBeEnabled();

	// Use raw pointer events so we hit the hold-to-talk branch.
	const box = await mic.boundingBox();
	if (!box) throw new Error("mic-button has no bounding box");
	const cx = box.x + box.width / 2;
	const cy = box.y + box.height / 2;

	const transcribeResponse = page.waitForResponse(
		(res) => res.url().includes("/api/stt/transcribe") && res.request().method() === "POST",
	);
	await page.mouse.move(cx, cy);
	await page.mouse.down();
	// Hold long enough to clear the 300ms min-duration guard.
	await page.waitForTimeout(450);
	await page.mouse.up();

	const response = await transcribeResponse;
	expect(response.ok()).toBeTruthy();
	const body = await response.json();
	expect(body.ok).toBe(true);
	expect(body.provider).toBe("dictation");

	const composer = page.getByTestId("composer-input");
	await expect(composer).toHaveValue(/Hello from the demo dictation stub/);
});

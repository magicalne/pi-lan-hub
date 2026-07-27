import { expect, test } from "@playwright/test";

test("mobile node UI uses review-first session drawer and on-demand prompt sheet", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 700 });
	await page.goto("/");
	await expect(page.locator("header.app-header")).toContainText("Demo Mac");
	await expect(page.locator("header.app-header")).toContainText("3 projects");
	await expect(page.locator("header.app-header")).toContainText("connected");
	await expect(page.getByTestId("node-actions-trigger")).toBeVisible();
	await expect(page.getByTestId("composer-input")).toBeVisible();
	await expect(page.getByTestId("composer-send")).toBeVisible();
	await expect(page.getByRole("tab", { name: "Steer" })).toHaveAttribute("aria-selected", "true");
	await expect(page.getByRole("tab", { name: "Follow-up" })).toBeVisible();
	await page.getByTestId("node-actions-trigger").click();
	await expect(page.getByTestId("node-actions-sheet")).toContainText("Restart this node?");
	await page.getByRole("button", { name: /cancel/i }).click();
	await expect(page.getByTestId("node-actions-sheet")).toHaveCount(0);

	await page.getByTestId("session-drawer-toggle").click();
	await expect(page.getByTestId("session-tabs-sidebar")).toBeVisible();
	const tabs = page.locator(".session-tab");
	await expect(tabs).toHaveCount(3);
	await expect(tabs.first()).toContainText(/mobile-app.*OMP/i);
	await expect(tabs.nth(1)).toContainText(/api-server/i);
	await expect(tabs.nth(1)).toContainText(/OMP/i);
	await expect(tabs.nth(1)).toContainText(/pi/i);
	await expect(tabs.nth(2)).toContainText(/super-long-project.*OMP/i);

	await page.getByRole("button", { name: /api-server.*pi.*legacy-review/i }).click();
	await expect(page.locator(".conversation-strip")).toContainText("api-server");
	await expect(page.locator(".conversation-strip")).toContainText(/pi ·/i);
	await expect(page.getByTestId("attach-session")).toBeVisible();
	await page.getByTestId("attach-session").click();
	await expect(page.getByTestId("attach-confirmation")).toContainText("Attach to this session?");
	await expect(page.getByTestId("attach-confirmation")).toContainText("prompts require explicit control");
	await expect(page.getByTestId("attach-confirmation")).toContainText(/pi in RPC mode/i);
	await page.getByTestId("attach-confirm").click();

	await expect(page.getByTestId("composer-input")).toBeVisible();
	await expect(page.getByTestId("composer-send")).toBeInViewport();
	await expect(page.getByRole("tab", { name: "Steer" })).toHaveCount(0);

	await page.getByTestId("commands-trigger").click();
	await expect(page.getByTestId("commands-selector-dialog")).toContainText("Slash commands");
	await expect(page.getByTestId("commands-selector-dialog")).toContainText("/new");
	await expect(page.getByTestId("commands-selector-dialog")).toContainText("/compact");
	await expect(page.getByTestId("commands-selector-dialog")).toContainText("/review");
	await page
		.getByTestId("commands-selector-dialog")
		.getByRole("button", { name: /\/review/i })
		.click();
	await page.getByTestId("skills-trigger").click();
	await expect(page.getByTestId("skills-selector-dialog")).toContainText("Skills");
	await expect(page.getByTestId("skills-selector-dialog")).toContainText("browser-tools");
	await page
		.getByTestId("skills-selector-dialog")
		.getByRole("button", { name: /browser-tools/i })
		.click();
	await expect(page.getByTestId("composer-input")).toHaveValue(/\/review .*\/skill:browser-tools /);

	await page.getByTestId("model-trigger").click();
	await expect(page.getByTestId("model-selector-dialog")).toContainText("Models from settings.json");
	await expect(page.getByTestId("model-selector-dialog")).toContainText("GPT-5.4");
	await page
		.getByTestId("model-selector-dialog")
		.getByRole("button", { name: /GPT-5\.4/i })
		.click();
	await expect(page.getByTestId("status-bar")).toContainText("github-copilot/gpt-5.4");

	await page.getByTestId("thinking-trigger").click();
	await expect(page.getByTestId("thinking-selector-dialog")).toContainText("Reasoning depth");
	await expect(page.getByTestId("thinking-selector-dialog")).toContainText("X-High");
	await page
		.getByTestId("thinking-selector-dialog")
		.getByRole("button", { name: /X-High/i })
		.click();
	await expect(page.getByTestId("status-bar")).toContainText("xhigh");

	const chatHistoryBox = await page.getByTestId("chat-history").boundingBox();
	expect(chatHistoryBox?.height ?? 0).toBeGreaterThan(140);

	await page.getByTestId("composer-input").fill("Continue and summarize the fix.");
	await page.getByTestId("composer-send").click();
	await expect(page.getByTestId("composer-input")).toHaveValue("");
	await expect(page.getByTestId("chat-history")).not.toContainText("Working on: Continue and summarize the fix.");
	await expect(page.locator(".message-card.streaming")).toHaveCount(0);
	await expect(page.getByTestId("composer-stop")).toBeEnabled();

	await page.getByTestId("composer-stop").click();
	await expect(page.getByTestId("composer-stop")).toHaveCount(0);
	await expect(page.getByTestId("status-bar")).toContainText("feature/refactor-auth");
	await expect(page.locator(".status-bar .status-line")).toHaveCount(1);
	await expect(page.getByTestId("status-bar-line")).toContainText("ctx");

	await page.screenshot({ path: "test-results/mobile-node-ui.png", fullPage: true });
});

test("mobile project entry opens existing folders and creates new sessions", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 700 });
	await page.goto("/");
	await expect(page.locator("header.app-header")).toContainText("Demo Mac");

	await page.getByTestId("session-drawer-toggle").click();
	await expect(page.getByTestId("open-project")).toBeVisible();
	await page.getByTestId("open-project").click();
	await expect(page.getByTestId("project-entry-sheet")).toContainText("folders on Demo Mac");
	await expect(page.getByTestId("project-entry-harnesses")).toContainText("OMP");
	await expect(page.getByTestId("project-entry-harnesses")).toContainText("pi");
	await page.getByTestId("project-entry-harnesses").getByRole("button", { name: /^OMP$/i }).click();

	await page
		.getByTestId("project-entry-recent-list")
		.getByRole("button", { name: /api-server.*OMP/i })
		.click();
	await expect(page.getByTestId("project-entry-sheet")).toHaveCount(0);
	await expect(page.locator(".conversation-strip")).toContainText("api-server");
	await expect(page.locator(".conversation-strip")).toContainText(/OMP ·/i);
	await expect(page.getByTestId("attach-session")).toBeVisible();

	await page.getByTestId("session-drawer-toggle").click();
	await page.getByTestId("open-project").click();
	await page
		.getByTestId("project-directory-list")
		.getByRole("button", { name: /fresh-project/i })
		.click();
	await expect(page.getByTestId("project-entry-current-path")).toContainText("fresh-project");
	await page.getByRole("button", { name: /use this folder/i }).click();
	await expect(page.getByTestId("project-entry-sheet")).toHaveCount(0);
	await expect(page.locator(".conversation-strip")).toContainText("fresh-project");
	await expect(page.locator(".conversation-strip")).toContainText(/OMP ·/i);
	await expect(page.getByTestId("composer-input")).toBeVisible();

	await page.getByTestId("session-drawer-toggle").click();
	await page.getByTestId("open-project").click();
	await page.getByRole("button", { name: /new folder/i }).click();
	await page.getByTestId("project-entry-harnesses").getByRole("button", { name: /^pi$/i }).click();
	await page.getByTestId("project-name-input").fill("pi-created-app");
	await page.getByTestId("create-project-submit").click();
	await expect(page.getByTestId("project-entry-sheet")).toHaveCount(0);
	await expect(page.locator(".conversation-strip")).toContainText("pi-created-app");
	await expect(page.locator(".conversation-strip")).toContainText(/pi ·/i);
	await expect(page.getByTestId("composer-input")).toBeVisible();

	await page.getByTestId("session-drawer-toggle").click();
	await expect(
		page.getByTestId("session-tabs-sidebar").getByRole("button", { name: /pi-created-app.*pi/i }),
	).toBeVisible();
});

test("failed prompt keeps the draft and shows an inline composer error", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 700 });
	await page.goto("/");
	await expect(page.locator("header.app-header")).toContainText("Demo Mac");

	await page.getByTestId("session-drawer-toggle").click();
	await page.getByRole("button", { name: /mobile-app.*push-flow/i }).click();
	const attachAction = page.getByTestId("attach-session");
	if (await attachAction.isVisible().catch(() => false)) {
		await attachAction.click();
		await page.getByTestId("attach-confirm").click();
	}
	await expect(page.getByTestId("composer-input")).toBeVisible();
	await page.getByTestId("composer-input").fill("Trigger prompt failure");
	await page.getByTestId("composer-send").click();

	await expect(page.getByTestId("composer-input")).toBeVisible();
	await expect(page.getByTestId("composer-input")).toHaveValue("Trigger prompt failure");
	await expect(page.getByTestId("composer-error")).toContainText("Demo node rejected the prompt.");
});

test("mobile keyboard-style height resize keeps the session drawer open", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 700 });
	await page.goto("/");
	await page.getByTestId("session-drawer-toggle").click();
	await expect(page.getByTestId("session-tabs-sidebar")).toBeVisible();
	await page.getByTestId("session-search").click();

	// On-screen keyboard opening shrinks only the viewport height.
	await page.setViewportSize({ width: 390, height: 460 });
	await expect(page.getByTestId("session-tabs-sidebar")).toBeVisible();
	await expect(page.getByTestId("session-search")).toBeFocused();

	await page.getByTestId("session-search").fill("legacy");
	await expect(page.locator(".session-tab")).toHaveCount(1);
	await expect(page.locator(".session-tab").first()).toContainText(/api-server/i);

	// A real width change still re-evaluates the drawer breakpoint.
	await page.setViewportSize({ width: 920, height: 460 });
	await expect(page.locator(".session-tab").first()).toBeVisible();
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	BrowserWsMessageSchema,
	CommandResultPayloadSchema,
	ProjectBrowseResponseSchema,
	ProjectEntryResponseSchema,
	ProjectLaunchResponseSchema,
	SessionDetailSchema,
	SessionSchema,
} from "@pi-lan-hub/protocol";

const fixturesDir = join(process.cwd(), "tests/fixtures/protocol");

function readFixture(name: string) {
	return JSON.parse(readFileSync(join(fixturesDir, name), "utf8"));
}

describe("protocol fixtures", () => {
	it("validates browser websocket envelopes", () => {
		expect(BrowserWsMessageSchema.parse(readFixture("browser-bootstrap.json"))).toBeTruthy();
		expect(BrowserWsMessageSchema.parse(readFixture("session-upsert.json"))).toBeTruthy();
		expect(BrowserWsMessageSchema.parse(readFixture("session-event.json"))).toBeTruthy();
		expect(BrowserWsMessageSchema.parse(readFixture("command-result.json"))).toBeTruthy();
	});

	it("parses session and project-entry payloads", () => {
		const sessionEnvelope = BrowserWsMessageSchema.parse(readFixture("session-upsert.json"));
		expect(SessionSchema.parse(sessionEnvelope.payload).projectName).toBe("api-server");
		expect(SessionSchema.parse(sessionEnvelope.payload).harness.id).toBe("omp");
		expect(SessionSchema.parse(sessionEnvelope.payload).metrics.gitBranch).toBe("feature/refactor-auth");
		expect(CommandResultPayloadSchema.parse(readFixture("command-result.json").payload).transport).toBe("rpc");
		expect(SessionDetailSchema.parse(readFixture("session-detail.json"))).toBeTruthy();
		const projectEntry = ProjectEntryResponseSchema.parse(readFixture("project-entry.json"));
		expect(projectEntry.workspaceDir).toBe("/Users/demo/Workspace");
		expect(projectEntry.runtimes).toEqual([
			{ id: "omp", label: "OMP" },
			{ id: "pi", label: "pi" },
		]);
		expect(projectEntry.recentProjects[0]?.runtimes.map((runtime) => runtime.runtimeId)).toEqual(["omp", "pi"]);
		expect(ProjectBrowseResponseSchema.parse(readFixture("project-browse.json")).directories).toHaveLength(2);
		expect(ProjectLaunchResponseSchema.parse(readFixture("project-launch.json")).created).toBe(true);
	});
});

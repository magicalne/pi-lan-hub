import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

export type SessionHeader = {
	type: "session";
	version: 3;
	id: string;
	timestamp: string;
	cwd: string;
	title?: string;
	titleSource?: "auto" | "user";
};

type SessionEntryBase = {
	type: string;
	id: string;
	parentId: string | null;
	timestamp: string;
};

export interface ModelChangeEntry extends SessionEntryBase {
	type: "model_change";
	model: string;
	role?: string;
}

export interface ThinkingLevelChangeEntry extends SessionEntryBase {
	type: "thinking_level_change";
	thinkingLevel?: string | null;
}

export interface SessionMessageEntry extends SessionEntryBase {
	type: "message";
	message: any;
}

export type SessionEntry = ModelChangeEntry | ThinkingLevelChangeEntry | SessionMessageEntry;
export type FileEntry = SessionHeader | SessionEntry;

export interface SessionInfo {
	path: string;
	id: string;
	cwd: string;
	title?: string;
	created: Date;
	modified: Date;
	messageCount: number;
	size: number;
	firstMessage: string;
	allMessagesText: string;
}

function agentDir(): string {
	return process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".omp", "agent");
}

function sessionsRoot(): string {
	return join(agentDir(), "sessions");
}

function sessionDirForCwd(cwd: string): string {
	return join(sessionsRoot(), `--${Buffer.from(cwd).toString("base64url")}--`);
}

function entryId(): string {
	return crypto.randomUUID().slice(-8);
}

function textFromContent(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter((item): item is { type?: string; text?: string } => Boolean(item && typeof item === "object"))
		.filter((item) => item.type === "text")
		.map((item) => item.text ?? "")
		.join("\n");
}

function messageText(message: any): string {
	return textFromContent(message?.content);
}

function loadSessionFile(filePath: string): { header: SessionHeader; entries: SessionEntry[] } {
	const raw = readFileSync(filePath, "utf8");
	const parsed = raw
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean)
		.map((line) => JSON.parse(line) as SessionHeader | SessionEntry);
	const header = parsed[0] as SessionHeader | undefined;
	if (!header || header.type !== "session") {
		throw new Error(`Invalid session header in ${filePath}`);
	}
	return {
		header,
		entries: parsed.slice(1) as SessionEntry[],
	};
}

export async function loadEntriesFromFile(filePath: string): Promise<FileEntry[]> {
	const { header, entries } = loadSessionFile(filePath);
	return [header, ...entries];
}

function persistSession(filePath: string, header: SessionHeader, entries: SessionEntry[]): void {
	mkdirSync(dirname(filePath), { recursive: true });
	const content = [JSON.stringify(header), ...entries.map((entry) => JSON.stringify(entry))].join("\n");
	writeFileSync(filePath, `${content}\n`, "utf8");
}

function collectSessionInfo(filePath: string): SessionInfo {
	const { header, entries } = loadSessionFile(filePath);
	const fileStat = statSync(filePath);
	const messages = entries.filter((entry): entry is SessionMessageEntry => entry.type === "message");
	const firstMessage = messages.find((entry) => entry.message?.role === "user");
	const allMessagesText = messages
		.map((entry) => messageText(entry.message))
		.filter(Boolean)
		.join("\n\n");
	return {
		path: filePath,
		id: header.id,
		cwd: header.cwd,
		title: header.title,
		created: new Date(header.timestamp),
		modified: fileStat.mtime,
		messageCount: messages.length,
		size: fileStat.size,
		firstMessage: firstMessage ? messageText(firstMessage.message) : "",
		allMessagesText,
	};
}

export class SessionManager {
	#cwd: string;
	#sessionDir: string;
	#sessionFile: string;
	#header: SessionHeader;
	#entries: SessionEntry[];

	private constructor(
		cwd: string,
		sessionDir: string,
		sessionFile: string,
		header: SessionHeader,
		entries: SessionEntry[],
	) {
		this.#cwd = cwd;
		this.#sessionDir = sessionDir;
		this.#sessionFile = sessionFile;
		this.#header = header;
		this.#entries = entries;
	}

	static create(cwd: string, sessionDir = sessionDirForCwd(cwd)): SessionManager {
		const timestamp = new Date().toISOString();
		const header: SessionHeader = {
			type: "session",
			version: 3,
			id: crypto.randomUUID(),
			timestamp,
			cwd,
		};
		const sessionFile = join(sessionDir, `${Date.now()}_${header.id}.jsonl`);
		const manager = new SessionManager(cwd, sessionDir, sessionFile, header, []);
		persistSession(sessionFile, header, []);
		return manager;
	}

	static async open(filePath: string, sessionDir = dirname(filePath)): Promise<SessionManager> {
		const { header, entries } = loadSessionFile(filePath);
		return new SessionManager(header.cwd, sessionDir, filePath, header, entries);
	}

	static async listAll(): Promise<SessionInfo[]> {
		try {
			const projectDirs = readdirSync(sessionsRoot(), { withFileTypes: true });
			const files: string[] = [];
			for (const projectDir of projectDirs) {
				if (!projectDir.isDirectory()) continue;
				const projectPath = resolve(sessionsRoot(), projectDir.name);
				const entries = readdirSync(projectPath, { withFileTypes: true });
				for (const entry of entries) {
					if (entry.isFile() && entry.name.endsWith(".jsonl")) {
						files.push(join(projectPath, entry.name));
					}
				}
			}
			const infos = files.map((filePath) => collectSessionInfo(filePath));
			infos.sort((a, b) => b.modified.getTime() - a.modified.getTime());
			return infos;
		} catch (error) {
			if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
				return [];
			}
			throw error;
		}
	}

	getSessionFile(): string {
		return this.#sessionFile;
	}

	getSessionName(): string | undefined {
		return this.#header.title;
	}

	getBranch(): SessionEntry[] {
		return structuredClone(this.#entries);
	}

	appendModelChange(model: string, role?: string): string {
		return this.#appendEntry<ModelChangeEntry>({
			type: "model_change",
			model,
			role,
		});
	}

	appendThinkingLevelChange(thinkingLevel?: string): string {
		return this.#appendEntry<ThinkingLevelChangeEntry>({
			type: "thinking_level_change",
			thinkingLevel: thinkingLevel ?? null,
		});
	}

	async setSessionName(name: string, source: "auto" | "user" = "user"): Promise<boolean> {
		const trimmed = name.trim();
		if (!trimmed) return false;
		this.#header = {
			...this.#header,
			title: trimmed,
			titleSource: source,
		};
		persistSession(this.#sessionFile, this.#header, this.#entries);
		return true;
	}

	appendMessage(message: any): string {
		return this.#appendEntry<SessionMessageEntry>({
			type: "message",
			message,
		});
	}

	async flush(): Promise<void> {
		persistSession(this.#sessionFile, this.#header, this.#entries);
	}

	#appendEntry<TEntry extends SessionEntry>(entry: Omit<TEntry, "id" | "parentId" | "timestamp">): string {
		const nextEntry = {
			...entry,
			id: entryId(),
			parentId: this.#entries.at(-1)?.id ?? null,
			timestamp: new Date().toISOString(),
		} as SessionEntry;
		this.#entries.push(nextEntry);
		persistSession(this.#sessionFile, this.#header, this.#entries);
		return nextEntry.id;
	}
}

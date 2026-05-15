import type { NativePiCommandHelper, NativePiCommandName } from "@pi-lan-hub/protocol";

export const NATIVE_PI_COMMANDS: NativePiCommandHelper[] = [
	{
		name: "new",
		description: "Start a fresh pi session in the current project.",
		insertText: "/new ",
		requiresIdle: true,
		changesSession: true,
	},
	{
		name: "compact",
		description: "Manually compact conversation context, optionally with focus instructions.",
		insertText: "/compact ",
		argumentHint: "[instructions]",
		requiresIdle: true,
		changesSession: false,
	},
	{
		name: "name",
		description: "Set the current session display name.",
		insertText: "/name ",
		argumentHint: "<name>",
		requiresIdle: false,
		changesSession: false,
	},
	{
		name: "session",
		description: "Show current pi session file, id, model, queue, and token stats.",
		insertText: "/session ",
		requiresIdle: false,
		changesSession: false,
	},
	{
		name: "fork",
		description: "Fork from a specific user-message entry id into a new session.",
		insertText: "/fork ",
		argumentHint: "<entry-id>",
		requiresIdle: true,
		changesSession: true,
	},
	{
		name: "clone",
		description: "Clone the current active branch into a new session.",
		insertText: "/clone ",
		requiresIdle: true,
		changesSession: true,
	},
	{
		name: "export",
		description: "Export the current session to HTML, optionally to a specific path.",
		insertText: "/export ",
		argumentHint: "[file]",
		requiresIdle: false,
		changesSession: false,
	},
	{
		name: "abort",
		description: "Abort the current pi agent operation.",
		insertText: "/abort ",
		requiresIdle: false,
		changesSession: false,
	},
];

const NATIVE_PI_COMMAND_BY_NAME = new Map(NATIVE_PI_COMMANDS.map((command) => [command.name, command]));
const UNSUPPORTED_INTERACTIVE_COMMANDS = new Set(["resume", "tree", "settings", "hotkeys", "share"]);

export type ParsedNativePiCommand =
	| {
			kind: "supported";
			command: NativePiCommandName;
			args: string;
			raw: string;
	  }
	| {
			kind: "unsupported";
			command: string;
			args: string;
			raw: string;
	  };

export function nativePiCommandForName(name: NativePiCommandName): NativePiCommandHelper {
	const command = NATIVE_PI_COMMAND_BY_NAME.get(name);
	if (!command) {
		throw new Error(`Unknown native pi command: ${name}`);
	}
	return command;
}

export function parseNativePiCommand(text: string): ParsedNativePiCommand | null {
	const trimmed = text.trimStart();
	if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;

	const match = /^\/([^\s]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
	if (!match) return null;
	const commandName = match[1]?.trim().toLowerCase();
	if (!commandName) return null;
	const args = match[2]?.trim() ?? "";

	if (NATIVE_PI_COMMAND_BY_NAME.has(commandName as NativePiCommandName)) {
		return {
			kind: "supported",
			command: commandName as NativePiCommandName,
			args,
			raw: trimmed,
		};
	}
	if (UNSUPPORTED_INTERACTIVE_COMMANDS.has(commandName)) {
		return {
			kind: "unsupported",
			command: commandName,
			args,
			raw: trimmed,
		};
	}
	return null;
}

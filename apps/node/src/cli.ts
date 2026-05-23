import { nodeStartupLines, startNodeServerFromArgv } from "./node-runtime.ts";

async function main() {
	const restartCommand = {
		command: process.execPath,
		args: Bun.argv.slice(1),
	};

	const { server, config, configPath } = await startNodeServerFromArgv(Bun.argv.slice(2), { restartCommand });
	for (const line of nodeStartupLines(config, configPath)) {
		console.log(line);
	}

	let shuttingDown = false;
	const shutdown = async () => {
		if (shuttingDown) {
			console.error("Force exiting.");
			process.exit(0);
		}
		shuttingDown = true;
		console.log("Shutting down… (press Ctrl-C again to force)");
		const forceExit = setTimeout(() => {
			console.error("Shutdown timed out after 5s. Forcing exit.");
			process.exit(0);
		}, 5000);
		forceExit.unref?.();
		try {
			await server.stop();
		} catch (error) {
			console.error("Error during shutdown:", error instanceof Error ? error.message : error);
		}
		process.exit(0);
	};

	process.on("SIGINT", shutdown);
	process.on("SIGTERM", shutdown);
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});

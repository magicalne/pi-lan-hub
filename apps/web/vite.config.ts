import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

const nodeTarget = process.env.PI_NODE_URL ?? "http://127.0.0.1:8347";
const wsTarget = nodeTarget.replace(/^http/, "ws");

export default defineConfig({
	plugins: [react(), tsconfigPaths()],
	server: {
		host: "0.0.0.0",
		port: 5173,
		strictPort: true,
		proxy: {
			"/api": {
				target: nodeTarget,
				changeOrigin: true,
			},
			"/ws": {
				target: wsTarget,
				ws: true,
			},
		},
	},
	build: {
		outDir: "dist",
		emptyOutDir: true,
		rollupOptions: {
			output: {
				manualChunks: {
					react: ["react", "react-dom"],
					markdown: ["react-markdown", "remark-gfm", "rehype-highlight", "highlight.js"],
				},
			},
		},
	},
});

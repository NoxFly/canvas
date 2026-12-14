import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const src = (file: string) => fileURLToPath(new URL(`../packages/canvas/src/${file}`, import.meta.url));

// Examples run against the library sources: no build needed, hot reload included.
export default defineConfig({
	resolve: {
		alias: [
			{ find: /^@noxfly\/canvas\/global$/, replacement: src('global.ts') },
			{ find: /^@noxfly\/canvas$/, replacement: src('index.ts') },
		],
	},
});

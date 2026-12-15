/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { examples } from "./manifest.js";

function src(file: string): string {
    const url = new URL(`../packages/canvas/src/${file}`, import.meta.url);
    return fileURLToPath(url);
}

function here(file: string): string {
    const url = new URL(file, import.meta.url);
    return fileURLToPath(url);
}

// One page per example: global mode needs a fresh window for each sketch.
const pages: Record<string, string> = { gallery: here("index.html") };

for (const { category, slug } of examples) {
    const page = here(`${category}/${slug}/index.html`);

    if (!existsSync(page)) {
        throw new Error(`examples: ${category}/${slug} is in manifest.js but has no index.html`);
    }

    pages[`${category}/${slug}`] = page;
}

// Examples run against the library sources: no build needed, hot reload included.
export default defineConfig({
    base: "./",
    resolve: {
        alias: [
            { find: /^@noxfly\/canvas\/global$/, replacement: src("global.ts") },
            { find: /^@noxfly\/canvas\/world$/, replacement: src("world/index.ts") },
            { find: /^@noxfly\/canvas$/, replacement: src("index.ts") },
        ],
    },
    build: {
        rollupOptions: { input: pages },
    },
});

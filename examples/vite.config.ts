/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type HtmlTagDescriptor, type IndexHtmlTransformContext, type Plugin } from "vite";
import { noxflyWorkers } from "../packages/canvas/src/worker/vite";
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

/** Loads `renderer.js` before the sketch of each example page, so that `?renderer=webgl` reaches it. */
function rendererSwitch(): Plugin {
    return {
        name: "example-renderer-switch",
        transformIndexHtml: {
            order: "pre",
            handler(_html: string, context: IndexHtmlTransformContext): HtmlTagDescriptor[] {
                const isExample = examples.some(({ category, slug }) => context.path.includes(`/${category}/${slug}/`));

                if (!isExample) {
                    return [];
                }

                return [
                    { tag: "script", attrs: { type: "module", src: "../../renderer.js" }, injectTo: "head-prepend" },
                ];
            },
        },
    };
}

// Examples run against the library sources: no build needed, hot reload included.
export default defineConfig({
    base: "./",
    plugins: [rendererSwitch(), noxflyWorkers()],
    resolve: {
        alias: [
            { find: /^@noxfly\/canvas\/global$/, replacement: src("global.ts") },
            { find: /^@noxfly\/canvas\/world$/, replacement: src("world/index.ts") },
            { find: /^@noxfly\/canvas\/webgl$/, replacement: src("webgl/index.ts") },
            { find: /^@noxfly\/canvas\/assets$/, replacement: src("assets/index.ts") },
            { find: /^@noxfly\/canvas\/tilemap$/, replacement: src("tilemap/index.ts") },
            { find: /^@noxfly\/canvas\/scene$/, replacement: src("scene/index.ts") },
            { find: /^@noxfly\/canvas\/interaction$/, replacement: src("interaction/index.ts") },
            { find: /^@noxfly\/canvas\/controls$/, replacement: src("controls/index.ts") },
            { find: /^@noxfly\/canvas\/shaders$/, replacement: src("shaders/index.ts") },
            { find: /^@noxfly\/canvas\/global\.webgl$/, replacement: src("global-webgl.ts") },
            { find: /^@noxfly\/canvas\/physics$/, replacement: src("physics/index.ts") },
            { find: /^@noxfly\/canvas\/particles$/, replacement: src("particles/index.ts") },
            { find: /^@noxfly\/canvas\/tween$/, replacement: src("tween/index.ts") },
            { find: /^@noxfly\/canvas$/, replacement: src("index.ts") },
            { find: /^@noxfly\/canvas\/save$/, replacement: src("save/index.ts") },
            { find: /^@noxfly\/canvas\/text$/, replacement: src("text/index.ts") },
            { find: /^@noxfly\/canvas\/pathfinding$/, replacement: src("pathfinding/index.ts") },
            { find: /^@noxfly\/canvas\/steering$/, replacement: src("steering/index.ts") },
            { find: /^@noxfly\/canvas\/capture$/, replacement: src("capture/index.ts") },
            { find: /^@noxfly\/canvas\/character$/, replacement: src("character/index.ts") },
            { find: /^@noxfly\/canvas\/filters$/, replacement: src("filters/index.ts") },
            { find: /^@noxfly\/canvas\/worker$/, replacement: src("worker/index.ts") },
            { find: /^@noxfly\/canvas\/vehicle$/, replacement: src("vehicle/index.ts") },
        ],
    },
    build: {
        rollupOptions: { input: pages },
    },
    // the simulations of the examples run in module workers, built with the same aliases
    worker: { format: "es", plugins: () => [noxflyWorkers()] },
});

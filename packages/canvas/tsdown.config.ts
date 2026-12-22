/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { readFileSync } from "node:fs";
import { defineConfig, type OutExtensionObject, type UserConfig } from "tsdown";

const packageUrl = new URL("./package.json", import.meta.url);
const packageJson = readFileSync(packageUrl, "utf8");
const { version } = JSON.parse(packageJson) as { version: string };

const banner = `/**
 * @noxfly/canvas v${version}
 * @copyright Copyright (C) 2019 - ${new Date().getFullYear()} NoxFly
 * @license AGPL-3.0-or-later
 * @see https://github.com/NoxFly/canvas
 */`;

const GEOMETRY_MODULES = /src[\\/]world[\\/](collider-geometry|gjk)\.ts$/;

const FILE_HEADER = /^\/\*\*[\s\S]*?@copyright[\s\S]*?\*\/\n/;

/**
 * Every source file starts with the copyright header: without this, dist would repeat it once per
 * module, and the .d.ts would attach it to the first declaration of each file. Blank lines replace it,
 * so the source maps keep their line numbers.
 */
function stripFileHeader(code: string): { code: string; map: null } | null {
    const header = FILE_HEADER.exec(code);

    if (!header) {
        return null;
    }

    const lineCount = header[0].split("\n").length - 1;
    const blankLines = "\n".repeat(lineCount);
    const stripped = blankLines + code.slice(header[0].length);

    return { code: stripped, map: null };
}

const stripHeader = { name: "strip-file-header", transform: { order: "pre", handler: stripFileHeader } } as const;

const common: UserConfig = {
    platform: "browser",
    target: "es2022",
    sourcemap: true,
    banner,
    plugins: [stripHeader],
};

/**
 * The global build has no workers (`/worker` is ES modules only): the simulation loaded on demand by `createSketch`
 * becomes an error there, instead of being inlined in every page.
 */
const NO_WORKERS = "\0no-workers";

const noWorkers = {
    name: "no-workers",
    resolveId(id: string): string | null {
        return /worker[\\/]remote-world$/.test(id) ? NO_WORKERS : null;
    },
    load(id: string): string | null {
        if (id !== NO_WORKERS) {
            return null;
        }

        return `export function startSimulation() { throw new Error("createSketch: the simulation option needs the ES modules of @noxfly/canvas, not the global build"); }`;
    },
};

/**
 * IIFE build for a classic `<script>` (dist/canvas.iife[.min].js): every export becomes a global (global
 * mode). `webgl` builds canvas.webgl.iife[.min].js, whose default sketch draws with WebGL2.
 * No source map: the four bundles are for a `<script>` tag and their maps weighed three quarters of the
 * package. The ES modules keep theirs, without `sourcesContent` (`sourcemapExcludeSources`): the positions
 * stay exact for a stack trace, and the TypeScript is not shipped a second time.
 */
function globalBuild(minify: boolean, webgl: boolean): UserConfig {
    const extension = minify ? ".min.js" : ".js";
    const entry = webgl ? { "canvas.webgl": "src/global-webgl.ts" } : { canvas: "src/global.ts" };

    return {
        ...common,
        entry,
        sourcemap: false,
        plugins: [stripHeader, noWorkers],
        format: "iife",
        dts: false,
        clean: false,
        minify,
        outExtensions: (): OutExtensionObject => ({ js: extension }),
    };
}

export default defineConfig([
    {
        ...common,
        entry: {
            index: "src/index.ts",
            world: "src/world/index.ts",
            webgl: "src/webgl/index.ts",
            assets: "src/assets/index.ts",
            tilemap: "src/tilemap/index.ts",
            scene: "src/scene/index.ts",
            interaction: "src/interaction/index.ts",
            controls: "src/controls/index.ts",
            physics: "src/physics/index.ts",
            shaders: "src/shaders/index.ts",
            save: "src/save/index.ts",
            particles: "src/particles/index.ts",
            text: "src/text/index.ts",
            pathfinding: "src/pathfinding/index.ts",
            tween: "src/tween/index.ts",
            steering: "src/steering/index.ts",
            capture: "src/capture/index.ts",
            character: "src/character/index.ts",
            filters: "src/filters/index.ts",
            worker: "src/worker/index.ts",
            vehicle: "src/vehicle/index.ts",
        },
        format: "esm",
        dts: true,
        outputOptions: {
            sourcemapExcludeSources: true,
            // the collider geometry (GJK, rays) stays out of the World chunk: a World alone never loads it
            codeSplitting: {
                groups: [{ name: "collider-geometry", test: GEOMETRY_MODULES, includeDependenciesRecursively: false }],
            },
        },
    },
    // the Vite plugin: Node code, for the config file of a project
    {
        ...common,
        entry: { vite: "src/worker/vite.ts" },
        platform: "node",
        format: "esm",
        dts: true,
        clean: false,
        outputOptions: { sourcemapExcludeSources: true },
        outExtensions: (): OutExtensionObject => ({ js: ".js", dts: ".d.ts" }),
    },
    globalBuild(false, false),
    globalBuild(true, false),
    globalBuild(false, true),
    globalBuild(true, true),
]);

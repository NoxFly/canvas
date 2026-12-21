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

const common: UserConfig = {
    platform: "browser",
    target: "es2022",
    sourcemap: true,
    banner,
    plugins: [{ name: "strip-file-header", transform: { order: "pre", handler: stripFileHeader } }],
};

/**
 * IIFE build for a classic `<script>` (dist/canvas.iife[.min].js): every export becomes a global (global
 * mode). `webgl` builds canvas.webgl.iife[.min].js, whose default sketch draws with WebGL2.
 */
function globalBuild(minify: boolean, webgl: boolean): UserConfig {
    const extension = minify ? ".min.js" : ".js";
    const entry = webgl ? { "canvas.webgl": "src/global-webgl.ts" } : { canvas: "src/global.ts" };

    return {
        ...common,
        entry,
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
        },
        format: "esm",
        dts: true,
        outputOptions: {
            // the collider geometry (GJK, rays) stays out of the World chunk: a World alone never loads it
            codeSplitting: {
                groups: [{ name: "collider-geometry", test: GEOMETRY_MODULES, includeDependenciesRecursively: false }],
            },
        },
    },
    globalBuild(false, false),
    globalBuild(true, false),
    globalBuild(false, true),
    globalBuild(true, true),
]);

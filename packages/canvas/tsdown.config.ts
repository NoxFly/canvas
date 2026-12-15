import { readFileSync } from "node:fs";
import { defineConfig, type OutExtensionObject, type UserConfig } from "tsdown";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

const banner = `/**
 * @noxfly/canvas v${version}
 * @copyright Copyright (C) 2019 - ${new Date().getFullYear()} Dorian Thivolle
 * @license AGPL-3.0-or-later
 * @see https://github.com/NoxFly/canvas
 */`;

const common: UserConfig = {
    platform: "browser",
    target: "es2022",
    sourcemap: true,
    banner,
};

/** IIFE build for a classic `<script>` (dist/canvas.iife[.min].js): every export becomes a global (global mode). */
const globalBuild = (minify: boolean): UserConfig => ({
    ...common,
    entry: { canvas: "src/global.ts" },
    format: "iife",
    dts: false,
    clean: false,
    minify,
    outExtensions: (): OutExtensionObject => ({ js: minify ? ".min.js" : ".js" }),
});

export default defineConfig([
    {
        ...common,
        entry: { index: "src/index.ts", world: "src/world/index.ts" },
        format: "esm",
        dts: true,
    },
    globalBuild(false),
    globalBuild(true),
]);

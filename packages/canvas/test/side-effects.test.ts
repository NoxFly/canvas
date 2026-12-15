/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Bundlers drop a module that package.json `sideEffects` does not list, unless one of its exports
 * is used: a side-effect import (`import "./swizzle"`) and the module making it must both be listed,
 * or the effect silently disappears from dist and from the examples build.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = join(packageDir, "src");
const SIDE_EFFECT_IMPORT = /^import\s+"([^"]+)";/gm;

function listModules(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name);

        if (entry.isDirectory()) {
            return listModules(path);
        }

        const isModule = entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts");

        if (isModule) {
            return [path];
        }

        return [];
    });
}

/** The path as package.json writes it: `./src/core/geometry/vec.ts`. */
function packagePath(path: string): string {
    const relativePath = relative(packageDir, path).replaceAll("\\", "/");

    return `./${relativePath}`;
}

function readSideEffects(): string[] {
    const packageJson = readFileSync(join(packageDir, "package.json"), "utf8");
    const { sideEffects } = JSON.parse(packageJson) as { sideEffects: string[] };

    return sideEffects;
}

it("lists every side-effect import, and the module making it, in package.json sideEffects", () => {
    const required = new Set<string>([packagePath(join(srcDir, "global.ts"))]);

    for (const module of listModules(srcDir)) {
        const code = readFileSync(module, "utf8");

        for (const [, specifier] of code.matchAll(SIDE_EFFECT_IMPORT)) {
            const target = resolve(dirname(module), `${specifier}.ts`);
            required.add(packagePath(module));
            required.add(packagePath(target));
        }
    }

    const sideEffects = readSideEffects();
    const missing = [...required].filter(path => !sideEffects.includes(path));

    expect(missing).toEqual([]);
});

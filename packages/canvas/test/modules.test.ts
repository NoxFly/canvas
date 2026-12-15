/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Every module must be importable on its own, whatever the entry point:
 * guards against circular imports read before their initialization (TDZ).
 */
import { readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

const srcDir = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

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

beforeAll(() => {
    // happy-dom has no 2D canvas implementation
    const g = globalThis as Record<string, unknown>;

    for (const name of ["CanvasGradient", "CanvasPattern", "CanvasRenderingContext2D"]) {
        g[name] ??= class {};
    }
});

describe("modules", () => {
    for (const path of listModules(srcDir)) {
        it(`imports ${relative(srcDir, path).replace(/\\/g, "/")} alone`, async () => {
            vi.resetModules();
            await expect(import(/* @vite-ignore */ path)).resolves.toBeDefined();
        });
    }
});

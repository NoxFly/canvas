/**
 * Every module must be importable on its own, whatever the entry point:
 * guards against circular imports read before their initialization (TDZ).
 */
import { readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

const srcDir = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

const listModules = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name);

        if (entry.isDirectory()) {
            return listModules(path);
        }

        return entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts") ? [path] : [];
    });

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

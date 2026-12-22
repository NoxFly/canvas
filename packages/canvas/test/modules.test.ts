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
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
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

/** The modules a module loads, recursively: its imports of values (`import type` loads nothing). */
function loadedModules(path: string, seen: Set<string> = new Set()): Set<string> {
    seen.add(path);
    const code = readFileSync(path, "utf8");
    const imports = code.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from\s+"(\.[^"]+)"/gm);

    for (const match of imports) {
        const target = `${resolve(dirname(path), match[1] as string)}.ts`;

        if (!seen.has(target)) {
            loadedModules(target, seen);
        }
    }

    return seen;
}

describe("chunks", () => {
    it("loads no collider geometry (GJK, rays) with a World alone", () => {
        const loaded = [...loadedModules(join(srcDir, "world", "world.ts"))].map((path: string) =>
            relative(srcDir, path).replace(/\\/g, "/"),
        );
        expect(loaded).toContain("world/mass.ts");
        expect(loaded).not.toContain("world/gjk.ts");
        expect(loaded).not.toContain("world/collider-geometry.ts");
    });

    it("loads nothing of the workers with the core: the simulation is imported on demand", () => {
        const loaded = [...loadedModules(join(srcDir, "index.ts"))].map((path: string) =>
            relative(srcDir, path).replace(/\\/g, "/"),
        );
        expect(loaded).toContain("sketch/simulation.ts");
        expect(loaded.filter((path: string) => path.startsWith("worker/"))).toEqual([]);
        expect(loaded.filter((path: string) => path.startsWith("save/"))).toEqual([]);
    });

    it("loads no physics engine with the character controller", () => {
        const loaded = [...loadedModules(join(srcDir, "character", "index.ts"))].map((path: string) =>
            relative(srcDir, path).replace(/\\/g, "/"),
        );
        expect(loaded).toContain("world/collider-geometry.ts");
        expect(loaded.filter((path: string) => path.startsWith("physics/"))).toEqual([]);
        expect(loaded).not.toContain("world/physics-shared.ts");
    });

    it("loads no physics engine with the vehicles", () => {
        const loaded = [...loadedModules(join(srcDir, "vehicle", "index.ts"))].map((path: string) =>
            relative(srcDir, path).replace(/\\/g, "/"),
        );
        expect(loaded).toContain("vehicle/side-vehicle.ts");
        expect(loaded.filter((path: string) => path.startsWith("physics/"))).toEqual([]);
        expect(loaded).not.toContain("world/physics-shared.ts");
        expect(loaded).not.toContain("world/world.ts");
        expect(loaded).not.toContain("world/entity.ts");
        // the poses of the wheels go through their entity: the hierarchy stays in the chunk of the World
        expect(loaded).not.toContain("world/hierarchy-components.ts");
    });

    it("loads no physics engine with the chains, ropes and cloths: they ask world.physics", () => {
        const loaded = [...loadedModules(join(srcDir, "physics", "chain.ts"))].map((path: string) =>
            relative(srcDir, path).replace(/\\/g, "/"),
        );
        expect(loaded).toContain("physics/soft.ts");
        expect(loaded).toContain("physics/soft-body.ts");
        const own = ["chain", "hanging", "soft", "soft-body", "soft-tethers"].map(
            (name: string) => `physics/${name}.ts`,
        );
        const engine = loaded.filter((path: string) => path.startsWith("physics/") && !own.includes(path));
        expect(engine).toEqual([]);
        expect(loaded).not.toContain("world/physics-shared.ts");
    });
});

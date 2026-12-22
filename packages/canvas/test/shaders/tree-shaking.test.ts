/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * A sketch that imports one entry of `@noxfly/canvas/shaders` pays for that entry only: the module does no work when
 * it is loaded (literal strings, composition in the factories), which a bundler needs to drop the rest.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { rolldown } from "rolldown";
import { describe, expect, it } from "vitest";

const entry = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "src", "shaders", "index.ts");

/**
 * Target size of one entry imported alone, gzip, not minified (§6 of the design): what it adds to a sketch, which
 * already has the core (`Shader`, `Color`: kept out of the bundle).
 */
const ENTRY_BUDGET = 1800;
/**
 * The entries that take chunks of GLSL go past the target: their ceiling. `FBM` weighs about 1 kB, `HASH` and `HEX`
 * 0.5 kB; the balls (`lava`, `plasma`, `planet`) add `SPHERE`. Naming an entry for saving (the import of
 * `registerRef` and its call, save PR 9a) adds about 35 B to each: `fire` and `hexShield` went past 2300 by 6 and 17 B.
 * The effects are measured without the class `Effect`, which a sketch with effects already has from
 * `@noxfly/canvas/webgl`; `fog` takes `FBM`. `gameBoy` and `dither` (Bayer matrix written as a constant, reading by
 * blocks) were at 1.76 and 1.79 kB before the naming for saving, which takes them past 1800.
 */
const CEILINGS: Readonly<Record<string, number>> = {
    noiseField: 2300,
    fire: 2350,
    portal: 2300,
    aurora: 2300,
    dissolve: 2300,
    hexShield: 2350,
    lava: 2600,
    plasma: 2600,
    nebula: 2600,
    planet: 2600,
    fog: 2300,
    gameBoy: 1850,
    dither: 1850,
};

/** The code of a bundle that imports `names` from `/shaders`. */
async function bundleOf(...names: string[]): Promise<string> {
    const bundle = await rolldown({
        input: "entry",
        logLevel: "silent",
        // the core: every sketch has it
        external: (id: string): boolean => id.startsWith("../"),
        plugins: [
            {
                name: "entry",
                resolveId(id: string): string | null {
                    return id === "entry" ? id : null;
                },
                load(id: string): string | null {
                    return id === "entry" ? `export { ${names.join(", ")} } from ${JSON.stringify(entry)};` : null;
                },
            },
        ],
    });
    const { output } = await bundle.generate({ format: "esm" });
    await bundle.close();
    return output.map(chunk => ("code" in chunk ? chunk.code : "")).join("\n");
}

describe("tree-shaking of @noxfly/canvas/shaders", () => {
    it("keeps only stripes when only stripes is imported", async () => {
        const code = await bundleOf("stripes");
        expect(code).toContain("shaders/stripes");
        expect(code).not.toContain("shaders/checker");
        expect(code).not.toContain("NOX_FBM");
        expect(code).not.toContain("NOX_HASH");
    });

    it("keeps the chunks an entry uses, and not the others", async () => {
        const code = await bundleOf("noiseField");
        expect(code).toContain("NOX_FBM");
        expect(code).not.toContain("NOX_SDF");
        expect(code).not.toContain("NOX_VORONOI");
        expect(code).not.toContain("shaders/grid");
    });

    it("keeps a chunk alone, with its dependencies", async () => {
        const code = await bundleOf("VORONOI");
        expect(code).toContain("NOX_VORONOI");
        expect(code).toContain("NOX_HASH");
        expect(code).not.toContain("NOX_FBM");
    });

    it("keeps only fire when only fire is imported, and none of the patterns", async () => {
        const code = await bundleOf("fire");
        expect(code).toContain("shaders/fire");
        expect(code).not.toContain("shaders/lava");
        expect(code).not.toContain("shaders/stripes");
        expect(code).not.toContain("NOX_SPHERE");
        expect(code).not.toContain("NOX_HEX");
    });

    it("keeps only sobel when only sobel is imported, and none of the paints", async () => {
        const code = await bundleOf("sobel");
        expect(code).toContain("shaders/sobel");
        expect(code).not.toContain("shaders/vhs");
        expect(code).not.toContain("shaders/stripes");
        expect(code).not.toContain("shaders/fire");
        expect(code).not.toContain("NOX_HASH");
    });

    it.each([
        "stripes",
        "noiseField",
        "flowGradient",
        "checker",
        "dots",
        "grid",
        "radialGlow",
        "fire",
        "lava",
        "water",
        "plasma",
        "portal",
        "aurora",
        "nebula",
        "planet",
        "foil",
        "dissolve",
        "hexShield",
        "sobel",
        "fog",
        "vhs",
        "gameBoy",
        "dither",
        "halftone",
        "kaleidoscope",
        "heatHaze",
        "motionBlur",
    ])("makes %s alone smaller than its target", async (name: string) => {
        const code = await bundleOf(name);
        const size = gzipSync(code).length;
        const budget = CEILINGS[name] ?? ENTRY_BUDGET;
        expect(size).toBeLessThanOrEqual(budget);
    });
});

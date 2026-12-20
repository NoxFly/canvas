/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAssetCache, loadAssets } from "../../src/assets/index";
import { normalizeUrl } from "../../src/assets/url";
import { shader } from "../../src/render/shader";
import { FBM, PALETTE } from "../../src/shaders/glsl";
import { resolveIncludes } from "../../src/shaders/include";
import { describeCompileError, USER_MARK } from "../../src/webgl/shaders";

const PAINT = "vec4 paint(vec2 uv, vec2 world) {\n    return vec4(fbm(world), 0.0, 0.0, 1.0);\n}";

/** The error the compiler would give at line `line` of `code` put in a fragment shader by the renderer. */
function errorAt(code: string, line: number): string {
    const source = `#version 300 es\nprecision highp float;\n${USER_MARK}\n${code}\nvoid main() {}`;
    const lines = source.split("\n");
    const index = lines.indexOf(USER_MARK) + 1 + line;
    return describeCompileError(`ERROR: 0:${index}: 'x' : undeclared identifier`, source, "fragment shader", {
        declarations: "",
        code,
    });
}

describe("resolveIncludes", () => {
    it("puts each chunk in place of its #include, with its dependencies", () => {
        const code = resolveIncludes(`#include <fbm>\n#include <palette>\n${PAINT}`);
        expect(code).toContain(FBM);
        expect(code).toContain(PALETTE);
        expect(code).not.toMatch(/#include/);
        expect(code.endsWith(PAINT)).toBe(true);
    });

    it("defines nothing twice when a chunk and one of its dependencies are both included", () => {
        const code = resolveIncludes(`#include <fbm>\n#include <value-noise>\n#include <hash>\n${PAINT}`);
        // each chunk is under its guard: the second #ifndef NOX_HASH finds it defined
        const opened = code.match(/#ifndef NOX_HASH/g)?.length ?? 0;
        expect(opened).toBe(3);
        expect(() => shader({ fragment: code })).not.toThrow();
    });

    it("names the unknown chunk, the line, and the known ones", () => {
        expect(() => resolveIncludes(`// a comment\n#include <fbmm>\n${PAINT}`, "marble.frag")).toThrow(
            /unknown chunk <fbmm> \(marble\.frag, line 2\).*fbm, voronoi/,
        );
        expect(() => resolveIncludes("#include <constructor>")).toThrow("unknown chunk <constructor>");
    });

    it("refuses the files, which are included when the shader is loaded", () => {
        expect(() => resolveIncludes('#include "./common.glsl"')).toThrow("loadAssets()");
    });

    it("tells an error of the compiler in the file and at the line it was written", () => {
        const code = resolveIncludes(`#include <palette>\n\n${PAINT}`, "marble.frag");
        const at = code.split("\n").indexOf("    return vec4(fbm(world), 0.0, 0.0, 1.0);") + 1;
        const message = errorAt(code, at);
        expect(message).toContain("ERROR: marble.frag, line 4:");
        expect(message).toContain("line 4: return vec4(fbm(world)");
    });

    it("tells an error inside a chunk with the name of the chunk", () => {
        const code = resolveIncludes("#include <rotate>\nvoid f() {}", "a.frag");
        const at = code.split("\n").indexOf("mat2 rotate2d(float angle) {") + 1;
        expect(errorAt(code, at)).toContain("ERROR: <rotate>, line 3:");
    });

    it("keeps the error of a shader given as one string on its own line", () => {
        expect(errorAt("void f() {}\nbad;", 2)).toContain("ERROR: your shader, line 2:");
    });
});

describe("shader() and #include", () => {
    it("refuses an #include left in the code, with what resolves it", () => {
        expect(() => shader({ fragment: `#include <fbm>\n${PAINT}` })).toThrow("resolveIncludes()");
        expect(() => shader({ fragment: `#include "./noise.glsl"\n${PAINT}` })).toThrow("loadAssets()");
    });
});

describe("loadAssets and GLSL files", () => {
    let files: Record<string, string> = {};

    beforeEach(() => {
        clearAssetCache();
        vi.stubGlobal(
            "fetch",
            vi.fn((url: string) => {
                const found = url in files;
                return Promise.resolve({
                    ok: found,
                    status: found ? 200 : 404,
                    statusText: found ? "OK" : "Not Found",
                    text: () => Promise.resolve(files[url] ?? ""),
                });
            }),
        );

        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("includes the files relative to the one that includes them, each once, and marks their lines", async () => {
        files = {
            "shaders/marble.frag":
                '#include "./lib/common.glsl"\n#include "lib/../lib/common.glsl"\n#include <fbm>\nmain',
            "shaders/lib/common.glsl": '#include "./more.glsl"\ncommon',
            "shaders/lib/more.glsl": "more",
        };
        const { marble } = await loadAssets({ marble: "shaders/marble.frag" });
        expect(marble).toBe(
            [
                "// @line 1 shaders/marble.frag",
                "// @line 1 shaders/lib/common.glsl",
                "// @line 1 shaders/lib/more.glsl",
                "more",
                "// @line 2 shaders/lib/common.glsl",
                "common",
                "// @line 2 shaders/marble.frag",
                "// @line 3 shaders/marble.frag",
                "#include <fbm>",
                "main",
            ].join("\n"),
        );
        // the chunks are left to resolveIncludes, which keeps the marks of the files
        const resolved = resolveIncludes(marble);
        expect(resolved.split("\n").at(-1)).toBe("main");
        expect(resolved).toContain("// @line 4 shaders/marble.frag");
    });

    it("finds a cycle of includes", async () => {
        files = { "a.glsl": '#include "b.glsl"', "b.glsl": '#include "./a.glsl"' };
        await expect(loadAssets({ a: "a.glsl" })).rejects.toThrow("#include cycle: a.glsl → b.glsl → a.glsl");
    });

    it("loads .frag, .vert and .glsl files as GLSL", async () => {
        files = { "x.vert": "v", "y.glsl": "g" };
        const assets = await loadAssets({ x: "x.vert", y: "y.glsl" });
        const vertex: string = assets.x;
        expect(vertex).toBe("// @line 1 x.vert\nv");
        expect(assets.y).toBe("// @line 1 y.glsl\ng");
    });

    it("normalizes the dots of a path", () => {
        expect(normalizeUrl("a/./b/../c.glsl")).toBe("a/c.glsl");
        expect(normalizeUrl("../x/../y.glsl?v=1")).toBe("../y.glsl?v=1");
        expect(normalizeUrl("https://host/a/b/../c.glsl")).toBe("https://host/a/c.glsl");
        expect(normalizeUrl("/root/./a.glsl")).toBe("/root/a.glsl");
    });
});

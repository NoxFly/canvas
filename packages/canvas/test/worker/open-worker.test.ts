/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { createSketch } from "../../src/sketch/sketch";
import { loadError, openWorker } from "../../src/worker/open-worker";
import { noxflyWorkers } from "../../src/worker/vite";
import { createWorld } from "../../src/world/world";
import "../helpers/env";

/** A `Worker` that records how it was made, and fails to load like a missing file. */
class MissingWorker extends EventTarget {
    public static made: { url: string; options: WorkerOptions | undefined }[] = [];
    public terminated = false;

    public constructor(url: URL | string, options?: WorkerOptions) {
        super();
        MissingWorker.made.push({ url: String(url), options });

        setTimeout((): void => {
            this.dispatchEvent(new Event("error"));
        }, 0);
    }

    public postMessage(): void {}

    public terminate(): void {
        this.terminated = true;
    }
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    MissingWorker.made = [];
});

describe("the file of a simulation", () => {
    it("resolves a path against the page, as a module worker", () => {
        vi.stubGlobal("Worker", MissingWorker);
        openWorker("./sims/sim.js");
        const expected = new URL("./sims/sim.js", document.baseURI).href;
        expect(MissingWorker.made).toEqual([{ url: expected, options: { type: "module" } }]);
    });

    it("calls a factory", () => {
        const worker = {} as Worker;
        expect(openWorker((): Worker => worker)).toBe(worker);
    });

    it("explains how a path survives a build", () => {
        const message = loadError("./sim.js", "404").message;
        expect(message).toContain('"./sim.js" did not load (404)');
        expect(message).toContain("noxflyWorkers()");
        expect(message).toContain('() => new Worker(new URL("./sim.js", import.meta.url), { type: "module" })');
        expect(loadError((): Worker => ({}) as Worker, "x").message).toBe("simulation: the worker did not start (x)");
    });

    it("fails the sketch with that help when the worker of a path does not load ({ file } too)", async () => {
        vi.stubGlobal("Worker", MissingWorker);

        vi.spyOn(console, "error").mockImplementation((): void => {});

        const sketch = createSketch({
            size: { width: 20, height: 20 },
            plugins: [createWorld()],
            simulation: { file: "./missing.js" },
        });
        await sketch.ready;
        expect(String(sketch.error)).toContain('"./missing.js" did not load');
        sketch.destroy();
    });
});

describe("noxflyWorkers (Vite plugin)", () => {
    const plugin = noxflyWorkers();
    const factory = (path: string): string =>
        `() => new Worker(new URL("${path}", import.meta.url), { type: "module" })`;

    it("rewrites a path after simulation:, simulation: { file: and offscreenSketch(", () => {
        const code = [
            'createSketch({ simulation: "./sim.js" });',
            "createSketch({ simulation: { file: '../shared/sim.js', components: [Health] } });",
            'offscreenSketch("./sketch.js", { container: "#app" });',
        ].join("\n");
        const result = plugin.transform(code, "/project/src/main.js");
        expect(result?.code).toBe(
            [
                `createSketch({ simulation: ${factory("./sim.js")} });`,
                `createSketch({ simulation: { file: ${factory("../shared/sim.js")}, components: [Health] } });`,
                `offscreenSketch(${factory("./sketch.js")}, { container: "#app" });`,
            ].join("\n"),
        );
        expect(plugin.name).toBe("noxfly-workers");
        expect(plugin.enforce).toBe("pre");
    });

    it("leaves the rest alone: other patterns, variables, packages, other files", () => {
        const untouched = [
            'const simulation = "./sim.js";',
            "createSketch({ simulation: path });",
            'createSketch({ simulation: "https://example.com/sim.js" });',
            'run({ simulationFile: "./sim.js" });',
        ].join("\n");
        expect(plugin.transform(untouched, "/project/src/main.ts")).toBeNull();
        const code = 'createSketch({ simulation: "./sim.js" });';
        expect(plugin.transform(code, "/project/node_modules/lib/index.js")).toBeNull();
        expect(plugin.transform(code, "C:\\project\\node_modules\\lib\\index.js")).toBeNull();
        expect(plugin.transform(code, "/project/src/style.css")).toBeNull();
        expect(plugin.transform(code, "/project/src/main.tsx?import")?.code).toContain("new Worker(");
    });
});

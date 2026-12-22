/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Visual parity test: every scene of visual/scenes.js is drawn with Canvas2D and with WebGL2 in a
// real browser, and the two images must not differ by more than a tolerance (antialiasing is not
// identical to the pixel). The images of a scene that fails are written to ../tmp/visual.
//
// It also opens the examples of the gallery on WebGL2 (`?renderer=webgl`), several at once, and checks
// that each draws on a WebGL2 canvas without an error, nor a shader or an effect that does not compile:
// what the renderer does not draw yet fails too, unless `VISUAL_STRICT=0`.
//
// Environment variables:
// - `VISUAL_ONLY=a,b`: only these parity scenes, and no example.
// - `VISUAL_EXAMPLES`: `all` (default), `changed` (the examples the branch touches since `VISUAL_BASE`,
//   plus the witnesses below; all of them when a file they share changed), or a list (`maze,notions/shapes`).
// - `VISUAL_BASE`: the git ref `changed` compares to (default `origin/main`).
// - `VISUAL_JOBS`: examples open at once (default: the CPU count, from 2 to 6).
// - `VISUAL_TIMEOUT`: milliseconds an example or a scene gets before it fails (default 60000).
// - `VISUAL_KEEP=1`: writes the images of every scene, not only of those that fail.
// - `VISUAL_STRICT=0`: what the WebGL renderer does not draw yet only warns.
// - `CHROME_PATH`: the Chrome to use. Otherwise, the one of the machine (`channel: "chrome"`), or in CI
//   the one Playwright installs with `pnpm exec playwright-core install chromium`.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { examples } from "./manifest.js";

/** Share of the pixels that may differ, per scene (edges only: 0.5% of a 400 × 300 image is 600 pixels). */
const MAX_DIFFERENT_RATIO = 0.005;
const MAX_MEAN_ERROR = 1;
/** The examples that choose their own renderers: not all of their canvases follow `?renderer=webgl`. */
const MIXED = new Set(["webgl-bench"]);
/** Time an example runs for in the smoke test. */
const SMOKE_MS = 1200;
// a GitHub runner is about 3.5 times slower than a desktop: the slowest examples take about 30 s there
const TIMEOUT_MS = Number(process.env.VISUAL_TIMEOUT) || 60_000;
const JOBS = Number(process.env.VISUAL_JOBS) || Math.min(6, Math.max(2, availableParallelism()));
const STRICT = process.env.VISUAL_STRICT !== "0";

/**
 * Examples opened alone, the others waiting. The pages of the browser share its GPU process, where SwiftShader
 * draws on the CPU: each call that waits for the GPU (a shader compiled, a uniform looked up) waits behind what
 * the other pages draw. The shader gallery compiles about thirty programs in its first frame: 1.3 s alone,
 * 7 s beside three other examples on a desktop of four cores, more than 30 s on a GitHub runner.
 */
const SOLO = new Set(["complete/shader-gallery"]);

/**
 * Examples always opened in `changed` mode, whatever the branch touches: together they load every
 * sub-path of the library, global and instance modes, and both renderers.
 */
const WITNESSES = [
    "notions/hello-canvas", // global mode
    "notions/instance-mode", // createSketch, the root entry
    "notions/text-layout", // text
    "notions/save", // save, world
    "notions/glsl-chunks", // assets, shaders
    "complete/sandbox", // controls, interaction, scene, shared/
    "complete/tiled", // physics, tilemap, world, shared/
    "complete/maze", // pathfinding
    "complete/campfire", // particles
    "complete/post-processing", // webgl effects
    "complete/webgl-bench", // Canvas2D and WebGL2 side by side
];

/**
 * Files of `examples/` outside the example folders that change what no example sees: every chantier adds
 * to them. Any other one (shared/, renderer.js, vite.config.ts, this script…) is shared by all the examples.
 */
const NOT_SHARED = new Set(["examples/manifest.js", "examples/visual/scenes.js"]);

const root = fileURLToPath(new URL(".", import.meta.url));
const repo = fileURLToPath(new URL("..", import.meta.url));
const outDir = fileURLToPath(new URL("../tmp/visual/", import.meta.url));

function launchOptions() {
    const options = {
        args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
    };

    if (process.env.CHROME_PATH) {
        return { ...options, executablePath: process.env.CHROME_PATH };
    }

    return process.env.CI ? options : { ...options, channel: "chrome" };
}

/** Rejects if `promise` does not settle within `ms`: a page stuck in a loop must not hold the run. */
function withDeadline(promise, ms, what) {
    let timer;
    const deadline = new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms);
    });

    // the loser of the race rejects later, when its page closes
    promise.catch(() => {});

    return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

function git(...args) {
    return execFileSync("git", args, { cwd: repo, encoding: "utf8" }).split("\n").filter(Boolean);
}

/** The files the branch changes since it left `base`, committed or not. */
function changedFiles(base) {
    const [mergeBase] = git("merge-base", base, "HEAD");
    return [...git("diff", "--name-only", mergeBase), ...git("ls-files", "--others", "--exclude-standard")];
}

/** The examples to open, and why. */
function selectExamples() {
    const mode = process.env.VISUAL_EXAMPLES ?? "all";
    const all = examples.map(({ category, slug }) => `${category}/${slug}`);

    if (mode === "all") {
        return { ids: all, reason: "all" };
    }

    if (mode !== "changed") {
        const wanted = mode.split(",");
        const ids = all.filter(id => wanted.includes(id) || wanted.includes(id.split("/")[1]));
        return { ids, reason: `VISUAL_EXAMPLES=${mode}` };
    }

    const base = process.env.VISUAL_BASE ?? "origin/main";
    let files;

    try {
        files = changedFiles(base);
    } catch (error) {
        console.warn(`cannot diff against ${base} (${error.message.split("\n")[0]}): all the examples are opened`);
        return { ids: all, reason: "all" };
    }

    const shared = files.find(
        file =>
            file === "pnpm-lock.yaml"
            || (file.startsWith("examples/")
                && !NOT_SHARED.has(file)
                && !/^examples\/(notions|complete)\/[^/]+\//.test(file)),
    );

    if (shared) {
        return { ids: all, reason: `${shared} changed since ${base}: all` };
    }

    const touched = new Set(
        files.map(file => /^examples\/((notions|complete)\/[^/]+)\//.exec(file)?.[1]).filter(Boolean),
    );
    const ids = all.filter(id => touched.has(id) || WITNESSES.includes(id));
    return { ids, reason: `changed since ${base}: ${touched.size}, witnesses: ${WITNESSES.length}` };
}

/**
 * Runs `task` on every item, `jobs` at a time, and reports the results in the order of the items as soon
 * as the ones before them are done.
 */
async function pool(items, jobs, task, report) {
    const results = new Array(items.length);
    let next = 0;
    let reported = 0;

    async function worker() {
        while (next < items.length) {
            const index = next++;
            results[index] = await task(items[index]);

            while (reported < items.length && results[reported] !== undefined) {
                report(results[reported]);
                reported++;
            }
        }
    }

    const workers = Array.from({ length: Math.min(jobs, items.length) }, () => worker());
    await Promise.all(workers);
}

/** Cuts the list of examples where SOLO ones are, to open them alone while keeping the order of the list. */
function batches(ids) {
    const list = [];

    for (const id of ids) {
        const last = list.at(-1);

        if (SOLO.has(id) || !last || last.solo) {
            list.push({ solo: SOLO.has(id), ids: [id] });
        } else {
            last.ids.push(id);
        }
    }

    return list;
}

/** Opens an example on WebGL2 in its own context, and tells whether it draws without an error. */
async function smoke(browser, base, id) {
    const slug = id.split("/")[1];
    const opened = Date.now();
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(TIMEOUT_MS);
    const errors = [];
    const unsupported = [];
    let webgl = false;
    page.on("pageerror", error => errors.push(error.message));

    page.on("console", message => {
        // a shader or an effect whose GLSL does not compile only warns in the library: here it fails
        const broken = /a shader cannot be used|an effect cannot be used/.test(message.text());

        if ((message.type() === "error" && !message.text().includes("404")) || broken) {
            errors.push(message.text());
        } else if (message.type() === "warning" && message.text().includes("is not supported by the WebGL renderer")) {
            unsupported.push(
                message
                    .text()
                    .replace(/^.*WebGL: /, "")
                    .replace(" is not supported by the WebGL renderer yet: it is skipped.", ""),
            );
        }
    });

    const run = async () => {
        await page.goto(`${base}/${id}/index.html?renderer=webgl`);
        await page.waitForTimeout(SMOKE_MS);
        return page.evaluate(mixed => {
            const canvases = [...document.querySelectorAll("canvas")];
            const onWebgl = canvases.filter(canvas => canvas.getContext("webgl2") !== null);
            // an example that picks its renderers (the benchmark draws on both) has at least one canvas on WebGL2
            return mixed ? onWebgl.length > 0 : canvases.length > 0 && onWebgl.length === canvases.length;
        }, MIXED.has(slug));
    };

    try {
        webgl = await withDeadline(run(), TIMEOUT_MS, id);
    } catch (error) {
        errors.push(error.message);
        webgl = true;
    } finally {
        await context.close().catch(() => {});
    }

    // what the WebGL renderer does not draw is told, and fails the check (set `VISUAL_STRICT=0` to only tell it)
    const ok = webgl && errors.length === 0 && (!STRICT || unsupported.length === 0);
    const notDrawn = unsupported.length > 0 ? ` (not drawn yet: ${unsupported.join(", ")})` : "";
    const detail = webgl ? errors.join(" | ") || notDrawn : "not on a WebGL2 canvas";
    const seconds = ((Date.now() - opened) / 1000).toFixed(1);
    return { ok, line: `${ok ? "ok  " : "FAIL"} ${id} (${seconds} s)${ok ? notDrawn : `: ${detail}`}` };
}

const started = Date.now();
const server = await createServer({
    root,
    configFile: fileURLToPath(new URL("./vite.config.ts", import.meta.url)),
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
});
await server.listen();
const address = server.httpServer.address();
const base = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch(launchOptions());
let failures = 0;

try {
    const page = await browser.newPage();
    page.on("pageerror", error => console.error("page error:", error.message));

    page.on("console", message => {
        if (["error", "warning"].includes(message.type())) {
            console.log(`  [browser ${message.type()}] ${message.text()}`);
        }
    });

    await page.goto(`${base}/visual/index.html`);
    await page.waitForFunction(() => window.pageReady === true);
    const names = await page.evaluate(() => window.sceneNames);
    mkdirSync(outDir, { recursive: true });

    const only = process.env.VISUAL_ONLY?.split(",");
    let stuck = false;

    for (const name of names.filter(scene => !only || only.includes(scene))) {
        let result;

        try {
            const compare = page.evaluate(sceneName => window.compareScene(sceneName), name);
            result = await withDeadline(compare, TIMEOUT_MS, `scene ${name}`);
        } catch (error) {
            // the page may still run the scene: the next ones would wait behind it
            console.log(`FAIL ${name.padEnd(18)} ${error.message}`);
            failures++;
            stuck = true;
            break;
        }

        const ok = result.ratio <= (result.maxRatio ?? MAX_DIFFERENT_RATIO) && result.meanError <= MAX_MEAN_ERROR;
        const percent = (result.ratio * 100).toFixed(3);
        const line = `${name.padEnd(18)} ${percent}% different, mean error ${result.meanError.toFixed(3)}, largest ${result.largest}`;
        console.log(`${ok ? "ok  " : "FAIL"} ${line}`);

        if (!ok || process.env.VISUAL_KEEP) {
            for (const [renderer, image] of Object.entries(result.images)) {
                const data = image.replace(/^data:image\/png;base64,/, "");
                writeFileSync(`${outDir}${name}.${renderer}.png`, Buffer.from(data, "base64"));
            }
        }

        if (!ok) {
            failures++;
        }
    }

    if (!stuck) {
        try {
            const loss = await withDeadline(
                page.evaluate(() => window.contextLoss()),
                TIMEOUT_MS,
                "context loss",
            );
            const survived =
                loss.wasLost
                && !loss.lostAfter
                && loss.after.join() === "0,255,0,255"
                && loss.before.join() === "0,255,0,255";
            console.log(`${survived ? "ok  " : "FAIL"} context loss: ${JSON.stringify(loss)}`);

            if (!survived) {
                failures++;
            }
        } catch (error) {
            console.log(`FAIL context loss: ${error.message}`);
            failures++;
        }
    }

    await page.close();
    console.log(`(scenes: ${((Date.now() - started) / 1000).toFixed(1)} s)`);
    console.log("");

    if (!only) {
        const { ids, reason } = selectExamples();
        const smokeStarted = Date.now();
        console.log(`examples: ${ids.length} of ${examples.length} (${reason}), ${JOBS} at once`);

        for (const batch of batches(ids)) {
            await pool(
                batch.ids,
                batch.solo ? 1 : JOBS,
                id => smoke(browser, base, id),
                ({ ok, line }) => {
                    console.log(line);

                    if (!ok) {
                        failures++;
                    }
                },
            );
        }

        console.log(`(examples: ${((Date.now() - smokeStarted) / 1000).toFixed(1)} s)`);
    }
} finally {
    await browser.close();
    await server.close();
}

console.log(`visual test: ${((Date.now() - started) / 1000).toFixed(1)} s`);

if (failures > 0) {
    console.error(`${failures} check(s) failed: see ${outDir} for the scenes that differ`);
    process.exit(1);
}

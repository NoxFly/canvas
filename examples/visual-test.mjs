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
// It also opens every example of the gallery on WebGL2 (`?renderer=webgl`) and checks that it draws
// on a WebGL2 canvas without an error, nor a shader or an effect that does not compile: what the renderer
// does not draw yet only warns.
//
// Chrome: the one of the machine (`channel: "chrome"`), or the one Playwright installs with
// `pnpm exec playwright-core install chromium` (always in CI). `CHROME_PATH` points at another one.
import { mkdirSync, writeFileSync } from "node:fs";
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

const root = fileURLToPath(new URL(".", import.meta.url));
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

const server = await createServer({
    root,
    configFile: fileURLToPath(new URL("./vite.config.ts", import.meta.url)),
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
});
await server.listen();
const address = server.httpServer.address();
const url = `http://127.0.0.1:${address.port}/visual/index.html`;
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

    await page.goto(url);
    await page.waitForFunction(() => window.pageReady === true);
    const names = await page.evaluate(() => window.sceneNames);
    mkdirSync(outDir, { recursive: true });

    const only = process.env.VISUAL_ONLY?.split(",");

    for (const name of names.filter(scene => !only || only.includes(scene))) {
        const result = await page.evaluate(sceneName => window.compareScene(sceneName), name);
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

    const loss = await page.evaluate(() => window.contextLoss());
    const survived =
        loss.wasLost && !loss.lostAfter && loss.after.join() === "0,255,0,255" && loss.before.join() === "0,255,0,255";
    console.log(`${survived ? "ok  " : "FAIL"} context loss: ${JSON.stringify(loss)}`);

    if (!survived) {
        failures++;
    }

    console.log("");

    for (const { category, slug } of only ? [] : examples) {
        const smoke = await browser.newPage();
        const errors = [];
        const unsupported = [];
        smoke.on("pageerror", error => errors.push(error.message));

        smoke.on("console", message => {
            // a shader or an effect whose GLSL does not compile only warns in the library: here it fails
            const broken = /a shader cannot be used|an effect cannot be used/.test(message.text());

            if ((message.type() === "error" && !message.text().includes("404")) || broken) {
                errors.push(message.text());
            } else if (
                message.type() === "warning"
                && message.text().includes("is not supported by the WebGL renderer")
            ) {
                unsupported.push(
                    message
                        .text()
                        .replace(/^.*WebGL: /, "")
                        .replace(" is not supported by the WebGL renderer yet: it is skipped.", ""),
                );
            }
        });

        await smoke.goto(`http://127.0.0.1:${address.port}/${category}/${slug}/index.html?renderer=webgl`);
        await smoke.waitForTimeout(SMOKE_MS);
        const webgl = await smoke.evaluate(mixed => {
            const canvases = [...document.querySelectorAll("canvas")];
            const onWebgl = canvases.filter(canvas => canvas.getContext("webgl2") !== null);
            // an example that picks its renderers (the benchmark draws on both) has at least one canvas on WebGL2
            return mixed ? onWebgl.length > 0 : canvases.length > 0 && onWebgl.length === canvases.length;
        }, MIXED.has(slug));
        await smoke.close();
        // what the WebGL renderer does not draw is told, and fails the check (set `VISUAL_STRICT=0` to only tell it)
        const strict = process.env.VISUAL_STRICT !== "0";
        const ok = webgl && errors.length === 0 && (!strict || unsupported.length === 0);
        const notDrawn = unsupported.length > 0 ? ` (not drawn yet: ${unsupported.join(", ")})` : "";
        const detail = webgl ? errors.join(" | ") || notDrawn : "not on a WebGL2 canvas";
        console.log(`${ok ? "ok  " : "FAIL"} ${category}/${slug}${ok ? notDrawn : `: ${detail}`}`);

        if (!ok) {
            failures++;
        }
    }
} finally {
    await browser.close();
    await server.close();
}

if (failures > 0) {
    console.error(`${failures} check(s) failed: see ${outDir} for the scenes that differ`);
    process.exit(1);
}

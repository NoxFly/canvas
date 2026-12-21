/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Page of the visual parity test: `window.compareScene(name)` draws a scene with Canvas2D then with
// WebGL2, and tells how far apart the two images are.
import { canvas2d, createSketch } from "@noxfly/canvas";
import { webgl } from "@noxfly/canvas/webgl";
import { scenes } from "./scenes.js";

const BACKGROUND = "#202830";
/** A pixel whose color differs by more than this on a channel counts as different. */
const CHANNEL_TOLERANCE = 40;

/** Draws a scene once and returns the canvas, with its pixels read right away (WebGL drops its buffer after the frame). */
async function render(scene, renderer, plugins = []) {
    const width = scene.width ?? 400;
    const height = scene.height ?? 300;
    const canvas = document.createElement("canvas");
    document.body.append(canvas);

    const sketch = createSketch({
        canvas,
        size: { width, height },
        pixelRatio: 1,
        background: BACKGROUND,
        yUp: scene.yUp ?? true,
        renderer,
        autoStart: false,
        autoPause: false,
        draw: scene.draw,
        drawHud: scene.drawHud,
        plugins,
    });

    await sketch.start();
    sketch.pause();
    sketch.redraw();

    // the programs a frame meets compile without blocking the page, and that frame goes without them: draw again
    // once they are built, until a frame starts none (the relief of the lights starts once their effect is built)
    for (let round = 0; round < 8 && (sketch.renderer.compiling ?? 0) > 0; round++) {
        await sketch.renderer.whenCompiled();
        sketch.redraw();
    }

    // the read must happen in the same task as the drawing
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(canvas, 0, 0);
    const pixels = ctx.getImageData(0, 0, copy.width, copy.height);
    const url = copy.toDataURL("image/png");
    const kind = sketch.renderer.kind;
    sketch.destroy();
    canvas.remove();
    return { pixels, url, kind };
}

window.sceneNames = scenes.map(scene => scene.name);

window.compareScene = async name => {
    const scene = scenes.find(s => s.name === name);

    if (!scene) {
        throw new Error(`no scene named ${name}`);
    }

    // the files a scene draws (a font, a sheet) are loaded first
    await scene.load?.();

    const flat = await render(scene, canvas2d());
    // a scene can have effects, which only WebGL runs: they must leave it as the Canvas2D drawing is
    const gl = await render(scene, webgl({ fallback: "throw", effects: scene.effects?.() }), scene.plugins?.());
    const a = flat.pixels.data;
    const b = gl.pixels.data;
    let different = 0;
    let total = 0;
    let largest = 0;

    for (let i = 0; i < a.length; i += 4) {
        let worst = 0;

        for (let c = 0; c < 4; c++) {
            const diff = Math.abs(a[i + c] - b[i + c]);
            worst = Math.max(worst, diff);
            total += diff;
        }

        largest = Math.max(largest, worst);

        if (worst > CHANNEL_TOLERANCE) {
            different++;
        }
    }

    return {
        name,
        kinds: [flat.kind, gl.kind],
        pixels: a.length / 4,
        different,
        ratio: different / (a.length / 4),
        maxRatio: scene.maxRatio,
        meanError: total / a.length,
        largest,
        images: { canvas2d: flat.url, webgl: gl.url },
    };
};

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** A paused sketch whose WebGL2 context is lost then restored must draw again by itself. */
window.contextLoss = async () => {
    const canvas = document.createElement("canvas");
    document.body.append(canvas);
    const sketch = createSketch({
        canvas,
        size: { width: 100, height: 100 },
        pixelRatio: 1,
        background: "#ff0000",
        renderer: webgl({ fallback: "throw", preserveDrawingBuffer: true }),
        autoStart: false,
        autoPause: false,
        draw(g) {
            g.fill("#00ff00").noStroke().circle(0, 0, 30);
        },
    });
    await sketch.start();
    sketch.pause();
    sketch.redraw();
    await sketch.compiled;
    sketch.redraw();

    const gl = sketch.renderer.gl;

    const center = () => {
        const pixel = new Uint8Array(4);
        gl.readPixels(50, 50, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return Array.from(pixel);
    };

    const before = center();
    const lose = gl.getExtension("WEBGL_lose_context");
    lose.loseContext();
    await wait(100);
    const wasLost = gl.isContextLost();
    // a frame while the context is lost must not throw
    sketch.redraw();
    lose.restoreContext();
    await wait(300);
    const after = center();
    const lostAfter = gl.isContextLost();
    sketch.destroy();
    canvas.remove();
    return { before, wasLost, after, lostAfter };
};

window.pageReady = true;

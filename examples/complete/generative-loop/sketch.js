/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A generative piece that loops perfectly every 4 seconds: ridge lines lifted by a noise whose sampling point turns
// on a circle, so the last frame leads back into the first. The capture records it frame by frame (exact): the
// sketch leaves the real clock and each frame is 1/30 s later than the one before, however long it takes to encode.
// G saves a GIF, Z a zip of PNG frames, V a video; N draws another seed. The progress bar is drawn only on the
// screen: cap.capturing hides it in every frame that goes into a file.
import { createSketch, Random, SimplexNoise } from "@noxfly/canvas";
import { capture } from "@noxfly/canvas/capture";

const LOOP = 4;
const ROWS = 54;
const POINTS = 150;
const WIDTH = 620;
const BACKGROUND = "#07080d";

const cap = capture();
/** The ridge of a row, then the two corners under it: a polygon that hides the rows behind. */
const shape = new Float32Array((POINTS + 2) * 2);
const ridge = shape.subarray(0, POINTS * 2);
let seed = 7;
let noise = new SimplexNoise(seed);
let hue = 0;
let rec = null;
let message = "";

function reseed(next) {
    seed = next;
    noise = new SimplexNoise(seed);
    hue = new Random(seed).float(0, 360);
}

/** The height of the ridge of `row` at `x`, at the phase `angle` of the loop (radians). */
function height(x, row, angle) {
    // the noise is read on a circle: after a whole turn, the same values come back
    const cx = Math.cos(angle);
    const sy = Math.sin(angle);
    const broad = noise.noise3(x * 0.011 + cx * 0.9, row * 0.085 + sy * 0.9, 0) * 0.5 + 0.5;
    const fine = noise.noise3(x * 0.04 + Math.cos(angle * 2) * 0.5, row * 0.3 + Math.sin(angle * 2) * 0.5, 9);
    // high in the middle, flat at the edges
    const envelope = Math.exp(-((x / 190) ** 2));
    return envelope * (broad ** 3 * 150 + fine * 4) + fine;
}

async function record(options, name) {
    rec = cap.record(options);

    try {
        const blob = await rec.result;
        const file = `${name}.${rec.extension}`;
        await rec.save(name);
        message = `saved ${file} (${(blob.size / 1024 / 1024).toFixed(1)} MB)`;
    } catch (error) {
        message = `failed: ${error.message}`;
    } finally {
        rec = null;
    }
}

reseed(seed);

createSketch({
    background: BACKGROUND,
    plugins: [cap],

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 760, s.height / 720);

        if (rec) {
            return;
        }

        if (s.input.justPressed("g")) {
            void record({ format: "gif", seconds: LOOP, width: 480 }, "loop");
        } else if (s.input.justPressed("z")) {
            void record({ format: "frames", seconds: LOOP, fps: 30 }, "loop-frames");
        } else if (s.input.justPressed("v")) {
            void record({ format: "video", exact: true, seconds: LOOP, fps: 60 }, "loop");
        } else if (s.input.justPressed("n")) {
            reseed(seed + 1);
            message = "";
        }
    },

    draw(g, alpha, _camera, s) {
        // the time of the frame, between the last two steps: smooth at any frame rate, exact in a capture
        const time = s.time + (alpha - 1) * s.fixedStep;
        const angle = ((time % LOOP) / LOOP) * Math.PI * 2;
        const bottom = -400;
        g.lineJoin("round").strokeWeight(1.5);

        // from the back row (top) to the front one: each hides the rows behind it
        for (let row = 0; row < ROWS; row++) {
            const t = row / (ROWS - 1);
            const base = 160 - t * 450;

            for (let i = 0; i < POINTS; i++) {
                const x = -WIDTH / 2 + (i / (POINTS - 1)) * WIDTH;
                ridge[i * 2] = x;
                ridge[i * 2 + 1] = base + height(x, row, angle);
            }

            shape[POINTS * 2] = WIDTH / 2;
            shape[POINTS * 2 + 1] = bottom;
            shape[POINTS * 2 + 2] = -WIDTH / 2;
            shape[POINTS * 2 + 3] = bottom;
            g.noStroke().fill(BACKGROUND).polygon(shape);
            g.noFill()
                .stroke(`hsl(${(hue + t * 120) % 360}, 85%, ${58 + t * 14}%)`)
                .polyline(ridge);
        }
    },

    drawHud(g, s) {
        // never in a file: only for the screen
        if (cap.capturing) {
            return;
        }

        const margin = 18;
        g.noStroke().fill("#c9d3e6").textSize(14).textAlign("left", "bottom");
        g.text(`G: GIF    Z: PNG frames (zip)    V: video    N: new seed (${seed})`, margin, s.height - margin);
        g.fill("#7f8aa3")
            .textAlign("right", "bottom")
            .text(message, s.width - margin, s.height - margin);

        if (!rec) {
            return;
        }

        const width = Math.min(360, s.width - margin * 2);
        const x = (s.width - width) / 2;
        const label = rec.progress < 1 ? `${rec.format}: frame ${rec.frameCount}` : `${rec.format}: encoding…`;
        g.fill("#ffffff22").rect(x, margin, width, 6, 3);
        g.fill("#ffd27a").rect(x, margin, width * rec.progress, 6, 3);
        g.fill("#e8ecf5")
            .textAlign("center", "top")
            .text(label, s.width / 2, margin + 14);
    },
});

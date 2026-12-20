/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Capture: capture() is the plugin that takes pictures of the sketch. P saves a PNG twice as fine as the screen,
// S an SVG of the same frame (every ring stays a vector path), V a video of 5 seconds. The keys are read as
// characters: the same on any keyboard. The HUD hides itself in what is captured.
import { createSketch, SimplexNoise } from "@noxfly/canvas";
import { capture, download } from "@noxfly/canvas/capture";

const cap = capture();
const noise = new SimplexNoise(7);
const RINGS = 28;
const POINTS = 160;
/** One array of points per ring, filled again at each frame. */
const rings = Array.from({ length: RINGS }, () => new Float32Array(POINTS * 2));
let clean = false;
let message = "";

/** A ring of radius `radius`, pushed in and out by the noise around it. */
function shape(ring, radius, depth, time) {
    for (let i = 0; i < POINTS; i++) {
        const angle = (i / POINTS) * Math.PI * 2;
        const cx = Math.cos(angle);
        const sy = Math.sin(angle);
        const bump = noise.noise3(cx * 1.4 + depth, sy * 1.4, time * 0.25) * radius * 0.22;
        ring[i * 2] = cx * (radius + bump);
        ring[i * 2 + 1] = sy * (radius + bump);
    }
}

async function savePng() {
    clean = true;
    await cap.save("capture.png", { pixelRatio: 2 });
    clean = false;
    message = "saved capture.png";
}

function saveSvg() {
    clean = true;
    const svg = cap.svg();
    clean = false;
    download(svg, "capture.svg");
    message = `saved capture.svg (${Math.round(svg.length / 1024)} kB)`;
}

async function saveVideo() {
    const rec = cap.record({ seconds: 5 });
    await rec.save("capture");
    message = `saved capture.${rec.extension}`;
}

createSketch({
    background: "#0b0f1a",
    plugins: [cap],

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width, s.height) / 560;

        if (s.input.justPressed("p")) {
            void savePng();
        } else if (s.input.justPressed("s")) {
            saveSvg();
        } else if (s.input.justPressed("v") && !cap.recording) {
            void saveVideo();
        }
    },

    draw(g, _alpha, _camera, s) {
        const glow = g.radialGradient(0, 0, 0, 0, 0, 260, [
            [0, "rgba(255, 180, 120, 0.35)"],
            [1, "rgba(255, 180, 120, 0)"],
        ]);
        g.noStroke().fill(glow).circle(0, 0, 260);
        g.noFill().strokeWeight(1.6).lineJoin("round");

        for (let k = 0; k < RINGS; k++) {
            const t = k / (RINGS - 1);
            shape(rings[k], 40 + t * 200, k * 0.35, s.time);
            g.stroke(`hsla(${200 + t * 140}, 80%, ${70 - t * 25}%, ${0.9 - t * 0.5})`).polygon(rings[k]);
        }

        g.noStroke().fill("#ffe0b8").circle(0, 0, 6);
    },

    drawHud(g, s) {
        if (clean || cap.recording) {
            return;
        }

        g.fill("#d6e6f5").textSize(15).textAlign("left", "bottom");
        g.text("P: PNG ×2    S: SVG    V: video, 5 s", 16, s.height - 16);
        g.fill("#8fa3bf")
            .textAlign("right", "bottom")
            .text(message, s.width - 16, s.height - 16);
    },
});

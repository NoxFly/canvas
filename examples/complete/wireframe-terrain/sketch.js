/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// An endless flight over a wireframe terrain. The height at any world point (x, z) is fbm of
// simplex noise: the grid is laid on world coordinates that follow the camera, so the terrain
// never ends and never repeats. Each point is projected in perspective (screen = world / depth).
// Quads are drawn from the back to the front and filled with the background: the near ones
// hide the far ones (painter's algorithm). Fog fades the distance.
// The flight moves in update(dt); draw() interpolates the camera with alpha, smooth at any frame rate.
// The mouse X steers, the arrow keys up / down set the speed, click for a new seed.
import { Color, createSketch, fbm, lerp, Random, SimplexNoise, smoothstep } from "@noxfly/canvas";

const STEP = 30; // world units between grid lines
const ROWS = 42; // depth of the grid, in lines
const FOCAL = 520; // px: screen size of 1 world unit at depth 1
const AMPLITUDE = 260; // world units between the lowest and highest point
const LAKE = 0.38; // normalized height of the water
const ALTITUDE = 90; // camera height above the ground

const BACKGROUND = Color.hex("#0b0614");
const NEAR_LINE = Color.hex("#38f9ff");
const FAR_LINE = Color.hex("#ff3cac");
const WATER_LINE = Color.hex("#3b6cff");

let seed = 1;
let generator = new SimplexNoise(seed);

function noise(x, y) {
    return generator.noise2(x, y);
}

const camera3d = { x: 0, y: 0, z: 0, speed: 260 };
const previous = { x: 0, y: 0, z: 0 }; // camera3d before the last step, for the interpolation

const rng = new Random(3);
const stars = Array.from({ length: 160 }, () => [rng.float(-1, 1), rng.float(0, 1), rng.float(0.5, 1.6)]);

/** Ground height at a world point, and whether it is water. */
function ground(x, z) {
    const value = fbm(noise, x * 0.0022, z * 0.0022, { octaves: 5, gain: 0.5 });
    const h = (value + 1) / 2;
    // flat water up to the lake level
    let shaped = LAKE;

    // ridges: sharpen the peaks a little
    if (h >= LAKE) {
        const aboveLake = (h - LAKE) / (1 - LAKE);
        shaped = LAKE + aboveLake ** 1.4 * (1 - LAKE);
    }

    return shaped * AMPLITUDE;
}

camera3d.y = ground(0, STEP * 3) + ALTITUDE; // start above the ground
Object.assign(previous, camera3d);

// reused buffers: the projected grid, and the fog colors
let sx = new Float32Array(0);
let sy = new Float32Array(0);
let water = new Uint8Array(0);
const line = new Color();
const waterLine = new Color();

createSketch({
    background: BACKGROUND,

    setup(s) {
        s.input.on("click", () => {
            seed++;
            generator = new SimplexNoise(seed);
        });
    },

    update(dt, s) {
        const { input } = s;
        const cam = camera3d;
        previous.x = cam.x;
        previous.y = cam.y;
        previous.z = cam.z;

        if (input.isDown("ArrowUp")) {
            cam.speed = Math.min(cam.speed + 300 * dt, 900);
        }

        if (input.isDown("ArrowDown")) {
            cam.speed = Math.max(cam.speed - 300 * dt, 60);
        }

        // steer with the mouse while it is over the canvas: its offset from the center sets the sideways speed
        const { x, over } = input.pointer;
        const offset = (x / s.width - 0.5) * 2;
        const steer = over ? offset : 0;
        cam.x += steer * cam.speed * dt;
        cam.z += cam.speed * dt;

        // fly above the ground ahead, smoothed
        const target = ground(cam.x, cam.z + STEP * 3) + ALTITUDE;
        const smoothing = Math.min(1, dt * 2);
        cam.y += (target - cam.y) * smoothing;
    },

    draw(g, alpha, _camera, s) {
        const { width, height } = s;
        const horizon = height * 0.12; // Y-up: above the center
        const cam = {
            x: lerp(previous.x, camera3d.x, alpha),
            y: lerp(previous.y, camera3d.y, alpha),
            z: lerp(previous.z, camera3d.z, alpha),
        };

        // sky: stars and a striped sun on the horizon
        g.noStroke().fill("#ffffffaa");

        for (const [x, y, r] of stars) {
            const starX = x * width * 0.5;
            const starY = horizon + y * height * 0.4;
            g.circle(starX, starY, r);
        }

        const sun = g.linearGradient(0, horizon + 160, 0, horizon, [
            [0, "#ffd319"],
            [1, "#ff2975"],
        ]);
        g.fill(sun).circle(0, horizon + 10, 150);
        g.fill(BACKGROUND);

        for (let k = 0; k < 6; k++) {
            const h = 2 + k * 1.2; // the stripes thicken towards the horizon
            const stripeY = horizon + 60 - k * 11 - h;
            g.rect(-160, stripeY, 320, h);
        }

        // the grid: rows at world z on multiples of STEP, ahead of the camera
        const z0 = (Math.floor(cam.z / STEP) + 2) * STEP;
        const x0 = Math.floor(cam.x / STEP) * STEP;
        // the farthest row is the widest one on the ground: it sets the number of columns
        const farHalfWidth = ((width / 2) * ROWS * STEP) / FOCAL;
        const halfCols = Math.ceil(farHalfWidth / STEP) + 1;

        // project every grid point once: screen x, screen y and water per point
        const cols = halfCols * 2 + 1;

        if (sx.length !== ROWS * cols) {
            sx = new Float32Array(ROWS * cols);
            sy = new Float32Array(ROWS * cols);
            water = new Uint8Array(ROWS * cols);
        }

        for (let r = 0; r < ROWS; r++) {
            const z = z0 + r * STEP;
            const depth = z - cam.z;

            for (let c = 0; c < cols; c++) {
                const x = x0 + (c - halfCols) * STEP;
                const h = ground(x, z);
                const i = r * cols + c;
                sx[i] = ((x - cam.x) * FOCAL) / depth;
                sy[i] = horizon - ((cam.y - h) * FOCAL) / depth;
                water[i] = h <= LAKE * AMPLITUDE + 0.01 ? 1 : 0;
            }
        }

        // quads from the back to the front, filled with the background, stroked with fog
        g.strokeWeight(1).fill(BACKGROUND);
        const halfW = width / 2;

        for (let r = ROWS - 2; r >= 0; r--) {
            const depth = z0 + r * STEP - cam.z;
            const t = depth / (ROWS * STEP); // 0 near, 1 far
            const fog = 1 - smoothstep(0.55, 1, t);
            line.copy(NEAR_LINE).lerp(FAR_LINE, t).a = fog;
            waterLine.copy(WATER_LINE).a = fog * 0.8;

            for (let c = 0; c < cols - 1; c++) {
                const a = r * cols + c; // near left
                const b = a + 1; // near right
                const d = a + cols; // far left
                const e = d + 1; // far right

                const left = Math.min(sx[a], sx[b], sx[d], sx[e]);
                const right = Math.max(sx[a], sx[b], sx[d], sx[e]);

                // off screen: skip
                if (right < -halfW || left > halfW) {
                    continue;
                }

                const allWater = water[a] && water[b] && water[d] && water[e];
                const quadLine = allWater ? waterLine : line;
                g.stroke(quadLine);
                g.polygon([sx[a], sy[a], sx[b], sy[b], sx[e], sy[e], sx[d], sy[d]]);
            }
        }
    },

    drawHud(g) {
        const { z, speed } = camera3d;
        g.noStroke().fill("#ffffff99").textFont("monospace").textSize(13).textAlign("left");
        const status = `seed ${seed} · speed ${Math.round(speed)} · z ${Math.round(z)} · mouse: steer · ↑ ↓: speed · click: new seed`;
        g.text(status, 16, 28);
    },
});

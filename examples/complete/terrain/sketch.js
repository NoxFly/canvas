/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// An island map. The height is fbm of simplex noise: large shapes plus fine details. Domain
// warping bends the large shapes: they are read at a point first moved by another fbm.
// A radial falloff sinks the borders into the sea. Colors come from altitude bands, and the
// slope towards a light in the north-west shades the relief (hillshading).
// The map is computed once into an ImageData, put on an offscreen canvas, then drawn scaled
// in drawHud() (screen pixels). Click for a new seed, W to toggle the warping. Hover to read the altitude.
import { Color, clamp, createSketch, fbm, randomInt, SimplexNoise } from "@noxfly/canvas";

const RES = 2; // screen px per map pixel
const SEA = 0.42;

// altitude → color: [altitude, color] stops, interpolated
const STOPS = [
    [0, "#0b1e3f"],
    [SEA - 0.08, "#1d4f8c"],
    [SEA, "#3f86c4"],
    [SEA + 0.01, "#e3d39a"],
    [SEA + 0.04, "#8fbf5a"],
    [0.62, "#3e7a35"],
    [0.74, "#6b6b5e"],
    [0.86, "#a8a49a"],
    [0.92, "#f4f4f2"],
    [1, "#ffffff"],
].map(([h, c]) => [h, Color.hex(c)]);

const LUT = Array.from({ length: 256 }, (_, i) => {
    const h = i / 255;
    const k = STOPS.findIndex(([a]) => a >= h);

    if (k <= 0) {
        return STOPS[0][1].toRgb();
    }

    const [h0, c0] = STOPS[k - 1];
    const [h1, c1] = STOPS[k];
    const t = (h - h0) / (h1 - h0);
    return c0.clone().lerp(c1, t).toRgb();
});

const BIOMES = [
    [SEA - 0.08, "deep sea"],
    [SEA, "sea"],
    [SEA + 0.02, "beach"],
    [0.62, "grassland"],
    [0.74, "forest"],
    [0.88, "mountain"],
    [1.01, "snow"],
];

let seed = 1;
let warp = true;
let cols = 0;
let rows = 0;
let heights = new Float32Array(0);
let buffer = null; // the map, one pixel per cell

function generate(width, height) {
    const base = new SimplexNoise(seed);
    const warpX = new SimplexNoise(`${seed}x`);
    const warpY = new SimplexNoise(`${seed}y`);
    const noise = (x, y) => base.noise2(x, y);
    const nx = (x, y) => warpX.noise2(x, y);
    const ny = (x, y) => warpY.noise2(x, y);

    cols = Math.ceil(width / RES);
    rows = Math.ceil(height / RES);
    heights = new Float32Array(cols * rows);
    const scale = 3 / Math.min(cols, rows); // about 3 noise units across the island

    // rows from the top of the screen: the map is drawn in screen space
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            const x = (i - cols / 2) * scale;
            const y = (j - rows / 2) * scale;
            let wx = x;
            let wy = y;

            // domain warping: the large shapes are read at a point moved by a low-frequency noise
            if (warp) {
                wx += fbm(nx, x * 0.5, y * 0.5, { octaves: 2 }) * 0.6;
                wy += fbm(ny, x * 0.5, y * 0.5, { octaves: 2 }) * 0.6;
            }

            // large shapes (warped) plus fine details (not warped, else they get stretched)
            const shapes = fbm(noise, wx, wy, { octaves: 3 });
            const details = fbm(noise, x * 8 + 50, y * 8, { octaves: 3 });
            let h = (shapes * 0.88 + details * 0.12 + 1) / 2;

            // island falloff: lower towards the borders
            const fromCenterX = (i / cols - 0.5) * 2;
            const fromCenterY = (j / rows - 0.5) * 2;
            const d = Math.hypot(fromCenterX, fromCenterY);
            h = h + 0.25 - d * d * 0.55;
            heights[j * cols + i] = clamp(h, 0, 1);
        }
    }

    const image = new ImageData(cols, rows);
    const data = image.data;

    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            const h = heights[j * cols + i];
            const c = LUT[Math.floor(h * 255)];

            // hillshading: the slope along the light direction (from the north-west, the top-left),
            // by central differences, darkens the faces turned away from it
            let shade = 1;

            if (h > SEA && i > 0 && j > 0 && i < cols - 1 && j < rows - 1) {
                const slope = heights[(j + 1) * cols + i + 1] - heights[(j - 1) * cols + i - 1];
                shade = clamp(1 - slope * 12, 0.7, 1.25);
            }

            const k = (j * cols + i) * 4;
            data[k] = Math.min(255, c.r * shade);
            data[k + 1] = Math.min(255, c.g * shade);
            data[k + 2] = Math.min(255, c.b * shade);
            data[k + 3] = 255;
        }
    }

    // an ImageData cannot be drawn scaled: put it on a canvas, which g.image() takes
    buffer = new OffscreenCanvas(cols, rows);
    buffer.getContext("2d").putImageData(image, 0, 0);
}

createSketch({
    background: "#0b1e3f",

    setup(s) {
        generate(s.width, s.height);

        s.input.on("click", () => {
            seed = randomInt(1, 99999);
            generate(s.width, s.height);
        });
    },

    update(_dt, s) {
        if (s.input.justPressed("w")) {
            warp = !warp;
            generate(s.width, s.height);
        }
    },

    // regenerating takes a while: wait for the end of the resize
    resizeEnd(width, height) {
        generate(width, height);
    },

    drawHud(g, s) {
        g.smoothing(true).image(buffer, 0, 0, cols * RES, rows * RES);

        const i = Math.floor(s.input.pointer.x / RES);
        const j = Math.floor(s.input.pointer.y / RES);
        const h = s.input.pointer.over && i < cols && j < rows ? heights[j * cols + i] : null;

        g.noStroke().fill("#000000aa").rect(0, 0, 520, 40);
        g.fill("#eee").textFont("monospace").textSize(13).textAlign("left");
        let where = "";

        if (h !== null) {
            const biome = BIOMES.find(([limit]) => h < limit)[1];
            const altitude = Math.round((h - SEA) * 3000);
            where = ` · ${biome} ${altitude} m`;
        }

        const warpState = warp ? "on" : "off";
        g.text(`seed ${seed} · warping ${warpState} (W) · click: new island${where}`, 12, 25);
    },
});

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Noise: smooth randomness, close inputs give close outputs (about -1 to 1).
// perlin(x, y?, z?), simplex(x, y?, z?) and worley(x, y?, z?) use default generators (noiseSeed()
// reseeds them); new PerlinNoise(seed), new SimplexNoise(seed) and new WorleyNoise(seed, options)
// make generators of their own. Worley is cellular: the distance to the nearest feature point (F1);
// cell2() adds the second distance (F2: f2 - f1 draws the borders) and an id per cell.
// The scale is yours: noise(x * 0.01) changes over about 100 units. Time as the third input
// animates a 2D slice. fbm() adds octaves: keys 1 to 8 set their number. D: Worley distance. Click: new seed.
import "@noxfly/canvas/global";

const SIZE = 90; // noise pixels per panel side
const ZOOM = 2; // world units per noise pixel
const GAP = 24;
const SCALE = 0.05; // noise units per noise pixel
const DISTANCES = ["euclidean", "manhattan", "chebyshev"];

let octaves = 4;
let seed = 1;
let distance = 0;
let fbmGenerator = new SimplexNoise(seed);
let cells = new WorleyNoise(seed, { distance: DISTANCES[distance] });

function fbmNoise(x, y) {
    return fbmGenerator.noise2(x, y);
}

const cell = { f1: 0, f2: 0, x: 0, y: 0, id: 0 }; // reused by cell2(): no allocation per pixel

// cell colors, picked by id
const PALETTE = Array.from({ length: 64 }, (_, i) => {
    // the golden angle: consecutive ids get far apart hues
    const hue = (i * 137.5) % 360;
    return Color.hsl(hue, 0.55, 0.55).toRgb();
});

// gradient noise in [-1, 1] as a blue tint
function tint(v, data, k) {
    const l = 128 + 127 * v;
    data[k] = l * 0.55;
    data[k + 1] = l * 0.85;
    data[k + 2] = l;
}

const panels = [
    { label: () => "perlin(x, y, t)", pixel: (x, y, t, data, k) => tint(perlin(x, y, t), data, k) },
    { label: () => "simplex(x, y, t)", pixel: (x, y, t, data, k) => tint(simplex(x, y, t), data, k) },
    {
        label: () => `fbm, ${octaves} octaves`,
        pixel: (x, y, t, data, k) => tint(fbm(fbmNoise, x + t, y, { octaves }), data, k),
    },
    {
        // F1: 0 on a feature point, brighter away from it
        label: () => `worley noise3(x, y, t)`,
        pixel: (x, y, t, data, k) => {
            const l = 255 * Math.min(cells.noise3(x * 2, y * 2, t), 1);
            data[k] = l * 0.95;
            data[k + 1] = l * 0.75;
            data[k + 2] = l * 0.45;
        },
    },
    {
        // cell2(): the id colors the cells, f2 - f1 darkens their borders
        label: () => `cell2(): id, f2 − f1`,
        pixel: (x, y, t, data, k) => {
            cells.cell2(x * 2 + t, y * 2, cell);
            const { r, g, b } = PALETTE[Math.floor(cell.id * PALETTE.length)];
            const shade = Math.min((cell.f2 - cell.f1) * 6, 1);
            data[k] = r * shade;
            data[k + 1] = g * shade;
            data[k + 2] = b * shade;
        },
    },
];

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
    textFont("monospace").textSize(13);
    noiseSeed(seed);

    // each panel: RGBA bytes, copied to a small offscreen canvas that image() scales up
    for (const p of panels) {
        p.image = createImageData(SIZE, SIZE);
        p.buffer = document.createElement("canvas");
        p.buffer.width = SIZE;
        p.buffer.height = SIZE;
    }
};

window.keyDown = e => {
    if (/^Digit[1-8]$/.test(e.code)) {
        octaves = Number(e.code.slice(5));
    }

    if (e.key.toLowerCase() === "d") {
        distance = (distance + 1) % DISTANCES.length;
        cells = new WorleyNoise(seed, { distance: DISTANCES[distance] });
    }
};

window.click = () => {
    seed++;
    noiseSeed(seed);
    fbmGenerator = new SimplexNoise(seed);
    cells = new WorleyNoise(seed, { distance: DISTANCES[distance] });
};

function curve(f, y0, color, weight) {
    const points = [];

    for (let x = -360; x <= 360; x += 3) {
        points.push(x, y0 + 30 * f(x));
    }

    noFill().stroke(color).strokeWeight(weight).polyline(points);
}

window.draw = () => {
    const t = time * 0.5;

    // 1D: the same scale, four kinds of randomness (worley is 0 to 1: shifted down to compare)
    curve(x => perlin(x * 0.02 + t), 220, "#4fc3f7", 2);
    curve(x => simplex(x * 0.02 + t), 150, "#81c784", 2);
    curve(x => 2 * worley(x * 0.02 + t) - 1, 80, "#ffb74d", 2);
    curve(() => random(-1, 1), 10, "#555", 1);

    noStroke().fill("#888").textAlign("left");
    text("perlin(x · 0.02 + t)", -360, 255);
    text("simplex(x · 0.02 + t)", -360, 185);
    text("worley(x · 0.02 + t): distance to the nearest point", -360, 115);
    text("random(-1, 1): no continuity", -360, 45);

    // 2D: each panel computed into ImageData, then scaled up
    const w = SIZE * ZOOM;

    panels.forEach((p, i) => {
        const data = p.image.data;

        for (let y = 0; y < SIZE; y++) {
            for (let x = 0; x < SIZE; x++) {
                const k = (y * SIZE + x) * 4;
                p.pixel(x * SCALE, y * SCALE, t, data, k);
                data[k + 3] = 255;
            }
        }

        p.buffer.getContext("2d").putImageData(p.image, 0, 0);

        // image(source, x, y, w, h) covers (x, y) to (x + w, y + h), upright: (x, y) is its bottom left here
        const rowWidth = panels.length * (w + GAP) - GAP;
        const x0 = -rowWidth / 2 + i * (w + GAP);
        image(p.buffer, x0, -20 - w, w, w);
        fill("#888");
        text(p.label(), x0, -40 - w);
    });

    fill("#ddd");
    text(`seed ${seed} · click: new seed · keys 1–8: octaves · D: worley ${DISTANCES[distance]}`, -360, -70 - w);
};

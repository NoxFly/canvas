/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Random numbers. random(), randomInt() and randomGaussian() share a default generator,
// reseeded with randomSeed(). A Random instance is a generator of its own:
// the same seed always gives the same sequence. Click for a new seed.
import "@noxfly/canvas/global";

const BINS = 41;
const SAMPLES = 20000;
let seed = 1;
let histogram = [];

function generate() {
    histogram = new Array(BINS).fill(0);
    const rng = new Random(seed);

    for (let i = 0; i < SAMPLES; i++) {
        const bin = round(rng.gaussian(BINS / 2, BINS / 8));

        if (bin >= 0 && bin < BINS) {
            histogram[bin]++;
        }
    }
}

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
    textFont("monospace").textSize(14).textAlign("center");
    generate();
};

window.click = () => {
    seed = randomInt(1, 9999);
    generate();
};

// two generators with the same seed draw the same stars
function stars(rng, x0) {
    for (let i = 0; i < 60; i++) {
        // drawn in the generator's order: the same seed, the same stars
        fill(Color.hsl(rng.float(180, 260), 0.8, rng.float(0.5, 0.9)));
        const x = x0 + rng.float(-100, 100);
        const y = rng.float(50, 210);
        const r = rng.float(1, 4);
        circle(x, y, r);
    }
}

window.draw = () => {
    noStroke();

    stars(new Random(seed), -260);
    stars(new Random(seed), 260);
    stars(new Random(seed + 1), 0); // another seed in the middle: other stars
    fill("#888");
    text(`new Random(${seed})`, -260, 20);
    text(`new Random(${seed})`, 260, 20);
    text(`new Random(${seed + 1})`, 0, 20);

    // gaussian(mean, std): the bell curve, bars standing on y = -200
    const w = 400 / BINS;
    const peak = Math.max(...histogram);

    histogram.forEach((count, i) => {
        const hue = 200 + i * 2;
        const x = -200 + i * w;
        const barHeight = (count / peak) * 160;
        fill(Color.hsl(hue, 0.7, 0.55)).rect(x, -200, w - 1, barHeight);
    });

    fill("#888");
    text(`${SAMPLES} × rng.gaussian(mean, std)`, 0, -225);
    text("click: new seed", 0, -255);
};

// Random numbers. random(), randomInt() and randomGaussian() share a default generator,
// reseeded with randomSeed(). A Random instance is a generator of its own:
// the same seed always gives the same sequence. Click for a new seed.
import "@noxfly/canvas/global";

const BINS = 41;
const SAMPLES = 20000;
let seed = 1;
let histogram = [];

const generate = () => {
    histogram = new Array(BINS).fill(0);
    const rng = new Random(seed);

    for (let i = 0; i < SAMPLES; i++) {
        const bin = round(rng.gaussian(BINS / 2, BINS / 8));

        if (bin >= 0 && bin < BINS) {
            histogram[bin]++;
        }
    }
};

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
const stars = (rng, x0) => {
    for (let i = 0; i < 60; i++) {
        fill(Color.hsl(rng.float(180, 260), 0.8, rng.float(0.5, 0.9)));
        circle(x0 + rng.float(-100, 100), rng.float(50, 210), rng.float(1, 4));
    }
};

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
        fill(Color.hsl(200 + i * 2, 0.7, 0.55)).rect(-200 + i * w, -200, w - 1, (count / peak) * 160);
    });

    fill("#888");
    text(`${SAMPLES} × rng.gaussian(mean, std)`, 0, -225);
    text("click: new seed", 0, -255);
};

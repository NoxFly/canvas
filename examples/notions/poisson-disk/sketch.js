// Poisson-disk sampling (Bridson): points no closer than a minimum distance, yet filling the area.
// Left, uniform random points clump and leave holes; right, poissonDisk() spreads them evenly.
// The points appear in their order of creation: from a first point, outwards. Click for a new seed.
import "@noxfly/canvas/global";

const MIN_DISTANCE = 14;
const area = new Rect(0, 0, 330, 330);
let poisson = [];
let uniform = [];
let shownSince = 0; // `time` of the last seed: the points appear from then on

const generate = () => {
    const rng = new Random();
    poisson = poissonDisk(area, MIN_DISTANCE, { rng });
    uniform = Array.from(poisson, () => new Vec2(rng.float(0, area.width), rng.float(0, area.height)));
    shownSince = time;
};

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
    textFont("monospace").textSize(14);
    generate();
};

window.click = generate;

// the area goes from its bottom left corner (x, y) up and to the right
const panel = (points, x, color, shown) => {
    push().translate(x, -area.height / 2 + 10);
    noFill().stroke("#333").strokeWeight(1).rect(0, 0, area.width, area.height);
    noStroke().fill(color);

    for (let i = 0; i < shown; i++) {
        circle(points[i].x, points[i].y, 3);
    }

    pop();
};

window.draw = () => {
    // 600 points per second
    const shown = min(poisson.length, floor((time - shownSince) * 600));

    panel(uniform, -area.width - 20, "#e57373", shown);
    panel(poisson, 20, "#81c784", shown);

    noStroke().fill("#888").textAlign("center");
    text("random()", -area.width / 2 - 20, -area.height / 2 - 25);
    text(`poissonDisk(rect, ${MIN_DISTANCE})`, area.width / 2 + 20, -area.height / 2 - 25);
    fill("#555");
    text(`${poisson.length} points each · click: new seed`, 0, -area.height / 2 - 55);
};

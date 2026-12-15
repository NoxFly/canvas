// SpatialHash: a uniform grid of cells. Each point goes in its cell; a radius query only reads the
// cells it covers. For many moving objects of similar size, it is rebuilt every frame cheaply.
// Every frame, the neighbours of each point are counted three ways: by testing every pair,
// with a Quadtree and with a SpatialHash; the bars compare the times. Up / Down: more or fewer points.
import "@noxfly/canvas/global";

const RADIUS = 24;
const points = [];
const neighbours = [];
const times = { "every pair": 0, Quadtree: 0, SpatialHash: 0 };
const counts = [];
let count = 1500;

const fillPoints = () => {
    while (points.length < count) {
        points.push({
            pos: new Vec2(random(-width / 2, width / 2), random(-height / 2, height / 2)),
            vel: Vec2.fromAngle(random(TAU), random(20, 60)),
        });
    }

    points.length = count;
};

window.setup = () => {
    createCanvas(null, null, { background: "#0e141b" });
    fillPoints();
};

window.keyDown = e => {
    if (e.code === "ArrowUp") {
        count = min(count + 500, 6000);
    }

    if (e.code === "ArrowDown") {
        count = max(count - 500, 500);
    }

    fillPoints();
};

// smoothed duration of `fn`, in ms
const measure = (name, fn) => {
    const t0 = performance.now();
    fn();
    times[name] += (performance.now() - t0 - times[name]) * 0.1;
};

// the points move at a fixed step (dt in seconds) and wrap around the edges
window.update = dt => {
    const halfW = width / 2;
    const halfH = height / 2;

    for (const p of points) {
        p.pos.add(p.vel.x * dt, p.vel.y * dt);
        p.pos.x = wrap(p.pos.x, -halfW, halfW);
        p.pos.y = wrap(p.pos.y, -halfH, halfH);
    }
};

// the neighbours are counted once per rendered frame (update may run several times in a frame)
const countNeighbours = () => {
    const n = points.length;
    counts.length = n;

    measure("every pair", () => {
        counts.fill(0);

        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                if (points[i].pos.distanceSq(points[j].pos) <= RADIUS * RADIUS) {
                    counts[i]++;
                    counts[j]++;
                }
            }
        }
    });

    measure("Quadtree", () => {
        const tree = new Quadtree(new Rect(-width / 2, -height / 2, width, height).expand(1), { capacity: 8 });

        for (const p of points) {
            tree.insert(p.pos.x, p.pos.y, p);
        }

        for (let i = 0; i < n; i++) {
            neighbours.length = 0;
            counts[i] = tree.queryRadius(points[i].pos.x, points[i].pos.y, RADIUS, neighbours).length - 1;
        }
    });

    measure("SpatialHash", () => {
        const hash = new SpatialHash(RADIUS);

        for (const p of points) {
            hash.insert(p.pos.x, p.pos.y, p);
        }

        for (let i = 0; i < n; i++) {
            neighbours.length = 0;
            counts[i] = hash.queryRadius(points[i].pos.x, points[i].pos.y, RADIUS, neighbours).length - 1;
        }
    });
};

window.draw = () => {
    countNeighbours();

    // the grid of the hash
    stroke("#16202b").strokeWeight(1);

    for (let x = floor(-width / 2 / RADIUS) * RADIUS; x < width / 2; x += RADIUS) {
        line(x, -height / 2, x, height / 2);
    }

    for (let y = floor(-height / 2 / RADIUS) * RADIUS; y < height / 2; y += RADIUS) {
        line(-width / 2, y, width / 2, y);
    }

    noStroke();

    points.forEach((p, i) => {
        fill(Color.hsl(200 - min(counts[i] ?? 0, 8) * 22, 0.8, 0.6)).circle(p.pos.x, p.pos.y, 2.5);
    });
};

// timings, in screen pixels from the top-left
window.drawHud = () => {
    const left = 16;
    const top = 24;
    const scale = 300 / max(...Object.values(times), 1);
    noStroke().textFont("monospace").textSize(13).textAlign("left", "alphabetic");
    fill("#0e141bcc").rect(left - 8, top - 18, 470, 110);

    Object.entries(times).forEach(([name, ms], k) => {
        const y = top + k * 24;
        fill("#888").text(name, left, y + 4);
        fill(["#e57373", "#ffb74d", "#81c784"][k]).rect(left + 110, y - 6, ms * scale, 12);
        fill("#ddd").text(`${ms.toFixed(2)} ms`, left + 116 + ms * scale, y + 4);
    });

    fill("#666").text(`${points.length} points, radius ${RADIUS} px · Up / Down: count`, left, top + 76);
};

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Four sketches, one world: a shared ticker runs the simulation once per step, then every
// sketch draws the same balls through its own camera, in lockstep and with the same alpha.
// Each panel is its own canvas, with its own camera and input: click a panel to drop balls
// where you click (its camera turns the click into world coordinates).
import { createSketch, createTicker, Random, Rect } from "@noxfly/canvas";

const WORLD = new Rect(-1000, -600, 2000, 1200);
const GRAVITY = -900;
const rng = new Random(3);
const balls = [];

function spawn(x, y, r = rng.float(8, 22), color = `hsl(${rng.int(180, 260)}, 70%, 60%)`) {
    const ball = { x, y, px: x, py: y, vx: rng.float(-300, 300), vy: rng.float(0, 300), r, color };
    balls.push(ball);
    return ball;
}

for (let i = 0; i < 160; i++) {
    const x = rng.float(WORLD.x + 50, WORLD.maxX - 50);
    const y = rng.float(WORLD.y + 50, WORLD.maxY - 50);
    spawn(x, y);
}

const hero = spawn(0, 0, 40, "#e57373");

const ticker = createTicker({
    update(dt, t) {
        // kick the hero every 2 seconds
        const period = Math.floor(t.time / 2);
        const previousPeriod = Math.floor((t.time - dt) / 2);

        if (period !== previousPeriod) {
            hero.vx = rng.float(-1200, 1200);
            hero.vy = rng.float(600, 1200);
        }

        for (const b of balls) {
            b.px = b.x;
            b.py = b.y;
            b.vy += GRAVITY * dt;
            b.x += b.vx * dt;
            b.y += b.vy * dt;

            if (b.x - b.r < WORLD.x || b.x + b.r > WORLD.maxX) {
                const minX = WORLD.x + b.r;
                const maxX = WORLD.maxX - b.r;
                b.x = Math.min(Math.max(b.x, minX), maxX);
                b.vx *= -0.9;
            }

            if (b.y - b.r < WORLD.y) {
                b.y = WORLD.y + b.r;
                b.vy = Math.abs(b.vy) * 0.85;
                b.vx *= 0.99;
            } else if (b.y + b.r > WORLD.maxY) {
                b.y = WORLD.maxY - b.r;
                b.vy = -Math.abs(b.vy);
            }
        }
    },
});

/** The world, seen by any camera. */
function drawWorld(g, alpha, camera) {
    g.noFill()
        .stroke("#555")
        .strokeWeight(4 / camera.zoom)
        .rect(WORLD.x, WORLD.y, WORLD.width, WORLD.height);
    g.noStroke();

    for (const b of balls) {
        const x = b.px + (b.x - b.px) * alpha;
        const y = b.py + (b.y - b.py) * alpha;
        g.fill(b.color).circle(x, y, b.r);
    }
}

function panel(container, label, background, options = {}) {
    const sketch = createSketch({
        container,
        ticker,
        background,
        draw: drawWorld,
        drawHud(g, s) {
            g.fill("#ddd").textSize(13).textFont("monospace").textAlign("left", "top");
            const status = `${label}\n${balls.length} balls · ${s.fps.toFixed(0)} fps · t = ${s.time.toFixed(1)} s`;
            g.text(status, 10, 10);
        },
        ...options,
    });

    sketch.input.on("click", e => {
        for (let i = 0; i < 10; i++) {
            const x = e.world.x + rng.float(-20, 20);
            const y = e.world.y + rng.float(-20, 20);
            spawn(x, y);
        }
    });

    return sketch;
}

// overview: the whole world fits in the panel
const overview = panel("#a", "overview (zoom to fit)", "#15202b", {
    resize(w, h, s) {
        const fit = Math.min(w / WORLD.width, h / WORLD.height);
        s.camera.zoom = fit * 0.95;
    },
});
const overviewFit = Math.min(overview.width / WORLD.width, overview.height / WORLD.height);
overview.camera.zoom = overviewFit * 0.95;

// follows the red ball
const follow = panel("#b", "following the red ball (zoom ×2)", "#1f1a24", { camera: { zoom: 2 } });
follow.camera.follow(hero, { smoothing: 0.15 });

// slowly turning camera (its own update runs after the world's, at the same step)
panel("#c", "turning camera", "#1b2418", {
    camera: { zoom: 0.8 },
    update(dt, s) {
        s.camera.rotation += dt * 0.3;
    },
});

// tours a random ball every 3 seconds
let next = 0;
panel("#d", "tour: eased moves to a random ball", "#2a2016", {
    camera: { zoom: 1.5 },
    update(_dt, s) {
        if (s.time < next) {
            return;
        }

        next = s.time + 3;
        const b = balls[rng.int(balls.length)];
        void s.camera.moveTo(b.x, b.y, { duration: 1.2 });
    },
});

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Galton board: balls fall through rows of pegs, going left or right at each one, and pile up
// in bins. Each bin gets a number of balls close to the binomial law (the curve): with many
// rows it is a bell. Pegs, walls and floor are static bodies; each bin holds a sensor whose
// onCollisionStart counts the balls coming in, once each. The balls at rest in the bins fall asleep (dimmed):
// out of the solver, a full board costs little. Space: drop faster · R: start again.
import { createSketch, random } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { Body, createWorld, Shape } from "@noxfly/canvas/world";

const ROWS = 10;
const BINS = ROWS + 1;

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: -2025 } });
const balls = world.query([Body, Shape]);

let geo;
let counts;
let counted;
let dropped;
let dropTimer;
let restartTimer;

function binomial(n, k) {
    let c = 1;

    for (let i = 1; i <= k; i++) {
        c = (c * (n - k + i)) / i;
    }

    return c;
}

function layout(width, height) {
    const dxByHeight = (height * 0.92) / 16.5;
    const dxByWidth = (width * 0.9) / (BINS + 1);
    const dx = Math.min(dxByHeight, dxByWidth);
    const dy = dx * 0.866;
    const top = height / 2 - dx * 1.6;
    const binTop = top - ROWS * dy - dx * 0.2;
    const binHeight = dx * 6;
    const floor = binTop - binHeight;
    const ball = dx * 0.2;
    // stack height per ball in a bin: ball area / (inner width × packing)
    const perBall = (Math.PI * ball * ball) / (dx * 0.9 * 0.75);
    // the central bin gets the largest share of the balls: it must not overflow
    const centralShare = binomial(ROWS, ROWS / 2) / 2 ** ROWS;
    const capacity = Math.floor((0.85 * binHeight) / perBall / centralShare);
    return { dx, dy, top, binTop, binHeight, floor, ball, perBall, capacity };
}

function build(s) {
    world.clear();
    geo = layout(s.width, s.height);
    counts = new Array(BINS).fill(0);
    counted = new Set();
    dropped = 0;
    dropTimer = 0;
    restartTimer = 0;
    const { dx, dy, top, binTop, binHeight, floor } = geo;
    const solid = { fill: "#3d4a5c", body: "static" };

    for (let r = 0; r < ROWS; r++) {
        for (let i = 0; i <= r; i++) {
            world.spawn({
                ...solid,
                x: (i - r / 2) * dx,
                y: top - r * dy,
                shape: { type: "circle", radius: dx * 0.1 },
                body: { type: "static", friction: 0, restitution: 0 },
            });
        }
    }

    const wall = dx * 0.08;

    for (let k = 0; k <= BINS; k++) {
        world.spawn({
            ...solid,
            x: (k - BINS / 2) * dx,
            y: binTop - binHeight / 2,
            shape: { type: "rect", width: wall, height: binHeight },
        });
    }

    world.spawn({ ...solid, y: floor - wall / 2, shape: { type: "rect", width: (BINS + 0.2) * dx, height: wall } });

    // side walls along the pegs: no ball leaves the board
    const sideTop = top + dx;

    for (const side of [-1, 1]) {
        world.spawn({
            ...solid,
            x: side * (BINS / 2 + 0.5) * dx,
            y: (sideTop + binTop) / 2,
            shape: { type: "rect", width: dx, height: sideTop - binTop },
        });
    }

    // one sensor per bin: it counts the balls that come in
    for (let k = 0; k < BINS; k++) {
        world.spawn({
            x: (k - ROWS / 2) * dx,
            y: binTop - binHeight / 2,
            collider: { type: "box", width: dx * 0.4, height: binHeight, sensor: true },
            // a ball can graze a sensor more than once: it counts at its first entry only
            onCollisionStart: ball => {
                if (counted.has(ball.index)) {
                    return;
                }

                counted.add(ball.index);
                counts[k]++;
            },
        });
    }
}

function dropBall() {
    dropped++;
    world.spawn({
        x: random(-0.15, 0.15) * geo.dx,
        y: geo.top + geo.dx * 1.1,
        velocity: { x: random(-5, 5), y: 0 },
        shape: { type: "circle", radius: geo.ball },
        fill: "#ffd166",
        // the bodies do not turn: no friction stands for a ball that rolls, and the damping for
        // the board slowing it down; without it, the balls speed up row after row and fly sideways
        body: { restitution: 0.3, friction: 0, damping: 7.1 },
    });
}

// the balls asleep dim, eased toward their state
world.addSystem(dt => {
    const sleeping = world.fields(Body).sleeping;
    const alpha = world.fields(Shape).alpha;
    const ease = Math.min(1, dt * 5);

    for (let i = 0; i < balls.count; i++) {
        const e = balls.entities[i];
        const target = sleeping[e] === 1 ? 0.45 : 1;
        alpha[e] += (target - alpha[e]) * ease;
    }
});

// the binomial law, scaled to the height of the piles: the bins should follow it
world.addDrawSystem(g => {
    const total = counts.reduce((a, b) => a + b, 0);

    if (total === 0) {
        return;
    }

    const points = [];

    for (let i = 0; i <= 200; i++) {
        const k = (i / 200) * ROWS;
        // a smooth curve through the binomial values (normal approximation)
        const mean = ROWS / 2;
        const sd = Math.sqrt(ROWS / 4);
        const exponent = -((k - mean) ** 2) / (2 * sd * sd);
        const p = Math.exp(exponent) / (sd * Math.sqrt(2 * Math.PI));
        const x = (k - ROWS / 2) * geo.dx;
        const y = geo.floor + total * p * geo.perBall;
        points.push({ x, y });
    }

    g.noFill().stroke("#ff6b6b").strokeWeight(2).polyline(points);
});

createSketch({
    background: "#141a21",
    plugins: [world],

    setup: s => build(s),
    resizeEnd: (_w, _h, s) => build(s),

    update(dt, s) {
        if (s.input.justPressed("r")) {
            build(s);
        }

        if (dropped < geo.capacity) {
            const dropRate = s.input.isDown("Space") ? 4 : 1;
            dropTimer -= dt * dropRate;

            if (dropTimer <= 0) {
                dropBall();
                dropTimer = 0.09;
            }
        } else {
            restartTimer += dt;

            if (restartTimer > 6) {
                build(s); // a new run, for the gallery
            }
        }
    },

    drawHud(g, s) {
        const total = counts.reduce((a, b) => a + b, 0);
        g.noStroke().fill("#e6edf3").textSize(15).textAlign("left", "top");
        g.text(`${total} / ${geo.capacity} balls · ${ROWS} rows · ${physics.stats.sleeping} asleep`, 12, 12);
        g.fill("#8b98a8")
            .textSize(13)
            .text("space: drop faster · R: start again · red: binomial law · dim: asleep", 12, 34);

        // counts under the bins
        const camera = s.camera;
        const countSize = Math.max(10, geo.dx * 0.32);
        g.fill("#cfd8e3").textAlign("center", "top").textSize(countSize);

        for (let k = 0; k < BINS; k++) {
            const x = (k - ROWS / 2) * geo.dx;
            const y = geo.floor - geo.dx * 0.15;
            const p = camera.worldToScreen(x, y);
            g.text(String(counts[k]), p.x, p.y);
        }
    },
});

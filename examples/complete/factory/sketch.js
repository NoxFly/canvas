/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Factory: a sorting line made of physics bodies, without any code that moves the crates.
// - two kinematic pistons push the crates from their loading pads onto two belts that converge on a main belt: the
//   belts are static boxes with a `tangentSpeed` (their top runs, friction carries the crates);
// - at the end of the main belt the crates fall on a sorting plate flagged `ContactHooks.Filter`:
//   `physics.hooks.filterPair` lets the blue crates through, into the bin under it, and keeps the orange ones,
//   which slide down it into the other bin;
// - the bins count what lands in them.
// R starts again.
import { createSketch, random } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { ContactHooks, createWorld } from "@noxfly/canvas/world";

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: -900 } });

const STEEL = "#3a4a5e";
const BLUE = "#4cc9f0";
const ORANGE = "#f4a261";
const UPPER = 110;
const MAIN = 10;
const BIN_FLOOR = -150;
const SPLIT = 330;
const CYCLE = 2.4;

/** The crates the sorting plate lets through. */
const blue = new Set();
let plate = null;
let pistons = [];
let crates = [];
let counts = { blue: 0, orange: 0, wrong: 0 };
let clock = 0;
let nextCrate = 0;
let side = 0;

physics.hooks.filterPair = (a, b) => {
    const other = a === plate.index ? b : a;
    return !blue.has(other);
};

/** A static box: a wall, a pad or a bin. */
function block(x, y, width, height, fill = STEEL) {
    return world.spawn({ x, y, shape: { type: "rect", width, height }, fill, body: "static" });
}

/** A belt whose top runs at `speed` (positive: to the right); its stripes move with it. */
function belt(x, y, width, speed) {
    world.spawn({
        x,
        y,
        collider: { type: "box", width, height: 12, tangentSpeed: speed },
        body: { type: "static", friction: 0.9 },
        onDraw(g) {
            g.noStroke()
                .fill("#2b2d42")
                .rect(-width / 2, -6, width, 12, 6);
            g.fill("#8d99ae");
            const shift = (((clock * speed) % 18) + 18) % 18;

            for (let s = -width / 2 + shift; s < width / 2 - 4; s += 18) {
                g.rect(s, 2, 6, 3);
            }
        },
    });
}

/** A piston beside a loading pad, pushing toward `direction` (1: right) once per cycle. */
function piston(x, y, direction) {
    const rod = world.spawn({
        x,
        y,
        shape: { type: "rect", width: 36, height: 18 },
        fill: "#adb5bd",
        body: "kinematic",
    });
    pistons.push({ rod, home: x, direction });
}

function build() {
    world.clear();
    blue.clear();
    pistons = [];
    crates = [];
    counts = { blue: 0, orange: 0, wrong: 0 };
    clock = 0;
    nextCrate = 0.2;
    side = 0;

    // the loading pads, a hair above their belts, and the pistons behind them
    block(-395, UPPER + 1, 34, 14);
    block(395, UPPER + 1, 34, 14);
    piston(-430, UPPER + 16, 1);
    piston(430, UPPER + 16, -1);

    // two belts that converge, the main belt, and the sorting plate after it
    belt(-260, UPPER, 236, 80);
    belt(260, UPPER, 236, -80);
    belt(0, MAIN, 400, 90);
    const a = { x: 0, y: 0 };
    const b = { x: 150, y: -70 };
    plate = world.spawn({
        x: 205,
        y: -25,
        collider: { type: "segment", a, b, hooks: ContactHooks.Filter },
        body: { type: "static", friction: 0.1 },
        onDraw(g) {
            g.stroke("#b5179e").strokeWeight(5).lineCap("round").line(a.x, a.y, b.x, b.y);
        },
    });

    // the bins: blue under the plate, orange after it
    block(270, BIN_FLOOR - 10, 280, 20);
    block(195, BIN_FLOOR + 50, 10, 120);
    block(SPLIT + 25, BIN_FLOOR + 22, 6, 24);
    block(410, BIN_FLOOR + 60, 10, 140);
}

/** A crate on a pad, of a random color. */
function addCrate() {
    const x = side === 0 ? -395 : 395;
    const color = random() < 0.5 ? BLUE : ORANGE;
    const crate = world.spawn({
        x,
        y: UPPER + 30,
        shape: { type: "rect", width: 22, height: 22 },
        fill: color,
        stroke: "#16202b",
        lineWidth: 2,
        body: { friction: 0.9, restitution: 0 },
    });
    crates.push({ entity: crate, color, counted: false, until: Infinity });

    if (color === BLUE) {
        blue.add(crate.index);
    }

    side = 1 - side;
}

/** Counts the crates that came to rest in a bin, then clears them away. */
function countCrates() {
    crates = crates.filter(crate => {
        const e = crate.entity;

        if (!crate.counted && e.y < BIN_FLOOR + 30 && Math.abs(e.vy) < 5) {
            crate.counted = true;
            crate.until = clock + 3;
            const bin = e.x < SPLIT + 25 ? BLUE : ORANGE;

            if (bin !== crate.color) {
                counts.wrong++;
            } else if (bin === BLUE) {
                counts.blue++;
            } else {
                counts.orange++;
            }
        }

        if (clock < crate.until && e.y > BIN_FLOOR - 50) {
            return true;
        }

        blue.delete(e.index);
        e.destroy();
        return false;
    });
}

build();

createSketch({
    background: "#16202b",

    update(dt, s) {
        clock += dt;
        s.camera.zoom = Math.min(s.width / 940, s.height / 430, 2);
        s.camera.y = -10;

        if (clock > nextCrate) {
            nextCrate = clock + CYCLE / 2;
            addCrate();
        }

        // each piston goes out 90 units in a quarter of its cycle, back in another, then waits: a kinematic body
        // moves by its velocity, the one that brings it where it must be at the end of the step
        for (const [i, p] of pistons.entries()) {
            const phase = (clock / CYCLE + i * 0.5 + 0.85) % 1;
            let out = 0;

            if (phase < 0.25) {
                out = phase / 0.25;
            } else if (phase < 0.5) {
                out = (0.5 - phase) / 0.25;
            }

            const target = p.home + out * 90 * p.direction;
            p.rod.vx = (target - p.rod.x) / dt;
        }

        countCrates();
        world.step(dt);

        if (s.input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        world.draw(g, alpha);
        g.noStroke().textSize(15).textAlign("center", "top");
        g.fill(BLUE).text("blue bin", 262, BIN_FLOOR - 25);
        g.fill(ORANGE).text("orange", 382, BIN_FLOOR - 25);
        // the board
        g.textAlign("left", "top").textSize(34);
        g.fill(BLUE).text(`${counts.blue} blue`, -390, -50);
        g.fill(ORANGE).text(`${counts.orange} orange`, -390, -95);
        g.fill("#d6e6f5").textSize(17).text(`sorted wrong: ${counts.wrong}`, -390, -140);
        g.fill("#8fa6bd").textSize(13).textAlign("center", "top");
        g.text(
            "pistons · converging belts (tangentSpeed) · a plate that only stops orange (filterPair) · R: again",
            0,
            190,
        );
    },
});

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Physics: one-way platforms and contact hooks.
// - left: `collider: { oneWay: true }` platforms. The ball jumps up through them and lands on top; the crate goes
//   down one floor each time `entity.dropThrough()` lets it through;
// - middle: `collider: { tangentSpeed }`, a conveyor belt: its top runs at that speed and carries the crates
//   (clockwise is positive: the upper belt runs right, the lower one, negative, runs left);
// - right: `physics.hooks`. A wall of light flagged `ContactHooks.Filter`: `filterPair` lets the blue balls through
//   and stops the others; a pad flagged `ContactHooks.Modify`: `preSolve` makes its contacts bounce at 1.2.
// R starts again.
import { createSketch } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { ContactHooks, createWorld } from "@noxfly/canvas/world";

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: -900 } });

const GROUND = -130;
const STONE = "#3a4a5e";
const PLANK = "#c9a66b";
const BLUE = "#4cc9f0";
const RED = "#ef476f";
const BELT_SPEED = 70;

let ball = null;
let crate = null;
let wall = null;
/** The balls the wall of light lets through. */
const blue = new Set();
let things = [];
let clock = 0;
let nextJump = 0;
let nextDrop = 0;
let nextCrate = 0;
let nextBall = 0;
let shots = 0;

physics.hooks.filterPair = (a, b) => {
    const other = a === wall.index ? b : a;
    return !blue.has(other);
};

physics.hooks.preSolve = contact => {
    contact.restitution = 1.2;
};

/** Whether a body stands on something: a contact whose normal, seen from it, points down. */
function grounded(entity) {
    return physics.contactsOf(entity).some(c => c.normalY < -0.5);
}

/** A belt: a static box whose surface runs; stripes drawn to show it. */
function belt(x, y, width, speed) {
    world.spawn({
        x,
        y,
        collider: { type: "box", width, height: 14, tangentSpeed: speed },
        body: "static",
        onDraw(g) {
            g.noStroke()
                .fill("#2b2d42")
                .rect(-width / 2, -7, width, 14, 7);
            g.fill("#8d99ae");
            // the stripes move with the top: right for a positive speed
            const shift = (((clock * speed) % 20) + 20) % 20;

            for (let s = -width / 2 + shift; s < width / 2 - 4; s += 20) {
                g.rect(s, 3, 6, 3);
            }
        },
    });
}

function build() {
    world.clear();
    blue.clear();
    things = [];
    clock = 0;
    nextJump = 0.8;
    nextDrop = 1.6;
    nextCrate = 0.3;
    nextBall = 0.5;
    shots = 0;
    world.spawn({ y: GROUND - 10, shape: { type: "rect", width: 800, height: 20 }, fill: STONE, body: "static" });

    // the panels, apart
    for (const x of [-130, 130]) {
        world.spawn({
            x,
            y: GROUND + 150,
            shape: { type: "rect", width: 6, height: 300 },
            fill: STONE,
            body: "static",
        });
    }

    // left: three one-way planks, and a ball and a crate on them
    for (const y of [-60, 10, 80]) {
        world.spawn({
            x: -260,
            y,
            shape: { type: "rect", width: 200, height: 8 },
            fill: PLANK,
            body: "static",
            collider: { oneWay: true },
        });
    }

    ball = world.spawn({
        x: -310,
        y: GROUND + 14,
        shape: { type: "circle", radius: 14 },
        fill: "#ffd166",
        body: { restitution: 0, lockRotation: true },
    });
    crate = world.spawn({
        x: -210,
        y: 100,
        shape: { type: "rect", width: 28, height: 28 },
        fill: "#e76f51",
        body: { restitution: 0 },
    });

    // middle: two belts, the lower one back the other way
    belt(-15, 40, 170, BELT_SPEED);
    belt(25, -50, 200, -BELT_SPEED);

    // right: a wall of light, and a trampoline under it
    wall = world.spawn({
        x: 230,
        y: GROUND + 110,
        collider: { type: "box", width: 8, height: 220, hooks: ContactHooks.Filter },
        body: "static",
        onDraw(g) {
            g.noStroke().fill("#b5179e66").rect(-4, -110, 8, 220, 4);
        },
    });
    world.spawn({
        x: 260,
        y: GROUND + 4,
        shape: { type: "rect", width: 250, height: 8 },
        fill: "#06d6a0",
        body: "static",
        collider: { hooks: ContactHooks.Modify },
    });
}

/** Spawns something that goes away after `life` seconds. */
function spawnFor(life, spec) {
    const entity = world.spawn(spec);
    things.push({ entity, until: clock + life });
    return entity;
}

build();

createSketch({
    background: "#16202b",

    update(dt, s) {
        clock += dt;
        s.camera.zoom = Math.min(s.width / 800, s.height / 400, 2);

        // the ball jumps whenever it stands; from the top plank, it drops back down to the floor
        if (clock > nextJump && grounded(ball)) {
            nextJump = clock + 0.9;

            if (ball.y > 80) {
                ball.dropThrough(1);
            } else {
                ball.vy = 560;
            }
        }

        // the crate goes down one floor at a time, then starts again from the top
        if (clock > nextDrop && grounded(crate)) {
            nextDrop = clock + 1.4;

            if (crate.y < GROUND + 20) {
                crate.x = -210;
                crate.y = 100;
                crate.vy = 0;
            } else {
                crate.dropThrough();
            }
        }

        if (clock > nextCrate) {
            nextCrate = clock + 1.3;
            const shape = { type: "rect", width: 22, height: 22 };
            spawnFor(9, { x: -85, y: 70, shape, fill: "#f4a261", body: { restitution: 0, friction: 0.8 } });
        }

        if (clock > nextBall) {
            nextBall = clock + 0.7;
            shots++;
            const color = shots % 2 === 0 ? BLUE : RED;
            const thrown = spawnFor(6, {
                x: 150,
                y: GROUND + 150,
                velocity: { x: 220, y: 0 },
                shape: { type: "circle", radius: 8 },
                fill: color,
                body: { restitution: 0.5 },
            });

            if (color === BLUE) {
                blue.add(thrown.index);
            }
        }

        things = things.filter(thing => {
            const { entity } = thing;

            if (clock < thing.until && entity.y > GROUND - 40 && entity.y < 400) {
                return true;
            }

            blue.delete(entity.index);
            entity.destroy();
            return false;
        });

        world.step(dt);

        if (s.input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        world.draw(g, alpha);
        g.noStroke().fill("#d6e6f5").textSize(15).textAlign("center", "top");
        g.text("one-way platforms", -260, 190);
        g.text("conveyor belts", 0, 190);
        g.text("filterPair · preSolve", 260, 190);
        g.fill("#8fa6bd").textSize(13);
        g.text("through from below · dropThrough()", -260, 170);
        g.text("tangentSpeed ±70", 0, 170);
        g.text("blue only · bounce 1.2", 260, 170);
        g.text("R: start again", 0, -150);
    },
});

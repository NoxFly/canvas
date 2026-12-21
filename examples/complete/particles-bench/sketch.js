/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Particles benchmark: thousands of colliding balls in a box, to measure the physics.
// The broadphase sorts the colliders into a uniform grid, so each ball is tested against its
// neighbours only; the solver then pushes the contacts apart over a few substeps. All of it works
// on typed arrays, without allocating per frame. The debug panel (F3) shows the frame times, the
// entity count and the time of the physics step. The balls at rest fall asleep by islands, out of the solver: they
// are drawn dim, and cost almost nothing until a ball awake (or the mouse) touches them.
// ↑ / ↓: number of balls · hold the mouse: stir · G: gravity on / off · S: sleep on / off
import { createSketch, debugPlugin, Rect, random } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { Body, createWorld, Shape, Transform, Velocity } from "@noxfly/canvas/world";

const COUNTS = [1000, 2000, 5000, 10000, 20000, 30000, 50000];
const GRAVITY = -400;

const world = createWorld({ capacity: 1 << 16 });
const physics = createPhysics(world, {
    gravity: { x: 0, y: GRAVITY },
    debug: { colliders: false, contacts: false },
});
// the balls are drawn: the walls of `physics.bounds` have no shape
const balls = world.query([Transform, Velocity, Shape]);

let level = 3;
let radius = 4;
let sleep = true;

function fill(sketch) {
    world.clear();
    const count = COUNTS[level];
    const { width, height } = sketch;
    // about 40% of the screen covered, whatever the count
    const coverRadius = Math.sqrt((0.4 * width * height) / (count * Math.PI));
    radius = Math.max(1.2, Math.min(10, coverRadius));
    physics.bounds = new Rect(-width / 2, -height / 2, width, height);

    // a jittered grid from the bottom: no overlap at the start
    const step = radius * 2.1;
    const columns = Math.max(1, Math.floor(width / step) - 1);

    for (let i = 0; i < count; i++) {
        const x = -width / 2 + step * (1 + (i % columns)) + random(-0.1, 0.1) * radius;
        const y = -height / 2 + step * (1 + Math.floor(i / columns));
        world.spawn({
            x,
            y,
            velocity: { x: random(-60, 60), y: random(-60, 60) },
            shape: { type: "circle", radius },
            fill: "#4cc9f0",
            body: { restitution: 0.2, friction: 0.1 },
        });
    }
}

createSketch({
    background: "#0e141b",
    // the debug panel shows the update and draw times of the whole frame, the world's included
    plugins: [world, debugPlugin({ guides: false })],

    setup: s => fill(s),
    resizeEnd: (_w, _h, s) => fill(s),

    update(dt, s) {
        const { input } = s;

        if (input.justPressed("ArrowUp") && level < COUNTS.length - 1) {
            level++;
            fill(s);
        }

        if (input.justPressed("ArrowDown") && level > 0) {
            level--;
            fill(s);
        }

        if (input.justPressed("g")) {
            physics.gravity.y = physics.gravity.y === 0 ? GRAVITY : 0;
        }

        if (input.justPressed("s")) {
            sleep = !sleep;
            physics.configure({ sleep });
        }

        // stir: push the balls away from the pointer, straight on the arrays
        if (input.pointer.down) {
            const { x: mx, y: my } = input.pointer.world;
            const t = world.fields(Transform);
            const v = world.fields(Velocity);
            const reach = 90;

            for (let i = 0; i < balls.count; i++) {
                const e = balls.entities[i];
                const dx = t.x[e] - mx;
                const dy = t.y[e] - my;
                const d = Math.hypot(dx, dy);

                if (d > 0 && d < reach) {
                    const push = (1 - d / reach) * 3000 * dt;
                    // a velocity written wakes the ball, and its island with it
                    v.x[e] += (dx / d) * push;
                    v.y[e] += (dy / d) * push;
                }
            }
        }

        // the sleeping balls dim
        const sleeping = world.fields(Body).sleeping;
        const alpha = world.fields(Shape).alpha;

        for (let i = 0; i < balls.count; i++) {
            const e = balls.entities[i];
            alpha[e] = sleeping[e] === 1 ? 0.35 : 1;
        }
    },

    drawHud(g) {
        const { stats } = physics;
        g.noStroke().fill("#e6edf3").textSize(15).textAlign("left", "top");
        const physicsTime = stats.time.toFixed(1);
        const cellSize = physics.lastCellSize.toFixed(1);
        const asleep = sleep ? `${stats.sleeping} asleep` : "sleep off";
        const status = `${balls.count} balls · ${asleep} · physics ${physicsTime} ms · ${stats.contacts} contacts · grid ${cellSize}`;
        g.text(status, 12, 12);
        g.fill("#8b98a8").textSize(13);
        g.text("↑ / ↓: number of balls · hold the mouse: stir · G: gravity · S: sleep · F3: debug panel", 12, 34);
    },
});

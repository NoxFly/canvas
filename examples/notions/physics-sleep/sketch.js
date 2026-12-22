/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Physics: sleep. Bodies that touch form an island; once all the bodies of an island have rested for half a second
// (sleepTime), it falls asleep: out of the solver, it costs almost nothing. Here the sleeping bodies fade.
// Every 3 seconds a heavy ball falls on one of the heaps: the island it hits wakes whole (entity.sleeping is 0
// again), the other ones sleep on; once still, it falls asleep again. A body wakes as well when the game writes its
// position, velocity or forces, or through entity.wake(). Click: wake the island under the mouse. R: start again.
import { createSketch, random } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { Body, BodyType, createWorld, Shape } from "@noxfly/canvas/world";

const world = createWorld();
const physics = createPhysics(world, { gravity: { x: 0, y: -900 } });

const FLOOR = -170;
const STONE = "#3a4a5e";
const COLORS = ["#e9c46a", "#f4a261", "#2a9d8f", "#8ab17d", "#e76f51"];
/** Where the heaps stand on the floor. */
const HEAPS = [-270, -135, 0, 135, 270];
/** A ball every 3 s, 8 of them, then it starts again. */
const EVERY = 3;
const BALLS = 8;

let clock = 0;
let dropped = 0;
let asleep = 0;
let dynamic = 0;

function build() {
    world.clear();
    clock = 0;
    dropped = 0;
    world.spawn({ y: FLOOR - 10, shape: { type: "rect", width: 700, height: 20 }, fill: STONE, body: "static" });

    for (const side of [-1, 1]) {
        world.spawn({
            x: side * 340,
            y: FLOOR + 60,
            shape: { type: "rect", width: 20, height: 120 },
            fill: STONE,
            body: "static",
        });
    }

    // the heaps: crates in rows that shrink, a plank on top
    HEAPS.forEach((x, h) => {
        let y = FLOOR;

        for (let row = 4; row >= 1; row--) {
            const size = random(20, 26);

            for (let i = 0; i < row; i++) {
                world.spawn({
                    x: x + (i - (row - 1) / 2) * (size + 2) + random(-2, 2),
                    y: y + size / 2 + 1,
                    shape: { type: "rect", width: size, height: size },
                    fill: COLORS[(h + row + i) % COLORS.length],
                    body: { friction: 0.7, restitution: 0 },
                });
            }

            y += size + 1;
        }

        world.spawn({
            x,
            y: y + 6,
            shape: { type: "rect", width: 70, height: 10 },
            fill: COLORS[(h + 2) % COLORS.length],
            body: { friction: 0.7, restitution: 0 },
        });
    });
}

function dropBall() {
    dropped++;
    const heap = HEAPS[Math.floor(random(0, HEAPS.length))];
    world.spawn({
        x: heap + random(-18, 18),
        y: FLOOR + 420,
        shape: { type: "circle", radius: 14 },
        fill: "#d6e6f5",
        stroke: "#6c7a89",
        lineWidth: 2,
        // a rubber ball: it stops rolling, as on a real floor
        body: { density: 0.006, friction: 0.8, restitution: 0.1, angularDamping: 2 },
    });
}

// sleeping bodies fade, awake ones light up again: Shape.alpha eased toward the state of the body
const bodies = world.query([Body, Shape]);

world.addSystem(dt => {
    const b = world.fields(Body);
    const alpha = world.fields(Shape).alpha;
    const ease = Math.min(1, dt * 6);
    asleep = 0;
    dynamic = 0;

    for (let i = 0; i < bodies.count; i++) {
        const e = bodies.entities[i];

        if (b.type[e] !== BodyType.Dynamic) {
            continue;
        }

        const sleeping = b.sleeping[e] === 1;
        const target = sleeping ? 0.4 : 1;
        alpha[e] += (target - alpha[e]) * ease;
        dynamic++;

        if (sleeping) {
            asleep++;
        }
    }
});

build();

createSketch({
    background: "#16202b",

    update(dt, s) {
        world.step(dt);
        clock += dt;
        s.camera.zoom = Math.min(s.width / 760, s.height / 560, 2);

        if (clock >= EVERY * (dropped + 1)) {
            if (dropped < BALLS) {
                dropBall();
            } else {
                build();
            }
        }

        // click: wake the body under the mouse, and its island with it
        if (s.input.justPressed("Mouse0")) {
            const { x, y } = s.input.pointer.world;

            for (const hit of physics.entitiesAt(x, y)) {
                hit.wake();
            }
        }

        if (s.input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        world.draw(g, alpha);

        const next = Math.max(0, EVERY * (dropped + 1) - clock);
        g.noStroke().fill("#d6e6f5").textSize(15).textAlign("center", "top");
        g.text(`${asleep} / ${dynamic} bodies asleep · ${physics.stats.islands} islands`, 0, FLOOR - 32);
        g.fill("#8fa6bd").textSize(13);
        g.text(
            `faded: asleep · next ball in ${next.toFixed(1)} s · click: wake an island · R: start again`,
            0,
            FLOOR - 54,
        );
    },
});

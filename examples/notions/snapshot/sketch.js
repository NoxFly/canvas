/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Snapshots: snapshot(world) takes the exact state of a World in memory, restore(world, snap) gives it back.
// - for 3 seconds the World runs, and a snapshot is pushed after each step;
// - then the snapshots are popped one per step: the pendulum and the balls go back the way they came, to the start,
//   and the loop begins again, the same each time.
// Going back, the World is drawn with 1 - alpha: between the frame shown and the one before it.
import { createSketch } from "@noxfly/canvas";
import { restore, snapshot } from "@noxfly/canvas/save";
import { createWorld, defineComponent, Shape, Transform, Velocity } from "@noxfly/canvas/world";

const SECONDS = 3;
const LENGTH = 130;
const GRAVITY = 900;
const BOX = { left: 10, right: 300, bottom: -150, top: 150 };

const Swing = defineComponent("Swing", { speed: "f64" });
const Ball = defineComponent("Ball");

const world = createWorld();
const swings = world.query([Transform, Swing]);
const balls = world.query([Transform, Velocity, Ball]);

// the pendulum: a pivot that turns, its rod and its bob are children
const pivot = world.spawn({ x: -170, y: 110, rotation: 1.2, shape: { type: "circle", radius: 6 }, fill: "#d6e6f5" });
pivot.add(Swing);
world.spawn({ parent: pivot, y: -LENGTH / 2, shape: { type: "rect", width: 4, height: LENGTH }, fill: "#8fa3b8" });
world.spawn({ parent: pivot, y: -LENGTH, shape: { type: "circle", radius: 20 }, fill: "#ffd166", layer: 1 });

const COLORS = ["#ef476f", "#06d6a0", "#118ab2", "#f78c6b", "#c77dff"];

COLORS.forEach((fill, i) => {
    const ball = world.spawn({
        x: 60 + i * 50,
        y: 60 - i * 25,
        velocity: { x: 140 - i * 60, y: 80 * i },
        shape: { type: "circle", radius: 12 + i * 2 },
        fill,
    });
    ball.add(Ball);
});

// the rules are systems: code, not state; the snapshots hold the values they change
world.addSystem(dt => {
    const t = world.fields(Transform);
    const swing = world.fields(Swing);

    for (const e of swings) {
        swing.speed[e] -= (GRAVITY / LENGTH) * Math.sin(t.rotation[e]) * dt;
        t.rotation[e] += swing.speed[e] * dt;
    }
});

world.addSystem(
    dt => {
        const t = world.fields(Transform);
        const v = world.fields(Velocity);
        const radius = world.fields(Shape).radius;

        for (const e of balls) {
            v.y[e] -= GRAVITY * dt;
            const r = radius[e];

            if (t.y[e] - r < BOX.bottom) {
                t.y[e] = BOX.bottom + r;
                v.y[e] = Math.abs(v.y[e]) * 0.9;
            }

            if (t.x[e] - r < BOX.left || t.x[e] + r > BOX.right) {
                t.x[e] = Math.min(Math.max(t.x[e], BOX.left + r), BOX.right - r);
                v.x[e] = -v.x[e];
            }
        }
    },
    { phase: "postUpdate" },
);

const frames = [];
let rewinding = false;

createSketch({
    background: "#16202b",

    update(dt, s) {
        s.camera.zoom = Math.min(s.width / 760, s.height / 400, 2);

        if (rewinding) {
            restore(world, frames.pop());
            rewinding = frames.length > 0;
            return;
        }

        if (frames.length === 0) {
            frames.push(snapshot(world));
        }

        world.step(dt);
        frames.push(snapshot(world));
        rewinding = frames.length > SECONDS * 60;
    },

    draw(g, alpha) {
        g.noFill().stroke("#3a4a5e").strokeWeight(3);
        g.rect(BOX.left, BOX.bottom, BOX.right - BOX.left, BOX.top - BOX.bottom);
        world.draw(g, rewinding ? 1 - alpha : alpha);
    },

    drawHud(g, s) {
        const label = rewinding ? "restore(world, frames.pop())" : "frames.push(snapshot(world))";
        const width = Math.min(360, s.width - 40);
        const filled = width * Math.min(frames.length / (SECONDS * 60), 1);
        const x = (s.width - width) / 2;
        const info = `${frames.length} snapshots · world.time ${world.time.toFixed(2)} s`;
        g.noStroke()
            .fill(rewinding ? "#4cc9f0" : "#ffd166")
            .textSize(18)
            .textFont("monospace");
        g.textAlign("center", "top").text(label, s.width / 2, 18);
        g.fill("#2c3e50").rect(x, 50, width, 8, 4);
        g.fill(rewinding ? "#4cc9f0" : "#ffd166").rect(x, 50, filled, 8, 4);
        g.fill("#8fa3b8")
            .textSize(13)
            .text(info, s.width / 2, 66);
    },
});

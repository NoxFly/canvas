/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Ropes and cloths (@noxfly/canvas/physics), three panels where a pendulum (a ball on a distance joint) swings
// through what hangs there:
// - createChain: links that are bodies, pinned end to end by revolute joints, solved by the engine with the rest;
// - createRope: points held at their distance by XPBD constraints, drawn as one line, that bends around the ball;
// - createCloth: a grid of points, pinned by its top row, drawn as a mesh.
// Each pushes the ball back as the ball pushes it: the ball slows down crossing them. Every 6 s, a ball that almost
// stopped gets a new push. R starts again.
import { createSketch } from "@noxfly/canvas";
import { createChain, createCloth, createPhysics, createRope } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
createPhysics(world, { gravity: { x: 0, y: -900 } });

const LINE = "#d6e6f5";
const PANELS = [
    { x: -280, y: 0, title: "createChain(world, { from, to })" },
    { x: 0, y: 0, title: "createRope(world, { from, to })" },
    { x: 280, y: 0, title: 'createCloth(world, { pin: "top" })' },
];
const HALF_W = 130;
const HALF_H = 150;
/** The pendulums: hung above the middle of a panel, this long. */
const PIVOT_Y = 110;
const ARM = 170;
/** Where the chain, the rope and the cloth hang: right of the pendulum, from this height. */
const SIDE = 30;
const TOP = 100;

let clock = 0;
let pendulums = [];

function pendulum(x, color) {
    // swung out to the left, 70° from straight down
    const angle = (-70 * Math.PI) / 180;
    const pivot = { x, y: PIVOT_Y };
    const ball = world.spawn({
        x: x + Math.sin(angle) * ARM,
        y: PIVOT_Y - Math.cos(angle) * ARM,
        shape: { type: "circle", radius: 16 },
        fill: color,
        body: { density: 0.004 },
    });
    world.spawn({ joint: { type: "distance", b: ball, anchorA: pivot, length: ARM } });
    pendulums.push({ pivot, ball });
}

function build() {
    world.clear();
    clock = 0;
    pendulums = [];
    const [chain, rope, cloth] = PANELS;

    // the ends given, only the first pinned: it hangs from there
    createChain(world, {
        from: { x: chain.x + SIDE, y: TOP },
        to: { x: chain.x + SIDE, y: TOP - 200 },
        pin: "from",
        links: 12,
        thickness: 7,
        fill: "#e9c46a",
    });
    pendulum(chain.x, "#e76f51");

    createRope(world, {
        from: { x: rope.x + SIDE, y: TOP },
        to: { x: rope.x + SIDE, y: TOP - 200 },
        pin: "from",
        thickness: 4,
        stroke: "#8ab17d",
    });
    pendulum(rope.x, "#e76f51");

    createCloth(world, {
        x: cloth.x + SIDE + 35,
        y: TOP - 75,
        columns: 8,
        rows: 16,
        spacing: 10,
        pin: "top",
        fill: "#2a9d8f",
        stroke: "#7fd1c7",
    });
    pendulum(cloth.x, "#e76f51");
}

build();

createSketch({
    background: "#16202b",

    update(dt, s) {
        world.step(dt);
        clock += dt;
        s.camera.zoom = Math.min(s.width / 880, s.height / 340, 2);

        // every 6 s, a ball that almost stopped is pushed again toward what hangs there
        if (Math.floor(clock / 6) !== Math.floor((clock - dt) / 6)) {
            for (const { ball } of pendulums) {
                if (Math.abs(ball.vx) < 150) {
                    ball.vx = 320;
                }
            }
        }

        if (s.input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        g.stroke(LINE).strokeWeight(2);

        for (const { pivot, ball } of pendulums) {
            g.line(pivot.x, pivot.y, ball.x, ball.y);
        }

        world.draw(g, alpha);
        g.noStroke().fill(LINE);

        for (const { pivot } of pendulums) {
            g.circle(pivot.x, pivot.y, 4);
        }

        g.textSize(13).textAlign("center", "top");

        for (const panel of PANELS) {
            g.noFill().stroke("#2c3a4a").strokeWeight(2);
            g.rect(panel.x - HALF_W, panel.y - HALF_H, 2 * HALF_W, 2 * HALF_H, 6);
            g.noStroke().fill("#8fa6bd");
            g.text(panel.title, panel.x, panel.y + HALF_H - 8);
        }
    },
});

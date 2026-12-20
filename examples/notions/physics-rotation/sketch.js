/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Physics: rotation. The bodies turn: the world gives each one an inertia from its shape, contacts and friction act
// away from its center of mass, so they make it spin.
// - left: a box with its center of mass past the edge of a ledge tips over it;
// - middle: friction makes a wheel roll down the slope without slipping: its speed is ω × its radius;
// - right: `lockRotation: true` never turns (characters, that must stay upright): the same box slides off the ledge upright.
// It starts again every 6 seconds; R: now.
import { createSketch } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
createPhysics(world, { gravity: { x: 0, y: -900 } });

const STONE = "#3a4a5e";
const RADIUS = 22;
let wheel = null;
let clock = 0;

function build() {
    world.clear();
    clock = 0;
    world.spawn({ y: -130, shape: { type: "rect", width: 760, height: 20 }, fill: STONE, body: "static" });

    // the panels, apart
    for (const x of [-125, 125]) {
        world.spawn({ x, y: -95, shape: { type: "rect", width: 6, height: 50 }, fill: STONE, body: "static" });
    }

    // left: a ledge, and a tall box with its center 10 past the edge
    world.spawn({ x: -290, y: -75, shape: { type: "rect", width: 80, height: 90 }, fill: STONE, body: "static" });
    world.spawn({ x: -240, y: 5.2, shape: { type: "rect", width: 40, height: 70 }, fill: "#ef476f", body: "dynamic" });

    // middle: a slope, and a wheel with spokes, to see it turn
    world.spawn({
        x: -30,
        y: -85,
        rotation: -0.3,
        shape: { type: "rect", width: 180, height: 10 },
        fill: STONE,
        body: "static",
    });
    wheel = world.spawn({
        x: -95,
        y: -20,
        shape: { type: "circle", radius: RADIUS },
        fill: "#ffd166",
        body: { friction: 0.8 },
        onDraw(g) {
            g.stroke("#7a5c12").strokeWeight(3);

            for (let i = 0; i < 3; i++) {
                const angle = (i * Math.PI) / 3;
                const x = Math.cos(angle) * RADIUS;
                const y = Math.sin(angle) * RADIUS;
                g.line(-x, -y, x, y);
            }
        },
    });

    // right: the same ledge, a box locked upright that slides off it
    world.spawn({ x: 210, y: -75, shape: { type: "rect", width: 80, height: 90 }, fill: STONE, body: "static" });
    world.spawn({
        x: 190,
        y: 5.2,
        velocity: { x: 220, y: 0 },
        shape: { type: "rect", width: 40, height: 70 },
        fill: "#06d6a0",
        body: { friction: 0.1, lockRotation: true },
    });
}

build();

createSketch({
    background: "#16202b",

    update(dt, s) {
        world.step(dt);
        clock += dt;
        s.camera.zoom = Math.min(s.width / 780, s.height / 380, 2);

        if (clock > 6 || s.input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        world.draw(g, alpha);
        g.noStroke().fill("#d6e6f5").textSize(15).textAlign("center", "top");
        g.text("tips over an edge", -250, 170);
        g.text("rolls: speed = |ω| × radius", 0, 170);
        g.text("lockRotation: true", 250, 170);
        g.fill("#8fa6bd").textSize(13);
        const speed = Math.abs(wheel.vx).toFixed(0);
        const turn = Math.abs(wheel.angularVelocity * RADIUS).toFixed(0);
        g.text(`speed ${speed} · |ω| × radius ${turn}`, 0, 148);
        g.text("starts again every 6 s · R: now", 0, -150);
    },
});

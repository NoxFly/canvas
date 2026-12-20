/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Physics: createPhysics(world) gives the spawned entities bodies that fall, collide and bounce.
// - body: "static" never moves (the floor), "dynamic" has gravity and collisions, "kinematic" only follows its velocity;
// - the collider is the shape by default; `restitution` is how much a body bounces back: 0, 0.5 and 0.9 below.
// Click: drop another ball.
import { createSketch } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
createPhysics(world, { gravity: { x: 0, y: -900 } });

world.spawn({ y: -130, shape: { type: "rect", width: 700, height: 20 }, fill: "#3a4a5e", body: "static" });

const BOUNCES = [0, 0.5, 0.9];
const COLORS = ["#ef476f", "#ffd166", "#06d6a0"];

function drop(x, y, restitution, color) {
    world.spawn({ x, y, shape: { type: "circle", radius: 18 }, fill: color, body: { restitution } });
}

BOUNCES.forEach((restitution, i) => {
    drop(-150 + i * 150, 120, restitution, COLORS[i]);
});

createSketch({
    background: "#16202b",

    setup(s) {
        s.input.on("click", e => drop(e.world.x, e.world.y, 0.5 + Math.random() * 0.4, "#4cc9f0"));
    },

    update(dt, s) {
        world.step(dt);
        s.camera.zoom = Math.min(s.width / 760, s.height / 360, 2);
    },

    draw(g, alpha) {
        world.draw(g, alpha);
        g.fill("#d6e6f5").textSize(15).textAlign("center", "top");

        BOUNCES.forEach((restitution, i) => {
            g.text(`restitution ${restitution}`, -150 + i * 150, -170);
        });
    },
});

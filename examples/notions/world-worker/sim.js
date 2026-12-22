/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// The simulation, run in a worker: it owns the World, its physics and its systems. The page only draws a copy of it.
import { createPhysics } from "@noxfly/canvas/physics";
import { simulation } from "@noxfly/canvas/worker";

const COLORS = ["#ef476f", "#ffd166", "#06d6a0", "#4cc9f0"];

function ball(world, x, y) {
    const color = COLORS[world.count % COLORS.length];
    const velocity = { x: Math.random() * 200 - 100, y: Math.random() * 200 - 100 };
    world.spawn({ x, y, velocity, shape: { type: "circle", radius: 9 }, fill: color, body: { restitution: 0.6 } });
}

export default simulation({
    setup(world, sim) {
        createPhysics(world, { gravity: { x: 0, y: -600 }, bounds: { x: -380, y: -200, width: 760, height: 400 } });

        for (let i = 0; i < 300; i++) {
            ball(world, (i % 30) * 22 - 320, Math.floor(i / 30) * 22 - 100);
        }

        // what the page sends with sketch.simulation.send("spawn", point)
        sim.on("spawn", point => {
            for (let i = 0; i < 20; i++) {
                ball(world, point.x + Math.random() * 30 - 15, point.y + Math.random() * 30 - 15);
            }
        });
    },
});

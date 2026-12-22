/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// The simulation of the benchmark: N colliding balls in a box, in a worker (or on the page with ?mode=main).
import { createPhysics } from "@noxfly/canvas/physics";
import { simulation } from "@noxfly/canvas/worker";

const BOX = { x: -800, y: -450, width: 1600, height: 900 };

/** Fills the box with `count` balls on a jittered grid from the bottom: no overlap at the start. */
function fill(world, count) {
    world.clear();
    // about 40% of the box covered, whatever the count
    const coverRadius = Math.sqrt((0.4 * BOX.width * BOX.height) / (count * Math.PI));
    const radius = Math.max(1.5, Math.min(10, coverRadius));
    const step = radius * 2.1;
    const columns = Math.floor(BOX.width / step) - 1;

    for (let i = 0; i < count; i++) {
        const x = BOX.x + step * (1 + (i % columns)) + (Math.random() - 0.5) * 0.2 * radius;
        const y = BOX.y + step * (1 + Math.floor(i / columns));
        const velocity = { x: Math.random() * 120 - 60, y: Math.random() * 120 - 60 };
        const shape = { type: "circle", radius };
        world.spawn({ x, y, velocity, shape, fill: "#4cc9f0", body: { restitution: 0.2, friction: 0.1 } });
    }
}

export default simulation({
    setup(world, sim) {
        createPhysics(world, { gravity: { x: 0, y: -400 }, bounds: BOX });
        sim.on("fill", count => fill(world, count));
    },

    update(_dt, _world, sim) {
        // counted by the page: the steps done per second
        sim.emit("step");
    },
});

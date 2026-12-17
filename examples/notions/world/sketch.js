/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// World: entities stored as typed arrays, stepped and drawn by createWorld().
// - left, objects: world.spawn() returns an Entity whose onUpdate is its own logic (here, bounce between two lines);
// - right, systems: a component of our own (defineComponent), and one loop over every entity that has it (world.query,
//   world.fields give the arrays). That is how thousands of entities stay cheap.
import { createSketch } from "@noxfly/canvas";
import { createWorld, defineComponent, Transform } from "@noxfly/canvas/world";

const world = createWorld();
const Wave = defineComponent("Wave", { phase: "f32" });
const waving = world.query([Transform, Wave]);

// an entity with its own update
world.spawn({
    x: -160,
    velocity: { x: 0, y: 120 },
    shape: { type: "circle", radius: 24 },
    fill: "#ef476f",
    onUpdate(e) {
        if ((e.y > 90 && e.vy > 0) || (e.y < -90 && e.vy < 0)) {
            e.vy = -e.vy;
        }
    },
});

// forty entities with a component, moved by one system
for (let i = 0; i < 40; i++) {
    world.spawn({ x: i * 8, shape: { type: "circle", radius: 4 }, fill: "#ffd166" }).add(Wave, { phase: i * 0.3 });
}

world.addSystem(() => {
    const t = world.fields(Transform);
    const wave = world.fields(Wave);

    for (let i = 0; i < waving.count; i++) {
        const e = waving.entities[i];
        t.y[e] = Math.sin(world.time * 3 + wave.phase[e]) * 70;
    }
});

createSketch({
    background: "#16202b",

    update(dt, s) {
        world.step(dt);
        s.camera.zoom = Math.min(s.width / 780, s.height / 300, 2);
        s.camera.x = 50;
    },

    draw(g, alpha) {
        world.draw(g, alpha);
        g.fill("#d6e6f5").textSize(15).textAlign("center", "top");
        g.text("world.spawn({ onUpdate })", -160, -140);
        g.text(`addSystem: ${waving.count} entities, one loop`, 156, -140);
    },
});

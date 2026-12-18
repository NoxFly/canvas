/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Hierarchy: spawn({ parent }) makes an entity the child of another. Its x, y, rotation and scale are then relative to
// the parent, and it follows it. The white tick on each entity is its heading: where its own X axis points in the world.
// 1. nothing: only the parent turns, the children go around it
// 2. its own `local`: each segment of the arm turns against the one before it
// 3. the scale of the parent: the children grow with it
// 4. inherit: a child can ignore the rotation and the scale of its parent (its position still follows)
import { createSketch } from "@noxfly/canvas";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
const CELL = { x: 170, y: 105 };

// an entity with a round shape and its heading
function dot(radius, fill, options) {
    return world.spawn({
        shape: { type: "circle", radius },
        fill,
        onDraw: g =>
            g
                .stroke("#ffffff")
                .strokeWeight(2)
                .line(0, 0, radius + 7, 0),
        ...options,
    });
}

// 1. a sun, a planet around it, a moon around the planet: the sun is the only one to turn
const sun = dot(16, "#ffd166", { x: -CELL.x, y: CELL.y, angularVelocity: 1 });
const planet = dot(9, "#06d6a0", { parent: sun, x: 62 });
dot(4, "#ffffff", { parent: planet, x: 22 });

// 2. an arm of three segments: each one swings against its parent
const bar = {
    type: "polygon",
    points: [
        { x: -4, y: -5 },
        { x: 44, y: -5 },
        { x: 44, y: 5 },
        { x: -4, y: 5 },
    ],
};
let joint = world.spawn({ x: CELL.x - 60, y: CELL.y, shape: { type: "circle", radius: 6 }, fill: "#ef476f" });

["#118ab2", "#06d6a0", "#ffd166"].forEach((fill, i) => {
    const segment = world.spawn({
        parent: joint,
        x: i === 0 ? 0 : 40,
        shape: bar,
        fill,
        onDraw: g => g.stroke("#ffffff").strokeWeight(2).line(0, 0, 30, 0),
        onUpdate: e => {
            e.local.rotation = Math.sin(world.time * 2 + i) * 0.9;
        },
    });
    joint = segment;
});

// 3. a parent that breathes: its scale is multiplied into the children's
const core = dot(14, "#ef476f", {
    x: -CELL.x - 30,
    y: -CELL.y,
    onUpdate: e => {
        e.scale = 1 + Math.sin(world.time * 2) * 0.4;
    },
});
const ring = dot(8, "#ffd166", { parent: core, x: 40 });
dot(4, "#ffffff", { parent: ring, x: 18 });

// 4. a parent that turns and breathes, a child that follows it in everything, a child that follows its position only
const hub = dot(14, "#ef476f", {
    x: CELL.x,
    y: -CELL.y,
    angularVelocity: 1,
    onUpdate: e => {
        e.scale = 1 + Math.sin(world.time * 2) * 0.3;
    },
});
dot(8, "#06d6a0", { parent: hub, x: 55 });
dot(8, "#ffd166", { parent: hub, x: -55, inherit: { rotation: false, scale: false } });

createSketch({
    background: "#16202b",

    update(dt, s) {
        world.step(dt);
        s.camera.zoom = Math.min(s.width / 720, s.height / 460, 2);
    },

    draw(g, alpha) {
        world.draw(g, alpha);
        g.fill("#d6e6f5").textSize(15).textAlign("center", "top");
        g.text("the parent turns", -CELL.x, CELL.y - 96);
        g.text("local.rotation", CELL.x, CELL.y - 96);
        g.text("the parent's scale", -CELL.x, -CELL.y - 96);
        g.text("inherit: yellow ignores both", CELL.x, -CELL.y - 96);
    },
});

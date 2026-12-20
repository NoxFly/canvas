/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Physics: shapes. Besides circles and boxes, a collider can be a convex polygon, a capsule or a segment, and a body
// can be made of several colliders.
// - polygon: a `polygon` shape collides as its convex hull (8 vertices at most): it lands flat on a face;
// - capsule: `{ type: "capsule", radius, height }`, upright; turned by `rotation`, it lies down and rolls on its side;
// - segment: `{ type: "segment", a, b }`, a line with no thickness: here a static slope;
// - compound body: a child entity without a body, with `collider: true`, adds its shape to its parent's body: an L.
// It starts again every 7 seconds; R: now.
import { createSketch } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
createPhysics(world, { gravity: { x: 0, y: -900 } });

const STONE = "#3a4a5e";
const GROUND = -130;
let clock = 0;

/** A regular polygon of `count` vertices. */
function regular(count, radius) {
    const points = [];

    for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        points.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
    }

    return points;
}

/** A capsule: no shape draws one, so it is drawn as a rounded rectangle, upright like its collider. */
function capsule(x, y, rotation, fill, body = "dynamic") {
    const radius = 13;
    const height = 70;
    return world.spawn({
        x,
        y,
        rotation,
        collider: { type: "capsule", radius, height },
        body,
        onDraw(g) {
            g.noStroke()
                .fill(fill)
                .rect(-radius, -height / 2, radius * 2, height, radius);
        },
    });
}

function build() {
    world.clear();
    clock = 0;
    world.spawn({ y: GROUND - 10, shape: { type: "rect", width: 760, height: 20 }, fill: STONE, body: "static" });

    // the panels, apart
    for (const x of [-190, 0, 190]) {
        world.spawn({ x, y: GROUND + 25, shape: { type: "rect", width: 6, height: 50 }, fill: STONE, body: "static" });
    }

    // polygons: a triangle, a pentagon, a hexagon, dropped turned; each lands on a face
    const polygons = [
        { x: -340, y: 40, count: 3, radius: 24, fill: "#ef476f" },
        { x: -283, y: 120, count: 5, radius: 21, fill: "#ffd166" },
        { x: -230, y: 30, count: 6, radius: 20, fill: "#06d6a0" },
    ];

    for (const p of polygons) {
        world.spawn({
            x: p.x,
            y: p.y,
            rotation: 0.5,
            shape: { type: "polygon", points: regular(p.count, p.radius) },
            fill: p.fill,
            body: { friction: 0.6 },
        });
    }

    // capsules: one locked upright, like a character; one dropped tilted that falls on its side and rolls
    capsule(-140, -50, 0, "#118ab2", { lockRotation: true });
    capsule(-60, 40, 0.6, "#8ecae6");

    // a slope made of a segment, and a ball and a box that come down it
    const a = { x: 20, y: 50 };
    const b = { x: 125, y: GROUND + 2 };
    world.spawn({
        collider: { type: "segment", a, b },
        body: "static",
        onDraw(g) {
            g.stroke("#9aa9b8").strokeWeight(4).lineCap("round").line(a.x, a.y, b.x, b.y);
        },
    });
    world.spawn({ x: 35, y: 90, shape: { type: "circle", radius: 16 }, fill: "#ffd166", body: { friction: 0.8 } });
    world.spawn({
        x: 60,
        y: 120,
        rotation: -0.6,
        shape: { type: "rect", width: 30, height: 30 },
        fill: "#ef476f",
        body: { friction: 0.2 },
    });

    // a compound body: a bar, and a leg that is its child; one body, its center of mass between the two
    const bar = world.spawn({
        x: 270,
        y: 40,
        rotation: 0.9,
        shape: { type: "rect", width: 110, height: 22 },
        fill: "#c77dff",
        body: { friction: 0.6 },
    });
    world.spawn({
        parent: bar,
        x: -44,
        y: 40,
        shape: { type: "rect", width: 22, height: 58 },
        fill: "#9d4edd",
        collider: true,
    });
}

build();

createSketch({
    background: "#16202b",

    update(dt, s) {
        world.step(dt);
        clock += dt;
        s.camera.zoom = Math.min(s.width / 780, s.height / 380, 2);

        if (clock > 7 || s.input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        world.draw(g, alpha);
        g.noStroke().fill("#d6e6f5").textSize(15).textAlign("center", "top");
        g.text("polygon", -285, 170);
        g.text("capsule", -95, 170);
        g.text("segment slope", 95, 170);
        g.text("compound body", 285, 170);
        g.fill("#8fa6bd").textSize(13);
        g.text("lands on a face", -285, 150);
        g.text("upright, and lying", -95, 150);
        g.text("a line, no thickness", 95, 150);
        g.text("a bar + a child leg", 285, 150);
        g.text("starts again every 7 s · R: now", 0, -150);
    },
});

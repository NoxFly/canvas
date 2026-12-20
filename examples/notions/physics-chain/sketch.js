/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Physics: chains. Two floors made of the same 8 pieces, and a crate pushed along each:
// - above, 8 separate segments: the corner of the crate catches on a joint (a "ghost collision") and it tumbles;
// - below, one `{ type: "chain", points }` collider: each of its segments knows its neighbours (ghost vertices),
//   the crate slides over the joints until friction stops it.
// A chain is solid on the left of the way its points run (list a floor from left to right); it is what
// spawnTileColliders() makes of the solid tiles of a tilemap. It starts again every 4 seconds; R: now.
import { createSketch } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
createPhysics(world, { gravity: { x: 0, y: -900 } });

const PIECES = 8;
const PIECE = 70;
const LEFT = -280;
const FLOORS = [70, -90];
let clock = 0;

/** The points of a floor at height y, one every PIECE. */
function floorPoints(y) {
    const points = [];

    for (let i = 0; i <= PIECES; i++) {
        points.push({ x: LEFT + i * PIECE, y });
    }

    return points;
}

/** Draws a floor and dots on its joints. */
function drawFloor(g, points, color) {
    g.stroke(color)
        .strokeWeight(4)
        .lineCap("round")
        .polyline(points.flatMap(p => [p.x, p.y]));
    g.noStroke().fill("#d6e6f5");

    for (const p of points) {
        g.circle(p.x, p.y, 3);
    }
}

function build() {
    world.clear();
    clock = 0;
    const segments = floorPoints(FLOORS[0]);
    const chain = floorPoints(FLOORS[1]);

    // above: one segment collider per piece
    for (let i = 0; i < PIECES; i++) {
        const a = segments[i];
        const b = segments[i + 1];
        world.spawn({ collider: { type: "segment", a, b }, body: { type: "static", friction: 0.2 } });
    }

    // below: one chain collider for the whole floor
    world.spawn({ collider: { type: "chain", points: chain }, body: { type: "static", friction: 0.2 } });

    world.spawn({
        onDraw(g) {
            drawFloor(g, segments, "#ef476f");
            drawFloor(g, chain, "#06d6a0");
        },
    });

    for (const y of FLOORS) {
        world.spawn({
            x: LEFT + 20,
            y: y + 12,
            velocity: { x: 260, y: 0 },
            shape: { type: "rect", width: 24, height: 24 },
            fill: "#ffd166",
            body: { friction: 0.2, restitution: 0 },
        });
    }
}

build();

createSketch({
    background: "#16202b",

    update(dt, s) {
        world.step(dt);
        clock += dt;
        s.camera.zoom = Math.min(s.width / 680, s.height / 380, 2);

        if (clock > 4 || s.input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        world.draw(g, alpha);
        g.noStroke().textSize(15).textAlign("left", "top");
        g.fill("#ef476f").text("8 separate segments: the crate catches on a joint", LEFT, FLOORS[0] - 14);
        g.fill("#06d6a0").text("one chain of 8 segments: it slides over the joints", LEFT, FLOORS[1] - 14);
        g.fill("#8fa6bd").textSize(13).textAlign("center", "top");
        g.text("starts again every 4 s · R: now", 0, -150);
    },
});

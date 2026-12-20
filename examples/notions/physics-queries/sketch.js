/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Physics queries: ask the engine what is where, without moving anything.
// - raycastAll(from, to): every collider on a segment, nearest first, with the point and the normal of each hit;
// - overlap(shape, at): the colliders a shape placed in the world touches (exact, not only their boxes);
// - closestPoint(x, y): the closest point of the nearest collider outline, and its distance.
import { createSketch } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
const physics = createPhysics(world);

const PANEL = 240;
const CENTERS = [-PANEL - 20, 0, PANEL + 20];
const TITLES = ["raycastAll", "overlap", "closestPoint"];
const IDLE = "#3a4a5e";
const LIT = "#ffd166";

/** A few static colliders scattered in a panel. */
function scatter(cx, layout) {
    return layout.map(([x, y, size, round]) => {
        const shape = round ? { type: "circle", radius: size / 2 } : { type: "rect", width: size, height: size * 0.7 };
        return world.spawn({ x: cx + x, y, shape, fill: IDLE, body: "static" });
    });
}

const LAYOUT = [
    [-70, 60, 40, true],
    [60, 70, 46, false],
    [-80, -60, 50, false],
    [70, -50, 36, true],
    [0, -95, 30, true],
    [5, 100, 28, false],
];

scatter(CENTERS[0], LAYOUT);
const targets = scatter(CENTERS[1], LAYOUT);
scatter(CENTERS[2], LAYOUT);

const probe = { type: "circle", radius: 34 };
const probeAt = { x: 0, y: 0 };
let time = 0;

function label(g, value, x, y) {
    g.noStroke().fill("#d6e6f5").textSize(15).textAlign("center", "top").text(value, x, y);
}

/** Left: a ray turns around the center; every hit gets a dot and its normal, the first one stops the solid line. */
function drawRay(g) {
    const cx = CENTERS[0];
    const angle = time * 0.6;
    const from = { x: cx, y: 0 };
    const to = { x: cx + Math.cos(angle) * 115, y: Math.sin(angle) * 115 };
    const hits = physics.raycastAll(from, to);
    const end = hits[0] ?? { x: to.x, y: to.y };
    g.stroke("#4cc9f0").strokeWeight(2).line(from.x, from.y, end.x, end.y);
    g.stroke("#4cc9f055").strokeWeight(1).line(end.x, end.y, to.x, to.y);

    for (const hit of hits) {
        g.stroke(LIT)
            .strokeWeight(2)
            .line(hit.x, hit.y, hit.x + hit.normalX * 16, hit.y + hit.normalY * 16);
        g.noStroke().fill(LIT).circle(hit.x, hit.y, 4);
    }
}

/** Middle: a circle wanders; the colliders it overlaps light up. */
function moveProbe() {
    probeAt.x = CENTERS[1] + Math.cos(time * 0.7) * 70;
    probeAt.y = Math.sin(time * 1.1) * 70;
    const touched = physics.overlap(probe, probeAt);

    for (const target of targets) {
        target.fill = touched.includes(target) ? LIT : IDLE;
    }
}

/** Right: a point circles; a line joins it to the closest outline. */
function drawClosest(g) {
    const x = CENTERS[2] + Math.cos(-time * 0.5) * 105;
    const y = Math.sin(-time * 0.5) * 105;
    const closest = physics.closestPoint(x, y);
    g.noStroke().fill("#4cc9f0").circle(x, y, 5);

    if (closest) {
        g.stroke(LIT).strokeWeight(2).line(x, y, closest.x, closest.y);
        g.noStroke().fill(LIT).circle(closest.x, closest.y, 4);
        label(g, `distance ${closest.distance.toFixed(1)}`, CENTERS[2], -PANEL / 2 - 12);
    }
}

createSketch({
    background: "#16202b",

    update(dt, s) {
        time += dt;
        world.step(dt);
        moveProbe();
        s.camera.zoom = Math.min(s.width / (3 * PANEL + 80), s.height / (PANEL + 110), 2);
    },

    draw(g, alpha) {
        world.draw(g, alpha);
        g.noFill().stroke("#4cc9f0").strokeWeight(2).circle(probeAt.x, probeAt.y, probe.radius);
        drawRay(g);
        drawClosest(g);

        CENTERS.forEach((cx, i) => {
            g.noFill()
                .stroke("#2b3a4a")
                .strokeWeight(1)
                .rect(cx - PANEL / 2, -PANEL / 2, PANEL, PANEL);
            label(g, TITLES[i], cx, PANEL / 2 + 26);
        });
    },
});

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Axis-aligned bounding boxes (AABB): the box around a shape, its sides on the axes. Two of them overlap when their
// intervals overlap on x AND on y: four comparisons, the first test of every broadphase (Rect.intersects).
// The turning shape follows the pointer; its box is made again at each frame from its points. Below and on the left,
// the intervals of the two boxes on each axis.
import { createSketch, Rect } from "@noxfly/canvas";

const A = new Rect(-70, -50, 150, 100);
const SHAPE = [
    { x: 0, y: 55 },
    { x: 16, y: 12 },
    { x: 60, y: 6 },
    { x: 22, y: -18 },
    { x: 34, y: -60 },
    { x: 0, y: -30 },
    { x: -34, y: -60 },
    { x: -22, y: -18 },
    { x: -60, y: 6 },
    { x: -16, y: 12 },
];
/** Where the intervals are drawn: the x axis below, the y axis on the left. */
const AXIS_Y = -190;
const AXIS_X = -290;

const box = new Rect();
let center = { x: 0, y: 0 };
let angle = 0;
let time = 0;

/** The shape turned and moved, and the box around it. */
function place() {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const points = SHAPE.map(p => ({ x: center.x + p.x * cos - p.y * sin, y: center.y + p.x * sin + p.y * cos }));
    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    box.set(minX, minY, Math.max(...xs) - minX, Math.max(...ys) - minY);
    return points;
}

/** Overlap of two intervals (positive) or gap between them (negative). */
function overlap(minA, maxA, minB, maxB) {
    return Math.min(maxA, maxB) - Math.max(minA, minB);
}

function interval(g, from, to, at, horizontal, color) {
    g.stroke(color).strokeWeight(6).lineCap("round");

    if (horizontal) {
        g.line(from, at, to, at);
    } else {
        g.line(at, from, at, to);
    }
}

createSketch({
    background: "#16202b",

    update(dt, s) {
        time += dt;
        angle += dt * 0.5;
        s.camera.zoom = Math.min(s.width / 760, s.height / 600, 2);
        const pointer = s.input.pointer;
        // the pointer, or a slow loop round the box while it is away
        center = pointer.over
            ? { x: pointer.world.x, y: pointer.world.y }
            : { x: Math.cos(time * 0.5) * 190, y: Math.sin(time * 0.8) * 120 };
    },

    draw(g) {
        const points = place();
        const onX = overlap(A.x, A.x + A.width, box.x, box.x + box.width);
        const onY = overlap(A.y, A.y + A.height, box.y, box.y + box.height);
        const hit = A.intersects(box);

        // the shared area
        if (hit) {
            const x = Math.max(A.x, box.x);
            const y = Math.max(A.y, box.y);
            g.noStroke().fill("#ffb74d55").rect(x, y, onX, onY);
        }

        g.noFill().stroke("#4fc3f7").strokeWeight(2).rect(A.x, A.y, A.width, A.height);
        g.noStroke().fill("#8ab17d").polygon(points);
        g.noFill()
            .stroke(hit ? "#ffb74d" : "#8ab17d")
            .strokeWeight(2)
            .lineDash([6, 5]);
        g.rect(box.x, box.y, box.width, box.height).lineDash([]);

        // the intervals on each axis, and where they meet
        interval(g, A.x, A.x + A.width, AXIS_Y, true, "#4fc3f7");
        interval(g, box.x, box.x + box.width, AXIS_Y - 14, true, "#8ab17d");
        interval(g, A.y, A.y + A.height, AXIS_X, false, "#4fc3f7");
        interval(g, box.y, box.y + box.height, AXIS_X - 14, false, "#8ab17d");

        if (onX > 0) {
            const from = Math.max(A.x, box.x);
            interval(g, from, from + onX, AXIS_Y - 28, true, "#ffb74d");
        }

        if (onY > 0) {
            const from = Math.max(A.y, box.y);
            interval(g, from, from + onY, AXIS_X - 28, false, "#ffb74d");
        }

        const word = value => (value >= 0 ? `overlap ${value.toFixed(0)}` : `gap ${(-value).toFixed(0)}`);
        g.noStroke().fill("#8fa6bd").textSize(13).textAlign("left", "middle");
        g.text("x", 330, AXIS_Y - 14);
        g.textAlign("center", "bottom").text("y", AXIS_X - 14, 240);
        g.fill(hit ? "#ffb74d" : "#d6e6f5").textSize(15);
        g.text(`a.intersects(b): ${hit}`, 0, 280);
        g.fill("#8fa6bd").textSize(13);
        g.text(`x: ${word(onX)} · y: ${word(onY)}`, 0, 256);
    },
});

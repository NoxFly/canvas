/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Separating axis theorem (SAT): two convex polygons are apart when one axis keeps their shadows apart, and the axes
// worth trying are the normals of their edges. Each polygon is projected on each axis (dot product of its points: an
// interval); a gap on one axis is enough to say they are apart. Overlapping on all of them, the axis with the least
// overlap is the shortest way out: the normal of the contact, and the overlap its depth (the arrow).
// The triangle follows the pointer. On the left, every axis and the overlap of the two shadows on it; drawn across
// the scene, the axis that decides.
import { createSketch } from "@noxfly/canvas";

const PENTAGON = Array.from({ length: 5 }, (_, i) => {
    const a = (i / 5) * Math.PI * 2;
    return { x: Math.cos(a) * 85, y: Math.sin(a) * 85 };
});
const TRIANGLE = [
    { x: -60, y: -40 },
    { x: 70, y: -30 },
    { x: -10, y: 60 },
];
/** A point of the line where the deciding axis is drawn, below the shapes. */
const BASE = { x: 0, y: -190 };

let time = 0;
let center = { x: 140, y: 40 };

function placed(points, x, y, angle) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return points.map(p => ({ x: x + p.x * cos - p.y * sin, y: y + p.x * sin + p.y * cos }));
}

/** The unit normals of the edges of a polygon (anticlockwise: pointing out). */
function normals(points, name) {
    return points.map((p, i) => {
        const q = points[(i + 1) % points.length];
        const length = Math.hypot(q.x - p.x, q.y - p.y);
        return { x: (q.y - p.y) / length, y: -(q.x - p.x) / length, name: `${name}${i + 1}` };
    });
}

/** The shadow of a polygon on an axis: [min, max] of the dot products. */
function project(points, axis) {
    const dots = points.map(p => p.x * axis.x + p.y * axis.y);
    return [Math.min(...dots), Math.max(...dots)];
}

/** Every axis with both shadows and their overlap (negative: a gap); the one that decides. */
function separate(a, b) {
    const axes = [...normals(a, "A"), ...normals(b, "B")].map(axis => {
        const [minA, maxA] = project(a, axis);
        const [minB, maxB] = project(b, axis);
        const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
        return { axis, minA, maxA, minB, maxB, overlap };
    });
    // apart: the widest gap; touching: the least overlap
    const best = axes.reduce((x, y) => (y.overlap < x.overlap ? y : x));
    return { axes, best, apart: best.overlap < 0 };
}

/** A point of the axis line, `value` along the axis. */
function onAxis(axis, value) {
    const shift = value - (BASE.x * axis.x + BASE.y * axis.y);
    return { x: BASE.x + axis.x * shift, y: BASE.y + axis.y * shift };
}

function shadow(g, axis, min, max, color, offset) {
    const from = onAxis(axis, min);
    const to = onAxis(axis, max);
    const ox = -axis.y * offset;
    const oy = axis.x * offset;
    g.stroke(color)
        .strokeWeight(6)
        .lineCap("round")
        .line(from.x + ox, from.y + oy, to.x + ox, to.y + oy);
}

let result = null;

createSketch({
    background: "#16202b",

    update(dt, s) {
        time += dt;
        s.camera.zoom = Math.min(s.width / 900, s.height / 600, 2);
        s.camera.x = -90;
        const pointer = s.input.pointer;
        center = pointer.over
            ? { x: pointer.world.x, y: pointer.world.y }
            : { x: 60 + Math.cos(time * 0.5) * 150, y: Math.sin(time * 0.7) * 70 };
    },

    draw(g) {
        const a = placed(PENTAGON, 0, 0, time * 0.2);
        const b = placed(TRIANGLE, center.x, center.y, -time * 0.4);
        result = separate(a, b);
        const { best, apart } = result;
        const axis = best.axis;

        // the deciding axis across the scene, its two shadows, and the lines that cast them
        const lineFrom = onAxis(axis, -600);
        const lineTo = onAxis(axis, 600);
        g.stroke("#2c3a4a").strokeWeight(1).line(lineFrom.x, lineFrom.y, lineTo.x, lineTo.y);
        g.lineDash([4, 6]).stroke("#3a4d61");

        for (const [points, value] of [
            [a, best.minA],
            [a, best.maxA],
            [b, best.minB],
            [b, best.maxB],
        ]) {
            const p = points.find(q => Math.abs(q.x * axis.x + q.y * axis.y - value) < 1e-6);
            const at = onAxis(axis, value);
            g.line(p.x, p.y, at.x, at.y);
        }

        g.lineDash([]);
        shadow(g, axis, best.minA, best.maxA, "#4fc3f7", 0);
        shadow(g, axis, best.minB, best.maxB, "#8ab17d", 12);

        g.noStroke()
            .fill(apart ? "#4fc3f7" : "#e76f51")
            .polygon(a);
        g.fill(apart ? "#8ab17d" : "#ffb74d").polygon(b);
        g.fill("#16202b").textSize(16).textAlign("center", "middle").text("A", 0, 0);
        g.text("B", center.x, center.y);

        // touching: the shortest way out, B pushed along the axis by the overlap
        if (!apart) {
            // away from A (at the origin)
            const toward = center.x * axis.x + center.y * axis.y >= 0 ? 1 : -1;
            const x = center.x + axis.x * best.overlap * toward;
            const y = center.y + axis.y * best.overlap * toward;
            g.stroke("#ffffff").strokeWeight(3).line(center.x, center.y, x, y);
            g.noStroke().fill("#ffffff").circle(x, y, 4);
        }
    },

    drawHud(g) {
        if (!result) {
            return;
        }

        const { axes, best, apart } = result;
        const height = 64 + axes.length * 22;
        g.noStroke().fill("#0d141ccc").rect(12, 12, 230, height, 10);
        g.fill(apart ? "#8ab17d" : "#ffb74d")
            .textSize(14)
            .textAlign("left", "top");
        const verdict = apart
            ? `apart: a gap on ${best.axis.name}`
            : `touching: depth ${best.overlap.toFixed(1)} on ${best.axis.name}`;
        g.text(verdict, 24, 22);
        g.fill("#8fa6bd").textSize(12).text("axis   overlap of the shadows", 24, 46);

        axes.forEach((entry, i) => {
            const y = 68 + i * 22;
            // a bar from the middle: a gap to the left, an overlap to the right
            const width = Math.max(-80, Math.min(80, entry.overlap * 0.6));
            const left = Math.min(150, 150 + width);
            g.fill(entry === best ? "#d6e6f5" : "#8fa6bd").text(entry.axis.name, 24, y);
            g.fill(entry.overlap < 0 ? "#4fc3f7" : "#e76f51").rect(left, y + 2, Math.abs(width), 10);
            g.fill("#5d7286").rect(150, y - 2, 1, 18);
            g.fill(entry === best ? "#d6e6f5" : "#8fa6bd").text(entry.overlap.toFixed(0), 64, y);
        });
    },
});

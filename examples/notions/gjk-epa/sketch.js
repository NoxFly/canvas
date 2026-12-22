/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// GJK and EPA (shapeDistance from @noxfly/canvas/world): the distance between two convex shapes is the distance from
// the origin to their Minkowski difference B − A (every point of b minus every point of a). GJK walks a simplex (a
// point, a segment, a triangle) on it toward the origin: it stops on the feature closest to the origin, the distance.
// When the origin is inside, the shapes overlap and EPA grows the polygon until its edge closest to the origin: the
// depth, and the normal (the distance comes back negative). Circles and capsules are a core and a radius: the
// difference is the one of the cores, grown by both radii.
// Left, the shapes (B follows the pointer) and their closest or deepest points; right, B − A around the origin.
// N: another shape for B.
import { createSketch } from "@noxfly/canvas";
import { createOutline, shapeDistance, shapeOutline } from "@noxfly/canvas/world";

const A = { type: "polygon", points: [-70, 50, -30, -60, 60, -45, 75, 30, 0, 70].reduce(pairs, []) };
const SHAPES = [
    { type: "box", width: 110, height: 50 },
    { type: "capsule", radius: 22, height: 110 },
    { type: "circle", radius: 40 },
    { type: "polygon", points: [-40, -35, 50, -30, 0, 50].reduce(pairs, []) },
];
/** Where each panel is: the shapes, and the Minkowski difference around its origin. */
const LEFT = -220;
const RIGHT = 220;

function pairs(list, value, i, all) {
    if (i % 2 === 0) {
        list.push({ x: value, y: all[i + 1] });
    }

    return list;
}

const outlineA = createOutline();
const outlineB = createOutline();
const result = { distance: 0, ax: 0, ay: 0, bx: 0, by: 0, normalX: 0, normalY: 0 };
let shape = 0;
let time = 0;
let at = { x: LEFT + 120, y: 0 };

/** The points of an outline's core, as [{x, y}]. */
function core(outline) {
    return Array.from({ length: outline.count }, (_, i) => ({
        x: outline.points[i * 2],
        y: outline.points[i * 2 + 1],
    }));
}

/** Convex hull (monotone chain), anticlockwise. */
function hull(points) {
    const sorted = [...points].sort((p, q) => p.x - q.x || p.y - q.y);
    const cross = (o, p, q) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);

    const half = list => {
        const out = [];

        for (const p of list) {
            while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) {
                out.pop();
            }

            out.push(p);
        }

        out.pop();
        return out;
    };

    return [...half(sorted), ...half(sorted.reverse())];
}

/** The edge (or the corner) of a polygon closest to the origin: where GJK stops, or EPA when the origin is inside. */
function closestFeature(polygon) {
    let best = { distance: Infinity, points: [] };

    polygon.forEach((p, i) => {
        const q = polygon[(i + 1) % polygon.length];
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const t = Math.max(0, Math.min(1, -(p.x * dx + p.y * dy) / (dx * dx + dy * dy)));
        const distance = Math.hypot(p.x + dx * t, p.y + dy * t);

        if (distance < best.distance) {
            let points = [p, q];

            if (t === 0) {
                points = [p];
            } else if (t === 1) {
                points = [q];
            }

            best = { distance, points };
        }
    });

    return best.points;
}

function drawOutline(g, outline, color) {
    const points = core(outline);
    const radius = outline.radius;
    g.fill(color)
        .stroke(color)
        .lineJoin("round")
        .lineCap("round")
        .strokeWeight(radius * 2);

    if (points.length === 1) {
        g.noStroke().circle(points[0].x, points[0].y, radius);
    } else if (points.length === 2) {
        g.line(points[0].x, points[0].y, points[1].x, points[1].y);
    } else if (radius > 0) {
        g.polygon(points);
    } else {
        g.noStroke().polygon(points);
    }
}

createSketch({
    background: "#16202b",

    update(dt, s) {
        time += dt;
        s.camera.zoom = Math.min(s.width / 900, s.height / 520, 2);
        const pointer = s.input.pointer;
        const inLeft = pointer.over && pointer.world.x < 0;
        at = inLeft ? { x: pointer.world.x, y: pointer.world.y } : { x: LEFT + Math.cos(time * 0.5) * 120, y: 0 };

        if (s.input.justPressed("n")) {
            shape = (shape + 1) % SHAPES.length;
        }
    },

    draw(g) {
        shapeOutline(A, { x: LEFT, y: 0, rotation: time * 0.2 }, outlineA);
        shapeOutline(SHAPES[shape], { x: at.x, y: at.y, rotation: -time * 0.3 }, outlineB);
        const distance = shapeDistance(outlineA, outlineB, result);
        const overlapping = distance < 0;

        // left: the shapes, and the closest (or deepest) points
        drawOutline(g, outlineA, overlapping ? "#e76f51" : "#4fc3f7");
        drawOutline(g, outlineB, overlapping ? "#ffb74d" : "#8ab17d");
        g.noStroke().fill("#16202b").textSize(16).textAlign("center", "middle").text("A", LEFT, 0);
        g.text("B", at.x, at.y);
        g.stroke("#ffffff").strokeWeight(2).line(result.ax, result.ay, result.bx, result.by);
        g.noStroke().fill("#ffffff").circle(result.ax, result.ay, 4).circle(result.bx, result.by, 4);

        // right: B − A, the hull of the differences of the cores, grown by both radii
        const differences = [];

        for (const p of core(outlineA)) {
            for (const q of core(outlineB)) {
                differences.push({ x: q.x - p.x, y: q.y - p.y });
            }
        }

        const polygon = differences.length >= 3 ? hull(differences) : differences;
        const radius = outlineA.radius + outlineB.radius;
        g.push().translate(RIGHT, 0);
        const difference = { points: polygon.flatMap(p => [p.x, p.y]), count: polygon.length, radius };
        drawOutline(g, difference, "#26384a");
        // the core (the difference of the cores), then the axes over it
        g.noFill().stroke("#3f566d").strokeWeight(1).polygon(polygon);
        g.stroke("#4b5d6e").line(-200, 0, 200, 0).line(0, -200, 0, 200);

        // the feature where GJK (or EPA) stops, and the vector from the origin: the normal × the distance
        const feature = polygon.length >= 3 ? closestFeature(polygon) : polygon;
        g.stroke("#d6e6f5").strokeWeight(3).polyline(feature);
        g.noStroke().fill("#d6e6f5");

        for (const p of feature) {
            g.circle(p.x, p.y, 5);
        }

        const vx = result.normalX * distance;
        const vy = result.normalY * distance;
        g.stroke(overlapping ? "#e76f51" : "#ffffff")
            .strokeWeight(2)
            .line(0, 0, vx, vy);
        g.noStroke().fill("#ffffff").circle(0, 0, 4);
        g.pop();

        g.noStroke()
            .fill(overlapping ? "#ffb74d" : "#d6e6f5")
            .textSize(15)
            .textAlign("center", "bottom");
        const label = overlapping
            ? `overlapping: depth ${(-distance).toFixed(1)} (EPA)`
            : `distance ${distance.toFixed(1)} (GJK)`;
        g.text(label, LEFT, 230);
        g.fill("#8fa6bd").textSize(13);
        g.text("B − A, the origin at the cross", RIGHT, 230);
        g.textAlign("center", "top").text(`N: shape of B (${SHAPES[shape].type})`, LEFT, -220);
    },
});

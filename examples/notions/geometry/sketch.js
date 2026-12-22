/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Geometry helpers on plain points. Drag the handles.
// Left: segmentIntersection() of two segments, closestPointOnSegment() from the mouse.
// Right: convexHull() of a cloud, its polygonArea() and polygonCentroid(); pointInPolygon() for the mouse.
// Bottom: circleRect(), the contact between a circle following the mouse and a rectangle.
import "@noxfly/canvas/global";

const segments = [
    [new Vec2(-380, 120), new Vec2(-140, -60)],
    [new Vec2(-360, -50), new Vec2(-150, 140)],
];
const cloud = Array.from({ length: 12 }, () => new Vec2(random(120, 380), random(-50, 150)));
const box = new Rect(-70, -170, 140, 60); // from (x, y) to (x + width, y + height): y is its bottom
const handles = [...segments.flat(), ...cloud];
const mouse = new Vec2();
const hit = new Vec2();
const closest = new Vec2();
let dragged = null;

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

// e.world: the pointer in world coordinates
window.pointerDown = e => {
    dragged = handles.find(h => h.distance(e.world) < 12) ?? null;
};

window.drag = e => {
    dragged?.set(e.world);
};

window.pointerUp = () => {
    dragged = null;
};

function handle(p, color) {
    const radius = p === dragged ? 7 : 5;
    noStroke().fill(color).circle(p.x, p.y, radius);
}

window.draw = () => {
    mouse.set(mouseX, mouseY);
    textSize(13).textFont("monospace").textAlign("center");

    // segments: their intersection, and the point of each one nearest to the mouse
    for (const [a, b] of segments) {
        stroke("#4fc3f7").strokeWeight(2).line(a.x, a.y, b.x, b.y);
        closestPointOnSegment(mouse, a, b, closest);
        stroke("#444").strokeWeight(1).line(mouse.x, mouse.y, closest.x, closest.y);
        handle(closest, "#888");
    }

    for (const h of segments.flat()) {
        handle(h, "#4fc3f7");
    }

    if (segmentIntersection(...segments[0], ...segments[1], hit)) {
        noFill().stroke("#ffb74d").strokeWeight(2).circle(hit.x, hit.y, 9);
    }

    const distance = distanceToSegment(mouse, ...segments[0]);
    noStroke().fill("#888");
    text(`distance: ${distance.toFixed(0)} px`, -260, -120);

    // the cloud and its convex hull
    const hull = convexHull(cloud);
    const inside = pointInPolygon(mouse, hull);
    const centroid = polygonCentroid(hull);
    const hullFill = inside ? "#81c78455" : "#81c78522";

    fill(hullFill).stroke("#81c784").strokeWeight(2).polygon(hull);

    for (const p of cloud) {
        const color = hull.includes(p) ? "#81c784" : "#666";
        handle(p, color);
    }

    const area = polygonArea(hull);
    const where = inside ? "inside" : "outside";
    fill("#e57373").circle(centroid.x, centroid.y, 4);
    fill("#888").text(`area ${area.toFixed(0)} px² · ${where}`, 250, -120);

    // circle against rectangle
    const contact = circleRect(mouse, 30, box);
    const boxFill = contact ? "#e5737333" : "#ffffff11";
    const boxStroke = contact ? "#e57373" : "#555";
    fill(boxFill).stroke(boxStroke).strokeWeight(2);
    rect(box.x, box.y, box.width, box.height);
    noFill().stroke("#ffffff33").circle(mouse.x, mouse.y, 30);

    if (contact) {
        const { point, normal, depth } = contact;
        // the normal, 30 px long
        const tipX = point.x + normal.x * 30;
        const tipY = point.y + normal.y * 30;
        stroke("#ffb74d").line(point.x, point.y, tipX, tipY);
        handle(point, "#ffb74d");
        fill("#888").text(`depth ${depth.toFixed(1)}`, 0, -200);
    }
};

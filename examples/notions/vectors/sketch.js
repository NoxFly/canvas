/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Vec2: mutable and chainable (a.add(b) changes a). clone() before a change to keep the original,
// or use the static variants that write into an `out` vector, to allocate nothing per frame.
// Swizzles as in GLSL: v.yx is a new Vec2 with the components swapped. Angles are radians;
// in the Y-up world, rotate() and perp() turn anticlockwise and a × m > 0 when m is anticlockwise of a.
import "@noxfly/canvas/global";

const a = new Vec2(160, 0);
const mouse = new Vec2();
const sum = new Vec2();

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

function arrow(from, to, color, label) {
    stroke(color).fill(color).strokeWeight(2).line(from.x, from.y, to.x, to.y);

    // the head: the direction, rotated by ±150°
    const dir = to.clone().sub(from).setMagnitude(10);
    const left = dir.clone().rotate(toRadians(150)).add(to);
    const right = dir.rotate(toRadians(-150)).add(to);
    noStroke().triangle(to.x, to.y, left.x, left.y, right.x, right.y);

    text(label, to.x + 8, to.y + 8);
}

window.update = dt => {
    a.rotate(0.3 * dt); // radians per second, anticlockwise
};

window.draw = () => {
    const origin = new Vec2();

    mouse.set(mouseX, mouseY); // world coordinates, Y up
    Vec2.add(sum, a, mouse); // static: the result goes into sum

    textFont("monospace").textSize(14).textAlign("left");

    // projection of the mouse vector on a: â (m · â)
    const unitA = a.clone().normalize();
    const projection = unitA.clone().scale(mouse.dot(unitA));
    stroke("#444").lineDash([4, 4]).line(mouse.x, mouse.y, projection.x, projection.y);
    lineDash([]);

    arrow(origin, a, "#4fc3f7", "a");
    arrow(origin, mouse, "#ffb74d", "m");
    arrow(a, sum, "#555", "");
    arrow(origin, sum, "#81c784", "a + m");
    const halfPerp = a.clone().perp().scale(0.5);
    arrow(origin, halfPerp, "#ba68c8", "perp(a) / 2");
    arrow(origin, projection, "#e57373", "projection");
};

window.drawHud = () => {
    const angle = toDegrees(a.angleTo(mouse));
    const lines = [
        `m = ${mouse.clone().round()}   |m| = ${mouse.magnitude.toFixed(1)}`,
        `m.yx = ${mouse.yx.round()}`,
        `a · m = ${a.dot(mouse).toFixed(0)}   a × m = ${a.cross(mouse).toFixed(0)}`,
        `angle(a, m) = ${angle.toFixed(1)}°`,
        `distance(a, m) = ${a.distance(mouse).toFixed(1)}`,
    ];
    noStroke().fill("#ddd").textFont("monospace").textSize(14).textLeading(20).textAlign("left", "top");
    text(lines.join("\n"), 20, 20);
    fill("#888").text("move the mouse", 20, 20 + 5 * 20);
};

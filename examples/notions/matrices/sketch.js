/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Mat3: 2D affine transforms as 3×3 matrices. A scene graph: each node has a local matrix
// (translate × rotate × scale), and its world matrix is parentWorld × local.
// The shapes are unit squares whose corners go through Vec2.transform(world).
// Picking runs backwards: the inverse world matrix brings the mouse into the square's own space,
// where the test is simply |x| ≤ 0.5 and |y| ≤ 0.5. Hover a square.
// The world is Y-up: a positive rotation turns anticlockwise, and the local y axis (green) points up.
import "@noxfly/canvas/global";

const CORNERS = [new Vec2(-0.5, -0.5), new Vec2(0.5, -0.5), new Vec2(0.5, 0.5), new Vec2(-0.5, 0.5)];

function node(name, color, update, children = []) {
    return {
        name,
        color: Color.hex(color),
        update,
        children,
        local: new Mat3(),
        world: new Mat3(),
        inverse: new Mat3(),
    };
}

// each update(local, t) rebuilds the local matrix from the time
const root = node(
    "sun",
    "#ffb74d",
    (m, t) =>
        m
            .identity()
            .rotate(t * 0.3)
            .scale(100),
    [
        node(
            "planet",
            "#4fc3f7",
            (m, t) =>
                m
                    .identity()
                    .rotate(t)
                    .translate(2, 0)
                    .rotate(-t * 2)
                    .scale(0.4),
            [
                node("moon", "#e0e0e0", (m, t) =>
                    m
                        .identity()
                        .rotate(t * 3)
                        .translate(1.4, 0)
                        .scale(0.35),
                ),
            ],
        ),
        node("comet", "#ba68c8", (m, t) =>
            m
                .identity()
                .rotate(-t * 0.7)
                .translate(2.7, 0)
                .scale(0.25, 0.6),
        ),
    ],
);

const nodes = [];

function collect(n) {
    nodes.push(n);
    n.children.forEach(collect);
}

collect(root);

const mouse = new Vec2();
const local = new Vec2();
const corner = new Vec2();
let hovered = null;

function updateWorld(n, parentWorld, t) {
    n.update(n.local, t);
    Mat3.multiply(n.world, parentWorld, n.local); // world = parent × local

    if (Mat3.invert(n.inverse, n.world) === null) {
        n.inverse.identity();
    }

    for (const child of n.children) {
        updateWorld(child, n.world, t);
    }
}

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

window.update = () => {
    updateWorld(root, new Mat3(), time);

    // the topmost square under the mouse, in its own space
    mouse.set(mouseX, mouseY);
    hovered = null;

    for (const n of nodes) {
        Vec2.transform(local, mouse, n.inverse);

        if (abs(local.x) <= 0.5 && abs(local.y) <= 0.5) {
            hovered = n;
        }
    }
};

window.draw = () => {
    for (const n of nodes) {
        const points = [];

        for (const c of CORNERS) {
            const transformed = Vec2.transform(corner, c, n.world);
            points.push(...transformed.toArray());
        }

        if (n === hovered) {
            fill(n.color.clone().lighten(0.2));
            stroke("#fff").strokeWeight(2);
        } else {
            fill(n.color.withAlpha(0.7));
            noStroke();
        }

        polygon(points);

        // the local axes: transformDirection ignores the translation
        const origin = Vec2.transform(new Vec2(), { x: 0, y: 0 }, n.world);
        const ax = new Vec2(0.5, 0).transformDirection(n.world).add(origin);
        const ay = new Vec2(0, 0.5).transformDirection(n.world).add(origin);
        strokeWeight(1.5);
        stroke("#e57373").line(origin.x, origin.y, ax.x, ax.y);
        stroke("#81c784").line(origin.x, origin.y, ay.x, ay.y);
    }
};

// screen space: CSS pixels from the top-left, Y down
window.drawHud = () => {
    noStroke().textSize(13).textFont("monospace").textAlign("left");
    fill("#888");
    text("hover a square: inverse(world) × mouse, then |x|, |y| ≤ 0.5", 16, 28);

    if (!hovered) {
        return;
    }

    const e = hovered.world.elements;
    const f = v => v.toFixed(2).padStart(8);
    fill("#ddd");
    text(`${hovered.name}: world matrix`, 16, 56);
    text(`${f(e[0])} ${f(e[3])} ${f(e[6])}`, 16, 76);
    text(`${f(e[1])} ${f(e[4])} ${f(e[7])}`, 16, 94);
    text(`${f(e[2])} ${f(e[5])} ${f(e[8])}`, 16, 112);
    text(`determinant ${hovered.world.determinant().toFixed(1)} (area scale)`, 16, 136);
    Vec2.transform(local, mouse, hovered.inverse);
    text(`mouse in local space (${local.x.toFixed(2)}, ${local.y.toFixed(2)})`, 16, 156);
};

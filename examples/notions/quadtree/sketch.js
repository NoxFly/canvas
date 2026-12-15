/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Quadtree: a region splits in four once it holds more than `capacity` points,
// so a query only visits the regions that meet the searched area.
// query(rect), queryRadius(x, y, r) and nearest(x, y) around the mouse; forEachNode() draws the tree.
// Click to add points, R to switch between the rectangle and the radius query.
import "@noxfly/canvas/global";

const SIZE = 500;
const RANGE = 120;

// bounds are half-open: [-250, 250)
const bounds = new Rect(-SIZE / 2, -SIZE / 2, SIZE, SIZE);
const tree = new Quadtree(bounds, { capacity: 4 });
const dots = [];
let byRadius = false;

function add(x, y) {
    const dot = { x, y };

    if (tree.insert(x, y, dot)) {
        dots.push(dot);
    }
}

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
    textFont("monospace").textSize(14);

    // clustered: the tree is deeper where the points are dense
    for (let i = 0; i < 300; i++) {
        const x = randomGaussian(-80, 70);
        const y = randomGaussian(-50, 60);
        add(x, y);
    }

    for (let i = 0; i < 100; i++) {
        const x = random(-250, 250);
        const y = random(-250, 250);
        add(x, y);
    }
};

window.click = e => {
    for (let i = 0; i < 20; i++) {
        const x = e.world.x + randomGaussian(0, 20);
        const y = e.world.y + randomGaussian(0, 20);
        add(x, y);
    }
};

window.keyDown = e => {
    if (e.key.toLowerCase() === "r") {
        byRadius = !byRadius;
    }
};

window.draw = () => {
    // the regions, brighter when deeper
    noFill().strokeWeight(1);

    tree.forEachNode(n => {
        if (!n.leaf) {
            return;
        }

        const lightness = 0.12 + n.depth * 0.035;
        stroke(Color.hsl(210, 0.3, lightness)).rect(n.x, n.y, n.width, n.height);
    });

    noStroke().fill("#555");

    for (const d of dots) {
        circle(d.x, d.y, 2);
    }

    // the queries, around the mouse while it is over the canvas
    let found = [];

    if (mouseIsOver) {
        const x = mouseX;
        const y = mouseY;
        const range = Rect.fromCenter({ x, y }, RANGE);
        found = byRadius ? tree.queryRadius(x, y, RANGE / 2) : tree.query(range);
        const nearest = tree.nearest(x, y);

        fill("#ffb74d");

        for (const d of found) {
            circle(d.x, d.y, 3);
        }

        noFill().stroke("#4fc3f7");

        if (byRadius) {
            circle(x, y, RANGE / 2);
        } else {
            rect(range.x, range.y, range.width, range.height);
        }

        if (nearest) {
            stroke("#e57373").line(x, y, nearest.x, nearest.y);
            circle(nearest.x, nearest.y, 6);
        }
    }

    const shape = byRadius ? "circle" : "rectangle";
    noStroke().fill("#ddd").textAlign("center");
    text(`${tree.size} points, ${found.length} in the ${shape} · click to add · R: query`, 0, -SIZE / 2 - 30);
};

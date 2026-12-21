/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// The same shapes in two structures, side by side, and the same box query around the pointer in both:
// - left, an AabbTree (@noxfly/canvas/physics, the broadphase of the physics): one leaf per shape, its box grown by a
//   margin (fat box); a shape that moves inside it costs nothing, out of it its leaf goes in again and the tree turns
//   its nodes to stay shallow (rotations);
// - right, a Quadtree of points: the center of each shape, the whole tree built again when they move, and the query
//   widened by the half size of the largest shape so as to miss none.
// Tested: the candidates of the structure, checked box against box (blue: rejected, orange: found); the query box
// is white.
// M: movement on / off, P, S, L: points, small shapes, large ones (polygons, capsules, chains), alone or mixed.
import { Color, createSketch, Quadtree, Random, Rect } from "@noxfly/canvas";
import { AabbTree } from "@noxfly/canvas/physics";

const SIZE = 360;
const HALF = SIZE / 2;
const GAP = 40;
const LEFT = -(HALF + GAP / 2);
const RIGHT = HALF + GAP / 2;
const QUERY = 90;
const FAMILIES = [
    { key: "p", label: "Points", on: true },
    { key: "s", label: "Small shapes", on: true },
    { key: "l", label: "Large shapes", on: false },
];

const tree = new AabbTree({ margin: 4 });
const quadtree = new Quadtree(new Rect(-HALF, -HALF, SIZE, SIZE), { capacity: 6 });
let items = [];
let moving = true;
/** Half the size of the largest shape: how far the quadtree query must reach past the query box. */
let reach = 0;
const cost = { tree: 0, quadtree: 0, moves: 0, rotations: 0 };
const counters = { tree: null, quadtree: null };

/** A shape: its points around (0, 0) (a closed outline, an open line, or one point), and a radius around them. */
function make(random, family) {
    const item = {
        x: random.float(-HALF + 40, HALF - 40),
        y: random.float(-HALF + 40, HALF - 40),
        angle: random.float(0, Math.PI * 2),
        vx: random.float(-40, 40),
        vy: random.float(-40, 40),
        spin: random.float(-1, 1),
        points: [{ x: 0, y: 0 }],
        radius: 0,
        closed: false,
        box: new Rect(),
        proxy: -1,
    };

    if (family === "s" && random.bool()) {
        item.radius = random.float(3, 6);
    } else if (family === "s") {
        const w = random.float(4, 8);
        const h = random.float(3, 6);
        item.points = [
            { x: -w, y: -h },
            { x: w, y: -h },
            { x: w, y: h },
            { x: -w, y: h },
        ];
        item.closed = true;
    } else if (family === "l") {
        const kind = random.int(0, 2);

        if (kind === 0) {
            // a polygon
            const sides = random.int(5, 8);
            const size = random.float(15, 32);
            item.points = Array.from({ length: sides }, (_, i) => {
                const a = (i / sides) * Math.PI * 2;
                return { x: Math.cos(a) * size, y: Math.sin(a) * size * 0.7 };
            });
            item.closed = true;
        } else if (kind === 1) {
            // a capsule: a segment and a radius
            const length = random.float(20, 45);
            item.points = [
                { x: -length, y: 0 },
                { x: length, y: 0 },
            ];
            item.radius = random.float(4, 7);
        } else {
            // a chain: an open line
            const count = random.int(4, 7);
            item.points = Array.from({ length: count }, (_, i) => ({
                x: (i - (count - 1) / 2) * 22,
                y: random.float(-12, 12),
            }));
        }
    }

    return item;
}

/** The box around the shape where it is now, and the largest half size so far. */
function place(item) {
    const cos = Math.cos(item.angle);
    const sin = Math.sin(item.angle);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const p of item.points) {
        const x = item.x + p.x * cos - p.y * sin;
        const y = item.y + p.x * sin + p.y * cos;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
    }

    const r = item.radius;
    item.box.set(minX - r, minY - r, maxX - minX + 2 * r, maxY - minY + 2 * r);
    const half = Math.max(item.box.width, item.box.height) / 2;
    reach = Math.max(reach, half);
}

function build() {
    const random = new Random(7);
    const counts = { p: 300, s: 200, l: 40 };
    items = [];
    reach = 0;

    for (const family of FAMILIES) {
        // the same seed for a family, whatever the others: a set comes back the same
        const own = new Random(random.int(0, 1e9));

        if (!family.on) {
            continue;
        }

        for (let i = 0; i < counts[family.key]; i++) {
            items.push(make(own, family.key));
        }
    }

    tree.clear();
    quadtree.clear();

    for (const item of items) {
        place(item);
        item.proxy = tree.insert(item.box, item);
        quadtree.insert(item.x, item.y, item);
    }
}

function move(dt) {
    reach = 0;

    for (const item of items) {
        item.x += item.vx * dt;
        item.y += item.vy * dt;
        item.angle += item.spin * dt;
        place(item);
        const { box } = item;

        // bounce on the walls of the panel
        if ((box.x < -HALF && item.vx < 0) || (box.x + box.width > HALF && item.vx > 0)) {
            item.vx = -item.vx;
        }

        if ((box.y < -HALF && item.vy < 0) || (box.y + box.height > HALF && item.vy > 0)) {
            item.vy = -item.vy;
        }
    }

    // the tree follows: only the shapes out of their fat box go in again
    const moves = tree.moves;
    const rotations = tree.rotations;
    let start = performance.now();

    for (const item of items) {
        tree.move(item.proxy, item.box);
    }

    const treeTime = performance.now() - start;
    // the quadtree cannot move a point: it is built again
    start = performance.now();
    quadtree.clear();

    for (const item of items) {
        quadtree.insert(item.x, item.y, item);
    }

    const quadtreeTime = performance.now() - start;
    // smoothed over a few frames
    cost.tree += (treeTime - cost.tree) * 0.1;
    cost.quadtree += (quadtreeTime - cost.quadtree) * 0.1;
    cost.moves = tree.moves - moves;
    cost.rotations = tree.rotations - rotations;
}

/** The query box, in the space of a panel: under the pointer in either panel, or going round when it is away. */
function queryBox(s, time) {
    const pointer = s.input.pointer;
    const world = pointer.world;
    let x = Math.cos(time * 0.4) * 90;
    let y = Math.sin(time * 0.6) * 90;

    if (pointer.over && Math.abs(world.y) < HALF) {
        const local = world.x - (world.x < 0 ? LEFT : RIGHT);

        if (Math.abs(local) < HALF) {
            x = local;
            y = world.y;
        }
    }

    return Rect.fromCenter({ x, y }, QUERY);
}

function overlaps(a, b) {
    return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

function search(area) {
    // the tree: its fat boxes lead to the candidates
    const treeTested = new Set();

    tree.query(area, proxy => {
        treeTested.add(tree.item(proxy));
    });

    const visited = tree.visited;
    // the quadtree: the centers in the area grown by the largest half size
    const wide = new Rect(area.x - reach, area.y - reach, area.width + 2 * reach, area.height + 2 * reach);
    const quadTested = new Set(quadtree.query(wide));
    // a node is opened when it meets the area: 1 for the root, 4 for each inner node opened
    let opened = 1;

    quadtree.forEachNode(n => {
        if (!n.leaf && overlaps(n, wide)) {
            opened += 4;
        }
    });

    const found = new Set(items.filter(item => overlaps(item.box, area)));
    counters.tree = { tested: treeTested, visited };
    counters.quadtree = { tested: quadTested, visited: opened, wide };
    return found;
}

function drawShapes(g, tested, found) {
    for (const item of items) {
        let color = "#5d7286";

        if (found.has(item)) {
            color = "#ffb74d";
        } else if (tested.has(item)) {
            color = "#4fc3f7";
        }

        g.push().translate(item.x, item.y).rotate(item.angle);

        if (item.points.length === 1 && item.radius === 0) {
            g.noStroke().fill(color).circle(0, 0, 1.6);
        } else if (item.points.length === 1) {
            g.noStroke().fill(color).circle(0, 0, item.radius);
        } else if (item.closed) {
            g.noStroke().fill(color).polygon(item.points);
        } else {
            // a capsule is its segment drawn as wide as the shape, a chain a thin line
            const weight = item.radius > 0 ? item.radius * 2 : 2;
            g.noFill().stroke(color).strokeWeight(weight).lineCap("round").polyline(item.points);
        }

        g.pop();
    }
}

function drawPanel(g, x, title, lines) {
    g.noFill()
        .stroke("#2c3a4a")
        .strokeWeight(2)
        .rect(x - HALF, -HALF, SIZE, SIZE, 6);
    g.noStroke().fill("#d6e6f5").textSize(15).textAlign("center", "bottom");
    g.text(title, x, HALF + 30);
    g.fill("#8fa6bd").textSize(12).textAlign("center", "top");

    lines.forEach((line, i) => {
        g.text(line, x, -HALF - 10 - i * 17);
    });
}

/** The HUD buttons, made again at each frame. */
let targets = [];

function contains(rect, x, y) {
    return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

function button(g, pointer, rect, label, on, action) {
    const hover = contains(rect, pointer.x, pointer.y);
    let fill = on ? "#2f6f8f" : "#22313f";

    if (hover) {
        fill = on ? "#3b85a8" : "#2f4a63";
    }

    g.noStroke().fill(fill).rect(rect.x, rect.y, rect.width, rect.height, 6);
    g.fill("#e8f1f8").textSize(13).textAlign("center", "middle");
    g.text(label, rect.x + rect.width / 2, rect.y + rect.height / 2);
    targets.push({ ...rect, action });
}

function toggleFamily(family) {
    // one family at least
    if (family.on && FAMILIES.filter(f => f.on).length === 1) {
        return;
    }

    family.on = !family.on;
    build();
}

build();
let time = 0;
// the counters are ready for the first frame
let found = search(Rect.fromCenter({ x: 0, y: 0 }, QUERY));

const sketch = createSketch({
    background: "#16202b",

    update(dt, s) {
        time += dt;
        s.camera.zoom = Math.min(s.width / (2 * SIZE + GAP + 60), (s.height - 70) / (SIZE + 120), 2);
        s.camera.y = 0;

        if (moving) {
            move(Math.min(dt, 1 / 30));
        } else {
            cost.moves = 0;
            cost.rotations = 0;
        }

        if (s.input.justPressed("m")) {
            moving = !moving;
        }

        for (const family of FAMILIES) {
            if (s.input.justPressed(family.key)) {
                toggleFamily(family);
            }
        }

        found = search(queryBox(s, time));
        const { x, y } = s.input.pointer;
        s.canvas.style.cursor = targets.some(t => contains(t, x, y)) ? "pointer" : "";
    },

    draw(g) {
        const area = queryBox(sketch, time);
        const { tree: t, quadtree: q } = counters;

        // left: the tree, inner nodes brighter near the root, leaves (fat boxes) faint
        g.push().translate(LEFT, 0);
        g.noFill().strokeWeight(1);

        tree.forEachNode(n => {
            const lightness = Math.max(0.25, 0.6 - n.depth * 0.03);
            const color = n.leaf ? "#243444" : Color.hsl(200 + n.depth * 6, 0.55, lightness, 0.55);
            const width = n.maxX - n.minX;
            const height = n.maxY - n.minY;
            g.stroke(color).rect(n.minX, n.minY, width, height);
        });

        drawShapes(g, t.tested, found);
        g.noFill().stroke("#ffffff").strokeWeight(2).rect(area.x, area.y, area.width, area.height);
        g.pop();

        // right: the quadtree, its cells, and the query grown by the largest half size (dashed)
        g.push().translate(RIGHT, 0);
        g.noFill().strokeWeight(1);

        quadtree.forEachNode(n => {
            if (n.leaf) {
                g.stroke(Color.hsl(210, 0.3, 0.18 + n.depth * 0.04)).rect(n.x, n.y, n.width, n.height);
            }
        });

        drawShapes(g, q.tested, found);
        g.noFill().stroke("#ffffff").strokeWeight(2).rect(area.x, area.y, area.width, area.height);
        g.stroke("#4fc3f7").strokeWeight(1).lineDash([6, 5]);
        g.rect(q.wide.x, q.wide.y, q.wide.width, q.wide.height).lineDash([]);
        g.pop();

        const update = moving ? "" : " (still)";
        drawPanel(g, LEFT, "AabbTree (BVH)", [
            `${t.visited} nodes visited · ${t.tested.size} tested · ${found.size} found`,
            `update ${(cost.tree * 1000).toFixed(0)} µs${update} · ${cost.moves} reinserted · ${cost.rotations} rotations`,
            `${tree.count} leaves · height ${tree.height}`,
        ]);
        drawPanel(g, RIGHT, "Quadtree (points)", [
            `${q.visited} nodes visited · ${q.tested.size} tested · ${found.size} found`,
            `update ${(cost.quadtree * 1000).toFixed(0)} µs${update} · built again: ${moving ? items.length : 0} inserts`,
            `query grown by ${reach.toFixed(0)} on each side`,
        ]);
    },

    drawHud(g, s) {
        const pointer = s.input.pointer;
        targets = [];
        let x = 12;
        const y = 12;

        button(g, pointer, { x, y, width: 128, height: 30 }, `M · Movement ${moving ? "on" : "off"}`, moving, () => {
            moving = !moving;
        });

        x += 140;

        for (const family of FAMILIES) {
            const label = `${family.key.toUpperCase()} · ${family.label}`;
            button(g, pointer, { x, y, width: 132, height: 30 }, label, family.on, () => toggleFamily(family));
            x += 140;
        }
    },
});

sketch.input.on("click", e => {
    targets.find(t => contains(t, e.x, e.y))?.action();
});

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Dominoes: a chain that winds down four shelves. Launch the marble: it knocks the first domino over, each one tips
// the next, the last one pushes a ball off the shelf, the ball comes back along a ramp and starts the next row; at the
// bottom, it starts dominoes a third bigger each time.
// - every piece is a dynamic box that turns: its inertia comes from its shape, a domino pivots on its edge;
// - the shelves and the ramps are static boxes, the ramps turned by `rotation`;
// Space or click: launch the marble · R: set it up again
import { createSketch } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld({ capacity: 512 });
createPhysics(world, { gravity: { x: 0, y: -900 } });

/** The shelves, from the top: their height, their ends, and the way the dominoes fall on them. */
const SHELVES = [
    { y: 170, from: -380, to: 230, dir: 1 },
    { y: 50, from: -230, to: 380, dir: -1 },
    { y: -70, from: -380, to: 230, dir: 1 },
    { y: -190, from: -450, to: 450, dir: -1 },
];
const HEIGHT = 40;
const SPACING = 24;
const BALL = 12;
const TILT = 0.35;
const RAMP = 150;
const WOOD = { fill: "#6d4c35", stroke: "#4a3222", lineWidth: 2 };

let dominoes = [];
let marble = null;
let launched = false;

/** An ivory domino standing on `floor`; its line across and its pips are drawn in its own space: they turn with it. */
function domino(x, floor, height) {
    const width = height / 5;
    const pip = height / 25;
    const e = world.spawn({
        x,
        y: floor + height / 2 + 0.2,
        shape: { type: "rect", width, height },
        fill: "#f4efe1",
        stroke: "#2b2b33",
        lineWidth: 1.5,
        body: { friction: 0.6 },
        onDraw(g) {
            g.noStroke().fill("#2b2b33");
            g.rect(-width / 2 + 1, -pip / 2, width - 2, pip);
            g.circle(0, height / 4.5, pip).circle(0, -height / 4.5, pip);
        },
    });
    dominoes.push(e);
}

function shelf(s) {
    const width = s.to - s.from;
    world.spawn({
        ...WOOD,
        x: s.from + width / 2,
        y: s.y - 5,
        shape: { type: "rect", width, height: 10 },
        body: "static",
    });
}

function build() {
    world.clear();
    dominoes = [];
    launched = false;

    SHELVES.forEach((s, i) => {
        shelf(s);

        if (i === SHELVES.length - 1) {
            return;
        }

        const edge = s.dir > 0 ? s.to : s.from;
        const back = s.dir > 0 ? s.from : s.to;
        // the ball at the edge of the shelf, and the dominoes behind it
        world.spawn({
            x: edge - s.dir * 3,
            y: s.y + BALL,
            shape: { type: "circle", radius: BALL },
            fill: "#ef476f",
            stroke: "#9b1d3d",
            lineWidth: 2,
            body: { density: 0.0004, friction: 0.4 },
        });
        const last = edge - s.dir * 33;
        // on the lower shelves, the row starts past the foot of the ramp the ball comes down
        const first = back + s.dir * (i === 0 ? 90 : RAMP * Math.cos(TILT) + 40);

        for (let x = last; s.dir * (x - first) >= 0; x -= s.dir * SPACING) {
            domino(x, s.y, HEIGHT);
        }

        // a ramp past the edge, rising away from the next shelf: the ball lands on it and rolls back
        const next = SHELVES[i + 1];
        const low = edge - s.dir * 15;
        world.spawn({
            ...WOOD,
            x: low + s.dir * (RAMP / 2) * Math.cos(TILT),
            y: next.y - 4 + (RAMP / 2) * Math.sin(TILT),
            rotation: s.dir * TILT,
            shape: { type: "rect", width: RAMP, height: 8 },
            body: "static",
        });
    });

    // the bottom: dominoes a third bigger each time (each one can tip over the next), and walls at the ends
    const bottom = SHELVES[SHELVES.length - 1].y;
    let x = 120;

    for (let height = 32; height < 100; height *= 1.3) {
        domino(x, bottom, height);
        x -= height * 0.85;
    }

    for (const end of [-455, 455]) {
        world.spawn({ ...WOOD, x: end, y: -150, shape: { type: "rect", width: 10, height: 90 }, body: "static" });
    }

    marble = world.spawn({
        x: -360,
        y: 180,
        shape: { type: "circle", radius: 10 },
        fill: "#4cc9f0",
        stroke: "#1b6f8c",
        lineWidth: 2,
        body: { density: 0.004, friction: 0.4 },
    });
}

function launch() {
    if (!launched) {
        launched = true;
        marble.vx = 300;
    }
}

build();

createSketch({
    background: "#1b2330",

    setup(s) {
        s.input.on("click", launch);
    },

    update(dt, s) {
        s.camera.zoom = Math.min(s.width / 960, s.height / 520);
        world.step(dt);

        if (s.input.justPressed("Space")) {
            launch();
        }

        if (s.input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        world.draw(g, alpha);
    },

    drawHud(g, s) {
        const fallen = dominoes.filter(d => Math.abs(d.rotation) > 0.6).length;
        g.noStroke().fill("#e8eef5").textSize(18).textAlign("left", "top");
        g.text(`Dominoes down: ${fallen} / ${dominoes.length}`, 16, 14);
        g.fill("#9fb3c8")
            .textSize(14)
            .textAlign("center", "bottom")
            .text(
                `${s.input.keyLabel("Space")} or click: launch the marble · R: set it up again`,
                s.width / 2,
                s.height - 12,
            );
    },
});

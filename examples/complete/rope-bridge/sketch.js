/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Rope bridge: a bridge of planks over a gorge, made by createChain (wide links pinned end to end by revolute
// joints), held up by ropes from the posts (createRope, its ends on a post and on a plank: they pull the planks up as
// the planks pull them down). Crates fall on it, and from it. Banners blow in the wind (createCloth pinned by one
// side, with `wind`, `drag` and `turbulence`), lanterns hang from ropes. A click drops a crate at the pointer, Space
// turns the wind around, R starts again.
import { createSketch } from "@noxfly/canvas";
import { createChain, createCloth, createPhysics, createRope } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
createPhysics(world, { gravity: { x: 0, y: -900 } });

/** The edges of the gorge, and the height of the deck. */
const LEFT = -260;
const RIGHT = 260;
const DECK = 0;
const PLANKS = 16;
/** The height of the posts the handropes and the lanterns hang from. */
const POST = 150;
const ROCK = "#5b4a3f";
const WOOD = "#b08155";
const HEMP = "#d9c49a";
const WIND = 260;
const COLORS = ["#e9c46a", "#f4a261", "#e76f51", "#8ab17d"];

let clock = 0;
let crates = [];
let banners = [];
let windSide = 1;

function cliff(x0, x1) {
    world.spawn({
        x: (x0 + x1) / 2,
        y: DECK - 200,
        shape: { type: "rect", width: x1 - x0, height: 400 },
        fill: ROCK,
        body: "static",
    });
}

function post(x, height) {
    world.spawn({
        x,
        y: DECK + height / 2,
        shape: { type: "rect", width: 10, height },
        fill: "#7a5b3e",
        body: "static",
        collider: { mask: 0 },
    });
}

function build() {
    world.clear();
    clock = 0;
    crates = [];
    banners = [];
    cliff(LEFT - 300, LEFT);
    cliff(RIGHT, RIGHT + 300);
    post(LEFT - 10, POST);
    post(RIGHT + 10, POST);

    // the deck: a chain of planks, a little longer than the gorge is wide, so it hangs
    const bridge = createChain(world, {
        from: { x: LEFT, y: DECK },
        to: { x: RIGHT, y: DECK },
        length: (RIGHT - LEFT) * 1.04,
        links: PLANKS,
        thickness: 8,
        fill: WOOD,
        stroke: "#6e4d30",
        lineWidth: 1,
        body: { friction: 0.8 },
    });

    // the handropes: from the top of each post to planks of its half, taut: they hold the deck up
    for (const i of [2, 5]) {
        const rope = { thickness: 2, stroke: HEMP };
        createRope(world, { from: { x: LEFT - 10, y: POST }, to: bridge.links[i], ...rope });
        createRope(world, { from: { x: RIGHT + 10, y: POST }, to: bridge.links[PLANKS - 1 - i], ...rope });
    }

    // banners on tall poles, pinned by the side of the pole
    for (const [x, color] of [
        [LEFT - 200, "#c1121f"],
        [RIGHT + 80, "#277da1"],
    ]) {
        post(x, 260);
        const banner = createCloth(world, {
            x: x + 55,
            y: DECK + 215,
            columns: 12,
            rows: 7,
            spacing: 9,
            pin: "left",
            fill: color,
            wind: { x: WIND, y: 0 },
            drag: 4,
            turbulence: 0.6,
        });
        banners.push(banner);
    }

    // lanterns, hung by their top from an arm out of each post, on a rope a little longer than the gap: it bends
    for (const [post, side] of [
        [LEFT - 10, -1],
        [RIGHT + 10, 1],
    ]) {
        const x = post + side * 24;
        world.spawn({
            x: post + side * 12,
            y: POST - 3,
            shape: { type: "rect", width: 24, height: 4 },
            fill: "#7a5b3e",
            body: "static",
            collider: { mask: 0 },
        });
        const lantern = world.spawn({
            x: x + side * 8,
            y: POST - 50,
            shape: { type: "rect", width: 14, height: 18 },
            fill: "#ffd166",
            body: { density: 0.002 },
        });
        const to = { body: lantern, anchor: { x: lantern.x, y: lantern.y + 9 } };
        createRope(world, { from: { x, y: POST - 5 }, to, length: 48, thickness: 2, stroke: HEMP });
    }
}

function dropCrate(x, y) {
    const size = 18 + Math.random() * 18;
    const crate = world.spawn({
        x,
        y,
        rotation: Math.random() * Math.PI,
        shape: { type: "rect", width: size, height: size },
        fill: COLORS[crates.length % COLORS.length],
        body: { friction: 0.7 },
    });
    crates.push(crate);
}

build();

createSketch({
    background: "#9cc9e6",

    update(dt, s) {
        const { input } = s;
        world.step(dt);
        clock += dt;
        s.camera.zoom = Math.min(s.width / 1040, s.height / 560, 2);
        s.camera.y = 40;

        // a crate every 1.5 s over the gorge
        if (Math.floor(clock / 1.5) !== Math.floor((clock - dt) / 1.5)) {
            dropCrate(LEFT + 60 + Math.random() * (RIGHT - LEFT - 120), DECK + 300);
        }

        if (input.justPressed("Mouse0")) {
            dropCrate(input.pointer.world.x, input.pointer.world.y);
        }

        if (input.justPressed("Space")) {
            windSide = -windSide;

            for (const banner of banners) {
                banner.wind = { x: windSide * WIND, y: 0 };
            }
        }

        // the crates that fell into the gorge go
        crates = crates.filter(crate => {
            const gone = crate.y < DECK - 400;

            if (gone) {
                crate.destroy();
            }

            return !gone;
        });

        if (input.justPressed("r")) {
            build();
        }
    },

    draw(g, alpha) {
        world.draw(g, alpha);
    },

    drawHud(g) {
        g.noStroke().fill("#0d1b2a").textSize(13).textAlign("left", "top");
        g.text(`click: a crate · Space: the wind turns (${windSide > 0 ? "→" : "←"}) · R: again`, 12, 12);
    },
});

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Scene flow: a small village made of scenes. The menu leads to the outdoors; walking into the door of a house goes() to the scene of
// its inside, and leaving it goes() back to the outdoors, in front of the door we came from (the params carry which house). P pushes
// a pause over the scene, which stays drawn and frozen. A badge outside of the scenes (drawn by the sketch) tells where we are.
// The outdoors preloads a file, so the first visit shows the loading screen of the manager. Arrows to walk, P to pause.
import { createSketch } from "@noxfly/canvas";
import { registerLoader } from "@noxfly/canvas/assets";
import { createSceneManager, defineScene, dip } from "@noxfly/canvas/scene";
import { gait, human } from "../../shared/characters.js";

const circle = radius => ({ type: "circle", radius });
const rect = (width, height) => ({ type: "rect", width, height });
const polygon = (...points) => ({ type: "polygon", points: points.map(([x, y]) => ({ x, y })) });

// a file that takes a while to load, once: it stands for a big map
registerLoader("slow", ["slow"], context => new Promise(resolve => setTimeout(() => resolve(context.url), 1100)));

const SCALE = 0.55;
const SPEED = 95;
const HOUSES = {
    lena: { name: "Lena's house", x: -105, wall: "#e76f51", roof: "#9d2d1b", door: "#5c3a21" },
    orion: { name: "Orion's house", x: 105, wall: "#4895ef", roof: "#2a4d8f", door: "#2b2d42" },
};
const BASE = 20;
const OUTDOORS = { minX: -190, maxX: 190, minY: -130, maxY: 118 };
const INDOORS = { minX: -128, maxX: 128, minY: -86, maxY: 90 };

/** Where we are, for the badge: the scenes set it when they are created. */
let place = "Menu";

// ── the village ──────────────────────────────────────────────────────────────

/** A tree: a trunk and a crown, drawn in front of what is behind it (the layer is the opposite of the base). */
function tree(world, x, base, size = 1) {
    const layer = -base;
    world.spawn({ x, y: base + 7 * size, layer, shape: rect(8 * size, 14 * size), fill: "#6b4423" });
    world.spawn({ x, y: base + 28 * size, layer, shape: circle(17 * size), fill: "#2f9e44" });
    world.spawn({ x: x - 7 * size, y: base + 22 * size, layer, shape: circle(11 * size), fill: "#37b24d" });
    return { x0: x - 5 * size, x1: x + 5 * size, y0: base, y1: base + 8 * size };
}

/** A house seen from the front: walls, a roof, a door and two windows. Returns what blocks the way, with a gap at the door. */
function house(world, spec) {
    const { x, wall, roof, door } = spec;
    const layer = -BASE;
    world.spawn({ x, y: BASE + 28, layer, shape: rect(96, 56), fill: wall, stroke: "#00000033", lineWidth: 1.5 });
    world.spawn({ x, y: BASE + 70, layer, shape: polygon([-60, -14], [60, -14], [42, 14], [-42, 14]), fill: roof });
    world.spawn({ x: x + 30, y: BASE + 80, layer, shape: rect(10, 20), fill: "#8d6e63" });
    world.spawn({ x, y: BASE + 13, layer: layer + 1, shape: rect(18, 26), fill: door });
    world.spawn({ x: x + 5, y: BASE + 11, layer: layer + 2, shape: circle(1.4), fill: "#ffd43b" });

    for (const dx of [-32, 32]) {
        world.spawn({
            x: x + dx,
            y: BASE + 34,
            layer: layer + 1,
            shape: rect(18, 18),
            fill: "#a5d8ff",
            stroke: "#f1f3f5",
            lineWidth: 3,
        });
    }

    return { x0: x - 48, x1: x + 48, y0: BASE, y1: BASE + 56, gap: x };
}

/** The outdoors, shared by the menu and the village scene: grass, paths, the houses, trees and flowers. */
function village(world) {
    world.spawn({ layer: -100, shape: rect(900, 700), fill: "#69b34c" });
    world.spawn({ y: 4, layer: -90, shape: rect(280, 26), fill: "#d9b779" });
    world.spawn({ y: -60, layer: -90, shape: rect(26, 140), fill: "#d9b779" });
    const obstacles = Object.values(HOUSES).map(spec => house(world, spec));

    for (const [x, base, size] of [
        [-170, 60, 1.1],
        [-40, 80, 0.9],
        [30, 70, 1],
        [170, 90, 1.1],
        [-150, -80, 1],
        [150, -70, 1.2],
        [-80, -110, 0.9],
        [90, -110, 1],
    ]) {
        obstacles.push(tree(world, x, base, size));
    }

    for (let i = 0; i < 26; i++) {
        const x = -180 + ((i * 71) % 360);
        const y = -120 + ((i * 47) % 130);

        if (Math.abs(x) > 20 && y < -10) {
            world.spawn({ x, y, layer: -80, shape: circle(2.6), fill: ["#ff8787", "#ffd43b", "#f8f9fa"][i % 3] });
        }
    }

    return obstacles;
}

// ── the inside of the houses ─────────────────────────────────────────────────

const FURNITURE = {
    lena: [
        { x: -90, y: 50, w: 56, h: 76, fill: "#f8c8dc", note: "bed" },
        { x: -90, y: 76, w: 56, h: 18, fill: "#ffffff", solid: false },
        { x: 70, y: 14, w: 68, h: 36, fill: "#b07a3b", note: "table" },
        { x: 70, y: 46, w: 20, h: 16, fill: "#8d5524", solid: false },
        { x: -100, y: -26, w: 36, h: 30, fill: "#495057", note: "stove" },
        { x: 112, y: 72, w: 20, h: 20, fill: "#2f9e44", round: true },
    ],
    orion: [
        { x: -66, y: 74, w: 80, h: 30, fill: "#6b4423", note: "shelf" },
        { x: 66, y: 74, w: 80, h: 30, fill: "#6b4423", note: "shelf" },
        { x: 0, y: 24, w: 84, h: 34, fill: "#a1662f", note: "desk" },
        { x: 0, y: -2, w: 22, h: 16, fill: "#7f5539", solid: false },
        { x: 100, y: -30, w: 28, h: 28, fill: "#74c0fc", round: true },
        { x: -105, y: -50, w: 30, h: 30, fill: "#f08c00", round: true },
    ],
};

function room(world, id) {
    const spec = HOUSES[id];
    world.spawn({ layer: -100, shape: rect(900, 700), fill: "#241b2f" });
    world.spawn({ y: 0, layer: -95, shape: rect(280, 180), fill: id === "lena" ? "#d9a566" : "#9c7a54" });
    world.spawn({ y: 111, layer: -94, shape: rect(280, 44), fill: spec.wall, stroke: "#00000033", lineWidth: 2 });

    for (const dx of [-70, 70]) {
        world.spawn({
            x: dx,
            y: 114,
            layer: -93,
            shape: rect(30, 24),
            fill: "#a5d8ff",
            stroke: "#f1f3f5",
            lineWidth: 3,
        });
    }

    world.spawn({
        y: -30,
        layer: -92,
        shape: id === "lena" ? circle(38) : rect(130, 56),
        fill: id === "lena" ? "#c1121f88" : "#1971c2aa",
    });
    world.spawn({ y: -91, layer: -92, shape: rect(34, 8), fill: spec.door });
    world.spawn({ y: -86, layer: -91, shape: rect(40, 4), fill: "#ffd43b66" });
    const obstacles = [];

    for (const item of FURNITURE[id]) {
        const shape = item.round ? circle(item.w / 2) : rect(item.w, item.h);
        world.spawn({
            x: item.x,
            y: item.y,
            layer: -Math.round(item.y - item.h / 2),
            shape,
            fill: item.fill,
            stroke: "#00000044",
            lineWidth: 1.5,
        });

        if (item.solid !== false) {
            obstacles.push({
                x0: item.x - item.w / 2,
                x1: item.x + item.w / 2,
                y0: item.y - item.h / 2,
                y1: item.y + item.h / 2,
            });
        }
    }

    return obstacles;
}

// ── the walker ───────────────────────────────────────────────────────────────

/** The human of the examples, as a small walker: its position is where its feet are. */
function spawnWalker(scene, x, y) {
    const actor = scene.spawn(human, { x, y: y + 35 * SCALE, scale: SCALE });
    const names = ["legL", "legR", "armL", "armR"];
    return {
        actor,
        x,
        y,
        phase: 0,
        facing: 1,
        parts: Object.fromEntries(names.map(name => [name, actor.part(name)])),
    };
}

function blocked(x, y, obstacles) {
    return obstacles.some(o => {
        const inside = x > o.x0 - 5 && x < o.x1 + 5 && y > o.y0 && y < o.y1;
        const gap = o.gap !== undefined && Math.abs(x - o.gap) < 9 && y < o.y0 + 8;
        return inside && !gap;
    });
}

/** Walks with the arrows (or WASD by position), against the obstacles and the bounds, and plays the walk. */
function walk(walker, dt, input, obstacles, bounds) {
    const dx =
        Number(input.isDown("KeyD") || input.isDown("ArrowRight"))
        - Number(input.isDown("KeyA") || input.isDown("ArrowLeft"));
    const dy =
        Number(input.isDown("KeyW") || input.isDown("ArrowUp"))
        - Number(input.isDown("KeyS") || input.isDown("ArrowDown"));
    const length = Math.hypot(dx, dy) || 1;
    const nextX = Math.max(bounds.minX, Math.min(bounds.maxX, walker.x + (dx / length) * SPEED * dt));
    const nextY = Math.max(bounds.minY, Math.min(bounds.maxY, walker.y + (dy / length) * SPEED * dt));

    if (!blocked(nextX, walker.y, obstacles)) {
        walker.x = nextX;
    }

    if (!blocked(walker.x, nextY, obstacles)) {
        walker.y = nextY;
    }

    const moving = dx !== 0 || dy !== 0;

    if (dx !== 0) {
        walker.facing = dx;
    }

    walker.phase += dt * (moving ? 11 : 0);
    const { parts } = walker;
    const step = moving ? 1 : 0;
    parts.legL.local.rotation = gait(walker.phase) * 0.6 * step;
    parts.legR.local.rotation = gait(walker.phase + Math.PI) * 0.6 * step;
    parts.armL.local.rotation = -gait(walker.phase) * 0.5 * step;
    parts.armR.local.rotation = -gait(walker.phase + Math.PI) * 0.5 * step;
    walker.actor.scaleX = SCALE * walker.facing;
    walker.actor.teleport(walker.x, walker.y + 35 * SCALE);
    // the lower on the screen, the more in front
    walker.actor.layer = Math.round(-walker.y);
}

function text(g, sketch, content, size, y, fill = "#ffffff") {
    g.noStroke().fill(fill).textSize(size).textAlign("center", "middle");
    g.text(content, sketch.width / 2, sketch.height * y);
}

// ── the scenes ───────────────────────────────────────────────────────────────

const menu = defineScene({
    create(scene) {
        place = "Menu";
        village(scene.world);
        scene.world.spawn({ layer: 1000, shape: rect(900, 700), fill: "#0b132bb8" });
    },
    update(_dt, scene) {
        const { input } = scene.sketch;

        if (input.justPressed("Space") || input.justPressed("Mouse0")) {
            flow.go("outdoors", { transition: dip(0.6, "#0b132b") });
        }
    },
    drawHud(g, _scene, sketch) {
        text(g, sketch, "LITTLE VILLAGE", Math.min(54, sketch.width / 10), 0.2);
        text(g, sketch, "click or space to start", 20, 0.86, "#ffd43b");
    },
});

const outdoors = defineScene({
    preload: { map: "village.slow" },
    create(scene, _assets, params) {
        place = "Outdoors";
        obstacles = village(scene.world);
        const from = params?.from ? HOUSES[params.from] : null;
        walker = from ? spawnWalker(scene, from.x, BASE - 6) : spawnWalker(scene, 0, -100);
    },
    update(dt, scene) {
        const { input } = scene.sketch;
        walk(walker, dt, input, obstacles, OUTDOORS);

        // the door of a house: walking into it
        for (const [id, spec] of Object.entries(HOUSES)) {
            if (walker.y >= BASE + 4 && Math.abs(walker.x - spec.x) < 9) {
                flow.go("house", { transition: dip(0.5), params: { id } });
                return;
            }
        }

        if (input.justPressed("p")) {
            flow.push("pause");
        }
    },
    drawHud(g, _scene, sketch) {
        hint(g, sketch, "walk into a door to go inside");
    },
});

const inside = defineScene({
    create(scene, _assets, params) {
        const id = params?.id ?? "lena";
        currentHouse = id;
        place = HOUSES[id].name;
        obstacles = room(scene.world, id);
        walker = spawnWalker(scene, 0, -70);
    },
    update(dt, scene) {
        const { input } = scene.sketch;
        walk(walker, dt, input, obstacles, INDOORS);

        // the way out: the bottom of the room, at the door
        if (walker.y < INDOORS.minY + 2 && Math.abs(walker.x) < 18) {
            flow.go("outdoors", { transition: dip(0.5), params: { from: currentHouse } });
            return;
        }

        if (input.justPressed("p")) {
            flow.push("pause");
        }
    },
    drawHud(g, _scene, sketch) {
        hint(g, sketch, "the door is at the bottom of the room");
    },
});

const pause = defineScene({
    update(_dt, scene) {
        const { input } = scene.sketch;

        if (input.justPressed("p")) {
            flow.pop();
        } else if (input.justPressed("m")) {
            flow.go("menu", { transition: dip(0.5) });
        }
    },
    drawHud(g, _scene, sketch) {
        g.noStroke().fill("#000000").alpha(0.55).rect(0, 0, sketch.width, sketch.height);
        g.alpha(1);
        text(g, sketch, "PAUSED", 46, 0.4);
        text(g, sketch, "P: resume · M: menu", 18, 0.54, "#ffd43b");
    },
});

let obstacles = [];
let walker = null;
let currentHouse = "lena";

function hint(g, sketch, content) {
    const { input } = sketch;
    const keys = `${input.keyLabel("KeyW")} ${input.keyLabel("KeyA")} ${input.keyLabel("KeyS")} ${input.keyLabel("KeyD")} or arrows: walk · P: pause`;
    g.noStroke().fill("#ffffff").alpha(0.85).textSize(13).textAlign("center", "bottom");
    g.text(`${content} · ${keys}`, sketch.width / 2, sketch.height - 12);
    g.alpha(1);
}

const flow = createSceneManager({
    scenes: { menu, outdoors, house: inside, pause },
    start: "menu",
    loading: { text: "Loading the map", minTime: 0.3 },
});

createSketch({
    background: "#000000",
    plugins: [flow],

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 420, s.height / 310, 2.8);
        s.camera.y = 0;
    },

    // outside of the scenes: it stays whatever scene is shown
    drawHud(g) {
        const label = flow.stack.length > 1 ? `${place} · paused` : place;
        g.textSize(15).textAlign("left", "middle");
        g.noStroke()
            .fill("#000000")
            .alpha(0.55)
            .rect(12, 12, g.textWidth(label) + 32, 32, 16);
        g.alpha(1).fill("#ffffff").text(label, 28, 29);
    },
});

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Night garden: filters and blend modes set on entities and actors (spawn({ filter, blend, opacity }), entity.filter),
// each one at the least cost. The trees far away share one blur object and one layer of drawing: one layer for all of
// them. The knight casts one drop shadow (the whole actor in a layer), the ghost is blended in screen at a breathing
// opacity (one layer: its eyes do not show the body through them), the fireflies add up their light (no layer), the
// stained glass multiplies the light of the chapel (no layer). Under the pointer, an actor gets an outline; a click
// makes it flash (brightness, a color filter in the same layer). The corner shows the layers and passes of the frame.
import { createSketch, Gradient, Random } from "@noxfly/canvas";
import { blur, brightness, dropShadow, glow, outline } from "@noxfly/canvas/filters";
import { interaction } from "@noxfly/canvas/interaction";
import { createScene } from "@noxfly/canvas/scene";
import { circle, gait, knight, polygon, rect } from "../../shared/characters.js";

const GROUND = -130;
const random = new Random(5);
const scene = createScene();
const { world } = scene;
const ix = interaction(world);

// ── the sky, the moon, the stars ─────────────────────────────────────────

const sky = new Gradient(
    "linear",
    [0, -260, 0, 260],
    [
        [0, "#24375a"],
        [0.45, "#101a33"],
        [1, "#05070f"],
    ],
);
world.spawn({ shape: rect(2400, 1400), fill: sky, layer: -40 });
world.spawn({
    x: 300,
    y: 165,
    shape: circle(26),
    fill: "#f5f1d6",
    filter: glow({ color: "#fff6c8", radius: 18, strength: 1 }),
    layer: -38,
});

const stars = Array.from({ length: 80 }, () =>
    world.spawn({
        x: random.float(-480, 480),
        y: random.float(-20, 260),
        shape: circle(random.float(0.6, 1.5)),
        fill: "#ffffff",
        alpha: random.float(0.3, 0.9),
        blend: "add",
        layer: -39,
    }),
);

// ── far away: trees blurred by one filter object, on a layer of drawing of their own: one layer ──

const farBlur = blur(2.5);

for (let i = 0; i < 15; i++) {
    const x = -430 + i * 62 + random.float(-18, 18);
    const height = random.float(70, 120);
    const tree = world.spawn({
        x,
        y: GROUND + 40,
        shape: rect(6, height * 0.5),
        fill: "#1d3550",
        filter: farBlur,
        layer: -30,
    });

    for (let k = 0; k < 3; k++) {
        const size = height * (0.32 - k * 0.07);
        world.spawn({
            parent: tree,
            x: random.float(-6, 6),
            y: height * (0.2 + k * 0.2),
            shape: circle(size),
            fill: k === 2 ? "#2f5578" : "#264868",
        });
    }
}

world.spawn({
    y: GROUND,
    shape: polygon(
        [-500, 0],
        [-500, 40],
        [-380, 70],
        [-250, 52],
        [-120, 78],
        [0, 58],
        [140, 82],
        [280, 60],
        [400, 76],
        [500, 50],
        [500, 0],
    ),
    fill: "#152840",
    layer: -25,
});
world.spawn({
    y: GROUND - 70,
    shape: rect(1200, 140),
    fill: new Gradient(
        "linear",
        [0, 70, 0, -70],
        [
            [0, "#1c3a2a"],
            [1, "#08130d"],
        ],
    ),
    layer: -10,
});

// ── the chapel: stained glass that multiplies the light inside (no layer) ──

const CHAPEL = 255;
world.spawn({ x: CHAPEL, y: GROUND + 70, shape: rect(150, 140), fill: "#33384a", layer: -6 });
world.spawn({ x: CHAPEL, y: GROUND + 140, shape: polygon([-90, 0], [90, 0], [0, 70]), fill: "#262a38", layer: -6 });
world.spawn({ x: CHAPEL, y: GROUND + 225, shape: rect(4, 24), fill: "#3d4257", layer: -6 });
world.spawn({ x: CHAPEL, y: GROUND + 228, shape: rect(14, 4), fill: "#3d4257", layer: -6 });
world.spawn({ x: CHAPEL, y: GROUND + 82, shape: rect(60, 90), fill: "#ffe9a8", layer: -5 });
world.spawn({ x: CHAPEL, y: GROUND + 127, shape: circle(30), fill: "#ffe9a8", layer: -5 });

const GLASS = ["#d7263d", "#1b98e0", "#f4a259", "#3ddc97", "#9b5de5", "#f15bb5"];

for (let column = 0; column < 3; column++) {
    for (let row = 0; row < 4; row++) {
        world.spawn({
            x: CHAPEL - 20 + column * 20,
            y: GROUND + 48 + row * 23,
            shape: rect(20, 23),
            fill: GLASS[(column + row * 2) % GLASS.length],
            blend: "multiply",
            layer: -4,
        });
    }
}

world.spawn({ x: CHAPEL, y: GROUND + 132, shape: circle(28), fill: "#9b5de5", blend: "multiply", layer: -4 });

for (const x of [-10, 10]) {
    world.spawn({ x: CHAPEL + x, y: GROUND + 100, shape: rect(2, 110), fill: "#1a1c26", layer: -3 });
}

for (let row = 1; row < 4; row++) {
    world.spawn({ x: CHAPEL, y: GROUND + 37 + row * 23, shape: rect(60, 2), fill: "#1a1c26", layer: -3 });
}

// the light of the window on the grass, added to it
world.spawn({
    x: CHAPEL,
    y: GROUND - 16,
    shape: rect(240, 40),
    fill: new Gradient(
        "radial",
        // the gradients of the shapes of a World are laid in the world
        [CHAPEL, GROUND + 4, 0, CHAPEL, GROUND + 4, 120],
        [
            [0, "#ffd36b55"],
            [1, "#ffd36b00"],
        ],
    ),
    blend: "add",
    layer: -9,
});

// ── flowers in front: plain entities, drawn as they are ──────────────────

const PETALS = ["#f7c6d9", "#e9e3ff", "#ffd6a5", "#cdeaff"];

for (let i = 0; i < 16; i++) {
    const x = -390 + i * 52 + random.float(-14, 14);
    const height = random.float(18, 34);
    const stem = world.spawn({
        x,
        y: GROUND - 40 - random.float(0, 40),
        shape: rect(2, height),
        fill: "#2f5d3a",
        layer: 8,
    });
    const petals = PETALS[i % PETALS.length];

    for (let k = 0; k < 5; k++) {
        const angle = (k / 5) * Math.PI * 2;
        world.spawn({
            parent: stem,
            x: Math.cos(angle) * 4,
            y: height / 2 + Math.sin(angle) * 4,
            shape: circle(3.4),
            fill: petals,
        });
    }

    world.spawn({ parent: stem, y: height / 2, shape: circle(2.2), fill: "#ffd166", layer: 1 });
}

// ── the knight: one drop shadow for the whole actor ──────────────────────

const shadow = dropShadow({ x: -7, y: -4, blur: 6, color: "#000000b0" });
const hero = scene.spawn(knight, { name: "knight", x: -60, y: GROUND + 35, filter: shadow });

// ── the ghost: screen, an opacity that breathes, one layer ───────────────

const ghost = scene.actor("ghost", {
    x: -270,
    y: 30,
    blend: "screen",
    opacity: 0.6,
    shape: circle(24),
    fill: "#bfe3ff",
    parts: {
        tail: {
            y: -20,
            layer: -1,
            shape: polygon([-24, 14], [24, 14], [22, -10], [12, -2], [4, -14], [-6, -4], [-14, -14], [-24, -4]),
            fill: "#bfe3ff",
        },
        eyeL: { x: -8, y: 4, shape: circle(4.5), fill: "#1f3b66", layer: 1 },
        eyeR: { x: 8, y: 4, shape: circle(4.5), fill: "#1f3b66", layer: 1 },
        mouth: { y: -8, shape: circle(3), fill: "#1f3b66", layer: 1 },
    },
});

// ── the fireflies: their light adds up (no layer) ────────────────────────

const fireflies = Array.from({ length: 60 }, () => {
    const fly = world.spawn({
        x: random.float(-380, 380),
        y: random.float(GROUND + 5, 60),
        shape: circle(1.8),
        fill: "#f4ffb0",
        blend: "add",
        layer: 5,
    });
    world.spawn({ parent: fly, shape: circle(7), fill: "#c8ff6a", alpha: 0.1, layer: -2 });
    world.spawn({ parent: fly, shape: circle(4), fill: "#d8ff80", alpha: 0.22, layer: -1 });
    return { fly, phase: random.float(0, 100), speed: random.float(0.3, 0.8) };
});

// ── an outline under the pointer, a flash on a click: one set of filters per look, made once ──

/** The filters of an actor in each of its looks: the identity of the filters is kept from frame to frame. */
function looks(base) {
    const line = outline({ width: 2, color: "#fff3b0" });
    const flash = brightness(1);
    const own = base ? [base] : [];
    return {
        flash,
        idle: base ?? null,
        hover: [line, ...own],
        flashed: [flash, ...own],
        flashedHover: [flash, line, ...own],
    };
}

const actors = [
    { actor: hero, look: looks(shadow), hovered: false, flash: 0 },
    { actor: ghost, look: looks(null), hovered: false, flash: 0 },
];

for (const entry of actors) {
    ix.interactive(entry.actor, { cursor: "pointer" });

    ix.on(entry.actor, "pointerenter", () => {
        entry.hovered = true;
    });

    ix.on(entry.actor, "pointerleave", () => {
        entry.hovered = false;
    });

    ix.on(entry.actor, "click", () => {
        entry.flash = 1;
    });
}

/** The filters of an actor now: its look, the brightness of its flash fading. */
function restyle(entry) {
    const { look } = entry;
    look.flash.uniforms.uAmount = 1 + 1.6 * entry.flash;

    if (entry.flash > 0) {
        entry.actor.filter = entry.hovered ? look.flashedHover : look.flashed;
    } else {
        entry.actor.filter = entry.hovered ? look.hover : look.idle;
    }
}

// ── the walk of the knight ───────────────────────────────────────────────

let facing = 1;
const limbs = ["legL", "legR", "armL", "armR"].map(name => hero.part(name));

createSketch({
    background: "#05070f",
    plugins: [scene, ix],

    update(dt, s) {
        s.camera.zoom = Math.min(s.width / 820, s.height / 470);
        const t = world.time;

        // the knight walks along the path and turns back at its ends
        hero.x += facing * 38 * dt;

        if ((facing > 0 && hero.x > 120) || (facing < 0 && hero.x < -170)) {
            facing = -facing;
            hero.scaleX = facing;
        }

        limbs.forEach((limb, i) => {
            const swing = gait(t * 5 + (i % 2) * Math.PI);
            limb.local.rotation = i < 2 ? swing * 0.5 : -swing * 0.4;
        });

        // the ghost floats and breathes
        ghost.y = 30 + Math.sin(t * 1.3) * 14;
        ghost.x = -270 + Math.sin(t * 0.6) * 30;
        ghost.opacity = 0.55 + 0.25 * Math.sin(t * 2.1);

        for (const { fly, phase, speed } of fireflies) {
            fly.x += Math.cos(t * speed + phase) * 14 * dt;
            fly.y += Math.sin(t * speed * 1.3 + phase * 2) * 10 * dt;
            fly.alpha = 0.55 + 0.45 * Math.sin(t * 3 * speed + phase);
        }

        stars.forEach((star, i) => {
            star.alpha = 0.5 + 0.4 * Math.sin(t * (0.5 + (i % 7) * 0.2) + i);
        });

        for (const entry of actors) {
            entry.flash = Math.max(0, entry.flash - dt * 2.5);
            restyle(entry);
        }
    },

    drawHud(g) {
        // what the world drew in this frame, before the HUD
        const stats = g.renderer.stats ?? { layers: 0, passes: 0 };
        const renderer = g.renderer.kind === "webgl" ? "WebGL2" : "Canvas2D";
        g.noStroke().fill("#000a").rect(10, 10, 290, 50, 6);
        g.fill("#e8eefc").textSize(13).textAlign("left", "top").textFont("monospace");
        g.text(`${renderer} · layers ${stats.layers} · passes ${stats.passes}`, 20, 18);
        g.fill("#9fb0cc").text("hover: outline · click: flash", 20, 38);
    },
});

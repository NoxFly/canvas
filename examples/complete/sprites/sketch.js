/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Sprites: a meadow made of pixel art drawn at startup (no file to load) and cut into named frames. The slimes
// hop with a SpriteAnimation whose frames last as long as they need (a long rest, a quick launch): they only
// move while they are in the air. They collect the spinning coins, trees and bushes are sorted by depth with the
// slimes, and the torches flicker. Every sprite is one image rectangle: the WebGL renderer sends them all in a
// few draw calls. The tint multiplies the colors of a frame (the slimes are drawn pale for it), in both renderers.
// A keeper walks the meadow: a SpriteAnimator picks idle, run, jump or hit from what the game tells it, and a
// slime in the air that touches it makes it hurt (and tints it).
// arrows / ZQSD (by position): walk · space: jump · click: more slimes · T: tint on / off · S: smoothing on / off
import {
    Color,
    createSketch,
    loadImage,
    Rect,
    random,
    SpriteAnimation,
    SpriteAnimator,
    SpriteSheet,
} from "@noxfly/canvas";
import { createWorld, Shape, Sprite, Transform, Velocity } from "@noxfly/canvas/world";
import { makeCharacterSheet } from "../../shared/sheets.js";

/** Size of one pixel of the art, on screen. */
const PIXEL = 4;
const TINTS = ["#ffffff", "#ff8fa3", "#ffd166", "#7be0a4", "#7fb2ff", "#d49bff"];

// ── pixel art ──────────────────────────────────────────────────────────────────────────────────────

const PALETTE = {
    o: "#1d3b26",
    G: "#8fe07a",
    g: "#56b052",
    d: "#2f8244",
    b: "#a8703f",
    B: "#6e452a",
    k: "#8d98a6",
    K: "#c3ccd6",
    r: "#e8453c",
    y: "#ffd84a",
    u: "#5b8def",
    w: "#ffffff",
};

const ART = {
    tree: [
        "....oooooo....",
        "..ooGGGGggoo..",
        ".oGGGggggggdo.",
        "oGGGgggggggddo",
        "oGGgggggggdddo",
        "oGggggggggdddo",
        "oggggggggddddo",
        ".oggggggdddddo",
        ".oogggdddddoo.",
        "..oodddddooo..",
        "....oobboo....",
        ".....obbo.....",
        ".....obBo.....",
        ".....obBo.....",
        "....oobBoo....",
        "...ooobBooo...",
    ],
    bush: [
        "....oooo....",
        "..ooGGggoo..",
        ".oGGgggggdo.",
        "oGgggggggddo",
        "ogggggggdddo",
        "ogggggdddddo",
        ".oodddddddoo",
        "...oooooooo.",
    ],
    rock: ["...oooo...", "..oKKkko..", ".oKKkkkko.", "oKkkkkkkko", "okkkkkkkko", "okkkkkoooo", ".oooooo..."],
    tuft: ["d..d..d", "dd.dd.d", ".ddddd."],
    post: [".kkkk.", "kKKKKk", ".kbbk.", "..bB..", "..bB..", "..bB..", "..bB..", "..bB..", ".oBBBo"],
};

const FLOWERS = {
    flowerRed: { ...PALETTE, p: "#e8453c" },
    flowerBlue: { ...PALETTE, p: "#5b8def" },
    flowerPink: { ...PALETTE, p: "#ff8fcf" },
};
const FLOWER = ["..ppp..", ".ppypp.", "..ppp..", "...g...", ".g.g...", "..ggg..", "...g..."];

/** Draws a map of letters: one pixel per letter, `.` is empty. */
function art(rows, colors = PALETTE) {
    const width = Math.max(...rows.map(row => row.length));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = rows.length;
    const ctx = canvas.getContext("2d");

    rows.forEach((row, y) => {
        [...row].forEach((letter, x) => {
            if (letter !== ".") {
                ctx.fillStyle = colors[letter];
                ctx.fillRect(x, y, 1, 1);
            }
        });
    });

    return canvas;
}

/** A canvas of pixels, to draw into with whole-pixel shapes. */
function pixels(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

/** A dome standing on the row `base`: its widest row is the one on the ground. */
function dome(ctx, cx, base, rx, ry, color) {
    ctx.fillStyle = color;

    for (let dy = 0; dy < ry; dy++) {
        const half = Math.round(rx * Math.sqrt(1 - (dy / ry) ** 2));
        ctx.fillRect(cx - half, base - dy, half * 2, 1);
    }
}

/** An ellipse of whole pixels. */
function ellipse(ctx, cx, cy, rx, ry, color) {
    ctx.fillStyle = color;

    for (let dy = -ry; dy <= ry; dy++) {
        const half = Math.round(rx * Math.sqrt(1 - (dy / ry) ** 2));
        ctx.fillRect(cx - half, cy + dy, half * 2, 1);
    }
}

// the slime in its eight frames: rest, squash, launch, up, peak, fall, land, recover
const SLIME = [
    { rx: 7, ry: 6, lift: 0 },
    { rx: 8, ry: 5, lift: 0 },
    { rx: 6, ry: 8, lift: 2 },
    { rx: 6, ry: 9, lift: 5 },
    { rx: 6, ry: 8, lift: 5 },
    { rx: 6, ry: 7, lift: 2 },
    { rx: 9, ry: 4, lift: 0 },
    { rx: 8, ry: 5, lift: 0 },
];
/** Seconds each frame shows: a long rest, a quick hop. */
const SLIME_TIMES = [0.45, 0.09, 0.06, 0.08, 0.08, 0.07, 0.08, 0.14];
/** The frames spent in the air: the slime moves then, and only then. */
const AIRBORNE = new Set(["slime2", "slime3", "slime4", "slime5"]);
const LIFT = Object.fromEntries(SLIME.map(({ lift }, i) => [`slime${i}`, lift]));

function drawSlime({ rx, ry, lift }) {
    const canvas = pixels(24, 24);
    const ctx = canvas.getContext("2d");
    const base = 22 - lift;
    dome(ctx, 12, base + 1, rx + 1, ry + 1, "#4a6a8a");
    dome(ctx, 12, base, rx, ry, "#e9f6ff");
    dome(ctx, 12, base, rx, Math.max(2, Math.round(ry * 0.3)), "#b6cfe6");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(12 - Math.round(rx * 0.55), base - Math.round(ry * 0.75), 2, 1);
    ctx.fillRect(12 - Math.round(rx * 0.55), base - Math.round(ry * 0.75) + 1, 1, 1);
    const eyeHeight = ry >= 6 ? 3 : 2;
    const eyeBottom = base - Math.max(1, Math.round(ry * 0.35));
    ctx.fillStyle = "#1b2433";

    for (const x of [8, 14]) {
        ctx.fillRect(x, eyeBottom - eyeHeight + 1, 2, eyeHeight);
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(8, eyeBottom - eyeHeight + 1, 1, 1);
    ctx.fillRect(14, eyeBottom - eyeHeight + 1, 1, 1);
    return canvas;
}

const COIN_WIDTHS = [5, 4, 3, 1, 3, 4];

function drawCoin(rx) {
    const canvas = pixels(12, 12);
    const ctx = canvas.getContext("2d");
    ellipse(ctx, 6, 6, rx + 1, 6, "#a8730a");
    ellipse(ctx, 6, 6, rx, 5, "#ffcf33");

    if (rx >= 3) {
        ellipse(ctx, 6, 6, rx - 2, 3, "#ffe680");
        ctx.fillStyle = "#c98a00";
        ctx.fillRect(6, 4, 1, 4);
    }

    return canvas;
}

const FLAME_HEIGHTS = [11, 12, 10, 12];
const FLAME_SWAY = [0, 1, 0, -1];

function drawFlame(frame) {
    const canvas = pixels(10, 14);
    const ctx = canvas.getContext("2d");
    const height = FLAME_HEIGHTS[frame];

    for (let i = 0; i < height; i++) {
        const t = i / (height - 1);
        const half = Math.round(4.2 * Math.sin(t * Math.PI * 0.85 + 0.15));
        const x = 5 + Math.round(FLAME_SWAY[frame] * (1 - t));
        const y = 14 - height + i;
        ctx.fillStyle = "#e8453c";
        ctx.fillRect(x - half, y, half * 2, 1);

        if (t > 0.25) {
            ctx.fillStyle = "#ff8a1f";
            ctx.fillRect(x - half + 1, y, Math.max(0, half * 2 - 2), 1);
        }

        if (t > 0.5) {
            ctx.fillStyle = "#ffd84a";
            ctx.fillRect(x - half + 2, y, Math.max(0, half * 2 - 4), 1);
        }
    }

    return canvas;
}

/** Packs the pictures in a row and cuts them into named frames. */
async function makeSheet() {
    const pictures = {};

    SLIME.forEach((shape, i) => {
        pictures[`slime${i}`] = drawSlime(shape);
    });

    COIN_WIDTHS.forEach((rx, i) => {
        pictures[`coin${i}`] = drawCoin(rx);
    });

    FLAME_HEIGHTS.forEach((_, i) => {
        pictures[`flame${i}`] = drawFlame(i);
    });

    for (const [name, rows] of Object.entries(ART)) {
        pictures[name] = art(rows);
    }

    for (const [name, colors] of Object.entries(FLOWERS)) {
        pictures[name] = art(FLOWER, colors);
    }

    const total = Object.values(pictures).reduce((sum, picture) => sum + picture.width + 2, 2);
    const height = Math.max(...Object.values(pictures).map(picture => picture.height)) + 4;
    const atlas = pixels(total, height);
    const ctx = atlas.getContext("2d");
    const frames = {};
    let x = 2;

    for (const [name, picture] of Object.entries(pictures)) {
        ctx.drawImage(picture, x, 2);
        frames[name] = { x, y: 2, width: picture.width, height: picture.height };
        x += picture.width + 2;
    }

    // a loaded picture is sent to the GPU once: a canvas would be sent again at every frame
    const image = await loadImage(atlas.toDataURL());
    return new SpriteSheet(image, frames);
}

// ── the meadow ───────────────────────────────────────────────────────────────────────────────────

const world = createWorld({ capacity: 4096 });
const slimes = world.query([Transform, Velocity, Sprite]);
const headings = new Float32Array(4096);
const wasAirborne = new Uint8Array(4096);
const tints = [];
const coins = [];
const torches = [];
let sheet = null;
let keeper = null;
let keeperSheet = null;
let keeperAnimator = null;
let jumpTime = 0;
let hurtTime = 0;
let hop = null;
let spin = null;
let flicker = null;
let tinted = true;
let smoothing = false;
let collected = 0;
let bounds = new Rect(-400, -300, 800, 600);

/** In front of what is higher on the screen. */
function depth(y) {
    return Math.round(-y * 2);
}

function randomPoint(margin = 60) {
    return [random(bounds.x + margin, bounds.maxX - margin), random(bounds.y + margin, bounds.maxY - margin * 1.5)];
}

function spawnSlime(x, y) {
    const slime = world.spawn({
        x,
        y,
        velocity: { x: 0, y: 0 },
        sprite: { sheet, animation: hop, frame: "slime0", scale: PIXEL, anchorY: 1 },
        layer: depth(y),
    });
    // out of step: each starts its hops at another moment
    world.set(slime.index, Sprite, { time: random(hop.duration) });
    headings[slime.index] = random(Math.PI * 2);
    wasAirborne[slime.index] = 0;
    tints[slime.index] = TINTS[Math.floor(random(TINTS.length))];
    world.set(slime.index, Sprite, { tint: tinted ? tints[slime.index] : undefined });
    return slime;
}

function spawnCoin() {
    const [x, y] = randomPoint();
    const coin = world.spawn({
        x,
        y,
        sprite: { sheet, animation: spin, frame: "coin0", scale: PIXEL, anchorY: 1 },
        layer: depth(y),
    });
    world.set(coin.index, Sprite, { time: random(spin.duration) });
    coins.push(coin.index);
}

function spawnProp(name, x, y) {
    world.spawn({ x, y, sprite: { sheet, frame: name, scale: PIXEL, anchorY: 1 }, layer: depth(y) });
}

function spawnTorch(x, y) {
    spawnProp("post", x, y);
    const flame = world.spawn({
        x,
        y: y + 9 * PIXEL - 2,
        sprite: { sheet, animation: flicker, frame: "flame0", scale: PIXEL, anchorY: 1 },
        layer: depth(y) + 1,
    });
    world.set(flame.index, Sprite, { time: random(1) });
    torches.push({ x, y: y + 9 * PIXEL + 6 * PIXEL });
}

/** The keeper: a character sheet (one row per animation) driven by a state machine. */
function spawnKeeper(heroSheet, x, y) {
    keeperAnimator = new SpriteAnimator({
        start: "idle",
        states: heroSheet.animations,
        params: { speed: 0, grounded: true, hurt: false },
        transitions: [
            { from: "*", to: "hit", when: p => p.hurt },
            { from: "hit", to: "idle", exitTime: true },
            { from: "*", to: "jump", when: p => !p.grounded },
            { from: "jump", to: "idle", when: p => p.grounded },
            { from: "idle", to: "run", when: p => p.speed > 10 },
            { from: "run", to: "idle", when: p => p.speed <= 10 },
        ],
    });

    // the hit starts: the order is taken
    keeperAnimator.onFrame("hit", heroSheet.indexOf("hit 0"), () => {
        keeperAnimator.params.hurt = false;
    });

    keeper = world.spawn({
        x,
        y,
        sprite: { sheet: heroSheet, animator: keeperAnimator, scale: 3, anchorX: 0.5, anchorY: 30 / 32 },
        layer: depth(y),
    });
}

function fillWorld() {
    world.clear();
    coins.length = 0;
    torches.length = 0;

    for (let i = 0; i < 70; i++) {
        spawnProp("tuft", ...randomPoint(20));
    }

    const flowers = Object.keys(FLOWERS);

    for (let i = 0; i < 26; i++) {
        spawnProp(flowers[i % flowers.length], ...randomPoint(30));
    }

    for (let i = 0; i < 9; i++) {
        spawnProp("tree", ...randomPoint(50));
    }

    for (let i = 0; i < 10; i++) {
        spawnProp("bush", ...randomPoint(40));
    }

    for (let i = 0; i < 8; i++) {
        spawnProp("rock", ...randomPoint(40));
    }

    const spread = [0.32, -0.32];

    for (const sx of spread) {
        for (const sy of spread) {
            spawnTorch(bounds.center.x + bounds.width * sx, bounds.center.y + bounds.height * sy * 0.8);
        }
    }

    for (let i = 0; i < 8; i++) {
        spawnCoin();
    }

    for (let i = 0; i < 14; i++) {
        spawnSlime(...randomPoint());
    }

    spawnKeeper(keeperSheet, 0, -bounds.height * 0.25);
}

// the slimes move while they are in the air, toward a new heading chosen at each landing
world.addSystem(() => {
    const t = world.fields(Transform);
    const v = world.fields(Velocity);
    const s = world.fields(Sprite);
    const shape = world.fields(Shape);

    for (let i = 0; i < slimes.count; i++) {
        const e = slimes.entities[i];
        const airborne = AIRBORNE.has(s.frame[e]);

        if (!airborne && wasAirborne[e]) {
            const outside = !bounds.contains({ x: t.x[e], y: t.y[e] + 40 }) || t.y[e] < bounds.y + 30;
            headings[e] = outside ? Math.atan2(-t.y[e], -t.x[e]) + random(-0.5, 0.5) : random(Math.PI * 2);
        }

        wasAirborne[e] = airborne ? 1 : 0;
        // the ground is seen from above at an angle: going up or down the screen is slower
        v.x[e] = airborne ? Math.cos(headings[e]) * 190 : 0;
        v.y[e] = airborne ? Math.sin(headings[e]) * 120 : 0;
        shape.layer[e] = depth(t.y[e]);
    }
});

// a coin is collected by the slime (or the keeper) that touches it: it comes back somewhere else
world.addSystem(() => {
    const t = world.fields(Transform);

    for (let c = 0; c < coins.length; c++) {
        const coin = coins[c];

        // the slimes, then the keeper
        for (let i = 0; i <= slimes.count; i++) {
            const e = i < slimes.count ? slimes.entities[i] : keeper.index;

            if (Math.hypot(t.x[e] - t.x[coin], t.y[e] - t.y[coin]) < 30) {
                world.destroy(coin);
                coins.splice(c, 1);
                collected++;
                spawnCoin();
                c--;
                break;
            }
        }
    }
});

/** The keeper: walks, jumps, and gets hurt by a slime in the air; the animator picks the animation. */
function moveKeeper(dt, input) {
    const t = world.fields(Transform);
    const e = keeper.index;
    const dx = input.axis("KeyA", "KeyD") || input.axis("ArrowLeft", "ArrowRight");
    const dy = input.axis("KeyS", "KeyW") || input.axis("ArrowDown", "ArrowUp");
    const params = keeperAnimator.params;
    const stunned = keeperAnimator.state === "hit";
    hurtTime -= dt;
    jumpTime -= dt;

    if (!stunned) {
        t.x[e] = Math.max(bounds.x + 30, Math.min(bounds.maxX - 30, t.x[e] + dx * 200 * dt));
        t.y[e] = Math.max(bounds.y + 20, Math.min(bounds.maxY - 60, t.y[e] + dy * 130 * dt));

        if (dx !== 0) {
            world.set(e, Sprite, { flipX: dx < 0 ? 1 : 0 });
        }
    }

    if (input.justPressed("Space") && jumpTime <= 0 && !stunned) {
        jumpTime = 0.4;
    }

    params.speed = stunned ? 0 : Math.hypot(dx * 200, dy * 130);
    params.grounded = jumpTime <= 0;
    world.fields(Shape).layer[e] = depth(t.y[e]);

    for (let i = 0; i < slimes.count; i++) {
        const slime = slimes.entities[i];
        const flying = AIRBORNE.has(world.fields(Sprite).frame[slime]);

        if (flying && hurtTime <= 0 && Math.hypot(t.x[slime] - t.x[e], t.y[slime] - t.y[e]) < 42) {
            params.hurt = true;
            hurtTime = 1.2;
        }
    }

    // the hit shows in red, whatever the renderer
    world.fields(Sprite).tint[e] = stunned ? "#ff6b6b" : undefined;
}

function applyTint() {
    const s = world.fields(Sprite);

    for (let i = 0; i < slimes.count; i++) {
        const e = slimes.entities[i];
        s.tint[e] = tinted ? tints[e] : undefined;
    }
}

createSketch({
    background: "#5fa34f",

    async setup(s) {
        sheet = await makeSheet();
        hop = new SpriteAnimation(
            SLIME.map((_, i) => `slime${i}`),
            { durations: SLIME_TIMES },
        );
        spin = new SpriteAnimation(
            COIN_WIDTHS.map((_, i) => `coin${i}`),
            { fps: 9 },
        );
        flicker = new SpriteAnimation(["flame0", "flame1", "flame2", "flame3"], { fps: 8 });
        const characters = await makeCharacterSheet();
        keeperSheet = SpriteSheet.atlas(characters.image, characters.json);
        bounds = new Rect(-s.width / 2, -s.height / 2, s.width, s.height);
        fillWorld();

        s.input.on("click", e => {
            for (let i = 0; i < 3; i++) {
                spawnSlime(e.world.x + random(-30, 30), e.world.y + random(-30, 30));
            }

            applyTint();
        });
    },

    resizeEnd(w, h) {
        bounds = new Rect(-w / 2, -h / 2, w, h);
        fillWorld();
    },

    update(dt, s) {
        moveKeeper(dt, s.input);
        world.step(dt);

        if (s.input.justPressed("t")) {
            tinted = !tinted;
            applyTint();
        }

        if (s.input.justPressed("s")) {
            smoothing = !smoothing;
        }
    },

    draw(g, alpha, _camera, s) {
        g.smoothing(smoothing);
        const t = world.fields(Transform);
        const sprite = world.fields(Sprite);

        // the glow of the torches, added to the grass, and the shadow of each slime
        g.noStroke().blendMode("lighter");

        for (const [i, torch] of torches.entries()) {
            const pulse = 0.26 + Math.sin(s.time * 9 + i * 2) * 0.05;
            const glow = Color.hex("#ffb347");
            const light = g.radialGradient(torch.x, torch.y, 0, torch.x, torch.y, 150, [
                [0, glow.withAlpha(pulse)],
                [1, glow.withAlpha(0)],
            ]);
            g.fill(light).circle(torch.x, torch.y, 150);
        }

        g.blendMode("source-over").fill("#000").alpha(0.22);

        for (let i = 0; i < slimes.count; i++) {
            const e = slimes.entities[i];
            const lift = LIFT[sprite.frame[e]] ?? 0;
            const half = (8 - lift * 0.3) * PIXEL;
            g.ellipse(t.x[e], t.y[e] + 2, half, half * 0.32);
        }

        g.alpha(1);
        world.draw(g, alpha);
    },

    drawHud(g, s) {
        const gpu = s.renderer.kind === "webgl";
        g.noStroke().fill("#ffffff").textSize(15).textAlign("left", "top");
        g.text(
            `${slimes.count} slimes · ${collected} ${collected === 1 ? "coin" : "coins"} · ${gpu ? "WebGL2" : "Canvas2D"}`,
            12,
            12,
        );
        g.fill("#e8f5e1").textSize(13);
        const keys = `${s.input.keyLabel("KeyW")}${s.input.keyLabel("KeyA")}${s.input.keyLabel("KeyS")}${s.input.keyLabel("KeyD")}`;
        g.text(`${keys} / arrows: walk · space: jump · click: more slimes · T: tint · S: smoothing`, 12, 34);
    },
});

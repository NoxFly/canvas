/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Sprites: a sheet drawn at startup (no file to load), cut into frames with SpriteSheet.grid(), played with an
// SpriteAnimation, and given to World entities with the `sprite` option. The slimes walk, turn round at the walls
// (flipX) and wobble out of step; the coins spin. A sprite is one image rectangle: the WebGL renderer sends
// all of them in a few draw calls. The tint (T) multiplies the colors of a frame, with WebGL only.
// click: more slimes · T: tint on / off · S: smoothing on / off
import { createSketch, Rect, random, SpriteAnimation, SpriteSheet } from "@noxfly/canvas";
import { createWorld, Sprite, Transform, Velocity } from "@noxfly/canvas/world";

const FRAME = 32;
const SLIME_FRAMES = 8;
const COIN_FRAMES = 6;
const TINTS = ["#ffffff", "#ff9aa2", "#ffdf91", "#b5ead7", "#c7ceea"];

/** The sheet: a row of slime frames over a row of coin frames, drawn with the 2D canvas. */
function drawSheet() {
    const canvas = document.createElement("canvas");
    canvas.width = FRAME * SLIME_FRAMES;
    canvas.height = FRAME * 2;
    const ctx = canvas.getContext("2d");

    for (let i = 0; i < SLIME_FRAMES; i++) {
        const phase = (i / SLIME_FRAMES) * Math.PI * 2;
        const squash = 1 + Math.sin(phase) * 0.18;
        const cx = i * FRAME + FRAME / 2;
        const width = 12 * squash;
        const height = 11 / squash;
        ctx.fillStyle = "#4cc9f0";
        ctx.beginPath();
        ctx.ellipse(cx, FRAME - 5 - height, width, height, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#e6faff";
        ctx.fillRect(cx + 1, FRAME - 5 - height * 1.5, 3, 5);
        ctx.fillRect(cx + 7, FRAME - 5 - height * 1.5, 3, 5);
        ctx.fillStyle = "#0e141b";
        ctx.fillRect(cx + 3, FRAME - 5 - height * 1.5 + 2, 2, 3);
        ctx.fillRect(cx + 9, FRAME - 5 - height * 1.5 + 2, 2, 3);
    }

    for (let i = 0; i < COIN_FRAMES; i++) {
        const turn = Math.abs(Math.cos((i / COIN_FRAMES) * Math.PI));
        const cx = i * FRAME + FRAME / 2;
        const cy = FRAME + FRAME / 2;
        ctx.fillStyle = "#c98a00";
        ctx.beginPath();
        ctx.ellipse(cx, cy, 9 * Math.max(turn, 0.15), 10, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffd166";
        ctx.beginPath();
        ctx.ellipse(cx, cy, 7 * Math.max(turn, 0.12), 8, 0, 0, Math.PI * 2);
        ctx.fill();
    }

    return canvas;
}

const sheet = SpriteSheet.grid(drawSheet(), { frameWidth: FRAME, frameHeight: FRAME });
const walk = SpriteAnimation.range(0, SLIME_FRAMES - 1, { fps: 10 });
const spin = SpriteAnimation.range(SLIME_FRAMES, SLIME_FRAMES + COIN_FRAMES - 1, { fps: 8 });

const world = createWorld({ capacity: 4096 });
let tinted = true;
let smoothing = false;
let bounds = new Rect(-400, -300, 800, 600);

function spawnSlime(x, y) {
    const speed = random(30, 90) * (Math.random() < 0.5 ? -1 : 1);
    const slime = world.spawn({
        x,
        y,
        velocity: { x: speed, y: 0 },
        sprite: {
            sheet,
            animation: walk,
            flipX: speed < 0,
            scale: random(1.5, 2.5),
            tint: tinted ? TINTS[Math.floor(Math.random() * TINTS.length)] : undefined,
        },
        // lower on the screen = in front
        layer: Math.round(-y),
    });
    // out of step: each starts its walk at another moment
    world.set(slime.index, Sprite, { time: random(1) });
    return slime;
}

function fillWorld() {
    world.clear();

    for (let i = 0; i < 40; i++) {
        spawnSlime(random(bounds.x + 40, bounds.maxX - 40), random(bounds.y + 40, bounds.maxY - 40));
    }

    for (let i = 0; i < 12; i++) {
        world.spawn({
            x: random(bounds.x + 40, bounds.maxX - 40),
            y: random(bounds.y + 40, bounds.maxY - 40),
            sprite: { sheet, animation: spin, scale: 1.2 },
            layer: 1000,
        });
    }
}

const walkers = world.query([Transform, Velocity, Sprite]);

// turn round at the walls: the sprite looks the other way
world.addSystem(() => {
    const t = world.fields(Transform);
    const v = world.fields(Velocity);
    const s = world.fields(Sprite);

    for (let i = 0; i < walkers.count; i++) {
        const e = walkers.entities[i];

        if (t.x[e] < bounds.x + 20 || t.x[e] > bounds.maxX - 20) {
            v.x[e] = -v.x[e];
            s.flipX[e] = v.x[e] < 0 ? 1 : 0;
            t.x[e] = Math.min(Math.max(t.x[e], bounds.x + 20), bounds.maxX - 20);
        }
    }
});

createSketch({
    background: "#16202b",

    setup(s) {
        bounds = new Rect(-s.width / 2, -s.height / 2, s.width, s.height);
        fillWorld();

        s.input.on("click", e => {
            for (let i = 0; i < 5; i++) {
                spawnSlime(e.world.x + random(-30, 30), e.world.y + random(-30, 30));
            }
        });
    },

    resizeEnd(w, h) {
        bounds = new Rect(-w / 2, -h / 2, w, h);
    },

    update(dt, s) {
        world.step(dt);

        if (s.input.justPressed("t")) {
            tinted = !tinted;
        }

        if (s.input.justPressed("s")) {
            smoothing = !smoothing;
        }
    },

    draw(g, alpha) {
        g.smoothing(smoothing);
        world.draw(g, alpha);
    },

    drawHud(g, s) {
        g.noStroke().fill("#e6edf3").textSize(15).textAlign("left", "top");
        g.text(`${world.count} sprites · ${s.renderer.kind === "webgl" ? "WebGL2" : "Canvas2D"}`, 12, 12);
        g.fill("#8b98a8").textSize(13);
        g.text("click: more slimes · T: tint · S: smoothing", 12, 34);
    },
});

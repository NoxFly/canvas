/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// NineSlice: a small picture that makes a panel of any size. Its borders are cut off: the corners keep their size,
// the edges stretch along one side, the middle along both. g.image() on the same picture distorts everything,
// the rivets of the corners included. The picture and its two slices (an Aseprite export names them, with the
// center of each) are made here; NineSlice.fromSlice() reads the borders from the slice.
// the pointer sets the size · R: repeat the edges / stretch them · C: middle on / off · up / down: scale · B: guides
import { createSketch, loadImage, NineSlice, SpriteSheet } from "@noxfly/canvas";

const ORIGIN = { x: 340, y: 90 };
const SOURCE_SCALE = 7;

let sheet = null;
let panel = null;
let button = null;
let repeat = false;
let center = true;
let scale = 2;
let plain = null;
let showGuides = true;

function pixels(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

/** The panel: dark body, gold rivets at the corners, a short light line in the middle of each edge. */
function drawPanel(ctx, x, y) {
    ctx.fillStyle = "#0e141b";
    ctx.fillRect(x, y, 24, 24);
    ctx.fillStyle = "#3a4d6b";
    ctx.fillRect(x + 1, y + 1, 22, 22);
    ctx.fillStyle = "#1b2636";
    ctx.fillRect(x + 2, y + 2, 20, 20);
    ctx.fillStyle = "#ffd166";

    for (const [cx, cy] of [
        [2, 2],
        [19, 2],
        [2, 19],
        [19, 19],
    ]) {
        ctx.fillRect(x + cx, y + cy, 3, 3);
    }

    ctx.fillStyle = "#4cc9f0";
    ctx.fillRect(x + 10, y + 1, 4, 2);
    ctx.fillRect(x + 10, y + 21, 4, 2);
    ctx.fillRect(x + 1, y + 10, 2, 4);
    ctx.fillRect(x + 21, y + 10, 2, 4);
    ctx.fillStyle = "#2a3a52";
    ctx.fillRect(x + 11, y + 11, 2, 2);
}

/** The button: a light face with a darker bottom and a rounded outline. */
function drawButton(ctx, x, y) {
    ctx.fillStyle = "#0e141b";
    ctx.fillRect(x + 1, y, 14, 16);
    ctx.fillRect(x, y + 1, 16, 14);
    ctx.fillStyle = "#4cc9f0";
    ctx.fillRect(x + 1, y + 1, 14, 12);
    ctx.fillStyle = "#2b8fb0";
    ctx.fillRect(x + 1, y + 11, 14, 4);
    ctx.fillStyle = "#a5ecff";
    ctx.fillRect(x + 2, y + 2, 12, 1);
}

async function makeUi() {
    const canvas = pixels(48, 24);
    const ctx = canvas.getContext("2d");
    drawPanel(ctx, 0, 0);
    drawButton(ctx, 28, 0);
    const image = await loadImage(canvas.toDataURL());
    const rect = (x, y, w, h) => ({ x, y, w, h });
    // an Aseprite export: one frame, and slices with the center of each
    const json = {
        frames: [{ filename: "ui", frame: rect(0, 0, 48, 24) }],
        meta: {
            slices: [
                { name: "panel", keys: [{ frame: 0, bounds: rect(0, 0, 24, 24), center: rect(8, 8, 8, 8) }] },
                { name: "button", keys: [{ frame: 0, bounds: rect(28, 0, 16, 16), center: rect(5, 5, 6, 6) }] },
            ],
        },
    };
    // the panel alone, to draw it the plain way
    const alone = pixels(24, 24);
    drawPanel(alone.getContext("2d"), 0, 0);
    return { image, json, alone: await loadImage(alone.toDataURL()) };
}

function text(g, value, x, y, color = "#8b98a8", size = 12, align = "left") {
    g.noStroke().fill(color).textSize(size).textAlign(align, "top").text(value, x, y);
}

createSketch({
    background: "#16202b",
    yUp: false,
    origin: "top-left",

    async setup() {
        const { image, json, alone } = await makeUi();
        plain = alone;
        sheet = SpriteSheet.atlas(image, json);
        panel = NineSlice.fromSlice(sheet, "panel", { repeat, fillCenter: center });
        button = NineSlice.fromSlice(sheet, "button");
    },

    update(_dt, s) {
        const input = s.input;

        if (input.justPressed("r")) {
            repeat = !repeat;
        }

        if (input.justPressed("c")) {
            center = !center;
        }

        if (input.justPressed("b")) {
            showGuides = !showGuides;
        }

        scale = Math.max(
            1,
            Math.min(4, scale + (input.justPressed("ArrowUp") ? 1 : 0) - (input.justPressed("ArrowDown") ? 1 : 0)),
        );
        panel = NineSlice.fromSlice(sheet, "panel", { repeat, fillCenter: center });
    },

    draw(g, _alpha, _camera, s) {
        g.smoothing(false);
        const pointer = s.input.pointer.world;
        const width = Math.max(40, Math.min(s.width - ORIGIN.x - 24, pointer.x - ORIGIN.x));
        const height = Math.max(40, Math.min(s.height - ORIGIN.y - 60, pointer.y - ORIGIN.y));
        text(g, "new NineSlice(image, { left: 8, right: 8, top: 8, bottom: 8 })", 24, 20, "#e6edf3", 14);
        text(g, 'NineSlice.fromSlice(sheet, "panel")  →  g.nineSlice(panel, x, y, width, height)', 24, 42);

        // ── the picture, and its borders ──
        text(g, "the picture, 24 × 24", 24, 90, "#e6edf3", 13);
        g.image(plain, 24, 112, 24 * SOURCE_SCALE * 0.5, 24 * SOURCE_SCALE * 0.5);

        const source = SOURCE_SCALE * 0.5 * 1;
        const top = 112;

        if (showGuides) {
            g.stroke("#ff6b6b").strokeWeight(1);

            for (const at of [8, 16]) {
                g.line(24 + at * source, top - 4, 24 + at * source, top + 24 * source + 4);
                g.line(20, top + at * source, 24 + 24 * source + 4, top + at * source);
            }

            g.noStroke();
            text(g, "borders cut at 8 px: 4 corners keep their size", 24, top + 24 * source + 12, "#ff9b9b", 11);
        }

        // ── g.image against g.nineSlice, the same size ──
        text(g, "g.image(): the corners distort", 24, 290, "#8b98a8");
        g.image(plain, 24, 310, 24 * 7, 24 * 3.4);
        g.noFill();
        text(g, "g.nineSlice(): they do not", 24, 410, "#8b98a8");
        g.nineSlice(panel, 24, 430, 24 * 7, 24 * 3.4, { scale: 2 });

        // ── the panel, as large as the pointer says ──
        g.nineSlice(panel, ORIGIN.x, ORIGIN.y, width, height, { scale });
        text(
            g,
            `${Math.round(width)} × ${Math.round(height)}`,
            ORIGIN.x + width,
            ORIGIN.y + height + 8,
            "#e6edf3",
            13,
            "right",
        );
        text(g, "move the pointer: the panel follows it", ORIGIN.x, ORIGIN.y - 22, "#8b98a8");

        // a button inside, from the second slice
        const buttonWidth = Math.min(150, width - 40);
        const buttonHeight = 24 * Math.min(1.5, scale);

        if (buttonWidth > 40 && height > buttonHeight + 40) {
            const bx = ORIGIN.x + (width - buttonWidth) / 2;
            const by = ORIGIN.y + height - buttonHeight - 20;
            g.nineSlice(button, bx, by, buttonWidth, buttonHeight, { scale: Math.min(2, scale) });
            text(g, "OK", bx + buttonWidth / 2, by + buttonHeight / 2 - 8, "#0e141b", 15, "center");
        }

        if (width > 160 && height > 90) {
            text(g, "Panel", ORIGIN.x + width / 2, ORIGIN.y + 20, "#e6edf3", 16, "center");
            text(
                g,
                `scale ${scale} · ${repeat ? "edges repeat" : "edges stretch"} · middle ${center ? "on" : "off"}`,
                ORIGIN.x + width / 2,
                ORIGIN.y + 46,
                "#8b98a8",
                12,
                "center",
            );
        }

        text(g, "R repeat · C middle · up/down scale · B guides", 24, s.height - 28, "#6b7a8d");
    },
});

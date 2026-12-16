/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Two sprite sheets made in the page, as an artist and a packer would hand them over, with the JSON that goes
// with each: `makeCharacterSheet()`, one row per animation of a hero (an Aseprite export, with its tags and a
// duration per frame), and `makeObjectsAtlas()`, unrelated objects of every size packed tightly in one picture
// (a TexturePacker export: named frames, one stored on its side). Shared by the examples of the atlas and of
// the assets, so that they can show what the library does with them.
import { loadImage } from "@noxfly/canvas";

export const CELL = 32;

/** The animations of the hero, one row each: how many frames, how long each shows (ms), and whether it repeats. */
export const ROWS = [
    { tag: "idle", count: 4, duration: 220, repeat: true },
    { tag: "run", count: 6, duration: 90, repeat: true },
    { tag: "jump", count: 3, duration: 130, repeat: false },
    { tag: "hit", count: 3, duration: 110, repeat: false },
];

function pixels(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

/** A map of letters: one pixel per letter, `.` is empty. */
function art(rows, colors) {
    const canvas = pixels(Math.max(...rows.map(row => row.length)), rows.length);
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

function ring(width, height, color, fill) {
    const canvas = pixels(width, height);
    const ctx = canvas.getContext("2d");
    const rx = width / 2;
    const ry = height / 2;

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const d = ((x + 0.5 - rx) / rx) ** 2 + ((y + 0.5 - ry) / ry) ** 2;

            if (d <= 1) {
                ctx.fillStyle = d > 0.55 ? color : fill;
                ctx.fillRect(x, y, 1, 1);
            }
        }
    }

    return canvas;
}

// ── the hero ───────────────────────────────────────────────────────────────────────────────────────

/** One frame of the hero in a cell. `step` swings the legs, `bob` lifts the head, `air` the whole body. */
function drawHero({ step = 0, bob = 0, air = 0, flash = false, lean = 0 }) {
    const canvas = pixels(CELL, CELL);
    const ctx = canvas.getContext("2d");
    const lift = Math.round(bob) + air;
    const legs = air > 0 ? 5 : 8;
    ctx.fillStyle = "#2f3e55";
    ctx.fillRect(11 + step - lean, 30 - legs - air, 4, legs);
    ctx.fillRect(17 - step - lean, 30 - legs - air, 4, legs);
    ctx.fillStyle = flash ? "#ffffff" : "#4cc9f0";
    ctx.fillRect(9 - lean, 11 - lift, 14, 13 - (8 - legs));
    ctx.fillStyle = flash ? "#ffe9e9" : "#ffd166";
    ctx.fillRect(10 - lean, 3 - lift, 12, 9);
    ctx.fillStyle = "#0e141b";
    ctx.fillRect(13 - lean, 6 - lift, 2, 3);
    ctx.fillRect(18 - lean, 6 - lift, 2, 3);
    return canvas;
}

function heroFrame(tag, i, count) {
    const phase = (i / count) * Math.PI * 2;

    if (tag === "run") {
        return drawHero({ step: Math.round(Math.sin(phase) * 3), bob: Math.abs(Math.sin(phase)) * 2 });
    }

    if (tag === "jump") {
        return drawHero({ air: [4, 7, 3][i] });
    }

    if (tag === "hit") {
        return drawHero({ flash: i !== 1, lean: [1, 3, 2][i] });
    }

    return drawHero({ bob: Math.sin((i / count) * Math.PI) });
}

/**
 * The hero, one row per animation, a cell of 32 × 32 each. Resolves with the picture (a loaded image: the GPU
 * takes it once), the JSON of the export (frames in an array, `frameTags` with a row each) and the canvas it was
 * drawn on.
 */
export async function makeCharacterSheet() {
    const columns = Math.max(...ROWS.map(row => row.count));
    const sheet = pixels(columns * CELL, ROWS.length * CELL);
    const ctx = sheet.getContext("2d");
    const frames = [];
    const tags = [];
    // the hero is held by its feet: the pivot is the point of the picture that stays on the spot
    const pivot = { x: 0.5, y: 30 / CELL };

    ROWS.forEach(({ tag, count, duration, repeat }, row) => {
        tags.push({
            name: tag,
            from: frames.length,
            to: frames.length + count - 1,
            direction: "forward",
            ...(repeat ? {} : { repeat: "1" }),
        });

        for (let i = 0; i < count; i++) {
            ctx.drawImage(heroFrame(tag, i, count), i * CELL, row * CELL);
            frames.push({
                filename: `${tag} ${i}`,
                frame: { x: i * CELL, y: row * CELL, w: CELL, h: CELL },
                rotated: false,
                trimmed: false,
                spriteSourceSize: { x: 0, y: 0, w: CELL, h: CELL },
                sourceSize: { w: CELL, h: CELL },
                pivot,
                duration,
            });
        }
    });

    const json = { frames, meta: { frameTags: tags } };
    const image = await loadImage(sheet.toDataURL());
    return { image, json, canvas: sheet };
}

// ── the objects ────────────────────────────────────────────────────────────────────────────────────

const COLORS = {
    o: "#1b2330",
    k: "#5d6b82",
    K: "#aab6c8",
    r: "#e8453c",
    R: "#ff9a8f",
    y: "#ffd84a",
    Y: "#c98a00",
    p: "#9a5bff",
    P: "#d2b3ff",
    c: "#37c2e0",
    C: "#b8f1ff",
    g: "#4cc96b",
    G: "#a5f0b5",
    w: "#ffffff",
};

const OBJECTS = {
    spike: [
        ".....oo.....",
        "....oKKo....",
        "....oKKo....",
        "...oKKKko...",
        "...oKKKko...",
        "..oKKKKkko..",
        "..oKKKKkko..",
        ".oKKKKKkkko.",
        ".oKKKKKkkko.",
        "oKKKKKKkkkko",
        "oKKKKKKkkkko",
        "oooooooooooo",
    ],
    block: [
        "oooooooooooo",
        "occccccccCco",
        "ocooooooooco",
        "ocoCCCCCCoco",
        "ocoCcccccoco",
        "ocoCcccccoco",
        "ocoCcccccoco",
        "ocoCcccccoco",
        "ocooooooooco",
        "occcccccccco",
        "occcccccccco",
        "oooooooooooo",
    ],
    gem: [
        "..oooooo..",
        ".oCCCCwwo.",
        "oCCcccccco",
        "occccccccc",
        ".occcccco.",
        "..occcco..",
        "...occo...",
        "....oo....",
    ],
    heart: [
        ".ooo...ooo.",
        "orRRo.orRro",
        "orRRRoRRrro",
        "orRRRRRRrro",
        ".orRRRRrro.",
        "..orrrrro..",
        "...orrro...",
        "....oro....",
        ".....o.....",
    ],
    key: ["..ooo.......", ".oyyyo......", "oyYoYyoooooo", "oyYoYyyyyyyo", ".oyyyoYooYoo", "..ooo.o..o.."],
    orb: null,
    portal: null,
    platform: null,
};

function platform() {
    const canvas = pixels(40, 8);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#1b2330";
    ctx.fillRect(0, 0, 40, 8);
    ctx.fillStyle = "#4cc96b";
    ctx.fillRect(1, 1, 38, 3);
    ctx.fillStyle = "#a5f0b5";
    ctx.fillRect(1, 1, 38, 1);
    ctx.fillStyle = "#8a5a2b";
    ctx.fillRect(1, 4, 38, 3);
    return canvas;
}

/**
 * The objects, packed tightly: shelves of decreasing height, the tall portal stored on its side. Resolves with
 * the picture (a loaded image), the JSON of the export (frames in an object by name, `rotated` for the one on its
 * side, and the slice of a panel) and the canvas.
 */
export async function makeObjectsAtlas() {
    const pictures = {};

    for (const [name, rows] of Object.entries(OBJECTS)) {
        if (rows) {
            pictures[name] = art(rows, COLORS);
        }
    }

    pictures.orb = ring(10, 10, "#9a5bff", "#d2b3ff");
    pictures.portal = ring(10, 24, "#37c2e0", "#0e141b");
    pictures.platform = platform();
    const items = Object.entries(pictures).map(([name, canvas]) => ({ name, canvas, rotated: name === "portal" }));
    items.sort((a, b) => b.canvas.height - a.canvas.height);
    const width = 112;
    const sheet = pixels(width, 32);
    const ctx = sheet.getContext("2d");
    const frames = {};
    let x = 2;
    let y = 2;
    let shelf = 0;

    for (const { name, canvas, rotated } of items) {
        // stored: the portal lies down
        const w = rotated ? canvas.height : canvas.width;
        const h = rotated ? canvas.width : canvas.height;

        if (x + w + 2 > width) {
            x = 2;
            y += shelf + 2;
            shelf = 0;
        }

        if (rotated) {
            ctx.save();
            ctx.translate(x + w, y);
            ctx.rotate(Math.PI / 2);
            ctx.drawImage(canvas, 0, 0);
            ctx.restore();
        } else {
            ctx.drawImage(canvas, x, y);
        }

        frames[name] = {
            frame: { x, y, w, h },
            rotated,
            trimmed: false,
            spriteSourceSize: { x: 0, y: 0, w: canvas.width, h: canvas.height },
            sourceSize: { w: canvas.width, h: canvas.height },
        };
        x += w + 2;
        shelf = Math.max(shelf, h);
    }

    const json = { frames, meta: { size: { w: width, h: 32 } } };
    const image = await loadImage(sheet.toDataURL());
    return { image, json, canvas: sheet };
}

/** An export as a `data:` address of its JSON, which names its own picture: what `loadAssets()` loads. */
export function atlasUrl({ json, canvas }) {
    const withImage = { ...json, meta: { ...json.meta, image: canvas.toDataURL() } };
    return `data:application/json,${encodeURIComponent(JSON.stringify(withImage))}`;
}

/** Stands in for a network: every request waits a little before it goes out. */
export function slowDownFetch(minMs = 250, maxMs = 700) {
    const real = window.fetch;
    window.fetch = (...args) =>
        new Promise(resolve => setTimeout(resolve, minMs + Math.random() * (maxMs - minMs))).then(() => real(...args));
}

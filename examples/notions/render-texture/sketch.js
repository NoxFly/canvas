/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// RenderTexture, on a tile map: a small pixel-art island of 96 × 64 tiles. The tile set itself is a RenderTexture
// (drawn with Graphics at startup, then cut by SpriteSheet.grid like any picture). The ground is baked by chunks of
// 16 × 16 tiles into more RenderTextures, the first time each one comes into view: tiles, shore foam, path edges,
// flowers, tree shadows, all composed once. A frame then draws a handful of chunk images instead of a thousand tiles;
// the WebGL renderer sends each texture to the GPU once. Only what moves is drawn every frame: the trees (sorted by
// depth with the explorer, whose walk is a SpriteAnimator), the sparkles on the water, the shadows of the clouds.
// g.visibleBounds() says which chunks and which sprites are in view; the minimap is one more RenderTexture.
// arrows / ZQSD (by position): walk · E: zoom · T: baked chunks / tile by tile · R: a new island
import {
    createRenderTexture,
    createSketch,
    fbm,
    noiseSeed,
    perlin,
    randomSeed,
    SpriteAnimation,
    SpriteAnimator,
    SpriteSheet,
} from "@noxfly/canvas";

const TILE = 16;
const MAP_W = 96;
const MAP_H = 64;
const CHUNK = 16;
const CHUNKS_X = MAP_W / CHUNK;
const CHUNKS_Y = MAP_H / CHUNK;
const ZOOMS = [4, 3, 2, 1];
const WATER = 0;
const SAND = 1;
const GRASS = 2;
const FOREST = 3;
const PATH = 4;

/** How likely a tree grows on a cell of each kind. */
const TREE_CHANCE = { [FOREST]: 0.34, [GRASS]: 0.025 };
/** Where a roll from 0 to 1 picks a flower, a tuft or nothing, on the grass: the first one it is under. */
const GRASS_DECOR = [
    [0.05, "flowerRed"],
    [0.1, "flowerYellow"],
    [0.14, "flowerWhite"],
    [0.17, "flowerBlue"],
    [0.3, "tuft"],
    [0.36, "tuftLight"],
];

const COLORS = {
    water: ["#3a8fb7", "#2f7da3", "#56add0"],
    grass: ["#4a9c4e", "#418f46", "#5cae56"],
    forest: ["#40884a", "#397c42", "#4a9650"],
    sand: ["#e8cf93", "#d9bd7c", "#f2dfae"],
    path: ["#b98c5a", "#a67a4b", "#cda46f"],
};

let tiles = null;
let heroSheet = null;
let animator = null;
let minimap = null;
let seed = 7;
let kinds = new Uint8Array(MAP_W * MAP_H);
let treeAt = new Set();
let trees = [];
let sparkles = [];
let clouds = [];
let chunks = new Map();
let bakedTotal = 0;
let zoom = 3;
let baked = true;
const hero = { x: 0, y: 0, dir: "down", flip: false, moving: false };
let camera = { x: 0, y: 0 };
let view = { x: 0, y: 0, width: 1, height: 1 };
let drawn = { chunks: 0, tiles: 0, sprites: 0 };
let time = 0;

// ── a little randomness that always gives the same thing for the same cell ─────────────────────────

function hash(x, y, salt = 0) {
    let h =
        Math.imul(x + 374761393, 668265263)
        ^ Math.imul(y + 1274126177, 2246822519)
        ^ Math.imul(seed + salt, 3266489917);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function rng(start) {
    let a = start >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ── the tile set: drawn once, into a RenderTexture ─────────────────────────────────────────────────

function px(ctx, color, x, y, w = 1, h = 1) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
}

/** A tile of a flat color with speckles of two others. */
function speckled(ctx, [base, dark, light], x, y, random, dots = 16) {
    px(ctx, base, x, y, TILE, TILE);

    for (let i = 0; i < dots; i++) {
        px(
            ctx,
            i % 3 === 0 ? light : dark,
            x + Math.floor(random() * 15),
            y + Math.floor(random() * 16),
            1 + Math.floor(random() * 2),
            1,
        );
    }
}

function water(ctx, x, y, random) {
    speckled(ctx, COLORS.water, x, y, random, 6);

    // short light waves
    for (let i = 0; i < 2; i++) {
        const wx = x + 1 + Math.floor(random() * 10);
        const wy = y + 2 + Math.floor(random() * 11);
        px(ctx, "#6cc0dc", wx, wy, 3, 1);
        px(ctx, "#6cc0dc", wx + 3, wy + 1, 2, 1);
    }
}

function drawBlob(ctx, cx, cy, rx, ry, shades) {
    for (let y = -ry; y <= ry; y++) {
        const half = Math.round(rx * Math.sqrt(1 - (y / ry) ** 2));
        px(ctx, shades[0], cx - half, cy + y, half * 2 + 1, 1);
    }

    for (let y = -ry; y <= ry - 1; y++) {
        const half = Math.round(rx * 0.8 * Math.sqrt(1 - ((y + 1) / ry) ** 2));
        px(ctx, shades[1], cx - half - 1, cy + y, half * 2 + 1, 1);
    }

    for (let y = -ry + 1; y <= 0; y++) {
        const half = Math.round(rx * 0.45 * Math.sqrt(1 - ((y + 2) / ry) ** 2));
        px(ctx, shades[2], cx - half - 2, cy + y - 1, half * 2, 1);
    }
}

function tree(ctx, x, y) {
    // 24 × 32: a trunk and three layers of leaves
    px(ctx, "#5a3a1e", x + 10, y + 20, 5, 10);
    px(ctx, "#74502c", x + 10, y + 20, 2, 10);
    px(ctx, "#3d2713", x + 9, y + 29, 7, 1);
    drawBlob(ctx, x + 12, y + 17, 10, 6, ["#2a6a38", "#3b8c48", "#63c166"]);
    drawBlob(ctx, x + 12, y + 11, 8, 6, ["#2f7a3e", "#43a050", "#7ad774"]);
    drawBlob(ctx, x + 12, y + 6, 5, 4, ["#37893f", "#4fb25a", "#92e68a"]);
    px(ctx, "#2a6a38", x + 7, y + 20, 10, 1);
}

function flower(ctx, x, y, petal, center) {
    px(ctx, "#2f7a3e", x + 2, y + 3, 1, 3);
    px(ctx, petal, x + 1, y + 1, 3, 3);
    px(ctx, center, x + 2, y + 2, 1, 1);
}

function tuft(ctx, x, y, color) {
    px(ctx, color, x + 1, y + 2, 1, 3);
    px(ctx, color, x + 3, y + 1, 1, 4);
    px(ctx, color, x + 5, y + 3, 1, 2);
}

/** Lays the pictures of the tile set out on a grid, and remembers the rectangle of each. */
function bakeTileSet() {
    const set = createRenderTexture(256, 128);
    const frames = {};
    let cx = 0;
    let cy = 0;
    let row = 0;

    function place(name, width, height, paint) {
        if (cx + width > 256) {
            cx = 0;
            cy += row;
            row = 0;
        }

        set.draw(g => {
            g.noStroke();
            paint(g.context, cx, cy);
        });

        frames[name] = { x: cx, y: cy, width, height };
        cx += width;
        row = Math.max(row, height);
    }

    for (let i = 0; i < 3; i++) {
        place(`water${i}`, TILE, TILE, (ctx, x, y) => water(ctx, x, y, rng(100 + i)));
    }

    for (let i = 0; i < 4; i++) {
        place(`grass${i}`, TILE, TILE, (ctx, x, y) => speckled(ctx, COLORS.grass, x, y, rng(200 + i)));
    }

    for (let i = 0; i < 3; i++) {
        place(`forest${i}`, TILE, TILE, (ctx, x, y) => speckled(ctx, COLORS.forest, x, y, rng(300 + i), 20));
        place(`sand${i}`, TILE, TILE, (ctx, x, y) => speckled(ctx, COLORS.sand, x, y, rng(400 + i), 12));
        place(`path${i}`, TILE, TILE, (ctx, x, y) => speckled(ctx, COLORS.path, x, y, rng(500 + i), 14));
    }

    place("tree", 24, 32, tree);
    place("flowerRed", 5, 6, (ctx, x, y) => flower(ctx, x, y, "#e5604d", "#ffd166"));
    place("flowerYellow", 5, 6, (ctx, x, y) => flower(ctx, x, y, "#ffd166", "#e5604d"));
    place("flowerWhite", 5, 6, (ctx, x, y) => flower(ctx, x, y, "#f4f1e8", "#ffd166"));
    place("flowerBlue", 5, 6, (ctx, x, y) => flower(ctx, x, y, "#7fb2ff", "#f4f1e8"));
    place("tuft", 7, 6, (ctx, x, y) => tuft(ctx, x, y, "#2f7a3e"));
    place("tuftLight", 7, 6, (ctx, x, y) => tuft(ctx, x, y, "#6cc566"));

    place("pebble", 5, 3, (ctx, x, y) => {
        px(ctx, "#a49a8a", x + 1, y, 3, 1);
        px(ctx, "#bdb3a2", x, y + 1, 5, 1);
        px(ctx, "#8d8474", x + 1, y + 2, 3, 1);
    });

    place("mushroom", 5, 5, (ctx, x, y) => {
        px(ctx, "#e5604d", x + 1, y, 3, 1);
        px(ctx, "#e5604d", x, y + 1, 5, 1);
        px(ctx, "#f4f1e8", x + 1, y + 1, 1, 1);
        px(ctx, "#e6d9b8", x + 2, y + 2, 1, 3);
    });

    place("rock", 12, 9, (ctx, x, y) => {
        drawBlob(ctx, x + 6, y + 4, 5, 4, ["#6f7683", "#8d95a3", "#b3bac6"]);
        px(ctx, "#4d535e", x + 1, y + 8, 10, 1);
    });

    return { texture: set, frames };
}

// ── the explorer: a small walking sprite, in three views (down, up, side) ──────────────────────────

function drawExplorer(ctx, dir, step, x, y) {
    const swing = [0, 1, 0, -1][step];
    const skin = "#f1c27d";
    const hair = "#5b3a1f";
    const tunic = "#e5604d";
    const pants = "#3a3f5c";
    const boots = "#2a2118";

    // legs
    if (dir === "side") {
        px(ctx, pants, x + 6 + swing, y + 11, 3, 3);
        px(ctx, boots, x + 6 + swing, y + 14, 3, 1);
        px(ctx, pants, x + 7 - swing, y + 11, 3, 3);
        px(ctx, boots, x + 7 - swing, y + 14, 3, 1);
    } else {
        px(ctx, pants, x + 5, y + 11, 3, 3 - Math.max(0, swing));
        px(ctx, boots, x + 5, y + 14 - Math.max(0, swing), 3, 1);
        px(ctx, pants, x + 8, y + 11, 3, 3 - Math.max(0, -swing));
        px(ctx, boots, x + 8, y + 14 - Math.max(0, -swing), 3, 1);
    }

    // body and arms
    const width = dir === "side" ? 5 : 8;
    const left = dir === "side" ? 5 : 4;
    px(ctx, tunic, x + left, y + 7, width, 5);
    px(ctx, "#b8452f", x + left, y + 11, width, 1);

    if (dir === "side") {
        px(ctx, skin, x + 7 - swing, y + 8, 2, 3);
    } else {
        px(ctx, skin, x + 3, y + 8 + Math.max(0, swing), 1, 3);
        px(ctx, skin, x + 12, y + 8 + Math.max(0, -swing), 1, 3);
        px(ctx, tunic, x + 3, y + 8 + Math.max(0, swing), 1, 2);
        px(ctx, tunic, x + 12, y + 8 + Math.max(0, -swing), 1, 2);
    }

    // head
    const bob = step % 2 === 1 ? 1 : 0;
    px(ctx, skin, x + 4 + (dir === "side" ? 1 : 0), y + 2 + bob, 7, 6);
    px(ctx, hair, x + 4 + (dir === "side" ? 1 : 0), y + 1 + bob, 7, 3);

    if (dir === "down") {
        px(ctx, "#1d1a2b", x + 6, y + 5 + bob, 1, 2);
        px(ctx, "#1d1a2b", x + 9, y + 5 + bob, 1, 2);
        px(ctx, hair, x + 4, y + 3 + bob, 1, 2);
        px(ctx, hair, x + 10, y + 3 + bob, 1, 2);
    } else if (dir === "up") {
        px(ctx, hair, x + 4, y + 1 + bob, 7, 6);
    } else {
        px(ctx, "#1d1a2b", x + 9, y + 5 + bob, 1, 2);
        px(ctx, hair, x + 5, y + 3 + bob, 3, 4);
    }
}

function bakeExplorer() {
    const sheet = createRenderTexture(64, 48);
    const dirs = ["down", "up", "side"];

    sheet.draw(g => {
        g.noStroke();

        dirs.forEach((dir, row) => {
            for (let step = 0; step < 4; step++) {
                drawExplorer(g.context, dir, step, step * 16, row * 16);
            }
        });
    });

    // a texture is an image like any other: SpriteSheet.grid cuts it
    return SpriteSheet.grid(sheet, { frameWidth: 16, frameHeight: 16 });
}

function makeAnimator() {
    const dirs = ["down", "up", "side"];
    const states = {};

    dirs.forEach((dir, row) => {
        states[`idle-${dir}`] = new SpriteAnimation([row * 4], { fps: 1 });
        states[`walk-${dir}`] = new SpriteAnimation([row * 4 + 1, row * 4 + 2, row * 4 + 3, row * 4], { fps: 8 });
    });

    return new SpriteAnimator({
        start: "idle-down",
        states,
        params: { moving: false, dir: "down" },
        transitions: dirs.flatMap(dir => [
            { from: "*", to: `walk-${dir}`, when: p => p.moving && p.dir === dir },
            { from: "*", to: `idle-${dir}`, when: p => !p.moving && p.dir === dir },
        ]),
    });
}

// ── the island ─────────────────────────────────────────────────────────────────────────────────────

const at = (x, y) => (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H ? WATER : kinds[y * MAP_W + x]);
const isLand = (x, y) => at(x, y) !== WATER;

function generate() {
    randomSeed(seed);
    noiseSeed(seed);
    kinds = new Uint8Array(MAP_W * MAP_H);
    treeAt = new Set();
    trees = [];
    const height = new Float32Array(MAP_W * MAP_H);

    for (let y = 0; y < MAP_H; y++) {
        for (let x = 0; x < MAP_W; x++) {
            const dx = (x - MAP_W / 2) / (MAP_W / 2);
            const dy = (y - MAP_H / 2) / (MAP_H / 2);
            const falloff = Math.min(1, Math.hypot(dx * 1.05, dy * 1.15));
            const bumps = fbm(perlin, x * 0.07, y * 0.07, { octaves: 4 });
            height[y * MAP_W + x] = bumps * 0.55 + 0.62 - falloff ** 1.6 * 0.95;
        }
    }

    for (let y = 0; y < MAP_H; y++) {
        for (let x = 0; x < MAP_W; x++) {
            const v = height[y * MAP_W + x];
            let kind = v > 0.22 ? GRASS : WATER;

            if (kind === GRASS && v < 0.3) {
                kind = SAND;
            }

            if (kind === GRASS && fbm(perlin, x * 0.09 + 50, y * 0.09 + 50, { octaves: 3 }) > 0.12) {
                kind = FOREST;
            }

            kinds[y * MAP_W + x] = kind;
        }
    }

    // a winding trail, where a second noise crosses zero, two tiles wide so that its corners connect
    const trail = new Uint8Array(MAP_W * MAP_H);

    for (let y = 0; y < MAP_H; y++) {
        for (let x = 0; x < MAP_W; x++) {
            if (Math.abs(fbm(perlin, x * 0.045 + 200, y * 0.045, { octaves: 2 })) < 0.03) {
                trail[y * MAP_W + x] = 1;
            }
        }
    }

    for (let y = 1; y < MAP_H; y++) {
        for (let x = 1; x < MAP_W; x++) {
            const kind = kinds[y * MAP_W + x];
            const near = trail[y * MAP_W + x] || trail[y * MAP_W + x - 1] || trail[(y - 1) * MAP_W + x];

            if (near && (kind === GRASS || kind === FOREST)) {
                kinds[y * MAP_W + x] = PATH;
            }
        }
    }

    // the trees: thick in the forest, a few elsewhere on the grass
    for (let y = 1; y < MAP_H - 1; y++) {
        for (let x = 1; x < MAP_W - 1; x++) {
            const kind = at(x, y);
            const chance = TREE_CHANCE[kind] ?? 0;

            if (hash(x, y, 1) < chance && !treeAt.has(`${x - 1},${y}`)) {
                treeAt.add(`${x},${y}`);
                trees.push({ x: x * TILE + 8 + (hash(x, y, 2) - 0.5) * 6, y: y * TILE + 14, cell: [x, y] });
            }
        }
    }

    trees.sort((a, b) => a.y - b.y);

    // sparkles on the water, clouds over everything
    sparkles = [];

    for (let i = 0; i < 700; i++) {
        const x = Math.floor(hash(i, 0, 3) * MAP_W);
        const y = Math.floor(hash(i, 1, 3) * MAP_H);

        if (at(x, y) === WATER) {
            sparkles.push({
                x: x * TILE + Math.floor(hash(i, 2, 3) * 15),
                y: y * TILE + Math.floor(hash(i, 3, 3) * 15),
                phase: hash(i, 4, 3),
            });
        }
    }

    clouds = Array.from({ length: 7 }, (_, i) => ({
        x: hash(i, 0, 4) * MAP_W * TILE,
        y: hash(i, 1, 4) * MAP_H * TILE,
        w: 80 + hash(i, 2, 4) * 90,
        h: 28 + hash(i, 3, 4) * 24,
        speed: 5 + hash(i, 4, 4) * 5,
    }));

    // the explorer starts on the land closest to the middle, off the trees
    let best = null;

    for (let y = 0; y < MAP_H; y++) {
        for (let x = 0; x < MAP_W; x++) {
            const free = isLand(x, y) && at(x, y) !== FOREST && !treeNear(x, y, 3);
            const d = Math.hypot(x - MAP_W / 2, y - MAP_H / 2);

            if (free && (best === null || d < best.d)) {
                best = { x, y, d };
            }
        }
    }

    hero.x = best.x * TILE + 8;
    hero.y = best.y * TILE + 12;
    camera = { x: hero.x, y: hero.y };
    chunks = new Map();
    bakedTotal = 0;
    bakeMinimap();
}

/** Whether a tree grows within `radius` cells. */
function treeNear(x, y, radius) {
    for (let j = -radius; j <= radius; j++) {
        for (let i = -radius; i <= radius; i++) {
            if (treeAt.has(`${x + i},${y + j}`)) {
                return true;
            }
        }
    }

    return false;
}

function bakeMinimap() {
    minimap.draw(g => {
        g.noStroke();
        const palette = ["#2f7da3", "#e8cf93", "#4a9c4e", "#336f39", "#b98c5a"];

        for (let y = 0; y < MAP_H; y++) {
            for (let x = 0; x < MAP_W; x++) {
                g.fill(palette[kinds[y * MAP_W + x]]).rect(x, y, 1, 1);
            }
        }

        g.fill("#245a2c");

        for (const tree of trees) {
            g.rect(tree.cell[0], tree.cell[1], 1, 1);
        }
    });
}

// ── baking a chunk: everything that never moves, composed once ─────────────────────────────────────

function baseFrame(kind, x, y) {
    const name = ["water", "sand", "grass", "forest", "path"][kind];
    const count = kind === GRASS ? 4 : 3;
    return `${name}${Math.floor(hash(x, y, 5) * count)}`;
}

function bakeChunk(cx, cy) {
    const texture = createRenderTexture(CHUNK * TILE, CHUNK * TILE);

    texture.draw(g => {
        g.noStroke();

        for (let j = 0; j < CHUNK; j++) {
            for (let i = 0; i < CHUNK; i++) {
                const x = cx * CHUNK + i;
                const y = cy * CHUNK + j;
                const kind = at(x, y);
                const px0 = i * TILE;
                const py0 = j * TILE;
                g.sprite(tiles, baseFrame(kind, x, y), px0, py0, { anchorX: 0, anchorY: 0 });

                if (kind === WATER) {
                    shore(g, x, y, px0, py0);
                } else if (kind === PATH) {
                    pathEdges(g, x, y, px0, py0);
                } else {
                    scatter(g, kind, x, y, px0, py0);
                }
            }
        }

        // the shadow of each tree, under its leaves
        g.fill("#0b2a14").alpha(0.28);

        for (const tree of trees) {
            const x = tree.cell[0];
            const y = tree.cell[1];

            if (x >= cx * CHUNK && x < (cx + 1) * CHUNK && y >= cy * CHUNK && y < (cy + 1) * CHUNK) {
                g.ellipse(tree.x - cx * CHUNK * TILE + 1, tree.y - cy * CHUNK * TILE, 9, 3.5);
            }
        }

        g.alpha(1);
    });

    return texture;
}

/** Foam along the edges of the water that touch land, and in the corners. */
function shore(g, x, y, px0, py0) {
    const land = {
        up: isLand(x, y - 1),
        down: isLand(x, y + 1),
        left: isLand(x - 1, y),
        right: isLand(x + 1, y),
    };

    g.fill("#e8f6fb");

    if (land.up) {
        g.rect(px0, py0, TILE, 2);
    }

    if (land.down) {
        g.rect(px0, py0 + TILE - 2, TILE, 2);
    }

    if (land.left) {
        g.rect(px0, py0, 2, TILE);
    }

    if (land.right) {
        g.rect(px0 + TILE - 2, py0, 2, TILE);
    }

    g.fill("#9fd8ea");

    if (land.up) {
        g.rect(px0, py0 + 2, TILE, 1);
    }

    if (land.down) {
        g.rect(px0, py0 + TILE - 3, TILE, 1);
    }

    if (land.left) {
        g.rect(px0 + 2, py0, 1, TILE);
    }

    if (land.right) {
        g.rect(px0 + TILE - 3, py0, 1, TILE);
    }

    // an outer corner: land only on the diagonal
    const corners = [
        [!land.up && !land.left && isLand(x - 1, y - 1), 0, 0],
        [!land.up && !land.right && isLand(x + 1, y - 1), TILE - 3, 0],
        [!land.down && !land.left && isLand(x - 1, y + 1), 0, TILE - 3],
        [!land.down && !land.right && isLand(x + 1, y + 1), TILE - 3, TILE - 3],
    ];

    for (const [on, ox, oy] of corners) {
        if (on) {
            g.fill("#e8f6fb").rect(px0 + ox, py0 + oy, 3, 3);
        }
    }
}

/** A darker rim and a light line along the sides of a path that meet something else. */
function pathEdges(g, x, y, px0, py0) {
    const sides = [
        [0, -1, px0, py0, TILE, 1],
        [0, 1, px0, py0 + TILE - 1, TILE, 1],
        [-1, 0, px0, py0, 1, TILE],
        [1, 0, px0 + TILE - 1, py0, 1, TILE],
    ];

    for (const [dx, dy, rx, ry, rw, rh] of sides) {
        if (at(x + dx, y + dy) !== PATH) {
            g.fill("#8a6038").rect(rx, ry, rw, rh);
        }
    }
}

/** Little things scattered on the ground, picked by the cell: the same ones every time. */
function scatter(g, kind, x, y, px0, py0) {
    const roll = hash(x, y, 6);
    const ox = px0 + 1 + Math.floor(hash(x, y, 7) * 9);
    const oy = py0 + 1 + Math.floor(hash(x, y, 8) * 8);

    if (kind === GRASS) {
        const pick = GRASS_DECOR.find(([limit]) => roll < limit)?.[1];

        if (pick) {
            g.sprite(tiles, pick, ox, oy, { anchorX: 0, anchorY: 0 });
        }
    } else if (kind === FOREST) {
        if (roll < 0.05) {
            g.sprite(tiles, "mushroom", ox, oy, { anchorX: 0, anchorY: 0 });
        } else if (roll < 0.2) {
            g.sprite(tiles, "tuft", ox, oy, { anchorX: 0, anchorY: 0 });
        }
    } else if (kind === SAND) {
        if (roll < 0.05) {
            g.sprite(tiles, "pebble", ox, oy, { anchorX: 0, anchorY: 0 });
        } else if (roll < 0.065) {
            g.sprite(tiles, "rock", ox, oy - 2, { anchorX: 0, anchorY: 0 });
        }
    }
}

function chunkOf(cx, cy) {
    const key = cy * CHUNKS_X + cx;
    let chunk = chunks.get(key);

    if (!chunk) {
        chunk = bakeChunk(cx, cy);
        chunks.set(key, chunk);
        bakedTotal++;
    }

    return chunk;
}

// ── moving around ──────────────────────────────────────────────────────────────────────────────────

function blocked(x, y) {
    const cx = Math.floor(x / TILE);
    const cy = Math.floor(y / TILE);

    if (!isLand(cx, cy)) {
        return true;
    }

    // a trunk is a small box at the foot of the tree
    return trees.some(tree => Math.abs(tree.x - x) < 5 && Math.abs(tree.y - y) < 3.5);
}

function walk(dt, dx, dy) {
    const speed = 70;
    const length = Math.hypot(dx, dy) || 1;
    const sx = (dx / length) * speed * dt;
    const sy = (dy / length) * speed * dt;
    hero.moving = dx !== 0 || dy !== 0;

    if (!blocked(hero.x + sx + Math.sign(sx) * 3, hero.y)) {
        hero.x += sx;
    }

    if (!blocked(hero.x, hero.y + sy + Math.sign(sy) * 2)) {
        hero.y += sy;
    }

    if (dy !== 0 && Math.abs(dy) >= Math.abs(dx)) {
        hero.dir = dy > 0 ? "down" : "up";
    } else if (dx !== 0) {
        hero.dir = "side";
        hero.flip = dx < 0;
    }
}

// ── the sketch ─────────────────────────────────────────────────────────────────────────────────────

createSketch({
    background: "#3a8fb7",
    yUp: false,
    origin: "center",

    setup() {
        tiles = null;
        const set = bakeTileSet();
        // the tile set, a RenderTexture, cut by name
        tiles = new SpriteSheet(set.texture, set.frames);
        heroSheet = bakeExplorer();
        animator = makeAnimator();
        minimap = createRenderTexture(MAP_W, MAP_H);
        generate();
    },

    update(dt, s) {
        const input = s.input;
        time += dt;
        const dx = input.axis("KeyA", "KeyD") || input.axis("ArrowLeft", "ArrowRight");
        const dy = input.axis("KeyW", "KeyS") || input.axis("ArrowUp", "ArrowDown");
        walk(dt, dx, dy);
        animator.params.moving = hero.moving;
        animator.params.dir = hero.dir;
        animator.update(dt);

        if (input.justPressed("e")) {
            zoom = ZOOMS[(ZOOMS.indexOf(zoom) + 1) % ZOOMS.length];
        }

        if (input.justPressed("t")) {
            baked = !baked;
        }

        if (input.justPressed("r")) {
            seed++;
            generate();
        }

        // the camera follows, on whole screen pixels: pixel art stays still while it scrolls
        camera.x += (hero.x - camera.x) * Math.min(1, dt * 6);
        camera.y += (hero.y - 6 - camera.y) * Math.min(1, dt * 6);
        const halfW = s.width / zoom / 2;
        const halfH = s.height / zoom / 2;
        camera.x = Math.max(halfW, Math.min(MAP_W * TILE - halfW, camera.x));
        camera.y = Math.max(halfH, Math.min(MAP_H * TILE - halfH, camera.y));
    },

    draw(g) {
        g.smoothing(false);
        g.scale(zoom).translate(-Math.round(camera.x * zoom) / zoom, -Math.round(camera.y * zoom) / zoom);
        const bounds = g.visibleBounds();
        view = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
        drawn = { chunks: 0, tiles: 0, sprites: 0 };
        const firstX = Math.max(0, Math.floor(bounds.x / TILE));
        const firstY = Math.max(0, Math.floor(bounds.y / TILE));
        const lastX = Math.min(MAP_W - 1, Math.floor(bounds.maxX / TILE));
        const lastY = Math.min(MAP_H - 1, Math.floor(bounds.maxY / TILE));
        g.noStroke();

        if (baked) {
            // the ground: one image per chunk in view
            for (let cy = Math.floor(firstY / CHUNK); cy <= Math.floor(lastY / CHUNK); cy++) {
                for (let cx = Math.floor(firstX / CHUNK); cx <= Math.floor(lastX / CHUNK); cx++) {
                    g.image(chunkOf(cx, cy), cx * CHUNK * TILE, cy * CHUNK * TILE);
                    drawn.chunks++;
                }
            }
        } else {
            // the same ground, tile by tile: only the base tiles, one draw call each
            for (let y = firstY; y <= lastY; y++) {
                for (let x = firstX; x <= lastX; x++) {
                    g.sprite(tiles, baseFrame(at(x, y), x, y), x * TILE, y * TILE, { anchorX: 0, anchorY: 0 });
                    drawn.tiles++;
                }
            }
        }

        // what moves: the sparkles on the water
        g.fill("#ffffff");

        for (const sparkle of sparkles) {
            const phase = (time * 0.7 + sparkle.phase) % 1;

            if (
                phase < 0.12
                && sparkle.x > bounds.x
                && sparkle.x < bounds.maxX
                && sparkle.y > bounds.y
                && sparkle.y < bounds.maxY
            ) {
                g.rect(sparkle.x, sparkle.y, phase < 0.06 ? 2 : 1, 1);
                drawn.sprites++;
            }
        }

        // the trees and the explorer, from the back to the front
        let heroDrawn = false;

        function drawHero() {
            g.fill("#0b2a14")
                .alpha(0.3)
                .ellipse(hero.x, hero.y - 1, 5, 2)
                .alpha(1);
            g.sprite(heroSheet, animator.frame, hero.x, hero.y, {
                anchorX: 0.5,
                anchorY: 14 / 16,
                flipX: hero.flip && hero.dir === "side",
            });
            drawn.sprites++;
            heroDrawn = true;
        }

        for (const tree of trees) {
            if (tree.x < bounds.x - 16 || tree.x > bounds.maxX + 16 || tree.y < bounds.y || tree.y > bounds.maxY + 34) {
                continue;
            }

            if (!heroDrawn && hero.y < tree.y) {
                drawHero();
            }

            g.sprite(tiles, "tree", tree.x, tree.y, { anchorX: 0.5, anchorY: 30 / 32 });
            drawn.sprites++;
        }

        if (!heroDrawn) {
            drawHero();
        }

        // clouds: soft shadows that drift over the island, in big pixels
        g.fill("#0d2a3a").alpha(0.14);

        for (const cloud of clouds) {
            const x = ((cloud.x + time * cloud.speed) % (MAP_W * TILE + cloud.w)) - cloud.w;

            for (let row = 0; row < cloud.h; row += 4) {
                const t = (row / cloud.h) * 2 - 1;
                const half = Math.sqrt(Math.max(0, 1 - t * t)) * cloud.w * 0.5;
                g.rect(Math.round((x + cloud.w / 2 - half) / 4) * 4, cloud.y + row, Math.round((half * 2) / 4) * 4, 4);
            }
        }

        g.alpha(1);
    },

    drawHud(g, s) {
        // the minimap: a RenderTexture drawn once, with the view and the explorer over it
        const scale = 2;
        const left = s.width - MAP_W * scale - 14;
        const top = 14;
        g.noStroke()
            .fill("#000")
            .alpha(0.45)
            .rect(left - 4, top - 4, MAP_W * scale + 8, MAP_H * scale + 8, 3)
            .alpha(1);
        g.smoothing(false).image(minimap, left, top, MAP_W * scale, MAP_H * scale);
        g.noFill().stroke("#ffffff").strokeWeight(1);
        g.rect(
            left + (view.x / TILE) * scale,
            top + (view.y / TILE) * scale,
            (view.width / TILE) * scale,
            (view.height / TILE) * scale,
        );
        g.noStroke().fill(Math.floor(time * 3) % 2 === 0 ? "#ffd166" : "#ffffff");
        g.rect(left + (hero.x / TILE) * scale - 1, top + (hero.y / TILE) * scale - 1, 3, 3);

        const count = baked ? `${drawn.chunks} chunk images` : `${drawn.tiles} tiles`;
        g.fill("#ffffff").textSize(15).textAlign("left", "top");
        g.text(`${count} + ${drawn.sprites} sprites · ${s.fps.toFixed(0)} fps`, 12, 12);
        g.fill("#e8f5e1").textSize(13);
        g.text(
            `chunks baked: ${bakedTotal} / ${CHUNKS_X * CHUNKS_Y} · zoom ×${zoom} · ${baked ? "baked chunks" : "tile by tile (no decor)"}`,
            12,
            34,
        );
        const keys = `${s.input.keyLabel("KeyW")}${s.input.keyLabel("KeyA")}${s.input.keyLabel("KeyS")}${s.input.keyLabel("KeyD")}`;
        g.text(`${keys} / arrows: walk · E: zoom · T: baked / tile by tile · R: new island`, 12, 54);
    },
});

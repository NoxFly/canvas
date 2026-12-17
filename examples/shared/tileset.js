/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A pixel-art tile set drawn in the page, and a side-scrolling world made of it, for the tilemap examples.
// `makeTileset()` returns a Tileset over a RenderTexture of 8 × 5 tiles of 16 px: grass, dirt, stone, brick, wood,
// planks (solid), water and torch (animated), flowers and mushrooms, mountain slopes and clouds (to tint).
// `generateWorld(map)` fills the layers of a Tilemap from a noise: the same code builds both examples.
import { createRenderTexture, noiseSeed, perlin } from "@noxfly/canvas";
import { Tilemap, Tileset } from "@noxfly/canvas/tilemap";

export const TILE = 16;

/** The tiles, by their index in the tile set (a map holds `tileset.gid(index)`). */
export const T = {
    GRASS: 0,
    DIRT: 1,
    STONE: 2,
    BRICK: 3,
    CRATE: 4,
    PEBBLES: 5,
    MOSS: 6,
    PLANKS: 7,
    WATER: 8,
    DEEP_WATER: 12,
    TORCH: 16,
    FLOWER_RED: 20,
    FLOWER_YELLOW: 21,
    TUFT: 22,
    MUSHROOM: 23,
    SLOPE_UP: 24,
    SLOPE_DOWN: 25,
    MOUNTAIN: 26,
    MOUNTAIN_TOP: 27,
    CLOUD_LEFT: 28,
    CLOUD_MIDDLE: 29,
    CLOUD_RIGHT: 30,
    PUFF: 31,
    // the same mountains, already blue: for the editors that have no tint on a layer
    BLUE_SLOPE_UP: 32,
    BLUE_SLOPE_DOWN: 33,
    BLUE_MOUNTAIN: 34,
    BLUE_MOUNTAIN_TOP: 35,
};

const COLUMNS = 8;
const ROWS = 5;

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

/** A column of the world, hashed to 0..1: the same for the same seed. */
function hash(x, salt, seed) {
    let h = Math.imul(x + 374761393, 668265263) ^ Math.imul(salt + seed * 31, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function px(ctx, color, x, y, w = 1, h = 1) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
}

/** A tile filled with a color and sprinkled with dark and light dots. */
function speckled(ctx, x, y, [base, dark, light], random, dots) {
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

const DIRT = ["#8a5a3b", "#74492e", "#a06c47"];
const STONE = ["#7b8494", "#646d7e", "#97a0b0"];

function grass(ctx, x, y, random) {
    speckled(ctx, x, y, DIRT, random, 10);
    px(ctx, "#4a9c4e", x, y, TILE, 5);
    px(ctx, "#5cae56", x, y, TILE, 2);

    // the blades hang over the dirt, a few pixels long
    for (let i = 0; i < TILE; i++) {
        const length = 5 + Math.floor(random() * 3);
        px(ctx, i % 2 === 0 ? "#4a9c4e" : "#3d8a43", x + i, y + 4, 1, length - 4);
    }

    for (let i = 0; i < 5; i++) {
        px(ctx, "#7ac36b", x + Math.floor(random() * 16), y + Math.floor(random() * 3), 1, 1);
    }
}

function pebbles(ctx, x, y, random) {
    speckled(ctx, x, y, DIRT, random, 8);

    for (let i = 0; i < 4; i++) {
        const sx = x + 1 + Math.floor(random() * 12);
        const sy = y + 1 + Math.floor(random() * 12);
        px(ctx, "#5a4638", sx, sy + 1, 3, 2);
        px(ctx, "#b8a38c", sx, sy, 3, 2);
        px(ctx, "#d7c6af", sx, sy, 1, 1);
    }
}

function stone(ctx, x, y, random, mossy = false) {
    speckled(ctx, x, y, STONE, random, 14);

    // cracks
    for (let i = 0; i < 2; i++) {
        let cx = x + 2 + Math.floor(random() * 11);
        let cy = y + 2 + Math.floor(random() * 6);

        for (let step = 0; step < 5; step++) {
            px(ctx, "#4d5565", cx, cy);
            cx += random() < 0.5 ? 1 : 0;
            cy += 1;
        }
    }

    if (mossy) {
        px(ctx, "#4a9c4e", x, y, TILE, 3);
        px(ctx, "#5cae56", x, y, TILE, 1);

        for (let i = 0; i < TILE; i++) {
            if (random() < 0.5) {
                px(ctx, "#3d8a43", x + i, y + 3, 1, 1 + Math.floor(random() * 3));
            }
        }
    }
}

function brick(ctx, x, y) {
    px(ctx, "#5c3029", x, y, TILE, TILE);

    for (let row = 0; row < 4; row++) {
        const shift = row % 2 === 0 ? 0 : 4;

        for (let col = -1; col < 3; col++) {
            const bx = x + col * 8 + shift;
            const left = Math.max(x, bx);
            const right = Math.min(x + TILE, bx + 7);

            if (right > left) {
                px(ctx, "#b3665a", left, y + row * 4, right - left, 3);
                px(ctx, "#cf8174", left, y + row * 4, right - left, 1);
            }
        }
    }
}

function crate(ctx, x, y) {
    px(ctx, "#6e4a22", x, y, TILE, TILE);
    px(ctx, "#b07a3b", x + 1, y + 1, 14, 14);
    px(ctx, "#c98f4a", x + 1, y + 1, 14, 1);
    px(ctx, "#8d5f2b", x + 3, y + 3, 10, 10);
    px(ctx, "#b07a3b", x + 4, y + 4, 8, 8);

    // the braces, corner to corner
    for (let i = 0; i < 8; i++) {
        px(ctx, "#8d5f2b", x + 4 + i, y + 4 + i);
        px(ctx, "#8d5f2b", x + 11 - i, y + 4 + i);
    }
}

function planks(ctx, x, y) {
    px(ctx, "#6e4a22", x, y, TILE, TILE);

    for (let row = 0; row < 2; row++) {
        px(ctx, "#c08a50", x, y + row * 8, TILE, 7);
        px(ctx, "#d6a367", x, y + row * 8, TILE, 1);
        px(ctx, "#8d5f2b", x + 2 + row * 6, y + row * 8 + 3, 3, 1);
        px(ctx, "#4a3216", x + 1, y + row * 8 + 2, 1, 1);
        px(ctx, "#4a3216", x + 14, y + row * 8 + 5, 1, 1);
    }
}

/** The surface of the water: the top of a wave line that goes by a quarter of its length each frame. */
function water(ctx, x, y, frame) {
    px(ctx, "#3a8fb7", x, y + 3, TILE, TILE - 3);

    for (let i = 0; i < TILE; i++) {
        const wave = Math.round(Math.sin(((i + frame * 4) / TILE) * Math.PI * 2) * 1.2);
        px(ctx, "#3a8fb7", x + i, y + 2 + wave, 1, 2);
        px(ctx, "#8fd4ea", x + i, y + 2 + wave, 1, 1);
    }

    px(ctx, "#56add0", x + ((frame * 5) % 12) + 1, y + 7, 3, 1);
    px(ctx, "#56add0", x + ((frame * 5 + 7) % 12) + 1, y + 11, 2, 1);
}

function deepWater(ctx, x, y, random) {
    speckled(ctx, x, y, ["#3a8fb7", "#2f7da3", "#56add0"], random, 9);
}

function torch(ctx, x, y, frame) {
    // the glow, then the stick and its bracket
    ctx.fillStyle = "rgba(255, 190, 90, 0.16)";
    ctx.beginPath();
    ctx.arc(x + 8, y + 6, 8, 0, Math.PI * 2);
    ctx.fill();
    px(ctx, "#4a3216", x + 7, y + 8, 2, 8);
    px(ctx, "#6e4a22", x + 7, y + 8, 1, 8);
    px(ctx, "#5d6b82", x + 5, y + 7, 6, 2);
    // the flame: its height and its lean change with the frame
    const lean = [0, 1, 0, -1][frame];
    const height = [6, 7, 8, 7][frame];
    px(ctx, "#e8453c", x + 6 + lean, y + 7 - height + 3, 4, height - 2);
    px(ctx, "#ff9a3c", x + 7 + lean, y + 7 - height + 2, 2, height - 1);
    px(ctx, "#ffd84a", x + 7 + lean, y + 7 - height + 4, 2, Math.max(2, height - 4));
    px(ctx, "#fff3b0", x + 7 + lean, y + 6, 1, 1);
}

function flower(ctx, x, y, petals, middle) {
    px(ctx, "#3d8a43", x + 8, y + 9, 1, 7);
    px(ctx, "#4a9c4e", x + 6, y + 12, 2, 1);
    px(ctx, "#4a9c4e", x + 9, y + 13, 2, 1);
    px(ctx, petals, x + 7, y + 7, 3, 3);
    px(ctx, petals, x + 6, y + 8, 5, 1);
    px(ctx, middle, x + 8, y + 8);
}

function tuft(ctx, x, y) {
    for (const [dx, h, color] of [
        [4, 5, "#3d8a43"],
        [6, 8, "#4a9c4e"],
        [8, 6, "#5cae56"],
        [10, 9, "#4a9c4e"],
        [12, 4, "#3d8a43"],
    ]) {
        px(ctx, color, x + dx, y + 16 - h, 1, h);
    }
}

function mushroom(ctx, x, y) {
    px(ctx, "#efe3c8", x + 7, y + 11, 3, 5);
    px(ctx, "#c9b88f", x + 9, y + 12, 1, 4);
    px(ctx, "#e8453c", x + 5, y + 8, 7, 3);
    px(ctx, "#e8453c", x + 6, y + 7, 5, 1);
    px(ctx, "#ffffff", x + 6, y + 8, 1, 1);
    px(ctx, "#ffffff", x + 9, y + 7, 2, 1);
    px(ctx, "#b8302a", x + 5, y + 10, 7, 1);
}

/** The slopes and the body of a mountain, pale: each layer tints them its own blue. */
function mountain(ctx, x, y, kind, [light, body, shade] = ["#f0f4ff", "#cfd8ef", "#bcc7e6"]) {
    if (kind === "fill" || kind === "top") {
        px(ctx, body, x, y, TILE, TILE);

        for (let i = 3; i < TILE; i += 5) {
            px(ctx, shade, x + i, y, 1, TILE);
        }

        if (kind === "top") {
            px(ctx, light, x, y, TILE, 2);
        }

        return;
    }

    for (let i = 0; i < TILE; i++) {
        // up: the line climbs to the right, down: it falls
        const edge = kind === "up" ? TILE - 1 - i : i;
        px(ctx, body, x + i, y + edge, 1, TILE - edge);
        px(ctx, light, x + i, y + edge, 1, Math.min(2, TILE - edge));

        if (i % 5 === 3) {
            px(ctx, shade, x + i, y + edge + 2, 1, Math.max(0, TILE - edge - 2));
        }
    }
}

/** Three tiles of one cloud, and a small puff. */
function clouds(ctx, x, y) {
    const circles = [
        [10, 10, 6],
        [22, 7, 8],
        [35, 9, 7],
        [42, 11, 4],
    ];

    for (let j = 0; j < TILE; j++) {
        for (let i = 0; i < TILE * 3; i++) {
            const inside = circles.some(([cx, cy, r]) => (i + 0.5 - cx) ** 2 + (j + 0.5 - cy) ** 2 <= r * r) && j < 14;

            if (inside) {
                const edge = !circles.some(([cx, cy, r]) => (i + 0.5 - cx) ** 2 + (j - 1 + 0.5 - cy) ** 2 <= r * r);
                const top = edge ? "#ffffff" : "#f7fbff";
                px(ctx, j >= 11 ? "#dbe7f5" : top, x + i, y + j);
            }
        }
    }

    // the small puff, in the tile next to them
    const px0 = x + TILE * 3;

    for (let j = 0; j < TILE; j++) {
        for (let i = 0; i < TILE; i++) {
            const inside = (i + 0.5 - 8) ** 2 + (j + 0.5 - 9) ** 2 <= 6.5 ** 2 && j < 13;

            if (inside) {
                px(ctx, j >= 10 ? "#dbe7f5" : "#f7fbff", px0 + i, y + j);
            }
        }
    }
}

/** What each tile is: the ground blocks, and the animated water and torch. */
const PROPS = {
    [T.GRASS]: { solid: true, properties: { material: "grass" } },
    [T.DIRT]: { solid: true, properties: { material: "dirt" } },
    [T.STONE]: { solid: true, properties: { material: "stone" } },
    [T.BRICK]: { solid: true, properties: { material: "brick" } },
    [T.CRATE]: { solid: true, properties: { material: "wood" } },
    [T.PEBBLES]: { solid: true, properties: { material: "dirt" } },
    [T.MOSS]: { solid: true, properties: { material: "stone" } },
    [T.PLANKS]: { solid: true, properties: { material: "wood" } },
    [T.WATER]: { animation: [0, 1, 2, 3].map(frame => ({ tile: T.WATER + frame, duration: 0.2 })) },
    [T.TORCH]: { animation: [0, 1, 2, 3].map(frame => ({ tile: T.TORCH + frame, duration: 0.11 })) },
};

/** The tile set: drawn once into a RenderTexture, then cut like any picture. */
export function makeTileset(options = {}) {
    const texture = createRenderTexture(COLUMNS * TILE, ROWS * TILE);
    const at = index => [(index % COLUMNS) * TILE, Math.floor(index / COLUMNS) * TILE];

    texture.draw(g => {
        const ctx = g.context;
        const random = rng(2024);
        grass(ctx, ...at(T.GRASS), random);
        speckled(ctx, ...at(T.DIRT), DIRT, random, 12);
        stone(ctx, ...at(T.STONE), random);
        brick(ctx, ...at(T.BRICK));
        crate(ctx, ...at(T.CRATE));
        pebbles(ctx, ...at(T.PEBBLES), random);
        stone(ctx, ...at(T.MOSS), random, true);
        planks(ctx, ...at(T.PLANKS));

        for (let frame = 0; frame < 4; frame++) {
            water(ctx, ...at(T.WATER + frame), frame);
            torch(ctx, ...at(T.TORCH + frame), frame);
        }

        deepWater(ctx, ...at(T.DEEP_WATER), random);
        flower(ctx, ...at(T.FLOWER_RED), "#e8453c", "#ffd84a");
        flower(ctx, ...at(T.FLOWER_YELLOW), "#ffd84a", "#c98a00");
        tuft(ctx, ...at(T.TUFT));
        mushroom(ctx, ...at(T.MUSHROOM));
        mountain(ctx, ...at(T.SLOPE_UP), "up");
        mountain(ctx, ...at(T.SLOPE_DOWN), "down");
        mountain(ctx, ...at(T.MOUNTAIN), "fill");
        mountain(ctx, ...at(T.MOUNTAIN_TOP), "top");
        clouds(ctx, ...at(T.CLOUD_LEFT));
        const blue = ["#b4c6f2", "#8da3dc", "#7d94d0"];
        mountain(ctx, ...at(T.BLUE_SLOPE_UP), "up", blue);
        mountain(ctx, ...at(T.BLUE_SLOPE_DOWN), "down", blue);
        mountain(ctx, ...at(T.BLUE_MOUNTAIN), "fill", blue);
        mountain(ctx, ...at(T.BLUE_MOUNTAIN_TOP), "top", blue);
    });

    return Tileset.grid(texture, { tileWidth: TILE, tileHeight: TILE, tiles: PROPS, ...options });
}

/**
 * A side-scrolling world of `width` × `height` tiles in the layers of `map`: clouds and two ranges of mountains that
 * scroll slower than the ground (parallax, one tile set tinted twice), the ground (grass, dirt, then stone and
 * brick), planks floating in the air, the decor (flowers, mushrooms, torches), and lakes whose surface is animated.
 * Returns where things are, so that an example can put a hero and coins in it.
 */
export function generateWorld(map, { width = 256, height = 40, seed = 1 } = {}) {
    const tileset = map.tilesets[0];
    const gid = index => tileset.gid(index);
    noiseSeed(seed);
    const water = Math.round(height * 0.63);
    const surface = [];

    for (let column = 0; column < width; column++) {
        const hills = perlin(column * 0.045, seed * 3.1) * 7 + perlin(column * 0.13, seed * 7.7) * 2;
        surface.push(Math.max(10, Math.min(height - 8, Math.round(height * 0.6 + hills))));
    }

    const layers = {
        sky: map.layer("sky", { order: 0, parallax: { x: 0.06, y: 0.85 } }),
        far: map.layer("far mountains", { order: 1, parallax: { x: 0.2, y: 1 }, tint: "#9db2e4" }),
        near: map.layer("near mountains", { order: 2, parallax: { x: 0.45, y: 1 }, tint: "#6f86c4" }),
        ground: map.layer("ground", { order: 3 }),
        decor: map.layer("decor", { order: 4 }),
        water: map.layer("water", { order: 5, opacity: 0.7 }),
    };

    // the sky: clouds scattered, and small puffs
    for (let i = 0; i < width / 9; i++) {
        const column = Math.floor(hash(i, 1, seed) * (width + 24)) - 12;
        const row = 2 + Math.floor(hash(i, 2, seed) * 10);

        if (hash(i, 3, seed) < 0.3) {
            layers.sky.set(column, row, gid(T.PUFF));
        } else {
            layers.sky
                .set(column, row, gid(T.CLOUD_LEFT))
                .set(column + 1, row, gid(T.CLOUD_MIDDLE))
                .set(column + 2, row, gid(T.CLOUD_RIGHT));
        }
    }

    // two mountain ranges: a profile that goes up or down by one tile at a time, with slopes between
    for (const [layer, bottom, amplitude, salt] of [
        [layers.far, height * 0.74, 12, 11],
        [layers.near, height * 0.76, 8, 23],
    ]) {
        const edges = [];

        for (let column = 0; column <= width + 40; column++) {
            // a ridge: the peaks are where the noise crosses 0
            const ridge = 1 - Math.abs(perlin(column * 0.045, salt + seed * 1.7)) * 1.8;
            edges.push(Math.round(bottom - Math.max(0, ridge) * amplitude));
        }

        // each profile step is at most one tile
        for (let column = 1; column < edges.length; column++) {
            edges[column] = Math.max(edges[column - 1] - 1, Math.min(edges[column - 1] + 1, edges[column]));
        }

        for (let column = 0; column < width + 40; column++) {
            const left = edges[column];
            const right = edges[column + 1];
            const x = column - 20;
            // rows count down from the top of the map: a smaller row is higher
            const top = Math.min(left, right);
            let kind = T.MOUNTAIN_TOP;

            if (left > right) {
                kind = T.SLOPE_UP;
            } else if (left < right) {
                kind = T.SLOPE_DOWN;
            }

            layer.set(x, top, gid(kind));

            for (let row = top + 1; row < height; row++) {
                layer.set(x, row, gid(T.MOUNTAIN));
            }
        }
    }

    const torches = [];

    for (let column = 0; column < width; column++) {
        const top = surface[column];
        const lake = top > water;
        layers.ground.set(column, top, gid(lake ? T.PEBBLES : T.GRASS));

        for (let row = top + 1; row < height; row++) {
            const depth = row - top;
            let tile = T.STONE;

            if (depth < 4) {
                tile = hash(column * 64 + row, 5, seed) < 0.12 ? T.PEBBLES : T.DIRT;
            } else if (hash(column * 64 + row, 6, seed) < 0.07) {
                tile = T.BRICK;
            } else if (depth === 4 && hash(column, 7, seed) < 0.4) {
                tile = T.MOSS;
            }

            layers.ground.set(column, row, gid(tile));
        }

        if (lake) {
            layers.water.set(column, water, gid(T.WATER));

            for (let row = water + 1; row < top; row++) {
                layers.water.set(column, row, gid(T.DEEP_WATER));
            }

            continue;
        }

        // the decor stands on the grass
        const roll = hash(column, 8, seed);
        const flat = surface[column - 1] === top && surface[column + 1] === top;

        if (flat && column % 23 === 11) {
            layers.decor.set(column, top - 1, gid(T.TORCH));
            torches.push(column);
        } else if (roll < 0.05) {
            layers.decor.set(column, top - 1, gid(T.FLOWER_RED));
        } else if (roll < 0.1) {
            layers.decor.set(column, top - 1, gid(T.FLOWER_YELLOW));
        } else if (roll < 0.2) {
            layers.decor.set(column, top - 1, gid(T.TUFT));
        } else if (roll < 0.23) {
            layers.decor.set(column, top - 1, gid(T.MUSHROOM));
        }
    }

    // planks in the air, over the lakes and the hills
    const platforms = [];

    for (let i = 0; i < width / 14; i++) {
        const column = 6 + Math.floor(hash(i, 9, seed) * (width - 16));
        const length = 3 + Math.floor(hash(i, 10, seed) * 3);
        const row = Math.min(...surface.slice(column, column + length)) - 4 - Math.floor(hash(i, 11, seed) * 3);

        for (let c = 0; c < length; c++) {
            layers.ground.set(column + c, row, gid(c === 0 || c === length - 1 ? T.BRICK : T.PLANKS));
            layers.decor.set(column + c, row, 0);
        }

        platforms.push({ column, row, length });
    }

    return { surface, water, width, height, torches, platforms, layers };
}

/** A tilemap of 16 px cells over a fresh tile set. */
export function makeMap(options = {}) {
    const tileset = makeTileset(options);
    return new Tilemap({ tileWidth: TILE, tileHeight: TILE, tilesets: [tileset] });
}

const SKY = ["#4aa6dc", "#63b8e6", "#82c9ee", "#a4d9f3", "#c6e8f6"];

/** The sky: bands of flat color over the view, behind everything and still. */
export function drawSky(g) {
    const bounds = g.visibleBounds();
    const band = bounds.height / SKY.length;
    g.noStroke();

    SKY.forEach((color, i) => {
        g.fill(color).rect(bounds.x, bounds.maxY - (i + 1) * band, bounds.width, band + 1);
    });
}

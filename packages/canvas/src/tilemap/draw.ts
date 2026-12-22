/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Rect } from "../core/geometry/rect";
import type { Graphics, SpriteOptions } from "../render/graphics";
import { createRenderTexture } from "../render/render-texture";
import { SpriteSheet } from "../render/sprite";
import { CHUNK_SIZE, type TileChunk, type TileLayer } from "./layer";
import type { Tilemap, TileRange } from "./tilemap";
import { FLIP_D, FLIP_H, FLIP_V, type Tileset } from "./tileset";

/** How the tiles of a layer reach the screen. */
export type TileStrategy = "auto" | "bake" | "tiles";

/** A chunk drawn once into a texture, and the tiles that move and so cannot be in it. */
interface Baked {
    readonly sheet: SpriteSheet;
    readonly version: number;
    readonly animated: readonly { id: number; column: number; row: number }[];
}

/** What the last {@link Tilemap.draw} sent to the renderer. */
export interface TileDrawStats {
    /** Pictures of single tiles drawn: the tiles of the strategy `"tiles"`, and the animated ones over baked chunks. */
    tiles: number;
    /** Pictures of baked chunks drawn. */
    chunks: number;
    /** Chunks drawn into their texture: the first time, and each time they changed. */
    baked: number;
}

/** A cell of the space being drawn: its left edge and its top edge, as the screen sees them. */
interface Cell {
    left: number;
    top: number;
    width: number;
    height: number;
}

const baked = new WeakMap<TileLayer, Map<number, Baked>>();

/**
 * How a tile's picture is turned by its flip bits, in the order Tiled applies them (diagonal, then horizontal,
 * then vertical): a clockwise quarter turns, and mirrors. Written as the turn after the mirrors.
 */
function turned(id: number): { quarters: number; flipX: boolean; flipY: boolean } {
    const h = (id & FLIP_H) !== 0;
    const v = (id & FLIP_V) !== 0;

    if ((id & FLIP_D) === 0) {
        return { quarters: 0, flipX: h, flipY: v };
    }

    if (h && v) {
        return { quarters: -1, flipX: false, flipY: true };
    }

    if (h) {
        return { quarters: 1, flipX: false, flipY: false };
    }

    if (v) {
        return { quarters: -1, flipX: false, flipY: false };
    }

    return { quarters: 1, flipX: false, flipY: true };
}

/** Draws one tile of `tileset` in `cell`: centered when it is the size of the cell, on its bottom-left corner when not. */
function placeTile(
    g: Graphics,
    tileset: Tileset,
    id: number,
    index: number,
    cell: Cell,
    tint: SpriteOptions["tint"],
): void {
    const up = g.yUp;
    const options: SpriteOptions = { ...(tint === undefined ? {} : { tint }) };
    const sameSize = tileset.tileWidth === cell.width && tileset.tileHeight === cell.height;

    if (!sameSize) {
        options.anchorX = 0;
        options.anchorY = 1;
        g.sprite(tileset.sheet, index, cell.left, up ? cell.top - cell.height : cell.top + cell.height, options);
        return;
    }

    const flips = turned(id);

    if (flips.flipX) {
        options.flipX = true;
    }

    if (flips.flipY) {
        options.flipY = true;
    }

    if (flips.quarters !== 0) {
        // a positive rotation is anticlockwise in a Y-up space
        options.rotation = ((up ? -flips.quarters : flips.quarters) * Math.PI) / 2;
    }

    g.sprite(
        tileset.sheet,
        index,
        cell.left + cell.width / 2,
        up ? cell.top - cell.height / 2 : cell.top + cell.height / 2,
        options,
    );
}

/** The cell of the tile (column, row) in the space of `g`. */
function cellOf(map: Tilemap, g: Graphics, column: number, row: number): Cell {
    const rect = map.tileBounds(column, row);
    return { left: rect.x, top: g.yUp ? rect.maxY : rect.y, width: rect.width, height: rect.height };
}

function drawChunkTiles(
    g: Graphics,
    map: Tilemap,
    chunk: TileChunk,
    range: TileRange,
    time: number,
    tint: SpriteOptions["tint"],
    stats: TileDrawStats,
): void {
    const column0 = chunk.column * CHUNK_SIZE;
    const row0 = chunk.row * CHUNK_SIZE;
    const first = { i: Math.max(0, range.column0 - column0), j: Math.max(0, range.row0 - row0) };
    const last = {
        i: Math.min(CHUNK_SIZE - 1, range.column1 - column0),
        j: Math.min(CHUNK_SIZE - 1, range.row1 - row0),
    };

    for (let j = first.j; j <= last.j; j++) {
        for (let i = first.i; i <= last.i; i++) {
            const id = chunk.tiles[j * CHUNK_SIZE + i] as number;
            const tileset = id === 0 ? undefined : map.tilesetOf(id);

            if (tileset) {
                placeTile(g, tileset, id, tileset.frameAt(id, time), cellOf(map, g, column0 + i, row0 + j), tint);
                stats.tiles++;
            }
        }
    }
}

/** Draws the chunk into a texture of its own, the first time and each time it changed. */
function bake(map: Tilemap, layer: TileLayer, chunk: TileChunk, stats: TileDrawStats): Baked {
    const cache = baked.get(layer) ?? new Map<number, Baked>();
    baked.set(layer, cache);
    const key = (chunk.column + 32768) * 65536 + (chunk.row + 32768);
    const kept = cache.get(key);

    if (kept && kept.version === chunk.version) {
        return kept;
    }

    stats.baked++;
    const width = CHUNK_SIZE * map.tileWidth;
    const height = CHUNK_SIZE * map.tileHeight;
    const texture = createRenderTexture(width, height);
    const animated: { id: number; column: number; row: number }[] = [];
    const up = map.origin === "bottom-left";

    texture.draw(g => {
        for (let j = 0; j < CHUNK_SIZE; j++) {
            for (let i = 0; i < CHUNK_SIZE; i++) {
                const id = chunk.tiles[j * CHUNK_SIZE + i] as number;
                const tileset = id === 0 ? undefined : map.tilesetOf(id);

                if (!tileset) {
                    continue;
                }

                if (tileset.animated(id)) {
                    animated.push({ id, column: chunk.column * CHUNK_SIZE + i, row: chunk.row * CHUNK_SIZE + j });
                    continue;
                }

                // the texture is seen from above, the way the map is read: rows go up from the bottom for "bottom-left"
                const placed = up ? CHUNK_SIZE - 1 - j : j;
                const cell = {
                    left: i * map.tileWidth,
                    top: placed * map.tileHeight,
                    width: map.tileWidth,
                    height: map.tileHeight,
                };
                placeTile(g, tileset, id, tileset.indexOf(id), cell, undefined);
            }
        }
    });

    const made: Baked = {
        sheet: new SpriteSheet(texture, [{ x: 0, y: 0, width, height }]),
        version: chunk.version,
        animated,
    };
    cache.set(key, made);
    return made;
}

/** Draws a layer: what is in the view of `g`, whatever the camera. */
export function drawLayer(
    g: Graphics,
    map: Tilemap,
    layer: TileLayer,
    time: number,
    strategy: "bake" | "tiles",
    stats: TileDrawStats,
): void {
    if (!layer.visible || layer.opacity <= 0) {
        return;
    }

    g.push();
    // the tiles (and the baked chunks) are laid edge to edge: no smooth edge between two of them, that would be a seam
    g.renderer.setSharpEdges?.(true);

    // a layer that scrolls slower is the world moved back toward the view's center
    const view = g.visibleBounds();
    const shiftX = view.center.x * (1 - layer.parallax.x);
    const shiftY = view.center.y * (1 - layer.parallax.y);

    if (shiftX !== 0 || shiftY !== 0) {
        g.translate(shiftX, shiftY);
    }

    if (layer.opacity < 1) {
        g.alpha(g.renderer.alpha * layer.opacity);
    }

    const bounds = g.visibleBounds();
    const range = map.tileRange(bounds, strategy === "tiles" ? 1 : 0);
    const tint = layer.tint;
    const firstChunk = { x: Math.floor(range.column0 / CHUNK_SIZE), y: Math.floor(range.row0 / CHUNK_SIZE) };
    const lastChunk = { x: Math.floor(range.column1 / CHUNK_SIZE), y: Math.floor(range.row1 / CHUNK_SIZE) };

    for (let cy = firstChunk.y; cy <= lastChunk.y; cy++) {
        for (let cx = firstChunk.x; cx <= lastChunk.x; cx++) {
            const chunk = layer.chunk(cx, cy);

            if (!chunk || chunk.count === 0) {
                continue;
            }

            if (strategy === "tiles") {
                drawChunkTiles(g, map, chunk, range, time, tint, stats);
                continue;
            }

            const picture = bake(map, layer, chunk, stats);
            const corner = map.tileBounds(cx * CHUNK_SIZE, cy * CHUNK_SIZE);
            const opposite = map.tileBounds(cx * CHUNK_SIZE + CHUNK_SIZE - 1, cy * CHUNK_SIZE + CHUNK_SIZE - 1);
            const box = new Rect(corner.x, corner.y, corner.width, corner.height).union(opposite);
            const options: SpriteOptions = { anchorX: 0, anchorY: 0, ...(tint === undefined ? {} : { tint }) };
            g.sprite(picture.sheet, 0, box.x, g.yUp ? box.maxY : box.y, options);
            stats.chunks++;

            for (const tile of picture.animated) {
                const tileset = map.tilesetOf(tile.id);

                if (tileset) {
                    placeTile(
                        g,
                        tileset,
                        tile.id,
                        tileset.frameAt(tile.id, time),
                        cellOf(map, g, tile.column, tile.row),
                        tint,
                    );
                    stats.tiles++;
                }
            }
        }
    }

    g.pop();
}

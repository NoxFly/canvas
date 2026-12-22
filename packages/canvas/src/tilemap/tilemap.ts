/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Rect, type RectLike } from "../core/geometry/rect";
import type { Graphics } from "../render/graphics";
import { normalMapOf } from "../render/normal-map";
import { warnOnce } from "../render/paint";
import { drawLayer, type TileDrawStats, type TileStrategy } from "./draw";
import { TileLayer, type TileLayerOptions } from "./layer";
import type { Tileset } from "./tileset";

/** Where the cell (0, 0) sits on the world's origin, and which way the rows run. */
export type TilemapOrigin = "top-left" | "center" | "bottom-left";

export interface TilemapOptions {
    /** Size of a cell of the map, in world units. */
    tileWidth: number;
    tileHeight: number;
    /** The tilesets the ids refer to (each has its own `firstGid`). */
    tilesets: readonly Tileset[];
    /**
     * `"top-left"` (default, as Tiled): the top-left corner of the cell (0, 0) is the origin, rows go down.
     * `"center"`: the center of the cell (0, 0) is the origin, rows go down. `"bottom-left"`: the bottom-left
     * corner of the cell (0, 0) is the origin, rows go **up**.
     */
    origin?: TilemapOrigin;
    /** The Y axis of the space the map is drawn in points up (the default, as in a sketch). Default `true`. */
    yUp?: boolean;
}

export interface TileDrawOptions {
    /**
     * `"tiles"`: one image per tile, which the WebGL renderer batches; `"bake"`: each chunk of 16 × 16 tiles drawn
     * once into a texture and shown as one image, which suits the 2D renderer. Default `"auto"`: by renderer.
     * With WebGL, a map whose tilesets have a normal map draws its tiles one by one: a baked chunk would lose them.
     */
    strategy?: TileStrategy;
    /** The time of the tile animations, instead of the map's own. */
    time?: number;
    /**
     * Only the layers of these names, in the map's order: draw the ones behind your sprites, then the ones in front
     * (the next call resets {@link Tilemap.stats}). Default: all of them.
     */
    layers?: readonly string[];
}

/** A rectangle of cells, the last column and row included. */
export interface TileRange {
    column0: number;
    row0: number;
    column1: number;
    row1: number;
}

/**
 * A map of tiles: layers of ids over tilesets, drawn in the space of `g`. A tile is an id, not an entity: a
 * layer holds a million of them in typed arrays. The world stays Y up; the row 0 is the top of the map.
 * ```
 * const map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tiles] });
 * map.layer("ground").paste(rows);
 * draw(g) { map.update(dt); map.draw(g); }
 * ```
 */
export class Tilemap {
    public readonly tileWidth: number;
    public readonly tileHeight: number;
    public readonly tilesets: readonly Tileset[];
    public readonly origin: TilemapOrigin;
    public readonly yUp: boolean;
    /** Seconds the tile animations have played: advanced by {@link Tilemap.update}. */
    public time = 0;
    /** What the last {@link Tilemap.draw} drew: for a HUD, or to see what the strategy saves. */
    public readonly stats: TileDrawStats = { tiles: 0, chunks: 0, baked: 0 };
    readonly #layers = new Map<string, TileLayer>();
    readonly #offsetX: number;
    readonly #offsetY: number;

    public constructor(options: TilemapOptions) {
        if (!(options.tileWidth > 0) || !(options.tileHeight > 0)) {
            throw new RangeError("Tilemap: tileWidth and tileHeight must be positive");
        }

        this.tileWidth = options.tileWidth;
        this.tileHeight = options.tileHeight;
        this.tilesets = [...options.tilesets].sort((a, b) => b.firstGid - a.firstGid);
        this.origin = options.origin ?? "top-left";
        this.yUp = options.yUp ?? true;
        const centered = this.origin === "center";
        this.#offsetX = centered ? this.tileWidth / 2 : 0;
        this.#offsetY = centered ? this.tileHeight / 2 : 0;
    }

    /** The layers, in drawing order. */
    public get layers(): readonly TileLayer[] {
        return [...this.#layers.values()].sort((a, b) => a.order - b.order);
    }

    /** The layer of that name; created, with `options`, when there is none. */
    public layer(name: string, options?: TileLayerOptions): TileLayer {
        let layer = this.#layers.get(name);

        if (!layer) {
            layer = new TileLayer(this, name, this.#layers.size, options);
            this.#layers.set(name, layer);
        } else if (options) {
            Object.assign(layer, {
                ...(options.opacity === undefined ? {} : { opacity: options.opacity }),
                ...(options.visible === undefined ? {} : { visible: options.visible }),
                ...(options.order === undefined ? {} : { order: options.order }),
            });

            if (options.tint !== undefined) {
                layer.tint = options.tint;
            }

            if (options.parallax !== undefined) {
                layer.parallax =
                    typeof options.parallax === "number"
                        ? { x: options.parallax, y: options.parallax }
                        : { ...options.parallax };
            }
        }

        return layer;
    }

    public hasLayer(name: string): boolean {
        return this.#layers.has(name);
    }

    public removeLayer(name: string): boolean {
        return this.#layers.delete(name);
    }

    /** The tileset an id belongs to (flips included), if any. */
    public tilesetOf(id: number): Tileset | undefined {
        // sorted from the last firstGid to the first
        return this.tilesets.find(tileset => tileset.has(id));
    }

    /** Advances the tile animations. */
    public update(dt: number): this {
        this.time += dt;
        return this;
    }

    // ── cells and the world ──────────────────────────────────────────────

    /** The rectangle of a cell, in world units. */
    public tileBounds(column: number, row: number, out = new Rect()): Rect {
        const left = column * this.tileWidth - this.#offsetX;
        // the top of the cell, counted down the screen from the origin
        const top =
            this.origin === "bottom-left" ? -(row + 1) * this.tileHeight : row * this.tileHeight - this.#offsetY;
        const y = this.yUp ? 0 - (top + this.tileHeight) : top;
        return out.set(left, y, this.tileWidth, this.tileHeight);
    }

    /** The center of a cell, in world units. */
    public tileToWorld(column: number, row: number): { x: number; y: number } {
        const box = this.tileBounds(column, row);
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }

    /** The cell a world point is in. */
    public worldToTile(x: number, y: number): { column: number; row: number } {
        const v = this.yUp ? -y : y;
        const column = Math.floor((x + this.#offsetX) / this.tileWidth);
        const row =
            this.origin === "bottom-left"
                ? Math.floor(-v / this.tileHeight)
                : Math.floor((v + this.#offsetY) / this.tileHeight);
        return { column, row };
    }

    /** The cells a world rectangle touches, `margin` cells wider on every side. */
    public tileRange(area: RectLike, margin = 0): TileRange {
        const a = this.worldToTile(area.x, area.y);
        const b = this.worldToTile(area.x + area.width, area.y + area.height);
        return {
            column0: Math.min(a.column, b.column) - margin,
            row0: Math.min(a.row, b.row) - margin,
            column1: Math.max(a.column, b.column) + margin,
            row1: Math.max(a.row, b.row) + margin,
        };
    }

    // ── drawing ──────────────────────────────────────────────────────────

    /**
     * Draws the layers that are visible, in order, where `g` shows them: only what is in its view
     * (`g.visibleBounds()`), whatever the camera, in the sketch or in the drawing of a world entity.
     */
    public draw(g: Graphics, options: TileDrawOptions = {}): this {
        let strategy = options.strategy ?? "auto";

        const webgl = g.renderer.kind === "webgl";

        if (strategy === "auto") {
            strategy = webgl ? "tiles" : "bake";
        }

        // a chunk is baked on a 2D canvas, which has no normals: the tiles keep theirs, one by one
        if (strategy === "bake" && webgl && this.#hasNormals()) {
            warnOnce(
                "tilemap:bake-normals",
                'Tilemap.draw(): the strategy "bake" draws a chunk without the normal maps of its tiles: "tiles" is used instead.',
            );
            strategy = "tiles";
        }

        const time = options.time ?? this.time;
        this.stats.tiles = 0;
        this.stats.chunks = 0;
        this.stats.baked = 0;

        for (const layer of this.layers) {
            if (options.layers && !options.layers.includes(layer.name)) {
                continue;
            }

            drawLayer(g, this, layer, time, strategy === "bake" ? "bake" : "tiles", this.stats);
        }

        return this;
    }

    /** Whether a tileset of the map has a normal map. */
    #hasNormals(): boolean {
        return this.tilesets.some((tileset: Tileset): boolean => normalMapOf(tileset.sheet.image) !== null);
    }
}

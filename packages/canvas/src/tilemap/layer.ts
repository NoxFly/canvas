/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Color } from "../core/color/color";
import type { Tilemap } from "./tilemap";

/** Tiles per side of a chunk: layers store, and the 2D renderer bakes, their tiles by chunks of 16 × 16. */
export const CHUNK_SIZE = 16;

/** A square of {@link CHUNK_SIZE} × {@link CHUNK_SIZE} tiles of a layer. */
export class TileChunk {
    /** The tiles, row by row. */
    public readonly tiles = new Uint32Array(CHUNK_SIZE * CHUNK_SIZE);
    /** Counts the changes: what was drawn from an older version is out of date. */
    public version = 1;
    /** Tiles that are not empty. */
    public count = 0;
    /** Position of the chunk, in chunks. */
    public readonly column: number;
    public readonly row: number;

    public constructor(column: number, row: number) {
        this.column = column;
        this.row = row;
    }
}

export interface TileLayerOptions {
    /** 0 to 1. Default 1. */
    opacity?: number;
    /** Multiplies the colors of the tiles. */
    tint?: Color | string;
    /** Default `true`. */
    visible?: boolean;
    /**
     * How much the layer follows the camera: 1 (default) is the world, 0.5 scrolls at half the speed (a far
     * background), 0 stays where it is on screen. A number, or one for each axis.
     */
    parallax?: number | { x: number; y: number };
    /** Drawing order among the layers of the map: lower first. Default: the order they were created in. */
    order?: number;
}

/** The key of a chunk in the table: its column and row are held in 16 bits each, from -32768. */
function keyOf(column: number, row: number): number {
    return (column + 32768) * 65536 + (row + 32768);
}

/**
 * A grid of tile ids, as large as it needs to be: it holds tiles by chunks in a sparse table, so a map
 * that grows in any direction (negative columns and rows included) costs only what it holds.
 * `0` is an empty cell. The row 0 is the top of the map, the order a map is written in.
 */
export class TileLayer {
    public readonly name: string;
    public readonly map: Tilemap;
    public opacity: number;
    public tint: Color | string | undefined;
    public visible: boolean;
    public parallax: { x: number; y: number };
    public order: number;
    readonly #chunks = new Map<number, TileChunk>();

    public constructor(map: Tilemap, name: string, order: number, options: TileLayerOptions = {}) {
        this.map = map;
        this.name = name;
        this.order = options.order ?? order;
        this.opacity = options.opacity ?? 1;
        this.tint = options.tint;
        this.visible = options.visible ?? true;
        const parallax = options.parallax ?? 1;
        this.parallax = typeof parallax === "number" ? { x: parallax, y: parallax } : { ...parallax };
    }

    /** The id at a column and a row (0 when there is nothing). */
    public get(column: number, row: number): number {
        const chunk = this.#chunks.get(keyOf(Math.floor(column / CHUNK_SIZE), Math.floor(row / CHUNK_SIZE)));

        if (!chunk) {
            return 0;
        }

        return chunk.tiles[this.#index(column, row)] as number;
    }

    /** Puts a tile (an id, flips included) at a column and a row; `0` empties the cell. */
    public set(column: number, row: number, id: number): this {
        const cx = Math.floor(column / CHUNK_SIZE);
        const cy = Math.floor(row / CHUNK_SIZE);
        const key = keyOf(cx, cy);
        let chunk = this.#chunks.get(key);

        if (!chunk) {
            if (id === 0) {
                return this;
            }

            chunk = new TileChunk(cx, cy);
            this.#chunks.set(key, chunk);
        }

        const index = this.#index(column, row);
        const before = chunk.tiles[index] as number;
        const value = id >>> 0;

        if (before === value) {
            return this;
        }

        chunk.tiles[index] = value;
        chunk.count += (value === 0 ? 0 : 1) - (before === 0 ? 0 : 1);
        chunk.version++;
        return this;
    }

    /** Fills the rectangle of `width` × `height` cells from (column, row) with `id`. */
    public fill(column: number, row: number, width: number, height: number, id: number): this {
        for (let j = 0; j < height; j++) {
            for (let i = 0; i < width; i++) {
                this.set(column + i, row + j, id);
            }
        }

        return this;
    }

    /** Writes rows of ids, the first one at `row`, each starting at `column`: a map as it is written. */
    public paste(rows: ArrayLike<ArrayLike<number>>, column = 0, row = 0): this {
        for (let j = 0; j < rows.length; j++) {
            const line = rows[j] as ArrayLike<number>;

            for (let i = 0; i < line.length; i++) {
                this.set(column + i, row + j, line[i] as number);
            }
        }

        return this;
    }

    /** Empties the layer. */
    public clear(): this {
        this.#chunks.clear();
        return this;
    }

    /** The chunk at a position given in chunks, if there is one. */
    public chunk(column: number, row: number): TileChunk | undefined {
        return this.#chunks.get(keyOf(column, row));
    }

    /** The chunks that hold something. */
    public chunks(): IterableIterator<TileChunk> {
        return this.#chunks.values();
    }

    /** The number of tiles that are not empty. */
    public get count(): number {
        let total = 0;

        for (const chunk of this.#chunks.values()) {
            total += chunk.count;
        }

        return total;
    }

    /** Calls `visit(id, column, row)` for each tile that is not empty. */
    public forEach(visit: (id: number, column: number, row: number) => void): void {
        for (const chunk of this.#chunks.values()) {
            if (chunk.count === 0) {
                continue;
            }

            for (let i = 0; i < chunk.tiles.length; i++) {
                const id = chunk.tiles[i] as number;

                if (id !== 0) {
                    visit(
                        id,
                        chunk.column * CHUNK_SIZE + (i % CHUNK_SIZE),
                        chunk.row * CHUNK_SIZE + Math.floor(i / CHUNK_SIZE),
                    );
                }
            }
        }
    }

    /** The cells the layer holds tiles in, as a rectangle (`null` when empty). */
    public bounds(): { column: number; row: number; width: number; height: number } | null {
        let minColumn = Infinity;
        let minRow = Infinity;
        let maxColumn = -Infinity;
        let maxRow = -Infinity;

        this.forEach((_id, column, row) => {
            minColumn = Math.min(minColumn, column);
            maxColumn = Math.max(maxColumn, column);
            minRow = Math.min(minRow, row);
            maxRow = Math.max(maxRow, row);
        });

        if (minColumn === Infinity) {
            return null;
        }

        return { column: minColumn, row: minRow, width: maxColumn - minColumn + 1, height: maxRow - minRow + 1 };
    }

    #index(column: number, row: number): number {
        const x = column - Math.floor(column / CHUNK_SIZE) * CHUNK_SIZE;
        const y = row - Math.floor(row / CHUNK_SIZE) * CHUNK_SIZE;
        return y * CHUNK_SIZE + x;
    }
}

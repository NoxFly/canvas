/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Rect } from "../core/geometry/rect";
import { Transient } from "../world/builtins";
import type { Entity } from "../world/entity";
import type { World } from "../world/world";
import type { TileLayer } from "./layer";

export interface TileCollidersOptions {
    /** Joins neighbouring solid cells into as few rectangles as possible. Default `true`. */
    merge?: boolean;
    /** Which tiles block: by default, the ones their tileset marks `solid`. */
    solid?: (id: number, column: number, row: number) => boolean;
}

export interface SpawnTileCollidersOptions extends TileCollidersOptions {
    /** Bits of the categories the colliders belong to. Default 1. */
    layer?: number;
    /** Bits of the categories they collide with. Default all. */
    mask?: number;
}

/** A run of cells of one row, or a block of rows of the same run. */
interface Block {
    column0: number;
    column1: number;
    row0: number;
    row1: number;
}

/**
 * The rectangles that cover the solid tiles of a layer, in world units. With `merge`, a run of cells in a row
 * becomes one rectangle and identical runs in consecutive rows join it: a room of 30 × 20 tiles is a few
 * rectangles, not hundreds. Only boxes: slopes and polygons are not tile colliders.
 */
export function tileColliders(layer: TileLayer, options: TileCollidersOptions = {}): Rect[] {
    const map = layer.map;
    const solid = options.solid ?? ((id: number): boolean => map.tilesetOf(id)?.solid(id) === true);
    const rows = new Map<number, number[]>();

    layer.forEach((id, column, row) => {
        if (solid(id, column, row)) {
            const columns = rows.get(row) ?? [];
            columns.push(column);
            rows.set(row, columns);
        }
    });

    const blocks: Block[] = [];

    if (options.merge === false) {
        for (const [row, columns] of rows) {
            for (const column of columns) {
                blocks.push({ column0: column, column1: column, row0: row, row1: row });
            }
        }
    } else {
        let open = new Map<string, Block>();

        for (const row of [...rows.keys()].sort((a, b) => a - b)) {
            const next = new Map<string, Block>();

            for (const [column0, column1] of runsOf(rows.get(row) as number[])) {
                const key = `${column0}:${column1}`;
                const above = open.get(key);

                if (above && above.row1 === row - 1) {
                    above.row1 = row;
                    next.set(key, above);
                } else {
                    const block = { column0, column1, row0: row, row1: row };
                    blocks.push(block);
                    next.set(key, block);
                }
            }

            open = next;
        }
    }

    return blocks.map(block => {
        const first = map.tileBounds(block.column0, block.row0);
        const last = map.tileBounds(block.column1, block.row1);
        return new Rect(first.x, first.y, first.width, first.height).union(last);
    });
}

/** The runs of consecutive columns, as `[first, last]`. */
function runsOf(columns: number[]): [number, number][] {
    const sorted = [...columns].sort((a, b) => a - b);
    const runs: [number, number][] = [];

    for (const column of sorted) {
        const last = runs[runs.length - 1];

        if (last && last[1] === column - 1) {
            last[1] = column;
        } else {
            runs.push([column, column]);
        }
    }

    return runs;
}

/**
 * Makes a static body of each rectangle of {@link tileColliders}, in `world`. They are made once: change the
 * layer, and destroy the entities this returns to make them again. They are `Transient`: made from the map, they
 * are not saved, and a load does not destroy them.
 */
export function spawnTileColliders(world: World, layer: TileLayer, options: SpawnTileCollidersOptions = {}): Entity[] {
    return tileColliders(layer, options).map(box =>
        world
            .spawn({
                x: box.center.x,
                y: box.center.y,
                body: "static",
                collider: {
                    type: "box",
                    width: box.width,
                    height: box.height,
                    ...(options.layer === undefined ? {} : { layer: options.layer }),
                    ...(options.mask === undefined ? {} : { mask: options.mask }),
                },
            })
            .add(Transient),
    );
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Rect } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import { Transient } from "../world/builtins";
import type { Entity } from "../world/entity";
import type { World } from "../world/world";
import type { TileLayer } from "./layer";

export interface TileCollidersOptions {
    /** Joins neighbouring solid cells into as few rectangles as possible. Default `true`. */
    merge?: boolean;
    /** Which tiles block: by default, the ones their tileset marks `solid`. */
    solid?: (id: number, column: number, row: number) => boolean;
    /**
     * Which tiles only block from above (platforms you jump through): never joined with the solid ones, whatever
     * `solid` says of them. `spawnTileColliders` makes a `OneWay` segment along the top of each run of them.
     */
    oneWay?: (id: number, column: number, row: number) => boolean;
}

export interface SpawnTileCollidersOptions extends TileCollidersOptions {
    /**
     * `"chain"` (default): a closed chain around each area of solid tiles (`tileContours`), on which bodies slide from
     * tile to tile without catching on the joints; `"box"`: the rectangles of `tileColliders`.
     */
    shape?: "chain" | "box";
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
    const rows = solidRows(layer, options);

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

/** The columns of the solid tiles (one-way ones aside), by row. */
function solidRows(layer: TileLayer, options: TileCollidersOptions): Map<number, number[]> {
    const map = layer.map;
    const solid = options.solid ?? ((id: number): boolean => map.tilesetOf(id)?.solid(id) === true);
    const oneWay = options.oneWay;
    const rows = new Map<number, number[]>();

    layer.forEach((id: number, column: number, row: number): void => {
        if (solid(id, column, row) && !oneWay?.(id, column, row)) {
            const columns = rows.get(row) ?? [];
            columns.push(column);
            rows.set(row, columns);
        }
    });

    return rows;
}

/** An edge between a solid cell and an empty one, from corner (x0, y0) to (x1, y1) of the grid. */
interface Edge {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    /** The solid cell it borders. */
    column: number;
    row: number;
    used: boolean;
}

/**
 * The outlines of the areas of solid tiles of a layer, in world units: one closed loop of points per outline (an
 * island, or a hole in one), running with the empty side on their left, as a `chain` collider wants it (clockwise
 * around a solid area, in a world whose y goes up). They follow the edges between a solid tile and an empty one, and
 * keep only the corners: a row of 40 tiles is 4 points. Two tiles that touch by a corner only are two outlines.
 */
export function tileContours(layer: TileLayer, options: TileCollidersOptions = {}): Vec2Like[][] {
    const map = layer.map;
    const rows = solidRows(layer, options);
    const solid = new Set<string>();

    for (const [row, columns] of rows) {
        for (const column of columns) {
            solid.add(`${column},${row}`);
        }
    }

    const filled = (column: number, row: number): boolean => solid.has(`${column},${row}`);
    const outgoing = new Map<string, Edge[]>();

    const addEdge = (x0: number, y0: number, x1: number, y1: number, column: number, row: number): void => {
        const key = `${x0},${y0}`;
        const edges = outgoing.get(key) ?? [];
        edges.push({ x0, y0, x1, y1, column, row, used: false });
        outgoing.set(key, edges);
    };

    // around each solid cell, its sides on an empty one, all turning the same way (corner x, y: column, row)
    for (const [row, columns] of rows) {
        for (const c of columns) {
            if (!filled(c, row - 1)) {
                addEdge(c, row, c + 1, row, c, row);
            }

            if (!filled(c + 1, row)) {
                addEdge(c + 1, row, c + 1, row + 1, c, row);
            }

            if (!filled(c, row + 1)) {
                addEdge(c + 1, row + 1, c, row + 1, c, row);
            }

            if (!filled(c - 1, row)) {
                addEdge(c, row + 1, c, row, c, row);
            }
        }
    }

    const down = map.tileBounds(0, 1).y > map.tileBounds(0, 0).y;
    const bounds = new Rect();

    const corner = (x: number, y: number): Vec2Like => {
        map.tileBounds(x, y, bounds);
        return { x: bounds.x, y: down ? bounds.y : bounds.y + bounds.height };
    };

    const loops: Vec2Like[][] = [];

    for (const edges of outgoing.values()) {
        for (const first of edges) {
            if (first.used) {
                continue;
            }

            const grid = traceLoop(first, outgoing);
            const points = grid.map(([x, y]: [number, number]): Vec2Like => corner(x, y));
            // the first edge's cell must be on the right: else the loop runs the other way
            const a = corner(first.x0, first.y0);
            const b = corner(first.x1, first.y1);
            const cell = map.tileToWorld(first.column, first.row);
            const middleX = (a.x + b.x) / 2;
            const middleY = (a.y + b.y) / 2;
            const left = -(b.y - a.y) * (cell.x - middleX) + (b.x - a.x) * (cell.y - middleY);

            if (left > 0) {
                points.reverse();
            }

            loops.push(points);
        }
    }

    return loops;
}

/** The corners of the loop of edges that starts with `first`, those where it turns only; marks its edges used. */
function traceLoop(first: Edge, outgoing: Map<string, Edge[]>): [number, number][] {
    const corners: [number, number][] = [];
    let edge = first;

    for (;;) {
        edge.used = true;
        corners.push([edge.x0, edge.y0]);
        const dx = edge.x1 - edge.x0;
        const dy = edge.y1 - edge.y0;
        let next: Edge | null = null;
        let best = -Infinity;

        // where two outlines meet by a corner, the sharpest turn toward the solid cell keeps them apart
        for (const candidate of outgoing.get(`${edge.x1},${edge.y1}`) ?? []) {
            if (candidate.used && candidate !== first) {
                continue;
            }

            const turn = dx * (candidate.y1 - candidate.y0) - dy * (candidate.x1 - candidate.x0);

            if (turn > best) {
                best = turn;
                next = candidate;
            }
        }

        if (!next || next === first) {
            break;
        }

        edge = next;
    }

    // the corners where the outline goes straight on are no corners
    return corners.filter((point: [number, number], i: number): boolean => {
        const before = corners[(i + corners.length - 1) % corners.length] as [number, number];
        const after = corners[(i + 1) % corners.length] as [number, number];
        const cross = (point[0] - before[0]) * (after[1] - point[1]) - (point[1] - before[1]) * (after[0] - point[0]);
        return cross !== 0;
    });
}

/**
 * The top of the runs of one-way tiles of a layer (`options.oneWay`), in world units: one segment per run of a row,
 * from `a` to `b` with the up of the screen on its left, as a `OneWay` segment wants it.
 */
export function oneWayTileSegments(layer: TileLayer, options: TileCollidersOptions): { a: Vec2Like; b: Vec2Like }[] {
    const map = layer.map;
    const oneWay = options.oneWay;
    const rows = new Map<number, number[]>();

    if (!oneWay) {
        return [];
    }

    layer.forEach((id: number, column: number, row: number): void => {
        if (oneWay(id, column, row)) {
            const columns = rows.get(row) ?? [];
            columns.push(column);
            rows.set(row, columns);
        }
    });

    const segments: { a: Vec2Like; b: Vec2Like }[] = [];

    for (const [row, columns] of rows) {
        for (const [column0, column1] of runsOf(columns)) {
            const first = map.tileBounds(column0, row);
            const last = map.tileBounds(column1, row);
            const left = first.x;
            const right = last.x + last.width;

            if (map.yUp) {
                const top = first.y + first.height;
                segments.push({ a: { x: left, y: top }, b: { x: right, y: top } });
            } else {
                segments.push({ a: { x: right, y: first.y }, b: { x: left, y: first.y } });
            }
        }
    }

    return segments;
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
 * Makes the static colliders of the solid tiles of a layer, in `world`: a closed chain per outline of
 * {@link tileContours} (default), or a box per rectangle of {@link tileColliders} (`shape: "box"`); and a `OneWay`
 * segment on top of each run of one-way tiles (`oneWay`). They are made once: change the layer, and destroy the
 * entities this returns to make them again. They are `Transient`: made from the map, they are not saved, and a load
 * does not destroy them.
 */
export function spawnTileColliders(world: World, layer: TileLayer, options: SpawnTileCollidersOptions = {}): Entity[] {
    const filter = {
        ...(options.layer === undefined ? {} : { layer: options.layer }),
        ...(options.mask === undefined ? {} : { mask: options.mask }),
    };
    const entities: Entity[] = [];

    if (options.shape === "box") {
        for (const box of tileColliders(layer, options)) {
            const collider = { type: "box" as const, width: box.width, height: box.height, ...filter };
            entities.push(world.spawn({ x: box.center.x, y: box.center.y, body: "static", collider }).add(Transient));
        }
    } else {
        for (const loop of tileContours(layer, options)) {
            const center = middleOf(loop);
            const points = loop.map((p: Vec2Like): Vec2Like => ({ x: p.x - center.x, y: p.y - center.y }));
            const collider = { type: "chain" as const, points, loop: true, ...filter };
            entities.push(world.spawn({ x: center.x, y: center.y, body: "static", collider }).add(Transient));
        }
    }

    for (const { a, b } of oneWayTileSegments(layer, options)) {
        const x = (a.x + b.x) / 2;
        const y = (a.y + b.y) / 2;
        const ends = { a: { x: a.x - x, y: a.y - y }, b: { x: b.x - x, y: b.y - y } };
        const collider = { type: "segment" as const, ...ends, oneWay: true, ...filter };
        entities.push(world.spawn({ x, y, body: "static", collider }).add(Transient));
    }

    return entities;
}

/** The middle of the box around some points. */
function middleOf(points: readonly Vec2Like[]): Vec2Like {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const p of points) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
    }

    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

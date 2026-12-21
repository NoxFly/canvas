/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * @internal The static colliders of a World laid on the cells of a grid, by the shared geometry of `/world` only
 * (outlines, bounding boxes, closest points, distances): a new shape of collider is covered without a change here.
 */
import { Rect } from "../core/geometry/rect";
import { Body, BodyType, Collider, Transform } from "../world/builtins";
import {
    type ConvexOutline,
    closestPointOnShape,
    colliderOutline,
    createOutline,
    type DistanceResult,
    outlineAabb,
    type ShapeProjection,
    shapeDistance,
} from "../world/collider-geometry";
import { type ColliderFrame, colliderBody } from "../world/mass";
import type { World } from "../world/world";

/** Which colliders block cells, and how much room is kept around them. */
export interface ColliderFilter {
    /** Layer bits of the colliders that block. Default all. */
    mask?: number;
    /** World units added around each collider. Default 0. */
    padding?: number;
}

/** A rectangle of cells, the last column and row included (the shape of `CellRange`). */
interface Cells {
    column0: number;
    row0: number;
    column1: number;
    row1: number;
}

/** What the laying of a collider needs of a grid. */
export interface CellGrid {
    readonly cellWidth: number;
    readonly cellHeight: number;
    cellRange(area: Rect): Cells | null;
    cellBounds(column: number, row: number, out: Rect): Rect;
}

const frame: ColliderFrame = { x: 0, y: 0, rotation: 0 };
const outline = createOutline();
const cell = createOutline();
const box = new Rect();
const cellBox = new Rect();
const projection: ShapeProjection = { x: 0, y: 0, distance: 0, inside: false };
const distance: DistanceResult = { distance: 0, ax: 0, ay: 0, bx: 0, by: 0, normalX: 0, normalY: 0 };
const ALL_LAYERS = 0xffffffff;
/** A cell is shrunk by this share of its size: a collider that only touches its edge does not block it. */
const INSET = 1e-6;

/**
 * True when the collider is static: it never moves by itself. A collider is static when the body that carries it
 * (its own, or an ancestor's for a compound part) is static, or when no body carries it. Sensors never block.
 */
export function isStaticCollider(world: World, e: number, mask: number): boolean {
    const c = world.fields(Collider);

    if (c.sensor[e] === 1 || ((c.layer[e] as number) & mask) === 0) {
        return false;
    }

    const body = colliderBody(world, e, frame);
    return body < 0 || world.fields(Body).type[body] === BodyType.Static;
}

/** Calls `visit` for every static collider that passes the filter, in the order of the World. */
export function forEachStaticCollider(world: World, mask: number, visit: (e: number) => void): void {
    const colliders = world.query([Transform, Collider]);

    colliders.forEach((e: number): void => {
        if (isStaticCollider(world, e, mask)) {
            visit(e);
        }
    });
}

/** The bounding box of a collider, grown by `padding` on every side. */
export function paddedAabb(world: World, e: number, padding: number, out: Rect): Rect {
    return outlineAabb(colliderOutline(world, e, outline), out).expand(padding);
}

/** The bounding box of the static colliders that pass the filter, `null` when there is none. */
export function staticBounds(world: World, filter: ColliderFilter): Rect | null {
    const mask = filter.mask ?? ALL_LAYERS;
    const padding = filter.padding ?? 0;
    let found: Rect | null = null;

    forEachStaticCollider(world, mask, (e: number): void => {
        paddedAabb(world, e, padding, box);

        if (found) {
            found.union(box);
        } else {
            found = box.clone();
        }
    });

    return found;
}

/** The corners of a cell, shrunk a hair, as an outline (anticlockwise). */
function cellOutline(grid: CellGrid, column: number, row: number): ConvexOutline {
    grid.cellBounds(column, row, cellBox);
    const insetX = cellBox.width * INSET;
    const insetY = cellBox.height * INSET;
    const left = cellBox.x + insetX;
    const right = cellBox.x + cellBox.width - insetX;
    const bottom = cellBox.y + insetY;
    const top = cellBox.y + cellBox.height - insetY;
    const points = cell.points.length >= 8 ? cell.points : new Float64Array(8);
    points[0] = left;
    points[1] = bottom;
    points[2] = right;
    points[3] = bottom;
    points[4] = right;
    points[5] = top;
    points[6] = left;
    points[7] = top;
    cell.points = points;
    cell.count = 4;
    cell.radius = 0;
    return cell;
}

/**
 * Calls `cover(column, row)` for every cell of `limit` that the collider overlaps, `padding` included (touching an
 * edge is not overlapping). The center of a cell is tried first: deep inside or far away settles it without GJK.
 */
export function coverCells(
    world: World,
    e: number,
    grid: CellGrid,
    padding: number,
    limit: Cells | null,
    cover: (column: number, row: number) => void,
): void {
    const shape = colliderOutline(world, e, outline);
    outlineAabb(shape, box).expand(padding);
    const range = grid.cellRange(box);

    if (!range) {
        return;
    }

    const column0 = limit ? Math.max(range.column0, limit.column0) : range.column0;
    const row0 = limit ? Math.max(range.row0, limit.row0) : range.row0;
    const column1 = limit ? Math.min(range.column1, limit.column1) : range.column1;
    const row1 = limit ? Math.min(range.row1, limit.row1) : range.row1;
    // from the center of a cell, farther than this is always out of reach
    const halfDiagonal = Math.hypot(grid.cellWidth, grid.cellHeight) / 2;

    for (let row = row0; row <= row1; row++) {
        for (let column = column0; column <= column1; column++) {
            grid.cellBounds(column, row, cellBox);
            const centerX = cellBox.x + cellBox.width / 2;
            const centerY = cellBox.y + cellBox.height / 2;
            closestPointOnShape(shape, centerX, centerY, projection);

            if (projection.inside || projection.distance < padding) {
                cover(column, row);
                continue;
            }

            if (projection.distance >= halfDiagonal + padding) {
                continue;
            }

            if (shapeDistance(cellOutline(grid, column, row), shape, distance) <= padding) {
                cover(column, row);
            }
        }
    }
}

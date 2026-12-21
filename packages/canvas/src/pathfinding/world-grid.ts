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
 * A chain is laid segment by segment (never its convex hull); the inside of closed chains is found by their winding.
 */
import { Rect } from "../core/geometry/rect";
import { Body, BodyType, Collider, Transform } from "../world/builtins";
import {
    type ConvexOutline,
    chainSegmentCount,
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

            if (shape.chain) {
                if (chainTouches(grid, column, row, shape, padding)) {
                    cover(column, row);
                }

                continue;
            }

            if (shapeDistance(cellOutline(grid, column, row), shape, distance) <= padding) {
                cover(column, row);
            }
        }
    }
}

/** True when a segment of the chain comes within `padding` of the cell (shrunk a hair, as for the other shapes). */
function chainTouches(grid: CellGrid, column: number, row: number, chain: ConvexOutline, padding: number): boolean {
    const segments = chainSegmentCount(chain);
    const points = chain.points;
    grid.cellBounds(column, row, cellBox);
    const insetX = cellBox.width * INSET;
    const insetY = cellBox.height * INSET;
    const left = cellBox.x + insetX;
    const right = cellBox.x + cellBox.width - insetX;
    const bottom = cellBox.y + insetY;
    const top = cellBox.y + cellBox.height - insetY;

    for (let i = 0; i < segments; i++) {
        const j = i + 1 < chain.count ? i + 1 : 0;
        const ax = points[i * 2] as number;
        const ay = points[i * 2 + 1] as number;
        const bx = points[j * 2] as number;
        const by = points[j * 2 + 1] as number;
        const apart =
            Math.min(ax, bx) > right + padding
            || Math.max(ax, bx) < left - padding
            || Math.min(ay, by) > top + padding
            || Math.max(ay, by) < bottom - padding;

        if (apart) {
            continue;
        }

        if (segmentRectDistance(ax, ay, bx, by, left, bottom, right, top) <= padding) {
            return true;
        }
    }

    return false;
}

/** Distance from a segment to a rectangle (0 when they cross): exact, where GJK hesitates on a shared edge. */
function segmentRectDistance(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    left: number,
    bottom: number,
    right: number,
    top: number,
): number {
    if (clipsRect(ax, ay, bx, by, left, bottom, right, top)) {
        return 0;
    }

    // apart: the nearest pair is an end of the segment and the rectangle, or a corner and the segment
    let best = Math.min(
        pointRectDistance(ax, ay, left, bottom, right, top),
        pointRectDistance(bx, by, left, bottom, right, top),
    );
    const corners = [left, bottom, right, bottom, right, top, left, top];

    for (let k = 0; k < 8; k += 2) {
        const px = corners[k] as number;
        const py = corners[k + 1] as number;
        const dx = bx - ax;
        const dy = by - ay;
        const length = dx * dx + dy * dy;
        const t = length > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
        const cx = ax + dx * t;
        const cy = ay + dy * t;
        best = Math.min(best, Math.hypot(px - cx, py - cy));
    }

    return best;
}

function pointRectDistance(x: number, y: number, left: number, bottom: number, right: number, top: number): number {
    const dx = Math.max(left - x, 0, x - right);
    const dy = Math.max(bottom - y, 0, y - top);
    return Math.hypot(dx, dy);
}

/** Whether the segment crosses the rectangle (Liang and Barsky). */
function clipsRect(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    left: number,
    bottom: number,
    right: number,
    top: number,
): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const p = [-dx, dx, -dy, dy];
    const q = [ax - left, right - ax, ay - bottom, top - ay];
    let t0 = 0;
    let t1 = 1;

    for (let k = 0; k < 4; k++) {
        const pk = p[k] as number;
        const qk = q[k] as number;

        if (pk === 0) {
            if (qk < 0) {
                return false;
            }

            continue;
        }

        const t = qk / pk;

        if (pk < 0) {
            t0 = Math.max(t0, t);
        } else {
            t1 = Math.min(t1, t);
        }

        if (t0 > t1) {
            return false;
        }
    }

    return true;
}

/**
 * Winding of a closed chain around a point, as the side of its solid matter: a chain is solid on its right (it runs
 * with the empty side on its left), so a clockwise loop holds matter (+1) and an anticlockwise one a hole in it (-1).
 * 0 outside the loop.
 */
function loopWinding(chain: ConvexOutline, x: number, y: number, clockwise: boolean): number {
    const points = chain.points;
    const count = chain.count;
    let inside = false;

    for (let i = 0, j = count - 1; i < count; j = i++) {
        const xi = points[i * 2] as number;
        const yi = points[i * 2 + 1] as number;
        const xj = points[j * 2] as number;
        const yj = points[j * 2 + 1] as number;

        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
            inside = !inside;
        }
    }

    if (!inside) {
        return 0;
    }

    return clockwise ? 1 : -1;
}

/** Twice the signed area of an outline: negative when it runs clockwise (Y up). */
function signedArea(outline: ConvexOutline): number {
    const points = outline.points;
    const count = outline.count;
    let area = 0;

    for (let i = 0, j = count - 1; i < count; j = i++) {
        area += (points[j * 2] as number) * (points[i * 2 + 1] as number);
        area -= (points[i * 2] as number) * (points[j * 2 + 1] as number);
    }

    return area;
}

/**
 * Calls `cover(column, row)` for every cell of `range` that a static collider of the World blocks: the cells its
 * shape overlaps (`coverCells`), and the cells inside closed chains, by the sum of their windings (the matter of
 * an outline of tiles, less its holes). A cell may be given more than once.
 */
export function layColliders(
    world: World,
    mask: number,
    grid: CellGrid,
    padding: number,
    range: Cells,
    cover: (column: number, row: number) => void,
): void {
    const width = range.column1 - range.column0 + 1;
    let winding: Int16Array | null = null;

    forEachStaticCollider(world, mask, (e: number): void => {
        coverCells(world, e, grid, padding, range, cover);
        const shape = colliderOutline(world, e, outline);

        if (shape.chain !== 2 || shape.count < 3) {
            return;
        }

        const cells = grid.cellRange(outlineAabb(shape, box));

        if (!cells) {
            return;
        }

        winding ??= new Int16Array(width * (range.row1 - range.row0 + 1));
        const clockwise = signedArea(shape) < 0;
        const column0 = Math.max(cells.column0, range.column0);
        const row0 = Math.max(cells.row0, range.row0);
        const column1 = Math.min(cells.column1, range.column1);
        const row1 = Math.min(cells.row1, range.row1);

        for (let row = row0; row <= row1; row++) {
            for (let column = column0; column <= column1; column++) {
                grid.cellBounds(column, row, cellBox);
                const x = cellBox.x + cellBox.width / 2;
                const y = cellBox.y + cellBox.height / 2;
                const at = (row - range.row0) * width + (column - range.column0);
                winding[at] = (winding[at] as number) + loopWinding(shape, x, y, clockwise);
            }
        }
    });

    if (!winding) {
        return;
    }

    const sums: Int16Array = winding;

    for (let row = range.row0; row <= range.row1; row++) {
        for (let column = range.column0; column <= range.column1; column++) {
            if ((sums[(row - range.row0) * width + (column - range.column0)] as number) > 0) {
                cover(column, row);
            }
        }
    }
}

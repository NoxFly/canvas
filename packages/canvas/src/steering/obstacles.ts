/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Vec2 } from "../core/geometry/vec2";
import type { NavGrid } from "../pathfinding/nav-grid";
import type { CircleObstacle, SegmentObstacle } from "./behaviors";
import { magnitude } from "./magnitude";

/**
 * A ray swept ahead of an agent: from (`x`, `y`) along the unit heading (`dx`, `dy`), `length` long, as wide as the
 * agent (`radius` on each side).
 */
export interface Feeler {
    x: number;
    y: number;
    dx: number;
    dy: number;
    length: number;
    radius: number;
}

/**
 * What the obstacles do to a feeler. The nearest one it meets ahead: how far along it (`Infinity` for none), the
 * normal of its surface there (unit, pointing out of the obstacle), and a point of the obstacle to turn away from when
 * it lies dead ahead. And the push of the obstacles the agent already brushes (closer than its skin): the sum of their
 * normals, each times how deep the agent is in its skin (0 to 1).
 */
export interface ObstacleHit {
    distance: number;
    nx: number;
    ny: number;
    awayX: number;
    awayY: number;
    pushX: number;
    pushY: number;
}

/**
 * Obstacles of your own for `avoidObstacles`, given by the context of the step (in a World: its colliders): writes
 * into `hit` what the feeler of `agent` meets and brushes, the nearest hit winning (see {@link ObstacleHit}).
 */
export interface ObstacleSource {
    cast(feeler: Feeler, hit: ObstacleHit, agent: object): void;
}

/** How far around an agent an obstacle starts to push it away: its radius, 2 units at least. */
export function skinOf(radius: number): number {
    return Math.max(2, radius);
}

/** Adds the push of an obstacle whose surface is `gap` away from the agent's edge along the normal (nx, ny). */
export function brush(hit: ObstacleHit, feeler: Feeler, gap: number, nx: number, ny: number): void {
    const skin = skinOf(feeler.radius);
    const depth = Math.min(1, 1 - gap / skin);
    hit.pushX += nx * depth;
    hit.pushY += ny * depth;
}

export function record(hit: ObstacleHit, distance: number, nx: number, ny: number, awayX: number, awayY: number): void {
    hit.distance = distance;
    hit.nx = nx;
    hit.ny = ny;
    hit.awayX = awayX;
    hit.awayY = awayY;
}

/** The first time the feeler's center line meets a circle of radius `reach` around (cx, cy), or -1. */
function rayCircle(feeler: Feeler, cx: number, cy: number, reach: number): number {
    const ox = cx - feeler.x;
    const oy = cy - feeler.y;
    const along = ox * feeler.dx + oy * feeler.dy;

    if (along < 0) {
        return -1;
    }

    const aside = ox * ox + oy * oy - along * along;
    const reachSq = reach * reach;

    if (aside >= reachSq) {
        return -1;
    }

    return along - Math.sqrt(reachSq - aside);
}

/** Records the circles the feeler meets, the nearest one winning. */
export function castCircles(feeler: Feeler, obstacles: readonly CircleObstacle[], hit: ObstacleHit): void {
    for (const obstacle of obstacles) {
        const reach = obstacle.radius + feeler.radius;
        const ox = feeler.x - obstacle.x;
        const oy = feeler.y - obstacle.y;
        const apart = magnitude(ox, oy);

        if (apart < reach + skinOf(feeler.radius)) {
            // brushing it, or in it: pushed straight out (backward from a center exactly on the agent)
            if (apart > 0) {
                brush(hit, feeler, apart - reach, ox / apart, oy / apart);
            } else {
                brush(hit, feeler, -reach, -feeler.dx, -feeler.dy);
            }

            continue;
        }

        const distance = rayCircle(feeler, obstacle.x, obstacle.y, reach);

        if (distance < 0 || distance > feeler.length || distance >= hit.distance) {
            continue;
        }

        const nx = (feeler.x + feeler.dx * distance - obstacle.x) / reach;
        const ny = (feeler.y + feeler.dy * distance - obstacle.y) / reach;
        record(hit, distance, nx, ny, obstacle.x, obstacle.y);
    }
}

/** Records the segments the feeler meets (each one thickened by the radius of the agent), the nearest one winning. */
export function castSegments(feeler: Feeler, segments: readonly SegmentObstacle[], hit: ObstacleHit): void {
    for (const segment of segments) {
        const ax = segment.a.x;
        const ay = segment.a.y;
        const ex = segment.b.x - ax;
        const ey = segment.b.y - ay;
        const lengthSq = ex * ex + ey * ey;
        const along = lengthSq > 0 ? ((feeler.x - ax) * ex + (feeler.y - ay) * ey) / lengthSq : 0;
        const t = Math.min(1, Math.max(0, along));
        const closestX = ax + ex * t;
        const closestY = ay + ey * t;
        const ox = feeler.x - closestX;
        const oy = feeler.y - closestY;
        const apart = magnitude(ox, oy);

        if (apart < feeler.radius + skinOf(feeler.radius)) {
            if (apart > 0) {
                brush(hit, feeler, apart - feeler.radius, ox / apart, oy / apart);
            } else {
                brush(hit, feeler, -feeler.radius, -feeler.dx, -feeler.dy);
            }

            continue;
        }

        // the capsule around the segment: its two ends, then its two long sides
        castCapsuleEnd(feeler, ax, ay, hit);
        castCapsuleEnd(feeler, segment.b.x, segment.b.y, hit);

        if (lengthSq === 0) {
            continue;
        }

        const length = Math.sqrt(lengthSq);
        const mx = -ey / length;
        const my = ex / length;
        const facing = feeler.dx * mx + feeler.dy * my;

        if (facing === 0) {
            continue;
        }

        // the side the feeler starts on: the one it can hit first
        const side = (feeler.x - ax) * mx + (feeler.y - ay) * my > 0 ? 1 : -1;
        const distance = ((ax - feeler.x) * mx + (ay - feeler.y) * my + side * feeler.radius) / facing;

        if (distance < 0 || distance > feeler.length || distance >= hit.distance) {
            continue;
        }

        const hitX = feeler.x + feeler.dx * distance;
        const hitY = feeler.y + feeler.dy * distance;
        const onSegment = ((hitX - ax) * ex + (hitY - ay) * ey) / lengthSq;

        if (onSegment < 0 || onSegment > 1) {
            continue;
        }

        record(hit, distance, mx * side, my * side, hitX - mx * side * feeler.radius, hitY - my * side * feeler.radius);
    }
}

function castCapsuleEnd(feeler: Feeler, x: number, y: number, hit: ObstacleHit): void {
    const distance = rayCircle(feeler, x, y, feeler.radius);

    if (distance < 0 || distance > feeler.length || distance >= hit.distance) {
        return;
    }

    const nx = (feeler.x + feeler.dx * distance - x) / feeler.radius;
    const ny = (feeler.y + feeler.dy * distance - y) / feeler.radius;
    record(hit, distance, nx, ny, x, y);
}

const center = new Vec2();

/**
 * Records the blocked cells of a grid (and its outside) that the feeler meets: three rays walked cell by cell, along
 * its center line and its two sides. Nothing when the agent's center is in a blocked cell already.
 */
export function castGrid(feeler: Feeler, grid: NavGrid, hit: ObstacleHit): void {
    if (grid.blocked(grid.columnAt(feeler.x), grid.rowAt(feeler.y))) {
        return;
    }

    castGridRay(grid, feeler.x, feeler.y, feeler, hit, 0, 0);

    if (feeler.radius <= 0) {
        return;
    }

    // the sides: a start already in a wall means the agent brushes it, and is pushed away sideways
    const sideX = -feeler.dy * feeler.radius;
    const sideY = feeler.dx * feeler.radius;
    castGridRay(grid, feeler.x + sideX, feeler.y + sideY, feeler, hit, -sideX, -sideY);
    castGridRay(grid, feeler.x - sideX, feeler.y - sideY, feeler, hit, sideX, sideY);
}

/** Walks the cells from (x, y) along the feeler (Amanatides and Woo) to the first blocked one. */
function castGridRay(
    grid: NavGrid,
    x: number,
    y: number,
    feeler: Feeler,
    hit: ObstacleHit,
    outX: number,
    outY: number,
): void {
    let column = grid.columnAt(x);
    let row = grid.rowAt(y);

    if (grid.blocked(column, row)) {
        const out = magnitude(outX, outY);

        if (out > 0) {
            hit.pushX += outX / out;
            hit.pushY += outY / out;
        }

        return;
    }

    // grid space: columns to the right, rows down the screen, in cells
    const rowSign = grid.yUp ? -1 : 1;
    grid.cellToWorld(0, 0, center);
    const left = center.x - grid.cellWidth / 2;
    const top = center.y - (rowSign * grid.cellHeight) / 2;
    const u0 = (x - left) / grid.cellWidth;
    const v0 = ((y - top) * rowSign) / grid.cellHeight;
    const du = (feeler.dx * feeler.length) / grid.cellWidth;
    const dv = (feeler.dy * rowSign * feeler.length) / grid.cellHeight;
    const endColumn = Math.floor(u0 + du);
    const endRow = Math.floor(v0 + dv);
    const stepColumn = Math.sign(endColumn - column);
    const stepRow = Math.sign(endRow - row);
    const deltaU = du === 0 ? Number.POSITIVE_INFINITY : 1 / Math.abs(du);
    const deltaV = dv === 0 ? Number.POSITIVE_INFINITY : 1 / Math.abs(dv);
    // the fraction of the feeler at which it crosses the next column and the next row
    let nextU = deltaU * (stepColumn > 0 ? column + 1 - u0 : u0 - column);
    let nextV = deltaV * (stepRow > 0 ? row + 1 - v0 : v0 - row);
    let columnsLeft = Math.abs(endColumn - column);
    let rowsLeft = Math.abs(endRow - row);

    while (columnsLeft + rowsLeft > 0) {
        let fraction = 0;
        let nx = 0;
        let ny = 0;

        if (rowsLeft === 0 || (columnsLeft > 0 && nextU <= nextV)) {
            fraction = nextU;
            column += stepColumn;
            nextU += deltaU;
            columnsLeft--;
            nx = -stepColumn;
        } else {
            fraction = nextV;
            row += stepRow;
            nextV += deltaV;
            rowsLeft--;
            ny = -stepRow * rowSign;
        }

        const distance = fraction * feeler.length;

        if (distance >= hit.distance) {
            return;
        }

        if (grid.blocked(column, row)) {
            const hitX = x + feeler.dx * distance;
            const hitY = y + feeler.dy * distance;
            record(hit, distance, nx, ny, hitX, hitY);
            return;
        }
    }
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

function pointBoxDistanceSq(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
    const dx = Math.max(x0 - px, 0, px - x1);
    const dy = Math.max(y0 - py, 0, py - y1);
    return dx * dx + dy * dy;
}

function pointSegmentDistanceSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    let t = 0;

    if (lengthSq > 0) {
        const along = ((px - ax) * dx + (py - ay) * dy) / lengthSq;
        t = Math.min(1, Math.max(0, along));
    }

    const ox = ax + t * dx - px;
    const oy = ay + t * dy - py;
    return ox * ox + oy * oy;
}

/** Range of the segment, as fractions, still inside the box while it is clipped: [enter, leave]. */
const clipped = new Float64Array(2);

/** Clips the range by one side of the box; false when nothing is left. */
function clipSide(p: number, q: number): boolean {
    if (p === 0) {
        return q >= 0;
    }

    const t = q / p;

    if (p < 0) {
        clipped[0] = Math.max(clipped[0] as number, t);
    } else {
        clipped[1] = Math.min(clipped[1] as number, t);
    }

    return (clipped[0] as number) <= (clipped[1] as number);
}

/** True when the segment enters the box (Liang–Barsky clipping). */
function segmentHitsBox(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    clipped[0] = 0;
    clipped[1] = 1;
    return clipSide(-dx, ax - x0) && clipSide(dx, x1 - ax) && clipSide(-dy, ay - y0) && clipSide(dy, y1 - ay);
}

/**
 * The squared distance between a segment and an axis-aligned box: 0 when they meet, otherwise the smallest of the
 * distances from the ends of each one to the other (two convex shapes apart are closest at an end).
 * @internal
 */
export function segmentBoxDistanceSq(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
): number {
    if (segmentHitsBox(ax, ay, bx, by, x0, y0, x1, y1)) {
        return 0;
    }

    const fromA = pointBoxDistanceSq(ax, ay, x0, y0, x1, y1);
    const fromB = pointBoxDistanceSq(bx, by, x0, y0, x1, y1);
    const fromCorners = Math.min(
        pointSegmentDistanceSq(x0, y0, ax, ay, bx, by),
        pointSegmentDistanceSq(x1, y0, ax, ay, bx, by),
        pointSegmentDistanceSq(x0, y1, ax, ay, bx, by),
        pointSegmentDistanceSq(x1, y1, ax, ay, bx, by),
    );
    return Math.min(fromA, fromB, fromCorners);
}

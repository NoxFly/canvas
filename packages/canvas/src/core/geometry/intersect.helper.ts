/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { RectLike } from "./rect";
import { Vec2 } from "./vec";
import type { Vec2Like } from "./vec-like";

function clamp(v: number, lo: number, hi: number): number {
    return Math.min(Math.max(v, lo), hi);
}

function cross(ax: number, ay: number, bx: number, by: number): number {
    return ax * by - ay * bx;
}

/**
 * Where segments [a, b] and [c, d] cross, or null (parallel or apart).
 * Writes into `out` when given. Touching ends count.
 */
export function segmentIntersection(a: Vec2Like, b: Vec2Like, c: Vec2Like, d: Vec2Like, out = new Vec2()): Vec2 | null {
    const rx = b.x - a.x;
    const ry = b.y - a.y;
    const sx = d.x - c.x;
    const sy = d.y - c.y;
    const den = cross(rx, ry, sx, sy);

    if (den === 0) {
        return null;
    }

    const acx = c.x - a.x;
    const acy = c.y - a.y;
    const t = cross(acx, acy, sx, sy) / den; // along [a, b]
    const u = cross(acx, acy, rx, ry) / den; // along [c, d]

    if (t < 0 || t > 1 || u < 0 || u > 1) {
        return null;
    }

    const x = a.x + rx * t;
    const y = a.y + ry * t;
    return out.set(x, y);
}

/**
 * Distance along the ray (from `origin`, towards `direction`) to segment [a, b], or null.
 * In units of `direction`'s length: with a unit direction, a distance in world units.
 */
export function raySegment(origin: Vec2Like, direction: Vec2Like, a: Vec2Like, b: Vec2Like): number | null {
    const sx = b.x - a.x;
    const sy = b.y - a.y;
    const den = cross(direction.x, direction.y, sx, sy);

    if (den === 0) {
        return null;
    }

    const toAx = a.x - origin.x;
    const toAy = a.y - origin.y;
    const t = cross(toAx, toAy, sx, sy) / den;
    const u = cross(toAx, toAy, direction.x, direction.y) / den;
    const distance = t >= 0 && u >= 0 && u <= 1 ? t : null;
    return distance;
}

/** The point of segment [a, b] closest to `p`. */
export function closestPointOnSegment(p: Vec2Like, a: Vec2Like, b: Vec2Like, out = new Vec2()): Vec2 {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSq = dx * dx + dy * dy;
    const dot = (p.x - a.x) * dx + (p.y - a.y) * dy;
    const t = lengthSq === 0 ? 0 : clamp(dot / lengthSq, 0, 1);
    const x = a.x + dx * t;
    const y = a.y + dy * t;
    return out.set(x, y);
}

export function distanceToSegment(p: Vec2Like, a: Vec2Like, b: Vec2Like): number {
    const q = closestPointOnSegment(p, a, b);
    const dx = p.x - q.x;
    const dy = p.y - q.y;
    return Math.hypot(dx, dy);
}

/** Contact between two circles: the normal (from the first to the second) and the overlap, or null. */
export function circleCircle(a: Vec2Like, ra: number, b: Vec2Like, rb: number): { normal: Vec2; depth: number } | null {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    const depth = ra + rb - d;

    if (depth < 0) {
        return null;
    }

    const normal = d === 0 ? new Vec2(1, 0) : new Vec2(dx / d, dy / d);
    return { normal, depth };
}

/**
 * Contact between a circle and a rectangle: the rectangle's point closest to the center,
 * the normal (from that point towards the center) and the overlap, or null.
 */
export function circleRect(
    center: Vec2Like,
    radius: number,
    r: RectLike,
): { point: Vec2; normal: Vec2; depth: number } | null {
    const px = clamp(center.x, r.x, r.x + r.width);
    const py = clamp(center.y, r.y, r.y + r.height);
    const point = new Vec2(px, py);
    const dx = center.x - point.x;
    const dy = center.y - point.y;
    const d = Math.hypot(dx, dy);

    if (d > radius) {
        return null;
    }

    if (d > 0) {
        return { point, normal: new Vec2(dx / d, dy / d), depth: radius - d };
    }

    // the center is inside: push out through the nearest edge (distances to each edge, whatever the Y direction)
    const toMinX = center.x - r.x;
    const toMaxX = r.x + r.width - center.x;
    const toMinY = center.y - r.y;
    const toMaxY = r.y + r.height - center.y;
    const m = Math.min(toMinX, toMaxX, toMinY, toMaxY);
    let normal: Vec2;

    if (m === toMinX) {
        normal = new Vec2(-1, 0);
    } else if (m === toMaxX) {
        normal = new Vec2(1, 0);
    } else if (m === toMinY) {
        normal = new Vec2(0, -1);
    } else {
        normal = new Vec2(0, 1);
    }

    return { point, normal, depth: radius + m };
}

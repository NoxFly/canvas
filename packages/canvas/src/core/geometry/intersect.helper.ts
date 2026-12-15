import type { RectLike } from "./rect";
import { Vec2 } from "./vec";
import type { Vec2Like } from "./vec-like";

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);
const cross = (ax: number, ay: number, bx: number, by: number): number => ax * by - ay * bx;

/**
 * Where segments [a, b] and [c, d] cross, or null (parallel or apart).
 * Writes into `out` when given. Touching ends count.
 */
export const segmentIntersection = (
    a: Vec2Like,
    b: Vec2Like,
    c: Vec2Like,
    d: Vec2Like,
    out = new Vec2(),
): Vec2 | null => {
    const rx = b.x - a.x;
    const ry = b.y - a.y;
    const sx = d.x - c.x;
    const sy = d.y - c.y;
    const den = cross(rx, ry, sx, sy);

    if (den === 0) {
        return null;
    }

    const t = cross(c.x - a.x, c.y - a.y, sx, sy) / den; // along [a, b]
    const u = cross(c.x - a.x, c.y - a.y, rx, ry) / den; // along [c, d]

    if (t < 0 || t > 1 || u < 0 || u > 1) {
        return null;
    }

    return out.set(a.x + rx * t, a.y + ry * t);
};

/**
 * Distance along the ray (from `origin`, towards `direction`) to segment [a, b], or null.
 * In units of `direction`'s length: with a unit direction, a distance in world units.
 */
export const raySegment = (origin: Vec2Like, direction: Vec2Like, a: Vec2Like, b: Vec2Like): number | null => {
    const sx = b.x - a.x;
    const sy = b.y - a.y;
    const den = cross(direction.x, direction.y, sx, sy);

    if (den === 0) {
        return null;
    }

    const t = cross(a.x - origin.x, a.y - origin.y, sx, sy) / den;
    const u = cross(a.x - origin.x, a.y - origin.y, direction.x, direction.y) / den;
    return t >= 0 && u >= 0 && u <= 1 ? t : null;
};

/** The point of segment [a, b] closest to `p`. */
export const closestPointOnSegment = (p: Vec2Like, a: Vec2Like, b: Vec2Like, out = new Vec2()): Vec2 => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSq = dx * dx + dy * dy;
    const t = lengthSq === 0 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq, 0, 1);
    return out.set(a.x + dx * t, a.y + dy * t);
};

export const distanceToSegment = (p: Vec2Like, a: Vec2Like, b: Vec2Like): number => {
    const q = closestPointOnSegment(p, a, b);
    return Math.hypot(p.x - q.x, p.y - q.y);
};

/** Contact between two circles: the normal (from the first to the second) and the overlap, or null. */
export const circleCircle = (
    a: Vec2Like,
    ra: number,
    b: Vec2Like,
    rb: number,
): { normal: Vec2; depth: number } | null => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    const depth = ra + rb - d;

    if (depth < 0) {
        return null;
    }

    return { normal: d === 0 ? new Vec2(1, 0) : new Vec2(dx / d, dy / d), depth };
};

/**
 * Contact between a circle and a rectangle: the rectangle's point closest to the center,
 * the normal (from that point towards the center) and the overlap, or null.
 */
export const circleRect = (
    center: Vec2Like,
    radius: number,
    r: RectLike,
): { point: Vec2; normal: Vec2; depth: number } | null => {
    const point = new Vec2(clamp(center.x, r.x, r.x + r.width), clamp(center.y, r.y, r.y + r.height));
    const dx = center.x - point.x;
    const dy = center.y - point.y;
    const d = Math.hypot(dx, dy);

    if (d > radius) {
        return null;
    }

    if (d > 0) {
        return { point, normal: new Vec2(dx / d, dy / d), depth: radius - d };
    }

    // the center is inside: push out through the nearest edge
    const left = center.x - r.x;
    const right = r.x + r.width - center.x;
    const top = center.y - r.y;
    const bottom = r.y + r.height - center.y;
    const m = Math.min(left, right, top, bottom);
    let normal: Vec2;

    if (m === left) {
        normal = new Vec2(-1, 0);
    } else if (m === right) {
        normal = new Vec2(1, 0);
    } else if (m === top) {
        normal = new Vec2(0, -1);
    } else {
        normal = new Vec2(0, 1);
    }

    return { point, normal, depth: radius + m };
};

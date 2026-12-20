/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Distance between convex shapes (GJK) and shape casts (conservative advancement on that distance), on
 * {@link ConvexOutline}s: a core (one point, a segment or a convex polygon) inflated by a radius. A circle is a point
 * of radius r, a capsule a segment of radius r, a box a polygon of 4 vertices. No allocation.
 */

/**
 * A convex shape in world space: its core, `count` points `[x0, y0, x1, y1…]` (1: a circle, 2: a capsule, or a
 * segment when `radius` is 0, 3 or more: a convex polygon, anticlockwise in a Y-up world), inflated by `radius`.
 */
export interface ConvexOutline {
    points: Float64Array;
    count: number;
    radius: number;
    /**
     * Not 0 for the outline of a `chain` collider: its `count` points are segments end to end, not a convex shape
     * (2: the last point joins the first one). GJK does not take it: one segment at a time (`chainSegment()`).
     */
    chain?: number;
}

/** What {@link shapeDistance} finds: the closest points of the two outlines, and the direction from a to b. */
export interface DistanceResult {
    /** 0 when they overlap. */
    distance: number;
    /** Closest point on a's outline. */
    ax: number;
    ay: number;
    /** Closest point on b's outline. */
    bx: number;
    by: number;
    /** Unit, from a to b; 0 when the cores overlap. */
    normalX: number;
    normalY: number;
}

/** What {@link castShape} finds. */
export interface CastResult {
    /** Of the translation, 0–1. */
    fraction: number;
    /** The point of contact, on b. */
    x: number;
    y: number;
    /** Unit, out of b's surface, toward the moving shape. */
    normalX: number;
    normalY: number;
}

const MAX_ITERATIONS = 24;
/** A cast stops this close to the target: it never ends in contact, where the normal is unknown. */
const CAST_TARGET = 1e-3;

// the simplex: up to 3 vertices of the Minkowski difference b - a, with the vertices of a and b they come from
const sax = new Float64Array(3);
const say = new Float64Array(3);
const sbx = new Float64Array(3);
const sby = new Float64Array(3);
const swx = new Float64Array(3);
const swy = new Float64Array(3);
const sia = new Int32Array(3);
const sib = new Int32Array(3);
const lambda = new Float64Array(3);
let simplexCount = 0;

/** The vertex of `points` furthest along (dx, dy). */
function supportIndex(points: Float64Array, count: number, dx: number, dy: number): number {
    let best = 0;
    let bestDot = (points[0] as number) * dx + (points[1] as number) * dy;

    for (let i = 1; i < count; i++) {
        const dot = (points[i * 2] as number) * dx + (points[i * 2 + 1] as number) * dy;

        if (dot > bestDot) {
            bestDot = dot;
            best = i;
        }
    }

    return best;
}

function setVertex(
    slot: number,
    a: ConvexOutline,
    ia: number,
    offsetX: number,
    offsetY: number,
    b: ConvexOutline,
    ib: number,
): void {
    const ax = (a.points[ia * 2] as number) + offsetX;
    const ay = (a.points[ia * 2 + 1] as number) + offsetY;
    const bx = b.points[ib * 2] as number;
    const by = b.points[ib * 2 + 1] as number;
    sax[slot] = ax;
    say[slot] = ay;
    sbx[slot] = bx;
    sby[slot] = by;
    swx[slot] = bx - ax;
    swy[slot] = by - ay;
    sia[slot] = ia;
    sib[slot] = ib;
}

function copyVertex(to: number, from: number): void {
    sax[to] = sax[from] as number;
    say[to] = say[from] as number;
    sbx[to] = sbx[from] as number;
    sby[to] = sby[from] as number;
    swx[to] = swx[from] as number;
    swy[to] = swy[from] as number;
    sia[to] = sia[from] as number;
    sib[to] = sib[from] as number;
}

/** Reduces a 2-vertex simplex to the part closest to the origin. */
function solve2(): void {
    const w1x = swx[0] as number;
    const w1y = swy[0] as number;
    const ex = (swx[1] as number) - w1x;
    const ey = (swy[1] as number) - w1y;
    const d2 = -(w1x * ex + w1y * ey);

    if (d2 <= 0) {
        lambda[0] = 1;
        simplexCount = 1;
        return;
    }

    const d1 = (swx[1] as number) * ex + (swy[1] as number) * ey;

    if (d1 <= 0) {
        copyVertex(0, 1);
        lambda[0] = 1;
        simplexCount = 1;
        return;
    }

    const inv = 1 / (d1 + d2);
    lambda[0] = d1 * inv;
    lambda[1] = d2 * inv;
    simplexCount = 2;
}

/** Reduces a 3-vertex simplex to the part closest to the origin (Box2D's b2SolveSimplex3). */
function solve3(): void {
    const w1x = swx[0] as number;
    const w1y = swy[0] as number;
    const w2x = swx[1] as number;
    const w2y = swy[1] as number;
    const w3x = swx[2] as number;
    const w3y = swy[2] as number;

    const e12x = w2x - w1x;
    const e12y = w2y - w1y;
    const d12a = w2x * e12x + w2y * e12y;
    const d12b = -(w1x * e12x + w1y * e12y);

    const e13x = w3x - w1x;
    const e13y = w3y - w1y;
    const d13a = w3x * e13x + w3y * e13y;
    const d13b = -(w1x * e13x + w1y * e13y);

    const e23x = w3x - w2x;
    const e23y = w3y - w2y;
    const d23a = w3x * e23x + w3y * e23y;
    const d23b = -(w2x * e23x + w2y * e23y);

    const n123 = e12x * e13y - e12y * e13x;
    const d123a = n123 * (w2x * w3y - w2y * w3x);
    const d123b = n123 * (w3x * w1y - w3y * w1x);
    const d123c = n123 * (w1x * w2y - w1y * w2x);

    if (d12b <= 0 && d13b <= 0) {
        lambda[0] = 1;
        simplexCount = 1;
        return;
    }

    if (d12a > 0 && d12b > 0 && d123c <= 0) {
        const inv = 1 / (d12a + d12b);
        lambda[0] = d12a * inv;
        lambda[1] = d12b * inv;
        simplexCount = 2;
        return;
    }

    if (d13a > 0 && d13b > 0 && d123b <= 0) {
        const inv = 1 / (d13a + d13b);
        lambda[0] = d13a * inv;
        lambda[1] = d13b * inv;
        copyVertex(1, 2);
        simplexCount = 2;
        return;
    }

    if (d12a <= 0 && d23b <= 0) {
        copyVertex(0, 1);
        lambda[0] = 1;
        simplexCount = 1;
        return;
    }

    if (d13a <= 0 && d23a <= 0) {
        copyVertex(0, 2);
        lambda[0] = 1;
        simplexCount = 1;
        return;
    }

    if (d23a > 0 && d23b > 0 && d123a <= 0) {
        const inv = 1 / (d23a + d23b);
        copyVertex(0, 2);
        lambda[0] = d23b * inv;
        lambda[1] = d23a * inv;
        simplexCount = 2;
        return;
    }

    // the origin is inside the triangle: the cores overlap
    const inv = 1 / (d123a + d123b + d123c);
    lambda[0] = d123a * inv;
    lambda[1] = d123b * inv;
    lambda[2] = d123c * inv;
    simplexCount = 3;
}

/**
 * Distance between two outlines, `a` moved by (offsetX, offsetY): GJK on their cores, then the radii. Returns the
 * distance; `out` gets the closest points and the normal.
 */
export function shapeDistance(
    a: ConvexOutline,
    b: ConvexOutline,
    out: DistanceResult,
    offsetX = 0,
    offsetY = 0,
): number {
    setVertex(0, a, 0, offsetX, offsetY, b, 0);
    lambda[0] = 1;
    simplexCount = 1;
    let previous = Infinity;

    for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
        if (simplexCount === 2) {
            solve2();
        } else if (simplexCount === 3) {
            solve3();
        }

        if (simplexCount === 3) {
            break;
        }

        // closest point of the simplex to the origin
        let vx = 0;
        let vy = 0;

        for (let i = 0; i < simplexCount; i++) {
            vx += (lambda[i] as number) * (swx[i] as number);
            vy += (lambda[i] as number) * (swy[i] as number);
        }

        const lengthSquared = vx * vx + vy * vy;

        if (lengthSquared < 1e-18 || lengthSquared >= previous) {
            break;
        }

        previous = lengthSquared;
        // a new vertex toward the origin: b's support along -v, a's along v
        const ia = supportIndex(a.points, a.count, vx, vy);
        const ib = supportIndex(b.points, b.count, -vx, -vy);
        let duplicate = false;

        for (let i = 0; i < simplexCount; i++) {
            if (sia[i] === ia && sib[i] === ib) {
                duplicate = true;
                break;
            }
        }

        if (duplicate) {
            break;
        }

        setVertex(simplexCount, a, ia, offsetX, offsetY, b, ib);
        const gain = lengthSquared - (vx * (swx[simplexCount] as number) + vy * (swy[simplexCount] as number));
        simplexCount++;

        if (gain <= lengthSquared * 1e-10) {
            break;
        }
    }

    return witness(a.radius, b.radius, out);
}

/** The closest points of the cores from the simplex, then moved out by the radii. */
function witness(radiusA: number, radiusB: number, out: DistanceResult): number {
    let ax = 0;
    let ay = 0;
    let bx = 0;
    let by = 0;

    for (let i = 0; i < simplexCount; i++) {
        const l = lambda[i] as number;
        ax += l * (sax[i] as number);
        ay += l * (say[i] as number);
        bx += l * (sbx[i] as number);
        by += l * (sby[i] as number);
    }

    if (simplexCount === 3) {
        // overlapping cores: one point stands for both
        bx = ax;
        by = ay;
    }

    const dx = bx - ax;
    const dy = by - ay;
    const core = Math.sqrt(dx * dx + dy * dy);
    let nx = 0;
    let ny = 0;

    if (core > 1e-12) {
        nx = dx / core;
        ny = dy / core;
    }

    const radii = radiusA + radiusB;
    let distance = 0;

    if (core > radii) {
        distance = core - radii;
        ax += nx * radiusA;
        ay += ny * radiusA;
        bx -= nx * radiusB;
        by -= ny * radiusB;
    } else {
        // touching or overlapping: the point between the two surfaces
        const middleX = ax + nx * ((core + radiusA - radiusB) / 2);
        const middleY = ay + ny * ((core + radiusA - radiusB) / 2);
        ax = bx = middleX;
        ay = by = middleY;
    }

    out.distance = distance;
    out.ax = ax;
    out.ay = ay;
    out.bx = bx;
    out.by = by;
    out.normalX = nx;
    out.normalY = ny;
    return distance;
}

const castDistance: DistanceResult = { distance: 0, ax: 0, ay: 0, bx: 0, by: 0, normalX: 0, normalY: 0 };

/**
 * Moves `a` by (dx, dy) until it meets `b` (conservative advancement on the GJK distance). Returns whether it meets
 * it within the move; `out` gets the fraction, the point on b and b's normal. Overlapping at the start: fraction 0,
 * against the move.
 */
export function castShape(a: ConvexOutline, dx: number, dy: number, b: ConvexOutline, out: CastResult): boolean {
    const length = Math.sqrt(dx * dx + dy * dy);
    let t = 0;

    for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
        const distance = shapeDistance(a, b, castDistance, dx * t, dy * t);

        if (distance <= CAST_TARGET) {
            out.fraction = t;
            out.x = castDistance.bx;
            out.y = castDistance.by;

            if (t === 0 || (castDistance.normalX === 0 && castDistance.normalY === 0)) {
                const inverse = length > 0 ? 1 / length : 0;
                out.normalX = -dx * inverse;
                out.normalY = -dy * inverse;
            } else {
                out.normalX = -castDistance.normalX;
                out.normalY = -castDistance.normalY;
            }

            return true;
        }

        // how fast the gap closes along the normal, per unit of t
        const closing = dx * castDistance.normalX + dy * castDistance.normalY;

        if (closing <= 0) {
            return false;
        }

        t += (distance - CAST_TARGET * 0.5) / closing;

        if (t > 1) {
            return false;
        }
    }

    return false;
}

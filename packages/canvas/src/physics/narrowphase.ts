/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * @internal The manifolds of the built-in engine, in world space: the normal from a to b and one or two points,
 * each with its separation (negative: overlapping) and a feature key that names the edges or vertices that made it.
 * Polygons against polygons by SAT and clipping of the incident edge against the reference one, as in Box2D v3
 * (`b2CollidePolygons`, `b2ClipPolygons`, `b2CollidePolygonAndCircle`). Nothing is allocated.
 */

/** A convex polygon placed in the world, anticlockwise, with its outward edge normals (edge i: vertex i to i + 1). */
export interface Polygon {
    vertices: Float64Array;
    normals: Float64Array;
    count: number;
    /** Rounding radius (0 for a box). */
    radius: number;
}

/** What touches, from a to b. */
export interface Manifold {
    normalX: number;
    normalY: number;
    /** 0: too far apart; 1 or 2 points. */
    count: number;
    /** World points, halfway between the two surfaces. */
    x: Float64Array;
    y: Float64Array;
    separation: Float64Array;
    id: Uint16Array;
}

/** Most vertices of a polygon. */
const MAX_VERTICES = 8;

export function createPolygon(): Polygon {
    const size = MAX_VERTICES * 2;
    return { vertices: new Float64Array(size), normals: new Float64Array(size), count: 0, radius: 0 };
}

export function createManifold(): Manifold {
    return {
        normalX: 0,
        normalY: 0,
        count: 0,
        x: new Float64Array(2),
        y: new Float64Array(2),
        separation: new Float64Array(2),
        id: new Uint16Array(2),
    };
}

/** The feature key of a point: the index of a feature of a, then one of b. */
function featureId(a: number, b: number): number {
    return ((a & 0xff) << 8) | (b & 0xff);
}

/** A box of half sizes (hw, hh) centered on (x, y), turned by (cos, sin). */
export function boxPolygon(
    out: Polygon,
    x: number,
    y: number,
    cos: number,
    sin: number,
    hw: number,
    hh: number,
): Polygon {
    const v = out.vertices;
    const n = out.normals;
    const ax = hw * cos;
    const ay = hw * sin;
    const bx = -hh * sin;
    const by = hh * cos;
    // bottom left, bottom right, top right, top left; edges: bottom, right, top, left
    v[0] = x - ax - bx;
    v[1] = y - ay - by;
    v[2] = x + ax - bx;
    v[3] = y + ay - by;
    v[4] = x + ax + bx;
    v[5] = y + ay + by;
    v[6] = x - ax + bx;
    v[7] = y - ay + by;
    n[0] = sin;
    n[1] = -cos;
    n[2] = cos;
    n[3] = sin;
    n[4] = -sin;
    n[5] = cos;
    n[6] = -cos;
    n[7] = -sin;
    out.count = 4;
    out.radius = 0;
    return out;
}

/** Two circles. */
export function collideCircles(
    ax: number,
    ay: number,
    ra: number,
    bx: number,
    by: number,
    rb: number,
    maxDistance: number,
    m: Manifold,
): void {
    const dx = bx - ax;
    const dy = by - ay;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const separation = distance - ra - rb;
    m.count = 0;

    if (separation > maxDistance) {
        return;
    }

    let nx = 0;
    let ny = 1;

    if (distance > 1e-9) {
        nx = dx / distance;
        ny = dy / distance;
    }

    // halfway between the two surfaces
    const middle = (ra - rb + distance) / 2;
    m.normalX = nx;
    m.normalY = ny;
    m.count = 1;
    m.x[0] = ax + nx * middle;
    m.y[0] = ay + ny * middle;
    m.separation[0] = separation;
    m.id[0] = 0;
}

/** A polygon (a) and a circle (b). */
export function collidePolygonAndCircle(
    polygon: Polygon,
    cx: number,
    cy: number,
    radius: number,
    maxDistance: number,
    m: Manifold,
): void {
    const v = polygon.vertices;
    const n = polygon.normals;
    const count = polygon.count;
    const radii = polygon.radius + radius;
    m.count = 0;
    // the edge the center is the furthest out of
    let edge = 0;
    let separation = -Infinity;

    for (let i = 0; i < count; i++) {
        const s =
            (n[i * 2] as number) * (cx - (v[i * 2] as number))
            + (n[i * 2 + 1] as number) * (cy - (v[i * 2 + 1] as number));

        if (s > separation) {
            separation = s;
            edge = i;
        }
    }

    if (separation - radii > maxDistance) {
        return;
    }

    const next = edge + 1 < count ? edge + 1 : 0;
    const x1 = v[edge * 2] as number;
    const y1 = v[edge * 2 + 1] as number;
    const x2 = v[next * 2] as number;
    const y2 = v[next * 2 + 1] as number;
    const u1 = (cx - x1) * (x2 - x1) + (cy - y1) * (y2 - y1);
    const u2 = (cx - x2) * (x1 - x2) + (cy - y2) * (y1 - y2);
    let nx = n[edge * 2] as number;
    let ny = n[edge * 2 + 1] as number;
    // the point of the polygon closest to the center: on the edge, or one of its two vertices
    let qx = cx - nx * separation;
    let qy = cy - ny * separation;

    if ((u1 < 0 || u2 < 0) && separation > 1e-12) {
        // out of the edge's range and outside: the closest feature is a vertex
        qx = u1 < 0 ? x1 : x2;
        qy = u1 < 0 ? y1 : y2;
        const dx = cx - qx;
        const dy = cy - qy;
        const distance = Math.sqrt(dx * dx + dy * dy);

        if (distance - radii > maxDistance) {
            return;
        }

        nx = dx / distance;
        ny = dy / distance;
        separation = distance;
    }

    // from the surface of the polygon to the deepest point of the circle, and halfway
    const ax = qx + nx * polygon.radius;
    const ay = qy + ny * polygon.radius;
    const bx = cx - nx * radius;
    const by = cy - ny * radius;
    m.normalX = nx;
    m.normalY = ny;
    m.count = 1;
    m.x[0] = (ax + bx) / 2;
    m.y[0] = (ay + by) / 2;
    m.separation[0] = separation - radii;
    m.id[0] = 0;
}

/** Edge of `p1` found by the last `maxSeparation()`. */
let bestEdge = 0;

/** The largest separation of `p2` from an edge of `p1` (SAT): its edge in `bestEdge`. */
function maxSeparation(p1: Polygon, p2: Polygon): number {
    const v1 = p1.vertices;
    const n1 = p1.normals;
    const v2 = p2.vertices;
    let best = 0;
    let max = -Infinity;

    for (let i = 0; i < p1.count; i++) {
        const nx = n1[i * 2] as number;
        const ny = n1[i * 2 + 1] as number;
        const x = v1[i * 2] as number;
        const y = v1[i * 2 + 1] as number;
        let min = Infinity;

        for (let j = 0; j < p2.count; j++) {
            const s = nx * ((v2[j * 2] as number) - x) + ny * ((v2[j * 2 + 1] as number) - y);

            if (s < min) {
                min = s;
            }
        }

        if (min > max) {
            max = min;
            best = i;
        }
    }

    bestEdge = best;
    return max;
}

/** The edge of `polygon` whose normal is the most opposed to (nx, ny). */
function incidentEdge(polygon: Polygon, nx: number, ny: number): number {
    const normals = polygon.normals;
    let edge = 0;
    let min = Infinity;

    for (let i = 0; i < polygon.count; i++) {
        const dot = nx * (normals[i * 2] as number) + ny * (normals[i * 2 + 1] as number);

        if (dot < min) {
            min = dot;
            edge = i;
        }
    }

    return edge;
}

/** Fractions along the two segments of their closest points (`b2SegmentDistance`). */
const closest = { f1: 0, f2: 0 };

function segmentFractions(
    p1x: number,
    p1y: number,
    q1x: number,
    q1y: number,
    p2x: number,
    p2y: number,
    q2x: number,
    q2y: number,
): void {
    const d1x = q1x - p1x;
    const d1y = q1y - p1y;
    const d2x = q2x - p2x;
    const d2y = q2y - p2y;
    const rx = p1x - p2x;
    const ry = p1y - p2y;
    const dd1 = d1x * d1x + d1y * d1y;
    const dd2 = d2x * d2x + d2y * d2y;
    const rd1 = rx * d1x + ry * d1y;
    const rd2 = rx * d2x + ry * d2y;
    let f1 = 0;
    let f2 = 0;

    if (dd1 < 1e-24 || dd2 < 1e-24) {
        if (dd1 >= 1e-24) {
            f1 = Math.min(Math.max(-rd1 / dd1, 0), 1);
        } else if (dd2 >= 1e-24) {
            f2 = Math.min(Math.max(rd2 / dd2, 0), 1);
        }
    } else {
        const d12 = d1x * d2x + d1y * d2y;
        const denominator = dd1 * dd2 - d12 * d12;

        if (denominator <= 1e-12 * dd1 * dd2) {
            // parallel: when they face each other along a length, the closest points are inside the edges
            const t0 = -rd1 / dd1;
            const t1 = t0 + d12 / dd1;
            const low = Math.max(0, Math.min(t0, t1));
            const high = Math.min(1, Math.max(t0, t1));

            if (low < high) {
                closest.f1 = (low + high) / 2;
                closest.f2 = 0.5;
                return;
            }
        }

        if (denominator !== 0) {
            f1 = Math.min(Math.max((d12 * rd2 - rd1 * dd2) / denominator, 0), 1);
        }

        f2 = (d12 * f1 + rd2) / dd2;

        if (f2 < 0) {
            f2 = 0;
            f1 = Math.min(Math.max(-rd1 / dd1, 0), 1);
        } else if (f2 > 1) {
            f2 = 1;
            f1 = Math.min(Math.max((d12 - rd1) / dd1, 0), 1);
        }
    }

    closest.f1 = f1;
    closest.f2 = f2;
}

/**
 * Two polygons, by SAT: the edge of largest separation is the reference one (a's, unless b's is clearly larger),
 * the most opposed edge of the other polygon is the incident one, clipped to the reference edge: two points that
 * keep a resting box steady. Apart corner to corner, a single point between the two vertices.
 */
export function collidePolygons(a: Polygon, b: Polygon, linearSlop: number, maxDistance: number, m: Manifold): void {
    m.count = 0;
    const separationA = maxSeparation(a, b);
    let edgeA = bestEdge;
    const separationB = maxSeparation(b, a);
    let edgeB = bestEdge;
    const radius = a.radius + b.radius;

    if (separationA > maxDistance + radius || separationB > maxDistance + radius) {
        return;
    }

    // a's edge unless b's separates clearly more: a stable choice from step to step
    const flip = separationB > separationA + 0.1 * linearSlop;

    if (flip) {
        edgeA = incidentEdge(a, b.normals[edgeB * 2] as number, b.normals[edgeB * 2 + 1] as number);
    } else {
        edgeB = incidentEdge(b, a.normals[edgeA * 2] as number, a.normals[edgeA * 2 + 1] as number);
    }

    if (Math.max(separationA, separationB) > 0.1 * linearSlop) {
        const nextA = edgeA + 1 < a.count ? edgeA + 1 : 0;
        const nextB = edgeB + 1 < b.count ? edgeB + 1 : 0;
        const va = a.vertices;
        const vb = b.vertices;
        segmentFractions(
            va[edgeA * 2] as number,
            va[edgeA * 2 + 1] as number,
            va[nextA * 2] as number,
            va[nextA * 2 + 1] as number,
            vb[edgeB * 2] as number,
            vb[edgeB * 2 + 1] as number,
            vb[nextB * 2] as number,
            vb[nextB * 2 + 1] as number,
        );
        const f1 = closest.f1;
        const f2 = closest.f2;

        if ((f1 === 0 || f1 === 1) && (f2 === 0 || f2 === 1)) {
            // apart vertex to vertex: the normal goes from one to the other
            const i = f1 === 0 ? edgeA : nextA;
            const j = f2 === 0 ? edgeB : nextB;
            vertexContact(a, i, b, j, maxDistance, m);
            return;
        }
    }

    clipPolygons(a, b, edgeA, edgeB, flip, m);
}

/** One point between vertex i of a and vertex j of b, apart. */
function vertexContact(a: Polygon, i: number, b: Polygon, j: number, maxDistance: number, m: Manifold): void {
    const ax = a.vertices[i * 2] as number;
    const ay = a.vertices[i * 2 + 1] as number;
    const bx = b.vertices[j * 2] as number;
    const by = b.vertices[j * 2 + 1] as number;
    const dx = bx - ax;
    const dy = by - ay;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const radius = a.radius + b.radius;

    if (distance - radius > maxDistance || distance === 0) {
        return;
    }

    const nx = dx / distance;
    const ny = dy / distance;
    const x1 = ax + nx * a.radius;
    const y1 = ay + ny * a.radius;
    const x2 = bx - nx * b.radius;
    const y2 = by - ny * b.radius;
    m.normalX = nx;
    m.normalY = ny;
    m.count = 1;
    m.x[0] = (x1 + x2) / 2;
    m.y[0] = (y1 + y2) / 2;
    m.separation[0] = distance - radius;
    m.id[0] = featureId(i, j);
}

/** Clips the incident edge to the side planes of the reference edge (`b2ClipPolygons`). */
function clipPolygons(a: Polygon, b: Polygon, edgeA: number, edgeB: number, flip: boolean, m: Manifold): void {
    // reference polygon 1, incident polygon 2
    const poly1 = flip ? b : a;
    const poly2 = flip ? a : b;
    const i11 = flip ? edgeB : edgeA;
    const i12 = i11 + 1 < poly1.count ? i11 + 1 : 0;
    const i21 = flip ? edgeA : edgeB;
    const i22 = i21 + 1 < poly2.count ? i21 + 1 : 0;
    const nx = poly1.normals[i11 * 2] as number;
    const ny = poly1.normals[i11 * 2 + 1] as number;
    const v11x = poly1.vertices[i11 * 2] as number;
    const v11y = poly1.vertices[i11 * 2 + 1] as number;
    const v12x = poly1.vertices[i12 * 2] as number;
    const v12y = poly1.vertices[i12 * 2 + 1] as number;
    const v21x = poly2.vertices[i21 * 2] as number;
    const v21y = poly2.vertices[i21 * 2 + 1] as number;
    const v22x = poly2.vertices[i22 * 2] as number;
    const v22y = poly2.vertices[i22 * 2 + 1] as number;
    // along the reference edge, from its first vertex
    const tx = -ny;
    const ty = nx;
    const lower1 = 0;
    const upper1 = (v12x - v11x) * tx + (v12y - v11y) * ty;
    // the incident edge runs against the tangent (both anticlockwise)
    const upper2 = (v21x - v11x) * tx + (v21y - v11y) * ty;
    const lower2 = (v22x - v11x) * tx + (v22y - v11y) * ty;
    const span = upper2 - lower2;
    let lowerX = v22x;
    let lowerY = v22y;
    let upperX = v21x;
    let upperY = v21y;

    if (lower2 < lower1 && span > 1e-12) {
        const f = (lower1 - lower2) / span;
        lowerX = v22x + (v21x - v22x) * f;
        lowerY = v22y + (v21y - v22y) * f;
    }

    if (upper2 > upper1 && span > 1e-12) {
        const f = (upper1 - lower2) / span;
        upperX = v22x + (v21x - v22x) * f;
        upperY = v22y + (v21y - v22y) * f;
    }

    const separationLower = (lowerX - v11x) * nx + (lowerY - v11y) * ny;
    const separationUpper = (upperX - v11x) * nx + (upperY - v11y) * ny;
    const r1 = poly1.radius;
    const r2 = poly2.radius;
    // halfway between the surfaces
    const shiftLower = 0.5 * (r1 - r2 - separationLower);
    const shiftUpper = 0.5 * (r1 - r2 - separationUpper);
    lowerX += nx * shiftLower;
    lowerY += ny * shiftLower;
    upperX += nx * shiftUpper;
    upperY += ny * shiftUpper;
    const radius = r1 + r2;
    m.count = 2;

    if (flip) {
        m.normalX = -nx;
        m.normalY = -ny;
        m.x[0] = upperX;
        m.y[0] = upperY;
        m.separation[0] = separationUpper - radius;
        m.id[0] = featureId(i21, i12);
        m.x[1] = lowerX;
        m.y[1] = lowerY;
        m.separation[1] = separationLower - radius;
        m.id[1] = featureId(i22, i11);
    } else {
        m.normalX = nx;
        m.normalY = ny;
        m.x[0] = lowerX;
        m.y[0] = lowerY;
        m.separation[0] = separationLower - radius;
        m.id[0] = featureId(i11, i22);
        m.x[1] = upperX;
        m.y[1] = upperY;
        m.separation[1] = separationUpper - radius;
        m.id[1] = featureId(i12, i21);
    }
}

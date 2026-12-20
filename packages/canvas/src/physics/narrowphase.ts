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

    clipPolygons(a, b, edgeA, edgeB, flip, maxDistance, m);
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

/**
 * Clips the incident edge to the side planes of the reference edge (`b2ClipPolygons`). A point farther than
 * `maxDistance` is left out: the far end of a long edge leaning on a corner, or of a capsule standing upright.
 */
function clipPolygons(
    a: Polygon,
    b: Polygon,
    edgeA: number,
    edgeB: number,
    flip: boolean,
    maxDistance: number,
    m: Manifold,
): void {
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
    // the manifold's first point is the lower one, or the upper one when b holds the reference edge
    const firstX = flip ? upperX : lowerX;
    const firstY = flip ? upperY : lowerY;
    const firstSeparation = (flip ? separationUpper : separationLower) - radius;
    const secondX = flip ? lowerX : upperX;
    const secondY = flip ? lowerY : upperY;
    const secondSeparation = (flip ? separationLower : separationUpper) - radius;
    m.normalX = flip ? -nx : nx;
    m.normalY = flip ? -ny : ny;
    m.count = 0;

    if (firstSeparation <= maxDistance) {
        m.x[0] = firstX;
        m.y[0] = firstY;
        m.separation[0] = firstSeparation;
        m.id[0] = flip ? featureId(i21, i12) : featureId(i11, i22);
        m.count = 1;
    }

    if (secondSeparation <= maxDistance) {
        const k = m.count;
        m.x[k] = secondX;
        m.y[k] = secondY;
        m.separation[k] = secondSeparation;
        m.id[k] = flip ? featureId(i22, i11) : featureId(i12, i21);
        m.count = k + 1;
    }
}

/**
 * A convex polygon placed in the world: `count` local vertices (flat, anticlockwise) turned by (cos, sin) around
 * (x, y), with their outward edge normals. Two vertices make a segment, or the core of a capsule with `radius`: its
 * two edges run both ways (Box2D's `b2MakeCapsule`).
 */
export function placePolygon(
    out: Polygon,
    local: Float64Array,
    count: number,
    x: number,
    y: number,
    cos: number,
    sin: number,
    radius: number,
): Polygon {
    const v = out.vertices;
    const n = out.normals;

    for (let i = 0; i < count; i++) {
        const lx = local[i * 2] as number;
        const ly = local[i * 2 + 1] as number;
        v[i * 2] = x + lx * cos - ly * sin;
        v[i * 2 + 1] = y + lx * sin + ly * cos;
    }

    for (let i = 0; i < count; i++) {
        const j = i + 1 < count ? i + 1 : 0;
        const ex = (v[j * 2] as number) - (v[i * 2] as number);
        const ey = (v[j * 2 + 1] as number) - (v[i * 2 + 1] as number);
        const length = Math.sqrt(ex * ex + ey * ey);
        const inverse = length > 0 ? 1 / length : 0;
        n[i * 2] = ey * inverse;
        n[i * 2 + 1] = -ex * inverse;
    }

    out.count = count;
    out.radius = radius;
    return out;
}

/** A segment (radius 0) or a capsule core from (px, py) to (qx, qy), and a circle (b). */
export function collideCapsuleAndCircle(
    px: number,
    py: number,
    qx: number,
    qy: number,
    ra: number,
    cx: number,
    cy: number,
    rb: number,
    maxDistance: number,
    m: Manifold,
): void {
    m.count = 0;
    const ex = qx - px;
    const ey = qy - py;
    const lengthSquared = ex * ex + ey * ey;
    let f = 0;

    if (lengthSquared > 0) {
        f = Math.min(Math.max(((cx - px) * ex + (cy - py) * ey) / lengthSquared, 0), 1);
    }

    // the point of the core closest to the center
    const sx = px + ex * f;
    const sy = py + ey * f;
    const dx = cx - sx;
    const dy = cy - sy;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const radii = ra + rb;

    if (distance - radii > maxDistance) {
        return;
    }

    let nx = 0;
    let ny = 1;

    if (distance > 1e-9) {
        nx = dx / distance;
        ny = dy / distance;
    } else if (lengthSquared > 0) {
        const length = Math.sqrt(lengthSquared);
        nx = ey / length;
        ny = -ex / length;
    }

    // halfway between the two surfaces
    const middle = (ra - rb + distance) / 2;
    m.normalX = nx;
    m.normalY = ny;
    m.count = 1;
    m.x[0] = sx + nx * middle;
    m.y[0] = sy + ny * middle;
    m.separation[0] = distance - radii;
    m.id[0] = 0;
}

/** Below this distance between their cores, two segments cross. */
const CROSSING = 1e-9;

/**
 * Two capsules (a segment is a capsule of radius 0), a then b: their cores' closest points give the normal. When the
 * closest point of a's core is inside it, a's side is the reference and b's core, clipped to a's length, gives up to
 * two points (a capsule lying on another one, or on a slope); the same the other way round; end to end, one point.
 * Cores that cross: the side of either core that separates them least (SAT). Points farther than `maxDistance` are
 * left out.
 */
export function collideCapsules(
    p1x: number,
    p1y: number,
    q1x: number,
    q1y: number,
    ra: number,
    p2x: number,
    p2y: number,
    q2x: number,
    q2y: number,
    rb: number,
    maxDistance: number,
    m: Manifold,
): void {
    m.count = 0;
    segmentFractions(p1x, p1y, q1x, q1y, p2x, p2y, q2x, q2y);
    const d1x = q1x - p1x;
    const d1y = q1y - p1y;
    const d2x = q2x - p2x;
    const d2y = q2y - p2y;
    const dd1 = d1x * d1x + d1y * d1y;
    const dd2 = d2x * d2x + d2y * d2y;
    let f1 = closest.f1;
    // the closest point of b to a's (parallel segments: segmentFractions only names the middle of their overlap)
    let x1 = p1x + d1x * f1;
    let y1 = p1y + d1y * f1;
    const f2 = dd2 > 0 ? Math.min(Math.max(((x1 - p2x) * d2x + (y1 - p2y) * d2y) / dd2, 0), 1) : 0;
    const x2 = p2x + d2x * f2;
    const y2 = p2y + d2y * f2;

    if (dd1 > 0) {
        f1 = Math.min(Math.max(((x2 - p1x) * d1x + (y2 - p1y) * d1y) / dd1, 0), 1);
        x1 = p1x + d1x * f1;
        y1 = p1y + d1y * f1;
    }

    const dx = x2 - x1;
    const dy = y2 - y1;
    const distanceSquared = dx * dx + dy * dy;
    const radii = ra + rb;
    const reach = radii + maxDistance;

    if (distanceSquared > reach * reach) {
        return;
    }

    const distance = Math.sqrt(distanceSquared);

    if (distance <= CROSSING) {
        crossingCapsules(p1x, p1y, q1x, q1y, ra, p2x, p2y, q2x, q2y, rb, x1, y1, m);
        return;
    }

    const nx = dx / distance;
    const ny = dy / distance;
    const insideA = dd1 > 0 && f1 > 0 && f1 < 1;
    const insideB = dd2 > 0 && f2 > 0 && f2 < 1;

    if (insideA) {
        clipSegment(p1x, p1y, q1x, q1y, ra, p2x, p2y, q2x, q2y, rb, nx, ny, false, maxDistance, m);
        return;
    }

    if (insideB) {
        clipSegment(p2x, p2y, q2x, q2y, rb, p1x, p1y, q1x, q1y, ra, -nx, -ny, true, maxDistance, m);
        return;
    }

    // end to end: one point between the two ends
    const x = x1 + nx * ((distance + ra - rb) / 2);
    const y = y1 + ny * ((distance + ra - rb) / 2);
    m.normalX = nx;
    m.normalY = ny;
    m.count = 1;
    m.x[0] = x;
    m.y[0] = y;
    m.separation[0] = distance - radii;
    m.id[0] = featureId(0x30 + (f1 === 0 ? 0 : 1), f2 === 0 ? 0 : 1);
}

/**
 * Clips the incident core (ip, iq) to the length of the reference core (rp, rq), on the side of `(nx, ny)` (from the
 * reference toward the incident one): up to two points, halfway between the surfaces. `flip`: the reference is b, the
 * normal of the manifold is turned back to go from a to b.
 */
function clipSegment(
    rpx: number,
    rpy: number,
    rqx: number,
    rqy: number,
    rr: number,
    ipx: number,
    ipy: number,
    iqx: number,
    iqy: number,
    ri: number,
    nx: number,
    ny: number,
    flip: boolean,
    maxDistance: number,
    m: Manifold,
): void {
    const ex = rqx - rpx;
    const ey = rqy - rpy;
    const length = Math.sqrt(ex * ex + ey * ey);
    const ux = ex / length;
    const uy = ey / length;
    // the side of the reference core facing the incident one
    const side = uy * nx - ux * ny >= 0 ? 1 : -1;
    const sx = uy * side;
    const sy = -ux * side;
    const along0 = (ipx - rpx) * ux + (ipy - rpy) * uy;
    const along1 = (iqx - rpx) * ux + (iqy - rpy) * uy;
    const span = along1 - along0;
    let low = 0;
    let high = 1;

    if (Math.abs(span) > 1e-12) {
        const enter = -along0 / span;
        const leave = (length - along0) / span;
        low = Math.max(0, Math.min(enter, leave));
        high = Math.min(1, Math.max(enter, leave));
    }

    const tag = flip ? 0x21 : 0x20;
    const radius = rr + ri;
    m.normalX = flip ? -sx : sx;
    m.normalY = flip ? -sy : sy;
    m.count = 0;

    for (let end = 0; end < 2; end++) {
        const f = end === 0 ? low : high;
        const wx = ipx + (iqx - ipx) * f;
        const wy = ipy + (iqy - ipy) * f;
        const core = (wx - rpx) * sx + (wy - rpy) * sy;
        const separation = core - radius;

        if (separation > maxDistance || (end === 1 && high - low < 1e-12)) {
            continue;
        }

        // halfway between the surfaces
        const shift = 0.5 * (rr - ri - core);
        const p = m.count;
        m.x[p] = wx + sx * shift;
        m.y[p] = wy + sy * shift;
        m.separation[p] = separation;
        m.id[p] = featureId(tag, end);
        m.count++;
    }
}

/**
 * Cores that cross: the separating direction is a normal of one of the two cores (the edges of their Minkowski
 * difference), the one that needs the shortest move; one point where they cross.
 */
function crossingCapsules(
    p1x: number,
    p1y: number,
    q1x: number,
    q1y: number,
    ra: number,
    p2x: number,
    p2y: number,
    q2x: number,
    q2y: number,
    rb: number,
    x: number,
    y: number,
    m: Manifold,
): void {
    let bestDepth = Infinity;
    let bestX = 0;
    let bestY = 1;

    for (let axis = 0; axis < 2; axis++) {
        const ex = axis === 0 ? q1x - p1x : q2x - p2x;
        const ey = axis === 0 ? q1y - p1y : q2y - p2y;
        const length = Math.sqrt(ex * ex + ey * ey);

        if (length === 0) {
            continue;
        }

        const nx = ey / length;
        const ny = -ex / length;
        const a0 = p1x * nx + p1y * ny;
        const a1 = q1x * nx + q1y * ny;
        const b0 = p2x * nx + p2y * ny;
        const b1 = q2x * nx + q2y * ny;
        // b moved along +n, or along -n, until the cores no longer overlap
        const forward = Math.max(a0, a1) - Math.min(b0, b1);
        const backward = Math.max(b0, b1) - Math.min(a0, a1);

        if (forward < bestDepth) {
            bestDepth = forward;
            bestX = nx;
            bestY = ny;
        }

        if (backward < bestDepth) {
            bestDepth = backward;
            bestX = -nx;
            bestY = -ny;
        }
    }

    if (bestDepth === Infinity) {
        bestDepth = 0;
    }

    m.normalX = bestX;
    m.normalY = bestY;
    m.count = 1;
    m.x[0] = x + bestX * ((ra - rb - bestDepth) / 2);
    m.y[0] = y + bestY * ((ra - rb - bestDepth) / 2);
    m.separation[0] = -bestDepth - ra - rb;
    m.id[0] = featureId(0x40, 0);
}

/**
 * The manifold of any two shapes, each given as a polygon in the world: 1 vertex is a circle (of its radius), 2 a
 * capsule (a segment with radius 0), more a convex polygon. Circles by distance, capsules by their cores, polygons
 * by SAT and clipping (a capsule or a segment against a polygon is a polygon of two vertices, as in Box2D).
 */
export function collideShapes(a: Polygon, b: Polygon, linearSlop: number, maxDistance: number, m: Manifold): void {
    const va = a.vertices;
    const vb = b.vertices;

    if (a.count === 1 && b.count === 1) {
        const ax = va[0] as number;
        const ay = va[1] as number;
        collideCircles(ax, ay, a.radius, vb[0] as number, vb[1] as number, b.radius, maxDistance, m);
        return;
    }

    if (a.count === 1 || b.count === 1) {
        const round = a.count === 1 ? a : b;
        const other = a.count === 1 ? b : a;
        const cx = round.vertices[0] as number;
        const cy = round.vertices[1] as number;
        const v = other.vertices;

        if (other.count === 2) {
            const px = v[0] as number;
            const py = v[1] as number;
            collideCapsuleAndCircle(
                px,
                py,
                v[2] as number,
                v[3] as number,
                other.radius,
                cx,
                cy,
                round.radius,
                maxDistance,
                m,
            );
        } else {
            collidePolygonAndCircle(other, cx, cy, round.radius, maxDistance, m);
        }

        if (a.count === 1) {
            // from the other shape to the circle: turned to go from a to b
            m.normalX = -m.normalX;
            m.normalY = -m.normalY;
        }

        return;
    }

    if (a.count === 2 && b.count === 2) {
        const p1x = va[0] as number;
        const p1y = va[1] as number;
        const q1x = va[2] as number;
        const q1y = va[3] as number;
        const p2x = vb[0] as number;
        const p2y = vb[1] as number;
        const q2x = vb[2] as number;
        const q2y = vb[3] as number;
        collideCapsules(p1x, p1y, q1x, q1y, a.radius, p2x, p2y, q2x, q2y, b.radius, maxDistance, m);
        return;
    }

    collidePolygons(a, b, linearSlop, maxDistance, m);
}

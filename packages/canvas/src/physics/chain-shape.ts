/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * @internal The segments of a chain collider against circles, capsules and polygons, as in Box2D v3
 * (`b2CollideChainSegmentAndCircle`, `b2CollideChainSegmentAndPolygon`): each segment knows the vertex before it and
 * the one after it (its ghost vertices), so that a contact normal that belongs to a neighbour is skipped, one that
 * points into an inner corner is snapped to the segment's normal, and the convex corners are kept. A body slides from
 * one segment to the next without catching on the joint ("ghost collisions", https://box2d.org/posts/2020/06/ghost-collisions/).
 * Collision is one-sided.
 *
 * A segment is 8 numbers in the world, in Box2D's order: its two ends p1 and p2, with the solid side on the right of
 * p1→p2, then the ghost vertices g1 (before p1) and g2 (after p2). The chain's own points run the other way (solid on
 * their left): the engine swaps them when it places the segments.
 */
import type { Manifold, Polygon } from "./narrowphase";

/** Numbers of a segment record. */
export const SEGMENT_SIZE = 8;

/** Below this sine, a corner is flat, not convex (Box2D). */
const CONVEX_TOLERANCE = 0.01;
const SIN_TOLERANCE = 0.01;

/** How a normal that points at a corner is taken (`b2NormalType`). */
const SKIP = 0;
const ADMIT = 1;
const SNAP = 2;

/** The segment being tested, unit vectors (`b2ChainSegmentParams`). */
const params = {
    edgeX: 0,
    edgeY: 0,
    normal0X: 0,
    normal0Y: 0,
    normal2X: 0,
    normal2Y: 0,
    convex1: false,
    convex2: false,
};

/** The feature key of a point: the index of a feature of the segment, then one of the other shape. */
function featureId(a: number, b: number): number {
    return ((a & 0xff) << 8) | (b & 0xff);
}

/**
 * Places segment `i` of a chain of `count` points (`world`: placed in the world, flat) in `out` at `at`: from the
 * chain's point i + 1 to point i (Box2D's order), with the points around as ghost vertices. An open chain has none at
 * its ends: there, a corner of 90° going down from the solid side stands in for it, so that a body falls off the end
 * as off the edge of a box.
 */
export function placeChainSegment(
    world: Float64Array,
    count: number,
    loop: boolean,
    i: number,
    out: Float64Array,
    at: number,
): void {
    const next = (k: number): number => (k + 1 < count ? k + 1 : 0);
    const before = (k: number): number => (k > 0 ? k - 1 : count - 1);
    const b = next(i);
    const p1x = world[b * 2] as number;
    const p1y = world[b * 2 + 1] as number;
    const p2x = world[i * 2] as number;
    const p2y = world[i * 2 + 1] as number;
    const ex = p2x - p1x;
    const ey = p2y - p1y;
    const length = Math.sqrt(ex * ex + ey * ey) || 1;
    // the solid normal: the right of p1→p2
    const nx = ey / length;
    const ny = -ex / length;
    out[at] = p1x;
    out[at + 1] = p1y;
    out[at + 2] = p2x;
    out[at + 3] = p2y;

    // g1 comes before p1 (the chain's point after b), g2 after p2 (the chain's point before i)
    if (loop || b + 1 < count) {
        const g = next(b);
        out[at + 4] = world[g * 2] as number;
        out[at + 5] = world[g * 2 + 1] as number;
    } else {
        out[at + 4] = p1x - nx;
        out[at + 5] = p1y - ny;
    }

    if (loop || i > 0) {
        const g = before(i);
        out[at + 6] = world[g * 2] as number;
        out[at + 7] = world[g * 2 + 1] as number;
    } else {
        out[at + 6] = p2x - nx;
        out[at + 7] = p2y - ny;
    }
}

/** Fills `params` from a segment record; returns the segment's normal in `params`' own fields. */
function prepare(s: Float64Array, at: number): void {
    const p1x = s[at] as number;
    const p1y = s[at + 1] as number;
    const p2x = s[at + 2] as number;
    const p2y = s[at + 3] as number;
    let ex = p2x - p1x;
    let ey = p2y - p1y;
    let length = Math.sqrt(ex * ex + ey * ey) || 1;
    ex /= length;
    ey /= length;
    let e0x = p1x - (s[at + 4] as number);
    let e0y = p1y - (s[at + 5] as number);
    length = Math.sqrt(e0x * e0x + e0y * e0y) || 1;
    e0x /= length;
    e0y /= length;
    let e2x = (s[at + 6] as number) - p2x;
    let e2y = (s[at + 7] as number) - p2y;
    length = Math.sqrt(e2x * e2x + e2y * e2y) || 1;
    e2x /= length;
    e2y /= length;
    params.edgeX = ex;
    params.edgeY = ey;
    // right perpendiculars
    params.normal0X = e0y;
    params.normal0Y = -e0x;
    params.convex1 = e0x * ey - e0y * ex >= CONVEX_TOLERANCE;
    params.normal2X = e2y;
    params.normal2Y = -e2x;
    params.convex2 = ex * e2y - ey * e2x >= CONVEX_TOLERANCE;
}

/** Whether a normal (from the segment) belongs to it, to a neighbour, or points into an inner corner (`b2ClassifyNormal`). */
function classify(nx: number, ny: number): number {
    if (nx * params.edgeX + ny * params.edgeY <= 0) {
        // toward the segment's tail
        if (!params.convex1) {
            return SNAP;
        }

        return nx * params.normal0Y - ny * params.normal0X > SIN_TOLERANCE ? SKIP : ADMIT;
    }

    // toward its head
    if (!params.convex2) {
        return SNAP;
    }

    return params.normal2X * ny - params.normal2Y * nx > SIN_TOLERANCE ? SKIP : ADMIT;
}

/**
 * A chain segment (a) and a circle (b): one point, none from behind, none when the closest point is a vertex whose
 * region belongs to the neighbour segment.
 */
export function collideChainCircle(
    s: Float64Array,
    at: number,
    cx: number,
    cy: number,
    radius: number,
    maxDistance: number,
    m: Manifold,
): void {
    m.count = 0;
    const p1x = s[at] as number;
    const p1y = s[at + 1] as number;
    const p2x = s[at + 2] as number;
    const p2y = s[at + 3] as number;
    const ex = p2x - p1x;
    const ey = p2y - p1y;
    // one-sided: the center on the right of p1→p2
    const offset = ey * (cx - p1x) - ex * (cy - p1y);

    if (offset < 0) {
        return;
    }

    const u = ex * (p2x - cx) + ey * (p2y - cy);
    const v = ex * (cx - p1x) + ey * (cy - p1y);
    let ax: number;
    let ay: number;

    if (v <= 0) {
        // behind p1: in the region of the previous segment?
        const before = (p1x - (s[at + 4] as number)) * (cx - p1x) + (p1y - (s[at + 5] as number)) * (cy - p1y);

        if (before <= 0) {
            return;
        }

        ax = p1x;
        ay = p1y;
    } else if (u <= 0) {
        // ahead of p2: in the region of the next segment?
        const after = ((s[at + 6] as number) - p2x) * (cx - p2x) + ((s[at + 7] as number) - p2y) * (cy - p2y);

        if (after > 0) {
            return;
        }

        ax = p2x;
        ay = p2y;
    } else {
        const ee = ex * ex + ey * ey;
        ax = (u * p1x + v * p2x) / ee;
        ay = (u * p1y + v * p2y) / ee;
    }

    const dx = cx - ax;
    const dy = cy - ay;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const separation = distance - radius;

    if (separation > maxDistance) {
        return;
    }

    let nx = ey;
    let ny = -ex;

    if (distance > 1e-9) {
        nx = dx / distance;
        ny = dy / distance;
    } else {
        const length = Math.sqrt(ex * ex + ey * ey) || 1;
        nx /= length;
        ny /= length;
    }

    // halfway between the segment and the surface of the circle
    const bx = cx - nx * radius;
    const by = cy - ny * radius;
    m.normalX = nx;
    m.normalY = ny;
    m.count = 1;
    m.x[0] = (ax + bx) / 2;
    m.y[0] = (ay + by) / 2;
    m.separation[0] = separation;
    m.id[0] = 0;
}

/**
 * The closest features of the segment (p1, p2) and the core of a polygon (`b2ShapeDistance` and its simplex cache):
 * `count` 1 for two vertices, 2 for a vertex and an edge; `ia1`, `ia2` on the segment (0: p1, 1: p2), `ib1`, `ib2` on
 * the polygon; `distance` 0 when they overlap.
 */
const closest = { distance: 0, ax: 0, ay: 0, bx: 0, by: 0, count: 1, ia1: 0, ia2: 0, ib1: 0, ib2: 0 };

function pointSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
    const ex = bx - ax;
    const ey = by - ay;
    const ee = ex * ex + ey * ey;

    if (ee <= 0) {
        return 0;
    }

    const f = ((px - ax) * ex + (py - ay) * ey) / ee;
    return Math.min(Math.max(f, 0), 1);
}

function segmentPolygonDistance(p1x: number, p1y: number, p2x: number, p2y: number, polygon: Polygon): void {
    const v = polygon.vertices;
    const count = polygon.count;
    let best = Infinity;

    // each vertex of the polygon against the segment (the segment's edge, or one of its ends)
    for (let j = 0; j < count; j++) {
        const x = v[j * 2] as number;
        const y = v[j * 2 + 1] as number;
        const f = pointSegment(x, y, p1x, p1y, p2x, p2y);
        const qx = p1x + (p2x - p1x) * f;
        const qy = p1y + (p2y - p1y) * f;
        const d = (x - qx) * (x - qx) + (y - qy) * (y - qy);

        if (d < best) {
            best = d;
            closest.ax = qx;
            closest.ay = qy;
            closest.bx = x;
            closest.by = y;
            closest.ib1 = j;
            closest.ib2 = j;

            if (f > 0 && f < 1) {
                closest.count = 2;
                closest.ia1 = 0;
                closest.ia2 = 1;
            } else {
                closest.count = 1;
                closest.ia1 = closest.ia2 = f === 0 ? 0 : 1;
            }
        }
    }

    // each end of the segment against the inside of an edge of the polygon
    if (count >= 2) {
        const edges = count === 2 ? 1 : count;

        for (let end = 0; end < 2; end++) {
            const px = end === 0 ? p1x : p2x;
            const py = end === 0 ? p1y : p2y;

            for (let j = 0; j < edges; j++) {
                const k = j + 1 < count ? j + 1 : 0;
                const ax = v[j * 2] as number;
                const ay = v[j * 2 + 1] as number;
                const bx = v[k * 2] as number;
                const by = v[k * 2 + 1] as number;
                const f = pointSegment(px, py, ax, ay, bx, by);

                if (f <= 0 || f >= 1) {
                    continue;
                }

                const qx = ax + (bx - ax) * f;
                const qy = ay + (by - ay) * f;
                const d = (px - qx) * (px - qx) + (py - qy) * (py - qy);

                if (d < best) {
                    best = d;
                    closest.ax = px;
                    closest.ay = py;
                    closest.bx = qx;
                    closest.by = qy;
                    closest.count = 2;
                    closest.ia1 = closest.ia2 = end;
                    closest.ib1 = j;
                    closest.ib2 = k;
                }
            }
        }
    }

    closest.distance = Math.sqrt(best);

    if (closest.distance > 0 && overlapsPolygon(p1x, p1y, p2x, p2y, polygon)) {
        closest.distance = 0;
    }
}

/** Whether the segment crosses the polygon, or lies in it (a polygon of 3 vertices or more; a core of 2: crossing). */
function overlapsPolygon(p1x: number, p1y: number, p2x: number, p2y: number, polygon: Polygon): boolean {
    const v = polygon.vertices;
    const count = polygon.count;

    if (count >= 3) {
        let inside = true;

        for (let j = 0; j < count && inside; j++) {
            const nx = polygon.normals[j * 2] as number;
            const ny = polygon.normals[j * 2 + 1] as number;

            if (nx * (p1x - (v[j * 2] as number)) + ny * (p1y - (v[j * 2 + 1] as number)) > 0) {
                inside = false;
            }
        }

        if (inside) {
            return true;
        }
    }

    const edges = count === 2 ? 1 : count;

    for (let j = 0; j < edges; j++) {
        const k = j + 1 < count ? j + 1 : 0;
        const ax = v[j * 2] as number;
        const ay = v[j * 2 + 1] as number;
        const bx = v[k * 2] as number;
        const by = v[k * 2 + 1] as number;
        const d1 = (bx - ax) * (p1y - ay) - (by - ay) * (p1x - ax);
        const d2 = (bx - ax) * (p2y - ay) - (by - ay) * (p2x - ax);
        const d3 = (p2x - p1x) * (ay - p1y) - (p2y - p1y) * (ax - p1x);
        const d4 = (p2x - p1x) * (by - p1y) - (p2y - p1y) * (bx - p1x);

        if (d1 * d2 <= 0 && d3 * d4 <= 0 && (d1 !== 0 || d2 !== 0)) {
            return true;
        }
    }

    return false;
}

/**
 * Clips the incident edge (b1, b2) to the reference edge (a1, a2) along `normal` (from a toward b), as Box2D's
 * `b2ClipSegments`: two points halfway between the surfaces (radii `ra`, `rb`), those farther than `maxDistance` left
 * out; nothing when the edges do not overlap along the tangent. `flip`: the reference is the polygon, the normal of the
 * manifold is turned back to go from the segment to it.
 */
function clipSegments(
    a1x: number,
    a1y: number,
    a2x: number,
    a2y: number,
    b1x: number,
    b1y: number,
    b2x: number,
    b2y: number,
    nx: number,
    ny: number,
    ra: number,
    rb: number,
    id1: number,
    id2: number,
    flip: boolean,
    maxDistance: number,
    m: Manifold,
): void {
    m.count = 0;
    // the left perpendicular of the normal
    const tx = -ny;
    const ty = nx;
    const lower1 = 0;
    const upper1 = (a2x - a1x) * tx + (a2y - a1y) * ty;
    // the incident edge runs against the tangent
    const upper2 = (b1x - a1x) * tx + (b1y - a1y) * ty;
    const lower2 = (b2x - a1x) * tx + (b2y - a1y) * ty;

    if (upper2 < lower1 || upper1 < lower2) {
        return;
    }

    const span = upper2 - lower2;
    let lowerX = b2x;
    let lowerY = b2y;
    let upperX = b1x;
    let upperY = b1y;

    if (lower2 < lower1 && span > 1e-12) {
        const f = (lower1 - lower2) / span;
        lowerX = b2x + (b1x - b2x) * f;
        lowerY = b2y + (b1y - b2y) * f;
    }

    if (upper2 > upper1 && span > 1e-12) {
        const f = (upper1 - lower2) / span;
        upperX = b2x + (b1x - b2x) * f;
        upperY = b2y + (b1y - b2y) * f;
    }

    const separationLower = (lowerX - a1x) * nx + (lowerY - a1y) * ny;
    const separationUpper = (upperX - a1x) * nx + (upperY - a1y) * ny;
    const shiftLower = 0.5 * (ra - rb - separationLower);
    const shiftUpper = 0.5 * (ra - rb - separationUpper);
    const radius = ra + rb;
    m.normalX = flip ? -nx : nx;
    m.normalY = flip ? -ny : ny;

    if (separationLower - radius <= maxDistance) {
        m.x[0] = lowerX + nx * shiftLower;
        m.y[0] = lowerY + ny * shiftLower;
        m.separation[0] = separationLower - radius;
        m.id[0] = id1;
        m.count = 1;
    }

    if (separationUpper - radius <= maxDistance) {
        const k = m.count;
        m.x[k] = upperX + nx * shiftUpper;
        m.y[k] = upperY + ny * shiftUpper;
        m.separation[k] = separationUpper - radius;
        m.id[k] = id2;
        m.count = k + 1;
    }
}

/**
 * A chain segment (a) and a polygon (b): a box, a convex polygon, or a capsule (its core of two vertices with a
 * radius). Box2D v3's `b2CollideChainSegmentAndPolygon`: the closest features when they are apart, else the SAT over
 * the segment's normal, its convex neighbours' and the polygon's admitted normals; a normal that belongs to a
 * neighbour gives nothing, one that points into an inner corner is snapped to the segment's normal.
 */
export function collideChainPolygon(
    s: Float64Array,
    at: number,
    polygon: Polygon,
    linearSlop: number,
    maxDistance: number,
    m: Manifold,
): void {
    m.count = 0;
    prepare(s, at);
    const v = polygon.vertices;
    const normals = polygon.normals;
    const count = polygon.count;
    const radiusB = polygon.radius;
    const p1x = s[at] as number;
    const p1y = s[at + 1] as number;
    const p2x = s[at + 2] as number;
    const p2y = s[at + 3] as number;
    let centroidX = 0;
    let centroidY = 0;

    for (let i = 0; i < count; i++) {
        centroidX += (v[i * 2] as number) / count;
        centroidY += (v[i * 2 + 1] as number) / count;
    }

    // the segment's normal: the right of p1→p2
    const normal1X = params.edgeY;
    const normal1Y = -params.edgeX;
    const behind1 = normal1X * (centroidX - p1x) + normal1Y * (centroidY - p1y) < 0;
    let behind0 = true;
    let behind2 = true;

    if (params.convex1) {
        behind0 = params.normal0X * (centroidX - p1x) + params.normal0Y * (centroidY - p1y) < 0;
    }

    if (params.convex2) {
        behind2 = params.normal2X * (centroidX - p2x) + params.normal2Y * (centroidY - p2y) < 0;
    }

    if (behind1 && behind0 && behind2) {
        // one-sided
        return;
    }

    segmentPolygonDistance(p1x, p1y, p2x, p2y, polygon);

    if (closest.distance > radiusB + maxDistance) {
        return;
    }

    // the normals of the neighbours, snapped to the segment's at an inner corner
    const n0x = params.convex1 ? params.normal0X : normal1X;
    const n0y = params.convex1 ? params.normal0Y : normal1Y;
    const n2x = params.convex2 ? params.normal2X : normal1X;
    const n2y = params.convex2 ? params.normal2Y : normal1Y;
    // the incident vertex of the polygon, or its incident normal
    let incidentIndex = -1;
    let incidentNormal = -1;

    if (!behind1 && closest.distance > 0.1 * linearSlop) {
        if (closest.count === 1) {
            // vertex against vertex
            const dx = closest.bx - closest.ax;
            const dy = closest.by - closest.ay;
            const length = Math.sqrt(dx * dx + dy * dy) || 1;
            const nx = dx / length;
            const ny = dy / length;
            const type = classify(nx, ny);

            if (type === SKIP) {
                return;
            }

            if (type === ADMIT) {
                const separation = closest.distance - radiusB;

                if (separation > maxDistance) {
                    return;
                }

                // halfway between the vertex of the segment and the surface of the polygon
                m.normalX = nx;
                m.normalY = ny;
                m.count = 1;
                m.x[0] = closest.ax + nx * (separation / 2);
                m.y[0] = closest.ay + ny * (separation / 2);
                m.separation[0] = separation;
                m.id[0] = featureId(0x20 + closest.ia1, closest.ib1);
                return;
            }

            incidentIndex = closest.ib1;
        } else if (closest.ia1 === closest.ia2) {
            // a vertex of the segment against an edge of the polygon: the polygon's normal closest to the direction
            const towardX = closest.ax - closest.bx;
            const towardY = closest.ay - closest.by;
            const ib1 = closest.ib1;
            const ib2 = closest.ib2;
            const dot1 = towardX * (normals[ib1 * 2] as number) + towardY * (normals[ib1 * 2 + 1] as number);
            const dot2 = towardX * (normals[ib2 * 2] as number) + towardY * (normals[ib2 * 2 + 1] as number);
            const ib = dot1 > dot2 ? ib1 : ib2;
            const nbx = normals[ib * 2] as number;
            const nby = normals[ib * 2 + 1] as number;
            const type = classify(-nbx, -nby);

            if (type === SKIP) {
                return;
            }

            if (type === ADMIT) {
                referenceEdge(ib, s, at, n0x, n0y, n2x, n2y, normal1X, normal1Y, polygon, maxDistance, m);
                return;
            }

            incidentNormal = ib;
        } else {
            // the segment's edge against a vertex of the polygon (or two)
            const ib1 = closest.ib1;
            const ib2 = closest.ib2;
            const dot1 = normal1X * ((v[ib1 * 2] as number) - p1x) + normal1Y * ((v[ib1 * 2 + 1] as number) - p1y);
            const dot2 = normal1X * ((v[ib2 * 2] as number) - p2x) + normal1Y * ((v[ib2 * 2 + 1] as number) - p2y);
            incidentIndex = dot1 < dot2 ? ib1 : ib2;
        }
    } else {
        // overlapping, or behind: SAT over the segment's normal, its convex neighbours' and the polygon's
        let edgeSeparation = Infinity;

        for (let i = 0; i < count; i++) {
            const separation = normal1X * ((v[i * 2] as number) - p1x) + normal1Y * ((v[i * 2 + 1] as number) - p1y);

            if (separation < edgeSeparation) {
                edgeSeparation = separation;
                incidentIndex = i;
            }
        }

        if (params.convex1) {
            const s0 = lowest(v, count, params.normal0X, params.normal0Y, p1x, p1y);

            if (s0 > edgeSeparation) {
                edgeSeparation = s0;
                // the neighbour holds the separating axis
                incidentIndex = -1;
            }
        }

        if (params.convex2) {
            const s2 = lowest(v, count, params.normal2X, params.normal2Y, p2x, p2y);

            if (s2 > edgeSeparation) {
                edgeSeparation = s2;
                incidentIndex = -1;
            }
        }

        let polygonSeparation = -Infinity;
        let referenceIndex = -1;

        for (let i = 0; i < count; i++) {
            const nx = normals[i * 2] as number;
            const ny = normals[i * 2 + 1] as number;

            if (classify(-nx, -ny) !== ADMIT) {
                continue;
            }

            const x = v[i * 2] as number;
            const y = v[i * 2 + 1] as number;
            const separation = Math.min(nx * (p2x - x) + ny * (p2y - y), nx * (p1x - x) + ny * (p1y - y));

            if (separation > polygonSeparation) {
                polygonSeparation = separation;
                referenceIndex = i;
            }
        }

        if (polygonSeparation > edgeSeparation) {
            referenceEdge(referenceIndex, s, at, n0x, n0y, n2x, n2y, normal1X, normal1Y, polygon, maxDistance, m);
            return;
        }

        if (incidentIndex === -1) {
            // a neighbour segment is the separating axis
            return;
        }
    }

    // the segment's normal: the incident edge of the polygon is the one by the incident vertex most against it
    let ib1: number;
    let ib2: number;

    if (incidentNormal !== -1) {
        ib1 = incidentNormal;
        ib2 = ib1 + 1 < count ? ib1 + 1 : 0;
    } else {
        const i2 = incidentIndex;
        const i1 = i2 > 0 ? i2 - 1 : count - 1;
        const d1 = normal1X * (normals[i1 * 2] as number) + normal1Y * (normals[i1 * 2 + 1] as number);
        const d2 = normal1X * (normals[i2 * 2] as number) + normal1Y * (normals[i2 * 2 + 1] as number);

        if (d1 < d2) {
            ib1 = i1;
            ib2 = i2;
        } else {
            ib1 = i2;
            ib2 = i2 + 1 < count ? i2 + 1 : 0;
        }
    }

    const b1x = v[ib1 * 2] as number;
    const b1y = v[ib1 * 2 + 1] as number;
    const b2x = v[ib2 * 2] as number;
    const b2y = v[ib2 * 2 + 1] as number;
    const id1 = featureId(0, ib2);
    const id2 = featureId(1, ib1);
    clipSegments(
        p1x,
        p1y,
        p2x,
        p2y,
        b1x,
        b1y,
        b2x,
        b2y,
        normal1X,
        normal1Y,
        0,
        radiusB,
        id1,
        id2,
        false,
        maxDistance,
        m,
    );
}

/** The lowest separation of the polygon's vertices along (nx, ny) from (px, py). */
function lowest(v: Float64Array, count: number, nx: number, ny: number, px: number, py: number): number {
    let low = Infinity;

    for (let i = 0; i < count; i++) {
        const separation = nx * ((v[i * 2] as number) - px) + ny * ((v[i * 2 + 1] as number) - py);

        if (separation < low) {
            low = separation;
        }
    }

    return low;
}

/**
 * Edge `ia1` of the polygon as the reference: nothing when the neighbour of the segment is the incident one there,
 * else the segment clipped to it.
 */
function referenceEdge(
    ia1: number,
    s: Float64Array,
    at: number,
    n0x: number,
    n0y: number,
    n2x: number,
    n2y: number,
    normal1X: number,
    normal1Y: number,
    polygon: Polygon,
    maxDistance: number,
    m: Manifold,
): void {
    const v = polygon.vertices;
    const count = polygon.count;
    const ia2 = ia1 + 1 < count ? ia1 + 1 : 0;
    const a1x = v[ia1 * 2] as number;
    const a1y = v[ia1 * 2 + 1] as number;
    const a2x = v[ia2 * 2] as number;
    const a2y = v[ia2 * 2 + 1] as number;
    const nx = polygon.normals[ia1 * 2] as number;
    const ny = polygon.normals[ia1 * 2 + 1] as number;
    const p1x = s[at] as number;
    const p1y = s[at + 1] as number;
    const p2x = s[at + 2] as number;
    const p2y = s[at + 3] as number;
    const dot1 = nx * (p1x - a1x) + ny * (p1y - a1y);
    const dot2 = nx * (p2x - a1x) + ny * (p2y - a1y);
    const own = normal1X * nx + normal1Y * ny;

    if (dot1 < dot2) {
        if (n0x * nx + n0y * ny < own) {
            // the neighbour is incident
            return;
        }
    } else if (n2x * nx + n2y * ny < own) {
        return;
    }

    const id1 = featureId(0x10 + ia1, 1);
    const id2 = featureId(0x10 + ia2, 0);
    clipSegments(a1x, a1y, a2x, a2y, p1x, p1y, p2x, p2y, nx, ny, polygon.radius, 0, id1, id2, true, maxDistance, m);
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Signed distance between convex shapes (GJK apart, EPA when they overlap) and shape casts (conservative advancement
 * on that distance), on {@link ConvexOutline}s: a core (one point, a segment or a convex polygon) inflated by a
 * radius. A circle is a point of radius r, a capsule a segment of radius r, a box a polygon of 4 vertices. No
 * allocation.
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

/**
 * What {@link shapeDistance} finds: the closest points of the two outlines (the deepest ones when they overlap) and
 * the direction from a to b; always `(bx − ax, by − ay) = normal × distance`.
 */
export interface DistanceResult {
    /** Negative when they overlap: minus the depth, the shortest move that parts them. */
    distance: number;
    /** Closest point on a's outline; overlapping: the point of a deepest inside b. */
    ax: number;
    ay: number;
    /** Closest point on b's outline; overlapping: the point of b deepest inside a. */
    bx: number;
    by: number;
    /**
     * Unit, from a to b. Overlapping: the way out of the overlap, moving b by `normal × −distance` (or a by
     * `normal × distance`) parts them.
     */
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
 * Signed distance between two outlines, `a` moved by (offsetX, offsetY): GJK on their cores, then the radii; when
 * the cores overlap, EPA finds the depth and the way out. Returns the distance (negative: overlapping); `out` gets
 * the closest (or deepest) points and the normal.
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

    // the simplex is solved right after each new vertex: `lambda` always matches it when the loop stops
    for (let iteration = 0; iteration < MAX_ITERATIONS && simplexCount < 3; iteration++) {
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

        const wx = (b.points[ib * 2] as number) - ((a.points[ia * 2] as number) + offsetX);
        const wy = (b.points[ib * 2 + 1] as number) - ((a.points[ia * 2 + 1] as number) + offsetY);
        const gain = lengthSquared - (vx * wx + vy * wy);

        // no real progress toward the origin: the simplex is already the closest part, stop before adding it
        if (gain <= lengthSquared * 1e-10) {
            break;
        }

        setVertex(simplexCount, a, ia, offsetX, offsetY, b, ib);
        simplexCount++;

        if (simplexCount === 2) {
            solve2();
        } else {
            solve3();
        }
    }

    return witness(a, b, offsetX, offsetY, out);
}

/** Under this distance, the cores count as overlapping: EPA finds the way out. */
const CORE_CONTACT = 1e-9;

/** The closest points of the cores from the simplex, then moved out by the radii; EPA when the cores overlap. */
function witness(a: ConvexOutline, b: ConvexOutline, offsetX: number, offsetY: number, out: DistanceResult): number {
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

    const dx = bx - ax;
    const dy = by - ay;
    const core = Math.sqrt(dx * dx + dy * dy);

    if (simplexCount === 3 || core <= CORE_CONTACT) {
        return penetration(a, b, offsetX, offsetY, out);
    }

    const nx = dx / core;
    const ny = dy / core;
    return finish(ax, ay, bx, by, nx, ny, core, a.radius, b.radius, out);
}

/**
 * Fills `out` from the closest points of the cores, the normal from a to b and the distance between the cores
 * (negative: they overlap that deep): the surfaces are the cores moved out by the radii.
 */
function finish(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    nx: number,
    ny: number,
    core: number,
    radiusA: number,
    radiusB: number,
    out: DistanceResult,
): number {
    const distance = core - radiusA - radiusB;
    out.distance = distance;
    out.ax = ax + nx * radiusA;
    out.ay = ay + ny * radiusA;
    out.bx = bx - nx * radiusB;
    out.by = by - ny * radiusB;
    out.normalX = nx;
    out.normalY = ny;
    return distance;
}

// EPA: the polytope, a convex polygon inside the Minkowski difference b - a of the cores, anticlockwise, that holds
// the origin; each vertex keeps the points of a and b it comes from
const MAX_POLYTOPE = 40;
const EPA_ITERATIONS = 40;
const pwx = new Float64Array(MAX_POLYTOPE);
const pwy = new Float64Array(MAX_POLYTOPE);
const pax = new Float64Array(MAX_POLYTOPE);
const pay = new Float64Array(MAX_POLYTOPE);
const pbx = new Float64Array(MAX_POLYTOPE);
const pby = new Float64Array(MAX_POLYTOPE);
const pia = new Int32Array(MAX_POLYTOPE);
const pib = new Int32Array(MAX_POLYTOPE);
let polytopeCount = 0;

/** Vertex `slot` of the polytope: b's point `ib` minus a's point `ia` (moved by the offset). */
function setPolytope(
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
    pax[slot] = ax;
    pay[slot] = ay;
    pbx[slot] = bx;
    pby[slot] = by;
    pwx[slot] = bx - ax;
    pwy[slot] = by - ay;
    pia[slot] = ia;
    pib[slot] = ib;
}

/** Copies polytope vertex `from` to `to`. */
function movePolytope(to: number, from: number): void {
    pax[to] = pax[from] as number;
    pay[to] = pay[from] as number;
    pbx[to] = pbx[from] as number;
    pby[to] = pby[from] as number;
    pwx[to] = pwx[from] as number;
    pwy[to] = pwy[from] as number;
    pia[to] = pia[from] as number;
    pib[to] = pib[from] as number;
}

/** Whether the vertex of the difference made of a's point `ia` and b's point `ib` is in the polytope already. */
function inPolytope(ia: number, ib: number): boolean {
    for (let i = 0; i < polytopeCount; i++) {
        if (pia[i] === ia && pib[i] === ib) {
            return true;
        }
    }

    return false;
}

/**
 * Adds the support vertex of the difference along (dx, dy) when it reaches past the first polytope vertex along that
 * direction: false when the difference does not go that way (it is flat there).
 */
function grow(a: ConvexOutline, b: ConvexOutline, offsetX: number, offsetY: number, dx: number, dy: number): boolean {
    const ia = supportIndex(a.points, a.count, -dx, -dy);
    const ib = supportIndex(b.points, b.count, dx, dy);

    if (inPolytope(ia, ib)) {
        return false;
    }

    setPolytope(polytopeCount, a, ia, offsetX, offsetY, b, ib);
    const reach = ((pwx[polytopeCount] as number) - (pwx[0] as number)) * dx;
    const reachY = ((pwy[polytopeCount] as number) - (pwy[0] as number)) * dy;
    const length = Math.sqrt(dx * dx + dy * dy);

    if (reach + reachY <= CORE_CONTACT * length) {
        return false;
    }

    polytopeCount++;
    return true;
}

/**
 * The overlap of two outlines whose cores overlap (EPA): starts from the GJK simplex, made a triangle when the origin
 * lies on it, then pushes the edge closest to the origin out along its normal until the difference ends there. That
 * edge gives the depth, the way out and the deepest points.
 */
function penetration(
    a: ConvexOutline,
    b: ConvexOutline,
    offsetX: number,
    offsetY: number,
    out: DistanceResult,
): number {
    polytopeCount = 0;

    for (let i = 0; i < simplexCount; i++) {
        setPolytope(i, a, sia[i] as number, offsetX, offsetY, b, sib[i] as number);
    }

    polytopeCount = simplexCount;

    if (polytopeCount === 1) {
        // the origin is a vertex of the difference: a second vertex, any way it extends
        const found =
            grow(a, b, offsetX, offsetY, 1, 0)
            || grow(a, b, offsetX, offsetY, 0, 1)
            || grow(a, b, offsetX, offsetY, -1, 0)
            || grow(a, b, offsetX, offsetY, 0, -1);

        if (!found) {
            // both cores are the same point
            return flat(a, b, 0, 1, out);
        }
    }

    if (polytopeCount === 2) {
        // the origin lies on an edge: a third vertex on either side of it
        const ex = (pwx[1] as number) - (pwx[0] as number);
        const ey = (pwy[1] as number) - (pwy[0] as number);
        const found = grow(a, b, offsetX, offsetY, -ey, ex) || grow(a, b, offsetX, offsetY, ey, -ex);

        if (!found) {
            // the difference is a segment through the origin: the cores lie on one line
            return flat(a, b, -ey, ex, out);
        }
    }

    // anticlockwise
    const cross =
        ((pwx[1] as number) - (pwx[0] as number)) * ((pwy[2] as number) - (pwy[0] as number))
        - ((pwy[1] as number) - (pwy[0] as number)) * ((pwx[2] as number) - (pwx[0] as number));

    if (cross < 0) {
        movePolytope(3, 1);
        movePolytope(1, 2);
        movePolytope(2, 3);
    }

    let edge = 0;
    let depth = 0;
    let nx = 0;
    let ny = 0;

    for (let iteration = 0; iteration < EPA_ITERATIONS; iteration++) {
        edge = -1;
        depth = Infinity;

        // the edge closest to the origin, and its outward normal
        for (let i = 0; i < polytopeCount; i++) {
            const j = i + 1 < polytopeCount ? i + 1 : 0;
            const ex = (pwx[j] as number) - (pwx[i] as number);
            const ey = (pwy[j] as number) - (pwy[i] as number);
            const length = Math.sqrt(ex * ex + ey * ey);

            if (length < 1e-12) {
                continue;
            }

            const ux = ey / length;
            const uy = -ex / length;
            const distance = ux * (pwx[i] as number) + uy * (pwy[i] as number);

            if (distance < depth) {
                depth = distance;
                edge = i;
                nx = ux;
                ny = uy;
            }
        }

        if (edge < 0) {
            return flat(a, b, 0, 1, out);
        }

        // how far the difference reaches past that edge
        const ia = supportIndex(a.points, a.count, -nx, -ny);
        const ib = supportIndex(b.points, b.count, nx, ny);
        const wx = (b.points[ib * 2] as number) - ((a.points[ia * 2] as number) + offsetX);
        const wy = (b.points[ib * 2 + 1] as number) - ((a.points[ia * 2 + 1] as number) + offsetY);
        const gain = wx * nx + wy * ny - depth;

        const last = iteration === EPA_ITERATIONS - 1 || polytopeCount === MAX_POLYTOPE;

        if (gain <= 1e-9 * Math.max(1, depth) || last || inPolytope(ia, ib)) {
            break;
        }

        // the new vertex goes between the two ends of the edge
        for (let k = polytopeCount; k > edge + 1; k--) {
            movePolytope(k, k - 1);
        }

        setPolytope(edge + 1, a, ia, offsetX, offsetY, b, ib);
        polytopeCount++;
        keepConvex(edge + 1);
    }

    // the point of the edge nearest the origin, and the points of a and b it comes from
    const j = edge + 1 < polytopeCount ? edge + 1 : 0;
    const ex = (pwx[j] as number) - (pwx[edge] as number);
    const ey = (pwy[j] as number) - (pwy[edge] as number);
    const along =
        ((nx * depth - (pwx[edge] as number)) * ex + (ny * depth - (pwy[edge] as number)) * ey) / (ex * ex + ey * ey);
    const t = Math.min(Math.max(along, 0), 1);
    const ax = (pax[edge] as number) + ((pax[j] as number) - (pax[edge] as number)) * t;
    const ay = (pay[edge] as number) + ((pay[j] as number) - (pay[edge] as number)) * t;
    const bx = (pbx[edge] as number) + ((pbx[j] as number) - (pbx[edge] as number)) * t;
    const by = (pby[edge] as number) + ((pby[j] as number) - (pby[edge] as number)) * t;
    // the edge's normal points out of b - a: a moves that way to get out, so from a to b is the other way
    return finish(ax, ay, bx, by, -nx, -ny, -Math.max(depth, 0), a.radius, b.radius, out);
}

/** Whether polytope vertex i bends the wrong way (or not at all) between its neighbours. */
function reflex(i: number): boolean {
    const p = i > 0 ? i - 1 : polytopeCount - 1;
    const q = i + 1 < polytopeCount ? i + 1 : 0;
    const ex = (pwx[i] as number) - (pwx[p] as number);
    const ey = (pwy[i] as number) - (pwy[p] as number);
    const fx = (pwx[q] as number) - (pwx[i] as number);
    const fy = (pwy[q] as number) - (pwy[i] as number);
    return ex * fy - ey * fx <= 1e-12 * (Math.abs(ex) + Math.abs(ey)) * (Math.abs(fx) + Math.abs(fy));
}

function removePolytope(i: number): void {
    for (let k = i; k < polytopeCount - 1; k++) {
        movePolytope(k, k + 1);
    }

    polytopeCount--;
}

/**
 * Keeps the polytope convex after vertex k came in: its neighbours that no longer bend outward leave it (the origin
 * may start on a vertex or an edge of it, which the new vertex then covers).
 */
function keepConvex(k: number): void {
    let at = k;
    let changed = true;

    while (changed && polytopeCount > 3) {
        changed = false;
        const previous = at > 0 ? at - 1 : polytopeCount - 1;
        const next = at + 1 < polytopeCount ? at + 1 : 0;

        if (reflex(previous)) {
            removePolytope(previous);
            at = previous < at ? at - 1 : at;
            changed = true;
        } else if (reflex(next)) {
            removePolytope(next);
            at = next < at ? at - 1 : at;
            changed = true;
        }
    }
}

/**
 * The cores touch without an area of overlap (one point, or on one line): no depth past the radii. The normal is
 * the one of (dx, dy) that points from a's middle to b's.
 */
function flat(a: ConvexOutline, b: ConvexOutline, dx: number, dy: number, out: DistanceResult): number {
    const length = Math.sqrt(dx * dx + dy * dy) || 1;
    let nx = dx / length;
    let ny = dy / length;
    const toward = (middle(b, 0) - middle(a, 0)) * nx + (middle(b, 1) - middle(a, 1)) * ny;

    if (toward < 0) {
        nx = -nx;
        ny = -ny;
    }

    // the points of a and b that meet at the origin: on the edge of the polytope, or its single vertex
    let t = 0;

    if (polytopeCount > 1) {
        const ex = (pwx[1] as number) - (pwx[0] as number);
        const ey = (pwy[1] as number) - (pwy[0] as number);
        const lengthSquared = ex * ex + ey * ey;
        const along = lengthSquared > 0 ? -((pwx[0] as number) * ex + (pwy[0] as number) * ey) / lengthSquared : 0;
        t = Math.min(Math.max(along, 0), 1);
    }

    const ax = (pax[0] as number) + ((pax[1] as number) - (pax[0] as number)) * t;
    const ay = (pay[0] as number) + ((pay[1] as number) - (pay[0] as number)) * t;
    const bx = (pbx[0] as number) + ((pbx[1] as number) - (pbx[0] as number)) * t;
    const by = (pby[0] as number) + ((pby[1] as number) - (pby[0] as number)) * t;
    return finish(ax, ay, bx, by, nx, ny, 0, a.radius, b.radius, out);
}

/** The mean of the points of an outline along x (0) or y (1). */
function middle(outline: ConvexOutline, axis: number): number {
    let sum = 0;

    for (let i = 0; i < outline.count; i++) {
        sum += outline.points[i * 2 + axis] as number;
    }

    return sum / Math.max(outline.count, 1);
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

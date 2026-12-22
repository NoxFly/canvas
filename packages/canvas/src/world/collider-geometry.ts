/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The geometry of colliders, shared by every physics engine, the picking, the lights and the helpers: where a
 * collider is, its outline in the world, its bounding box, whether it holds a point, rays, closest points and
 * distances. Pure functions, without a physics engine; nothing is allocated when `out` is given.
 */
import { Rect } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import { Collider, ColliderKind, Transform } from "./builtins";
import { type CastResult, type ConvexOutline, castShape } from "./gjk";
import { type ColliderFrame, colliderBody, convexHull } from "./mass";
import type { Placement, ShapeGeometry } from "./physics-engine";
import type { World } from "./world";

export type { CastResult, ConvexOutline, DistanceResult } from "./gjk";
export { castShape, shapeDistance } from "./gjk";

/** Where a collider is placed in the world. */
export interface ColliderPose {
    x: number;
    y: number;
    /** Radians: the rotation of the body plus the collider's `angle`. */
    rotation: number;
}

/** A hit of a ray on an outline. */
export interface ShapeRayHit {
    /** 0 at the start of the ray, 1 at its end. */
    fraction: number;
    x: number;
    y: number;
    /** Unit, out of the surface. */
    normalX: number;
    normalY: number;
}

/** The closest point of an outline. */
export interface ShapeProjection {
    x: number;
    y: number;
    /** 0 inside. */
    distance: number;
    inside: boolean;
}

/** A new, empty outline (to reuse as `out`). */
export function createOutline(): ConvexOutline {
    return { points: new Float64Array(16), count: 0, radius: 0 };
}

function reserve(out: ConvexOutline, count: number): Float64Array {
    if (out.points.length < count * 2) {
        out.points = new Float64Array(count * 2);
    }

    out.count = count;
    return out.points;
}

const frame: ColliderFrame = { x: 0, y: 0, rotation: 0 };
/** The points of a polygon or segment collider that has none yet. */
const EMPTY = new Float64Array(2);

/**
 * The pose of a collider: the position of the body that carries it (the entity itself, or the ancestor of a compound
 * part), plus the place of the collider on that body (its parts' `Local` poses and its `offset`), turned with the
 * body; its rotation is the body's plus the collider's `angle` (and the parts' turns). A collider without a body is
 * placed on its own entity.
 */
export function colliderPose(world: World, e: number, out: ColliderPose = { x: 0, y: 0, rotation: 0 }): ColliderPose {
    const t = world.fields(Transform);
    const body = colliderBody(world, e, frame);
    const owner = body >= 0 ? body : e;
    const turn = t.rotation[owner] as number;
    const ox = frame.x;
    const oy = frame.y;
    out.x = t.x[owner] as number;
    out.y = t.y[owner] as number;
    out.rotation = turn + frame.rotation;

    if (ox !== 0 || oy !== 0) {
        const cos = Math.cos(turn);
        const sin = Math.sin(turn);
        out.x += ox * cos - oy * sin;
        out.y += ox * sin + oy * cos;
    }

    return out;
}

const pose: ColliderPose = { x: 0, y: 0, rotation: 0 };

/** The outline of a collider in the world. */
export function colliderOutline(world: World, e: number, out: ConvexOutline = createOutline()): ConvexOutline {
    const c = world.fields(Collider);
    const { x, y, rotation } = colliderPose(world, e, pose);
    const kind = c.kind[e];
    out.radius = 0;
    out.chain = 0;

    if (kind === ColliderKind.Circle) {
        const points = reserve(out, 1);
        points[0] = x;
        points[1] = y;
        out.radius = c.radius[e] as number;
        return out;
    }

    const cos = rotation === 0 ? 1 : Math.cos(rotation);
    const sin = rotation === 0 ? 0 : Math.sin(rotation);

    if (kind === ColliderKind.Box) {
        const halfWidth = (c.width[e] as number) / 2;
        const halfHeight = (c.height[e] as number) / 2;
        boxPoints(reserve(out, 4), x, y, halfWidth, halfHeight, cos, sin);
        return out;
    }

    if (kind === ColliderKind.Capsule) {
        const radius = c.radius[e] as number;
        const half = Math.max((c.height[e] as number) / 2 - radius, 0);
        const points = reserve(out, 2);
        points[0] = x + half * sin;
        points[1] = y - half * cos;
        points[2] = x - half * sin;
        points[3] = y + half * cos;
        out.radius = radius;
        return out;
    }

    if (kind === ColliderKind.Chain) {
        out.chain = c.loop[e] === 1 ? 2 : 1;
    }

    // a polygon, a segment or a chain: its points, placed
    const local = c.points[e] ?? EMPTY;
    const count = local.length / 2;
    const points = reserve(out, count);

    for (let i = 0; i < count; i++) {
        const lx = local[i * 2] as number;
        const ly = local[i * 2 + 1] as number;
        points[i * 2] = x + lx * cos - ly * sin;
        points[i * 2 + 1] = y + lx * sin + ly * cos;
    }

    return out;
}

/** The anticlockwise corners of a box turned by (cos, sin). */
function boxPoints(
    points: Float64Array,
    x: number,
    y: number,
    halfWidth: number,
    halfHeight: number,
    cos: number,
    sin: number,
): void {
    for (let i = 0; i < 4; i++) {
        // corners 0 to 3: bottom left, bottom right, top right, top left
        const lx = i === 1 || i === 2 ? halfWidth : -halfWidth;
        const ly = i >= 2 ? halfHeight : -halfHeight;
        points[i * 2] = x + lx * cos - ly * sin;
        points[i * 2 + 1] = y + lx * sin + ly * cos;
    }
}

/** The outline of a shape placed in the world (a query shape). A polygon is replaced by its convex hull. */
export function shapeOutline(shape: ShapeGeometry, at: Placement, out: ConvexOutline = createOutline()): ConvexOutline {
    const rotation = at.rotation ?? 0;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    out.radius = 0;
    out.chain = 0;

    switch (shape.type) {
        case "circle": {
            const points = reserve(out, 1);
            points[0] = at.x;
            points[1] = at.y;
            out.radius = shape.radius;
            break;
        }
        case "box":
            boxPoints(reserve(out, 4), at.x, at.y, shape.width / 2, shape.height / 2, cos, sin);
            break;
        case "capsule": {
            const half = Math.max(shape.height / 2 - shape.radius, 0);
            placePoints(reserve(out, 2), [0, -half, 0, half], at, cos, sin);
            out.radius = shape.radius;
            break;
        }
        case "segment":
            placePoints(reserve(out, 2), [shape.a.x, shape.a.y, shape.b.x, shape.b.y], at, cos, sin);
            break;
        default: {
            const hull = convexHull(shape.points);
            const local: number[] = [];

            for (const p of hull) {
                local.push(p.x, p.y);
            }

            placePoints(reserve(out, hull.length), local, at, cos, sin);
        }
    }

    return out;
}

function placePoints(points: Float64Array, local: readonly number[], at: Placement, cos: number, sin: number): void {
    for (let i = 0; i < local.length; i += 2) {
        const lx = local[i] as number;
        const ly = local[i + 1] as number;
        points[i] = at.x + lx * cos - ly * sin;
        points[i + 1] = at.y + lx * sin + ly * cos;
    }
}

/** How many segments a chain outline has (0 for any other outline). */
export function chainSegmentCount(chain: ConvexOutline): number {
    if (!chain.chain) {
        return 0;
    }

    return chain.chain === 2 ? chain.count : chain.count - 1;
}

/**
 * Segment `i` of a chain outline, as an outline of two points (from vertex i to the next one): GJK, casts and
 * distances take it. Its solid side is the left of the way it runs.
 */
export function chainSegment(chain: ConvexOutline, i: number, out: ConvexOutline = createOutline()): ConvexOutline {
    const j = i + 1 < chain.count ? i + 1 : 0;
    const points = reserve(out, 2);
    points[0] = chain.points[i * 2] as number;
    points[1] = chain.points[i * 2 + 1] as number;
    points[2] = chain.points[j * 2] as number;
    points[3] = chain.points[j * 2 + 1] as number;
    out.radius = 0;
    out.chain = 0;
    return out;
}

/** The bounding box of an outline. */
export function outlineAabb(outline: ConvexOutline, out: Rect = new Rect()): Rect {
    const points = outline.points;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < outline.count; i++) {
        const x = points[i * 2] as number;
        const y = points[i * 2 + 1] as number;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
    }

    const r = outline.radius;
    const width = maxX - minX + 2 * r;
    const height = maxY - minY + 2 * r;
    return out.set(minX - r, minY - r, width, height);
}

const scratch = createOutline();

/** The bounding box of a collider in the world. */
export function colliderAabb(world: World, e: number, out: Rect = new Rect()): Rect {
    return outlineAabb(colliderOutline(world, e, scratch), out);
}

/** Whether a collider holds a point of the world. */
export function containsPoint(world: World, e: number, x: number, y: number): boolean {
    return outlineContains(colliderOutline(world, e, scratch), x, y);
}

/** The point of the segment (ax, ay)–(bx, by) closest to (px, py), as its fraction along the segment. */
function segmentFraction(ax: number, ay: number, bx: number, by: number, px: number, py: number): number {
    const ex = bx - ax;
    const ey = by - ay;
    const lengthSquared = ex * ex + ey * ey;

    if (lengthSquared === 0) {
        return 0;
    }

    const along = ((px - ax) * ex + (py - ay) * ey) / lengthSquared;
    return Math.max(0, Math.min(1, along));
}

/** Whether the point is inside the core polygon (anticlockwise). */
function insidePolygon(points: Float64Array, count: number, x: number, y: number): boolean {
    for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        const ax = points[i * 2] as number;
        const ay = points[i * 2 + 1] as number;
        const ex = (points[j * 2] as number) - ax;
        const ey = (points[j * 2 + 1] as number) - ay;

        if (ex * (y - ay) - ey * (x - ax) < 0) {
            return false;
        }
    }

    return true;
}

const projection: ShapeProjection = { x: 0, y: 0, distance: 0, inside: false };

/** Whether an outline holds a point (a segment or a chain never does). */
export function outlineContains(outline: ConvexOutline, x: number, y: number): boolean {
    if (outline.chain) {
        return false;
    }

    if (outline.count >= 3 && insidePolygon(outline.points, outline.count, x, y)) {
        return true;
    }

    return closestPointOnShape(outline, x, y, projection).inside;
}

/** The closest point of an outline to (x, y); inside, the closest point of its edge. */
export function closestPointOnShape(
    outline: ConvexOutline,
    x: number,
    y: number,
    out: ShapeProjection = { x: 0, y: 0, distance: 0, inside: false },
): ShapeProjection {
    const points = outline.points;
    const count = outline.count;
    const r = outline.radius;
    const closed = count >= 3 && !outline.chain;
    const insideCore = closed && insidePolygon(points, count, x, y);
    // the closest point of the core's boundary
    let qx = points[0] as number;
    let qy = points[1] as number;
    let best = Infinity;
    let edgeNormalX = 0;
    let edgeNormalY = 0;
    let edges = count - 1;

    if (closed || outline.chain === 2) {
        edges = count;
    }

    for (let i = 0; i < edges; i++) {
        const j = (i + 1) % count;
        const ax = points[i * 2] as number;
        const ay = points[i * 2 + 1] as number;
        const bx = points[j * 2] as number;
        const by = points[j * 2 + 1] as number;
        const f = segmentFraction(ax, ay, bx, by, x, y);
        const cx = ax + (bx - ax) * f;
        const cy = ay + (by - ay) * f;
        const d = (x - cx) ** 2 + (y - cy) ** 2;

        if (d < best) {
            best = d;
            qx = cx;
            qy = cy;
            // outward normal of an anticlockwise edge
            const length = Math.hypot(bx - ax, by - ay) || 1;
            edgeNormalX = (by - ay) / length;
            edgeNormalY = -(bx - ax) / length;
        }
    }

    if (insideCore) {
        out.x = qx + edgeNormalX * r;
        out.y = qy + edgeNormalY * r;
        out.distance = 0;
        out.inside = true;
        return out;
    }

    const dx = x - qx;
    const dy = y - qy;
    const d = Math.sqrt(dx * dx + dy * dy);
    let ux = 1;
    let uy = 0;

    if (d > 1e-12) {
        ux = dx / d;
        uy = dy / d;
    } else if (count >= 2) {
        ux = edgeNormalX;
        uy = edgeNormalY;
    }

    out.x = qx + ux * r;
    out.y = qy + uy * r;
    out.inside = r > 0 && d <= r;
    out.distance = Math.max(d - r, 0);
    return out;
}

/** The point of an outline furthest along (dx, dy), radius included. */
export function support(outline: ConvexOutline, dx: number, dy: number, out: Vec2Like = { x: 0, y: 0 }): Vec2Like {
    const points = outline.points;
    let best = 0;
    let bestDot = -Infinity;

    for (let i = 0; i < outline.count; i++) {
        const dot = (points[i * 2] as number) * dx + (points[i * 2 + 1] as number) * dy;

        if (dot > bestDot) {
            bestDot = dot;
            best = i;
        }
    }

    const length = Math.hypot(dx, dy) || 1;
    out.x = (points[best * 2] as number) + (dx / length) * outline.radius;
    out.y = (points[best * 2 + 1] as number) + (dy / length) * outline.radius;
    return out;
}

/** First hit of the ray from `from` to `to` on a circle; the start is outside. */
function rayCircle(
    cx: number,
    cy: number,
    r: number,
    fromX: number,
    fromY: number,
    dx: number,
    dy: number,
    out: ShapeRayHit,
): boolean {
    const mx = fromX - cx;
    const my = fromY - cy;
    const a = dx * dx + dy * dy;
    const b = mx * dx + my * dy;
    const c = mx * mx + my * my - r * r;
    const discriminant = b * b - a * c;

    if (a === 0 || discriminant < 0) {
        return false;
    }

    const t = (-b - Math.sqrt(discriminant)) / a;

    if (t < 0 || t > 1) {
        return false;
    }

    out.fraction = t;
    out.x = fromX + dx * t;
    out.y = fromY + dy * t;
    out.normalX = (out.x - cx) / r;
    out.normalY = (out.y - cy) / r;
    return true;
}

/** First hit of the ray on the side of a segment that faces it. */
function raySegment(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    fromX: number,
    fromY: number,
    dx: number,
    dy: number,
    out: ShapeRayHit,
): boolean {
    const ex = bx - ax;
    const ey = by - ay;
    const denominator = dx * ey - dy * ex;

    if (denominator === 0) {
        return false;
    }

    const wx = ax - fromX;
    const wy = ay - fromY;
    const t = (wx * ey - wy * ex) / denominator;
    const s = (wx * dy - wy * dx) / denominator;

    if (t < 0 || t > 1 || s < 0 || s > 1) {
        return false;
    }

    const length = Math.hypot(ex, ey) || 1;
    let nx = ey / length;
    let ny = -ex / length;

    if (nx * dx + ny * dy > 0) {
        nx = -nx;
        ny = -ny;
    }

    out.fraction = t;
    out.x = fromX + dx * t;
    out.y = fromY + dy * t;
    out.normalX = nx + 0;
    out.normalY = ny + 0;
    return true;
}

/** Cyrus–Beck clipping of the ray against an anticlockwise polygon; the start is outside. */
function rayPolygon(
    points: Float64Array,
    count: number,
    fromX: number,
    fromY: number,
    dx: number,
    dy: number,
    out: ShapeRayHit,
): boolean {
    let lower = 0;
    let upper = 1;
    let index = -1;

    for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        const ax = points[i * 2] as number;
        const ay = points[i * 2 + 1] as number;
        const nx = (points[j * 2 + 1] as number) - ay;
        const ny = -((points[j * 2] as number) - ax);
        // the start is inside this edge's half plane when numerator > 0
        const numerator = nx * (ax - fromX) + ny * (ay - fromY);
        const denominator = nx * dx + ny * dy;

        if (denominator === 0) {
            if (numerator < 0) {
                return false;
            }
        } else if (denominator < 0 && numerator < lower * denominator) {
            lower = numerator / denominator;
            index = i;
        } else if (denominator > 0 && numerator < upper * denominator) {
            upper = numerator / denominator;
        }

        if (upper < lower) {
            return false;
        }
    }

    if (index < 0) {
        return false;
    }

    const j = (index + 1) % count;
    const ex = (points[j * 2] as number) - (points[index * 2] as number);
    const ey = (points[j * 2 + 1] as number) - (points[index * 2 + 1] as number);
    const length = Math.hypot(ex, ey) || 1;
    out.fraction = lower;
    out.x = fromX + dx * lower;
    out.y = fromY + dy * lower;
    // + 0 turns -0 into 0
    out.normalX = ey / length + 0;
    out.normalY = -ex / length + 0;
    return true;
}

const rayCore = createOutline();
const rayCast: CastResult = { fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 };
const sideHit: ShapeRayHit = { fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 };

/**
 * First hit of the ray from `from` to `to` on an outline. A ray that starts inside hits at fraction 0 (normal against
 * the ray) when `solid`, and misses otherwise.
 */
export function raycastShape(
    outline: ConvexOutline,
    from: Vec2Like,
    to: Vec2Like,
    out: ShapeRayHit = { fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 },
    solid = true,
): boolean {
    const dx = to.x - from.x;
    const dy = to.y - from.y;

    if (outline.chain) {
        return rayChain(outline, from.x, from.y, dx, dy, out);
    }

    if (outlineContains(outline, from.x, from.y)) {
        if (!solid) {
            return false;
        }

        const length = Math.hypot(dx, dy);
        out.fraction = 0;
        out.x = from.x;
        out.y = from.y;
        out.normalX = length > 0 ? -dx / length : 0;
        out.normalY = length > 0 ? -dy / length : 0;
        return true;
    }

    const points = outline.points;
    const r = outline.radius;

    if (outline.count === 1) {
        return rayCircle(points[0] as number, points[1] as number, r, from.x, from.y, dx, dy, out);
    }

    if (outline.count === 2 && r === 0) {
        const ax = points[0] as number;
        const ay = points[1] as number;
        const bx = points[2] as number;
        const by = points[3] as number;
        return raySegment(ax, ay, bx, by, from.x, from.y, dx, dy, out);
    }

    if (outline.count === 2) {
        return rayCapsule(outline, from.x, from.y, dx, dy, out);
    }

    if (r === 0) {
        return rayPolygon(points, outline.count, from.x, from.y, dx, dy, out);
    }

    // a rounded polygon: a point cast against it
    const point = reserve(rayCore, 1);
    point[0] = from.x;
    point[1] = from.y;
    rayCore.radius = 0;

    if (!castShape(rayCore, dx, dy, outline, rayCast)) {
        return false;
    }

    out.fraction = rayCast.fraction;
    out.x = rayCast.x;
    out.y = rayCast.y;
    out.normalX = rayCast.normalX;
    out.normalY = rayCast.normalY;
    return true;
}

/** A chain: the nearest of its segments met from their solid side (the left of the way they run); the rest is crossed. */
function rayChain(
    chain: ConvexOutline,
    fromX: number,
    fromY: number,
    dx: number,
    dy: number,
    out: ShapeRayHit,
): boolean {
    const points = chain.points;
    const segments = chainSegmentCount(chain);
    let found = false;
    out.fraction = Infinity;

    for (let i = 0; i < segments; i++) {
        const j = i + 1 < chain.count ? i + 1 : 0;
        const ax = points[i * 2] as number;
        const ay = points[i * 2 + 1] as number;
        const bx = points[j * 2] as number;
        const by = points[j * 2 + 1] as number;
        // the start must be on the solid side, the left of a→b: (-ey, ex) · (from - a) > 0 (Box2D's one-sided segments)
        const offset = (bx - ax) * (fromY - ay) - (by - ay) * (fromX - ax);

        if (offset <= 0) {
            continue;
        }

        if (raySegment(ax, ay, bx, by, fromX, fromY, dx, dy, sideHit) && sideHit.fraction < out.fraction) {
            out.fraction = sideHit.fraction;
            out.x = sideHit.x;
            out.y = sideHit.y;
            out.normalX = sideHit.normalX;
            out.normalY = sideHit.normalY;
            found = true;
        }
    }

    return found;
}

/** A capsule: its two end circles and its two sides, the nearest hit wins. */
function rayCapsule(
    outline: ConvexOutline,
    fromX: number,
    fromY: number,
    dx: number,
    dy: number,
    out: ShapeRayHit,
): boolean {
    const points = outline.points;
    const r = outline.radius;
    const ax = points[0] as number;
    const ay = points[1] as number;
    const bx = points[2] as number;
    const by = points[3] as number;
    const length = Math.hypot(bx - ax, by - ay) || 1;
    const nx = ((by - ay) / length) * r;
    const ny = (-(bx - ax) / length) * r;
    let found = false;
    out.fraction = Infinity;

    const keep = (hit: boolean): void => {
        if (hit && sideHit.fraction < out.fraction) {
            out.fraction = sideHit.fraction;
            out.x = sideHit.x;
            out.y = sideHit.y;
            out.normalX = sideHit.normalX;
            out.normalY = sideHit.normalY;
            found = true;
        }
    };

    keep(rayCircle(ax, ay, r, fromX, fromY, dx, dy, sideHit));
    keep(rayCircle(bx, by, r, fromX, fromY, dx, dy, sideHit));
    keep(raySegment(ax + nx, ay + ny, bx + nx, by + ny, fromX, fromY, dx, dy, sideHit));
    keep(raySegment(ax - nx, ay - ny, bx - nx, by - ny, fromX, fromY, dx, dy, sideHit));
    return found;
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Mass properties of bodies, computed by the World from their colliders (never by an engine): the same numbers under
 * any engine, known before the first step. Apart from the collider geometry: a World that only spawns does not load
 * the GJK.
 */
import type { Vec2Like } from "../core/geometry/vec-like";
import { Body, Collider, ColliderKind } from "./builtins";
import { Local, Parent } from "./hierarchy-components";
import type { ShapeGeometry } from "./physics-engine";
import type { World } from "./world";

/** Mass, center of mass and rotational inertia about it. */
export interface MassProperties {
    mass: number;
    /** Of the shapes (0 for a segment). */
    area: number;
    /** Center of mass, in the body's own space. */
    centerX: number;
    centerY: number;
    /** About the center of mass. */
    inertia: number;
}

function properties(): MassProperties {
    return { mass: 0, area: 0, centerX: 0, centerY: 0, inertia: 0 };
}

/**
 * The convex hull of points, anticlockwise in a Y-up world (Andrew's monotone chain), without collinear points.
 * Fewer than 3 distinct points give them back as they are.
 */
export function convexHull(points: readonly Vec2Like[], out: Vec2Like[] = []): Vec2Like[] {
    const sorted = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    out.length = 0;

    if (sorted.length < 3) {
        for (const p of sorted) {
            out.push({ x: p.x, y: p.y });
        }

        return out;
    }

    const hull: Vec2Like[] = [];

    const cross = (o: Vec2Like, a: Vec2Like, b: Vec2Like): number => {
        return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    };

    const chain = (p: Vec2Like, floor: number): void => {
        while (
            hull.length >= floor
            && cross(hull[hull.length - 2] as Vec2Like, hull[hull.length - 1] as Vec2Like, p) <= 0
        ) {
            hull.pop();
        }

        hull.push(p);
    };

    for (const p of sorted) {
        chain(p, 2);
    }

    const lowerLength = hull.length + 1;

    for (let i = sorted.length - 2; i >= 0; i--) {
        chain(sorted[i] as Vec2Like, lowerLength);
    }

    hull.pop();

    for (const p of hull) {
        out.push({ x: p.x, y: p.y });
    }

    return out;
}

/** Most vertices of a polygon collider. */
export const MAX_POLYGON_VERTICES = 8;

/**
 * @internal A convex polygon cut down to `max` vertices: the vertex whose triangle with its neighbors is the smallest
 * goes first, until few enough are left (the collider of a round polygon shape: what it loses is the thinnest).
 */
export function simplifyHull(hull: Vec2Like[], max: number): Vec2Like[] {
    while (hull.length > max) {
        let worst = 0;
        let smallest = Infinity;

        for (let i = 0; i < hull.length; i++) {
            const a = hull[(i + hull.length - 1) % hull.length] as Vec2Like;
            const b = hull[i] as Vec2Like;
            const c = hull[(i + 1) % hull.length] as Vec2Like;
            const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));

            if (area < smallest) {
                smallest = area;
                worst = i;
            }
        }

        hull.splice(worst, 1);
    }

    return hull;
}

/** Mass properties of a shape of uniform `density`, in its own space. */
export function shapeMass(shape: ShapeGeometry, density: number, out: MassProperties = properties()): MassProperties {
    out.centerX = 0;
    out.centerY = 0;

    switch (shape.type) {
        case "circle": {
            const rr = shape.radius * shape.radius;
            out.area = Math.PI * rr;
            out.mass = density * out.area;
            out.inertia = (out.mass * rr) / 2;
            break;
        }
        case "box":
            out.area = shape.width * shape.height;
            out.mass = density * out.area;
            out.inertia = (out.mass * (shape.width * shape.width + shape.height * shape.height)) / 12;
            break;
        case "capsule":
            capsuleMass(shape.radius, Math.max(shape.height - 2 * shape.radius, 0), density, out);
            break;
        case "segment":
            segmentMass(shape.a.x, shape.a.y, shape.b.x, shape.b.y, out);
            break;
        default:
            polygonMass(flatten(convexHull(shape.points)), density, out);
    }

    return out;
}

/** Points as a flat array `[x0, y0, x1, y1…]`. */
export function flatten(
    points: readonly Vec2Like[],
    out: Float64Array = new Float64Array(points.length * 2),
): Float64Array {
    points.forEach((p: Vec2Like, i: number) => {
        out[i * 2] = p.x;
        out[i * 2 + 1] = p.y;
    });

    return out;
}

/** A segment has no area: no mass, its middle as its center. */
function segmentMass(ax: number, ay: number, bx: number, by: number, out: MassProperties): void {
    out.area = 0;
    out.mass = 0;
    out.inertia = 0;
    out.centerX = (ax + bx) / 2;
    out.centerY = (ay + by) / 2;
}

/** The middle of the box around a flat list of points, along x (`axis` 0) or y (1). */
function chainMiddle(points: Float64Array | undefined, axis: number): number {
    let low = Infinity;
    let high = -Infinity;
    const list = points ?? new Float64Array(0);

    for (let i = axis; i < list.length; i += 2) {
        low = Math.min(low, list[i] as number);
        high = Math.max(high, list[i] as number);
    }

    return low <= high ? (low + high) / 2 : 0;
}

/** A capsule: a box of the core's length and two half disks (Box2D's b2ComputeCapsuleMass). */
function capsuleMass(radius: number, length: number, density: number, out: MassProperties): void {
    const rr = radius * radius;
    const boxMass = density * 2 * radius * length;
    const circleMass = density * Math.PI * rr;
    // centroid of a half disk, from its flat side
    const lc = (4 * radius) / (3 * Math.PI);
    const half = length / 2;
    const circleInertia = circleMass * (rr / 2 + half * half + 2 * half * lc);
    const boxInertia = (boxMass * (4 * rr + length * length)) / 12;
    out.area = Math.PI * rr + 2 * radius * length;
    out.mass = boxMass + circleMass;
    out.inertia = circleInertia + boxInertia;
}

/** A convex polygon, anticlockwise, flat `[x0, y0…]`: a fan of triangles from its first vertex. */
function polygonMass(points: Float64Array, density: number, out: MassProperties): void {
    const count = points.length / 2;
    const originX = count > 0 ? (points[0] as number) : 0;
    const originY = count > 0 ? (points[1] as number) : 0;
    let area = 0;
    let cx = 0;
    let cy = 0;
    // second moment about the first vertex
    let moment = 0;

    for (let i = 1; i + 1 < count; i++) {
        const e1x = (points[i * 2] as number) - originX;
        const e1y = (points[i * 2 + 1] as number) - originY;
        const e2x = (points[i * 2 + 2] as number) - originX;
        const e2y = (points[i * 2 + 3] as number) - originY;
        const d = e1x * e2y - e1y * e2x;
        const triangleArea = d / 2;
        area += triangleArea;
        cx += (triangleArea * (e1x + e2x)) / 3;
        cy += (triangleArea * (e1y + e2y)) / 3;
        const intX = e1x * e1x + e2x * e1x + e2x * e2x;
        const intY = e1y * e1y + e2y * e1y + e2y * e2y;
        moment += (d / 12) * (intX + intY);
    }

    out.area = area;
    out.mass = density * area;

    if (area <= 0) {
        out.inertia = 0;
        out.centerX = originX;
        out.centerY = originY;
        return;
    }

    const localX = cx / area;
    const localY = cy / area;
    out.centerX = originX + localX;
    out.centerY = originY + localY;
    // from the first vertex to the centroid (Huygens)
    out.inertia = density * moment - out.mass * (localX * localX + localY * localY);
}

/** Where a collider sits on the body that carries it: in that body's own space. */
export interface ColliderFrame {
    x: number;
    y: number;
    /** Radians. */
    rotation: number;
}

/**
 * The body that carries a collider: the entity itself when it has a `Body`, else its nearest ancestor that has one
 * (a compound body: a child without `Body` adds its colliders to its parent's body); -1 when there is none. `out`
 * gets the pose of the collider's shape in the space of that body (or of the entity itself, without a body): the
 * `Local` poses of the children in between (their scale ignored), then the collider's `offset` and `angle`.
 */
export function colliderBody(world: World, e: number, out: ColliderFrame = { x: 0, y: 0, rotation: 0 }): number {
    const c = world.fields(Collider);
    const ox = c.offsetX[e] as number;
    const oy = c.offsetY[e] as number;
    const angle = c.angle[e] as number;
    out.x = ox;
    out.y = oy;
    out.rotation = angle;

    if (world.has(e, Body)) {
        return e;
    }

    const local = world.fields(Local);
    const parent = world.fields(Parent).parent;
    let at = e;

    while (world.has(at, Parent) && (parent[at] as number) >= 0) {
        const turn = local.rotation[at] as number;
        const cos = Math.cos(turn);
        const sin = Math.sin(turn);
        const x = out.x;
        const y = out.y;
        out.x = (local.x[at] as number) + x * cos - y * sin;
        out.y = (local.y[at] as number) + x * sin + y * cos;
        out.rotation += turn;
        at = parent[at] as number;

        if (world.has(at, Body)) {
            return at;
        }
    }

    out.x = ox;
    out.y = oy;
    out.rotation = angle;
    return -1;
}

/**
 * The colliders of a body: its own, then those of its descendants without a `Body` (a compound body), depth first.
 */
export function bodyColliders(world: World, body: number, out: number[] = []): number[] {
    out.length = 0;

    if (world.has(body, Collider)) {
        out.push(body);
    }

    const visit = (index: number): void => {
        for (const child of world.childrenOf(index)) {
            if (world.has(child, Body)) {
                continue;
            }

            if (world.has(child, Collider)) {
                out.push(child);
            }

            visit(child);
        }
    };

    visit(body);
    return out;
}

const one = properties();
const frame: ColliderFrame = { x: 0, y: 0, rotation: 0 };
const parts: number[] = [];

/** The mass properties of one collider, in its own space. */
function colliderMass(world: World, e: number, out: MassProperties): void {
    const c = world.fields(Collider);
    const density = c.density[e] as number;
    const points = c.points[e];

    switch (c.kind[e]) {
        case ColliderKind.Box:
            shapeMass({ type: "box", width: c.width[e] as number, height: c.height[e] as number }, density, out);
            break;
        case ColliderKind.Polygon:
            out.centerX = 0;
            out.centerY = 0;
            polygonMass(points ?? new Float64Array(0), density, out);
            break;
        case ColliderKind.Capsule:
            out.centerX = 0;
            out.centerY = 0;
            capsuleMass(
                c.radius[e] as number,
                Math.max((c.height[e] as number) - 2 * (c.radius[e] as number), 0),
                density,
                out,
            );
            break;
        case ColliderKind.Segment:
            segmentMass(points?.[0] ?? 0, points?.[1] ?? 0, points?.[2] ?? 0, points?.[3] ?? 0, out);
            break;
        case ColliderKind.Chain:
            // no area either: the middle of its box as its center
            segmentMass(0, 0, 0, 0, out);
            out.centerX = chainMiddle(points, 0);
            out.centerY = chainMiddle(points, 1);
            break;
        default:
            shapeMass({ type: "circle", radius: c.radius[e] as number }, density, out);
    }
}

/**
 * The mass properties of a body from its colliders and their `density`: the sum over its own collider and those of
 * its children without a body (compound), each moved to its place on the body (Huygens). All 0 without a collider.
 */
export function massProperties(world: World, body: number, out: MassProperties = properties()): MassProperties {
    out.mass = 0;
    out.area = 0;
    out.centerX = 0;
    out.centerY = 0;
    out.inertia = 0;
    // first moment and second moment about the body's origin
    let sumX = 0;
    let sumY = 0;
    let moment = 0;
    // a body of segments only has no mass: its center is the middle of their centers
    let plainX = 0;
    let plainY = 0;
    const list = bodyColliders(world, body, parts);

    for (const e of list) {
        colliderMass(world, e, one);
        colliderBody(world, e, frame);
        const cos = Math.cos(frame.rotation);
        const sin = Math.sin(frame.rotation);
        const x = frame.x + one.centerX * cos - one.centerY * sin;
        const y = frame.y + one.centerX * sin + one.centerY * cos;
        out.mass += one.mass;
        out.area += one.area;
        sumX += one.mass * x;
        sumY += one.mass * y;
        moment += one.inertia + one.mass * (x * x + y * y);
        plainX += x / list.length;
        plainY += y / list.length;
    }

    if (out.mass <= 0) {
        out.centerX = plainX;
        out.centerY = plainY;
        return out;
    }

    out.centerX = sumX / out.mass;
    out.centerY = sumY / out.mass;
    // back to the center of mass (Huygens)
    const shift = out.centerX * out.centerX + out.centerY * out.centerY;
    out.inertia = moment - out.mass * shift;
    return out;
}

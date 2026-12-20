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
import { Collider, ColliderKind } from "./builtins";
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

/** Mass properties of a shape of uniform `density`, centered on its own origin. */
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
            out.area = 0;
            out.mass = 0;
            out.inertia = 0;
            out.centerX = (shape.a.x + shape.b.x) / 2;
            out.centerY = (shape.a.y + shape.b.y) / 2;
            break;
        default:
            polygonMass(convexHull(shape.points), density, out);
    }

    return out;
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

/** A convex polygon, anticlockwise: a fan of triangles from its first vertex. */
function polygonMass(points: readonly Vec2Like[], density: number, out: MassProperties): void {
    const origin = points[0] ?? { x: 0, y: 0 };
    let area = 0;
    let cx = 0;
    let cy = 0;
    // second moment about the first vertex
    let moment = 0;

    for (let i = 1; i + 1 < points.length; i++) {
        const e1x = (points[i] as Vec2Like).x - origin.x;
        const e1y = (points[i] as Vec2Like).y - origin.y;
        const e2x = (points[i + 1] as Vec2Like).x - origin.x;
        const e2y = (points[i + 1] as Vec2Like).y - origin.y;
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
        out.centerX = origin.x;
        out.centerY = origin.y;
        return;
    }

    const localX = cx / area;
    const localY = cy / area;
    out.centerX = origin.x + localX;
    out.centerY = origin.y + localY;
    // from the first vertex to the centroid (Huygens)
    out.inertia = density * moment - out.mass * (localX * localX + localY * localY);
}

const one = properties();

/** The geometry of an entity's collider, in the body's space. */
function colliderShape(world: World, e: number): ShapeGeometry {
    const c = world.fields(Collider);

    if (c.kind[e] === ColliderKind.Box) {
        return { type: "box", width: c.width[e] as number, height: c.height[e] as number };
    }

    return { type: "circle", radius: c.radius[e] as number };
}

/**
 * The mass properties of a body from its collider and the collider's `density`: the sum over its colliders, each
 * moved to its offset (Huygens). All 0 without a collider.
 */
export function massProperties(world: World, body: number, out: MassProperties = properties()): MassProperties {
    out.mass = 0;
    out.area = 0;
    out.centerX = 0;
    out.centerY = 0;
    out.inertia = 0;

    if (!world.has(body, Collider)) {
        return out;
    }

    const c = world.fields(Collider);
    shapeMass(colliderShape(world, body), c.density[body] as number, one);
    const x = (c.offsetX[body] as number) + one.centerX;
    const y = (c.offsetY[body] as number) + one.centerY;
    out.mass = one.mass;
    out.area = one.area;
    out.centerX = x;
    out.centerY = y;
    out.inertia = one.inertia;
    return out;
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Body, BodyType, Transform, Velocity } from "../world/builtins";
import type { World } from "../world/world";

// The rigid bodies as the constraints of a wheel see them: the velocity of a point, the inverse mass along a direction
// at a point, an impulse at a point, read and written straight in the columns (the engine sees the writes: its shadow
// copy). `Velocity` is the velocity of the center of mass.

/** A body seen by the constraints of the wheels; `index` -1: nothing (the world). */
export interface BodyFrame {
    index: number;
    /** 0 unless dynamic: nothing pushes a static or kinematic body. */
    invMass: number;
    invInertia: number;
    /** Its center of mass in the world. */
    cx: number;
    cy: number;
    /** Static, or nothing: no velocity. */
    still: boolean;
}

export function createFrame(): BodyFrame {
    return { index: -1, invMass: 0, invInertia: 0, cx: 0, cy: 0, still: true };
}

/** Reads the body `index` (-1, or an entity without a body: the world, still). */
export function readFrame(world: World, index: number, out: BodyFrame): BodyFrame {
    out.index = index;

    if (index < 0 || !world.isAlive(index) || !world.has(index, Body)) {
        out.index = -1;
        out.invMass = 0;
        out.invInertia = 0;
        out.still = true;
        return out;
    }

    const b = world.fields(Body);
    const t = world.fields(Transform);
    const type = b.type[index];
    const dynamic = type === BodyType.Dynamic;
    const angle = t.rotation[index] as number;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const localX = b.centerX[index] as number;
    const localY = b.centerY[index] as number;
    out.cx = (t.x[index] as number) + localX * cos - localY * sin;
    out.cy = (t.y[index] as number) + localX * sin + localY * cos;
    out.invMass = dynamic ? (b.invMass[index] as number) : 0;
    out.invInertia = dynamic ? (b.invInertia[index] as number) : 0;
    out.still = type === BodyType.Static;
    return out;
}

/** The velocity of the point (x, y) of the body, along the unit (dx, dy): v + ω × r. */
export function velocityAlong(world: World, f: BodyFrame, x: number, y: number, dx: number, dy: number): number {
    if (f.still) {
        return 0;
    }

    const v = world.fields(Velocity);
    const i = f.index;
    const spin = v.angular[i] as number;
    const vx = (v.x[i] as number) - spin * (y - f.cy);
    const vy = (v.y[i] as number) + spin * (x - f.cx);
    return vx * dx + vy * dy;
}

/** How much an impulse of 1 × (dx, dy) at (x, y) changes the velocity of that point along (dx, dy). */
export function inverseMassAlong(f: BodyFrame, x: number, y: number, dx: number, dy: number): number {
    const moment = (x - f.cx) * dy - (y - f.cy) * dx;
    return f.invMass * (dx * dx + dy * dy) + f.invInertia * moment * moment;
}

/** Applies the impulse (jx, jy) at (x, y) of a dynamic body. */
export function applyImpulse(world: World, f: BodyFrame, x: number, y: number, jx: number, jy: number): void {
    if (f.invMass === 0 && f.invInertia === 0) {
        return;
    }

    const v = world.fields(Velocity);
    const i = f.index;
    const moment = (x - f.cx) * jy - (y - f.cy) * jx;
    v.x[i] = (v.x[i] as number) + jx * f.invMass;
    v.y[i] = (v.y[i] as number) + jy * f.invMass;
    v.angular[i] = (v.angular[i] as number) + moment * f.invInertia;
}

/**
 * One row of friction at a point, between the chassis and what is under it, along a unit direction: the impulse that
 * brings the relative velocity of the point along it to `target`, its sum kept within ±`max` (Coulomb).
 */
export interface FrictionRow {
    x: number;
    y: number;
    dx: number;
    dy: number;
    /** 1 / (the inverse masses along it, of both bodies and of what else it turns). */
    mass: number;
    /** Accumulated over the iterations of the step. */
    impulse: number;
}

export function createRow(): FrictionRow {
    return { x: 0, y: 0, dx: 0, dy: 0, mass: 0, impulse: 0 };
}

/** Sets a row at (x, y) along (dx, dy) between `a` and `b`, `extra` added to its inverse mass (a spinning wheel). */
export function prepareRow(
    row: FrictionRow,
    a: BodyFrame,
    b: BodyFrame,
    x: number,
    y: number,
    dx: number,
    dy: number,
    extra: number,
): void {
    row.x = x;
    row.y = y;
    row.dx = dx;
    row.dy = dy;
    const inverse = inverseMassAlong(a, x, y, dx, dy) + inverseMassAlong(b, x, y, dx, dy) + extra;
    row.mass = inverse > 0 ? 1 / inverse : 0;
    row.impulse = 0;
}

/** The velocity of the point of `a` relative to the same point of `b`, along the row. */
export function rowVelocity(world: World, row: FrictionRow, a: BodyFrame, b: BodyFrame): number {
    const own = velocityAlong(world, a, row.x, row.y, row.dx, row.dy);
    const under = velocityAlong(world, b, row.x, row.y, row.dx, row.dy);
    return own - under;
}

/**
 * Solves a row: brings `velocity` (its current value, `rowVelocity` plus what else it includes) to 0 within ±`max`,
 * applies the impulse to both bodies (+ to `a`, − to `b`) and returns the impulse applied this time.
 */
export function solveRow(
    world: World,
    row: FrictionRow,
    a: BodyFrame,
    b: BodyFrame,
    velocity: number,
    max: number,
): number {
    const previous = row.impulse;
    const wanted = previous - velocity * row.mass;
    const bound = Math.max(max, 0);
    row.impulse = Math.min(Math.max(wanted, -bound), bound);
    const impulse = row.impulse - previous;

    if (impulse === 0) {
        return 0;
    }

    const jx = row.dx * impulse;
    const jy = row.dy * impulse;
    applyImpulse(world, a, row.x, row.y, jx, jy);
    applyImpulse(world, b, row.x, row.y, -jx, -jy);
    return impulse;
}

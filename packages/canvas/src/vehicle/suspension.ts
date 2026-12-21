/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { World } from "../world/world";
import { applyImpulse, type BodyFrame, inverseMassAlong, velocityAlong } from "./tire";

/**
 * A suspension: a soft spring (Erin Catto, "Soft constraints", the springs of Box2D) solved as an implicit velocity
 * constraint on its length. Its stiffness and damping come from a frequency and a damping ratio and the mass it
 * carries: k = m·ω², c = 2·m·ζ·ω. Implicit, it is stable whatever the step, unlike an explicit spring `k·x`. It only
 * pushes: a wheel never pulls the ground.
 *
 * The ground pushes the wheel along its normal n; the strut, a slider along the chassis' up u, passes the rest to the
 * chassis. Keeping the wheel on the ground, the length changes at L' = (n · v) / (n · u), v the velocity of the hub:
 * the constraint pushes the hub along n / (n · u), so that the spring gets exactly the work the ground does (a wheel
 * that runs into a slope is slowed by it, never lifted for free).
 */
export interface Strut {
    /** Where the impulse goes on the chassis (the hub) and on the ground (the contact point). */
    hubX: number;
    hubY: number;
    contactX: number;
    contactY: number;
    /** n / (n · u): the hub is pushed along it, the ground the other way; along u its part is 1. */
    dirX: number;
    dirY: number;
    /** Length of the spring minus its rest length (negative: pushed in). */
    offset: number;
    /** 1 / (inverse masses along the strut + gamma). */
    mass: number;
    /** The softness of the implicit spring, 1 / (h·(c + h·k)). */
    gamma: number;
    /** h·k·gamma: the share of the offset turned into a velocity to reach. */
    biasRate: number;
    /** Accumulated over the iterations of the step, ≥ 0. */
    impulse: number;
}

export function createStrut(): Strut {
    return {
        hubX: 0,
        hubY: 0,
        contactX: 0,
        contactY: 0,
        dirX: 0,
        dirY: 1,
        offset: 0,
        mass: 0,
        gamma: 0,
        biasRate: 0,
        impulse: 0,
    };
}

/**
 * Sets the coefficients of a strut for a step of `h` seconds: `carried` is the share of the chassis' mass it holds
 * (the frequency is the one of the chassis bouncing on its wheels, whatever their place).
 */
export function prepareStrut(
    strut: Strut,
    chassis: BodyFrame,
    ground: BodyFrame,
    carried: number,
    hertz: number,
    dampingRatio: number,
    h: number,
): void {
    const omega = 2 * Math.PI * Math.max(hertz, 0);
    const stiffness = carried * omega * omega;
    const damping = 2 * carried * Math.max(dampingRatio, 0) * omega;
    const soft = h * (damping + h * stiffness);
    const gamma = soft > 0 ? 1 / soft : 0;
    const own = inverseMassAlong(chassis, strut.hubX, strut.hubY, strut.dirX, strut.dirY);
    const under = inverseMassAlong(ground, strut.contactX, strut.contactY, strut.dirX, strut.dirY);
    const inverse = own + under + gamma;
    strut.gamma = gamma;
    strut.biasRate = h * stiffness * gamma;
    strut.mass = inverse > 0 ? 1 / inverse : 0;
    strut.impulse = 0;
}

/** One iteration: the impulse that the implicit spring gives this step, pushing only. Returns the impulse applied. */
export function solveStrut(world: World, strut: Strut, chassis: BodyFrame, ground: BodyFrame): number {
    const own = velocityAlong(world, chassis, strut.hubX, strut.hubY, strut.dirX, strut.dirY);
    const under = velocityAlong(world, ground, strut.contactX, strut.contactY, strut.dirX, strut.dirY);
    const rate = own - under;
    const bias = strut.biasRate * strut.offset;
    const previous = strut.impulse;
    const wanted = previous - strut.mass * (rate + bias + strut.gamma * previous);
    strut.impulse = Math.max(wanted, 0);
    const impulse = strut.impulse - previous;

    if (impulse === 0) {
        return 0;
    }

    const jx = strut.dirX * impulse;
    const jy = strut.dirY * impulse;
    applyImpulse(world, chassis, strut.hubX, strut.hubY, jx, jy);
    applyImpulse(world, ground, strut.contactX, strut.contactY, -jx, -jy);
    return impulse;
}

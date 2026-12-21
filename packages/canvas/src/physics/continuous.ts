/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { type ConvexOutline, type DistanceResult, shapeDistance } from "../world/gjk";

/**
 * @internal The time of impact of the built-in engine (continuous collision detection): conservative advancement on
 * the GJK distance (Mirtich), the shapes moved and turned along their bodies' sweeps. At each iteration the distance
 * and its normal bound how fast the gap can close (the relative move along the normal, plus how fast the farthest
 * point of each shape turns): the shapes may safely advance by the gap over that speed, never past the target gap.
 * No allocation.
 */

/** How a body moves over the step, for the shapes it carries: from its center of mass at the start. */
export interface Sweep {
    /** Center of mass at the start of the step. */
    x: number;
    y: number;
    /** Its move over the step. */
    dx: number;
    dy: number;
    /** Its turn over the step, radians. */
    turn: number;
}

/** Iterations of an advancement, at most: a shape that turns fast and grazes the other one advances in small steps. */
const MAX_ITERATIONS = 64;

const distance: DistanceResult = { distance: 0, ax: 0, ay: 0, bx: 0, by: 0, normalX: 0, normalY: 0 };

/**
 * The outline `start` (placed where its body was at the start of the step) moved to the fraction `t` of the body's
 * sweep: turned by `t × turn` around the center of mass, which moves by `t × (dx, dy)`.
 */
export function placeSwept(start: ConvexOutline, sweep: Sweep, t: number, out: ConvexOutline): ConvexOutline {
    const angle = sweep.turn * t;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const cx = sweep.x;
    const cy = sweep.y;
    const x = cx + sweep.dx * t;
    const y = cy + sweep.dy * t;
    const from = start.points;
    const to = out.points;

    for (let i = 0; i < start.count; i++) {
        const px = (from[i * 2] as number) - cx;
        const py = (from[i * 2 + 1] as number) - cy;
        to[i * 2] = x + px * cos - py * sin;
        to[i * 2 + 1] = y + px * sin + py * cos;
    }

    out.count = start.count;
    out.radius = start.radius;
    return out;
}

/** How far an outline reaches along the unit direction (dx, dy): its farthest point, rounding included. */
export function outlineSupport(outline: ConvexOutline, dx: number, dy: number): number {
    const p = outline.points;
    let best = Number.NEGATIVE_INFINITY;

    for (let i = 0; i < outline.count; i++) {
        best = Math.max(best, (p[i * 2] as number) * dx + (p[i * 2 + 1] as number) * dy);
    }

    return best + outline.radius;
}

/**
 * The time of impact of `a`, carried along `sweepA`, against `b`, still (the other body at the end of its step, or a
 * static one): the fraction of the step, below `maxFraction`, where their gap first comes down to `target`; -1 when
 * they do not meet before `maxFraction`. Already that close at the start (resting, sliding along `b`), `a` may go
 * `sink` deeper than it starts (the signed distance, EPA) before it is stopped: what the solver lets a contact give,
 * not a pass through; not stopped then, -2. `reach`: the farthest a point of `a` is from its center of mass.
 * `moved` is a scratch outline for `a` on its way.
 */
export function timeOfImpact(
    a: ConvexOutline,
    sweepA: Sweep,
    reach: number,
    b: ConvexOutline,
    target: number,
    sink: number,
    maxFraction: number,
    moved: ConvexOutline,
): number {
    const tolerance = target * 0.25;
    const spin = Math.abs(sweepA.turn) * reach;
    let goal = target;
    let miss = -1;
    let t = 0;

    for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
        const placed = t === 0 ? a : placeSwept(a, sweepA, t, moved);
        const gap = shapeDistance(placed, b, distance);

        if (t === 0 && gap <= target + tolerance) {
            goal = gap - sink;
            miss = -2;
        } else if (gap <= goal + tolerance) {
            return t;
        }

        // the fastest the gap can close, per unit of t: a's move toward b along the normal (from a to b), and how
        // fast its farthest point turns
        const along = sweepA.dx * distance.normalX + sweepA.dy * distance.normalY;
        const closing = along + spin;

        if (closing <= 0) {
            return miss;
        }

        t += (gap - goal) / closing;

        if (t >= maxFraction) {
            return miss;
        }
    }

    // not converged (a fast turn that grazes): safe where it stands, nothing went through yet
    return t;
}

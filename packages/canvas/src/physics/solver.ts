/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { BodyType } from "../world/builtins";
import type { Contacts } from "./pairs";

/**
 * @internal The contact solver of the built-in engine: Box2D v3's soft step. Sequential impulses on soft contacts,
 * with the angular terms (each point has its own effective masses, its arms from the centers of mass are fixed for
 * the step), warm started; friction bounded by the normal impulse of the same point; the bounces once the bodies
 * have moved. The two points of a manifold push together (the block solver of Box2D v2, by Dirk Gregorius, made
 * soft): solved one after the other, the first would tilt a resting box before the second could answer, and a stack
 * would creep sideways. Works on flat records: a body is `STRIDE` numbers in one array, a constraint `CS` numbers;
 * whatever reads them in a loop lives here (the motion of a substep too), next to their layout.
 */

// a body record: 16 numbers, two cache lines
export const STRIDE = 16;
/** Center of mass in the world, moved by the substeps. */
export const X = 0;
export const Y = 1;
export const VX = 2;
export const VY = 3;
/** Angular velocity. */
export const W = 4;
export const INV_MASS = 5;
export const INV_INERTIA = 6;
/** Linear and angular accelerations over the step: gravity, forces, torque. */
export const AX = 7;
export const AY = 8;
export const ALPHA = 9;
/** Velocity factors of the damping, per substep. */
export const DAMPING = 10;
export const ANGULAR_DAMPING = 11;
/** Rotation since the start of the step, as a unit complex number, and as an angle. */
export const QC = 12;
export const QS = 13;
export const TURN = 14;

/** Points of a manifold, at most: point `i` of contact `k` is at `k * MAX_POINTS + i` in the point arrays. */
export const MAX_POINTS = 2;

// a contact constraint: one per manifold, 42 numbers (two points)
export const CS = 42;
/** Record offsets of the two bodies. */
export const K_A = 0;
export const K_B = 1;
/** Normal, from a to b: fixed for the step. */
export const K_NX = 2;
export const K_NY = 3;
export const K_FRICTION = 4;
export const K_RESTITUTION = 5;
/** Offset of its softness in the soft coefficients: 3 when a body cannot move, stiffer. */
export const K_SOFT = 6;
export const K_POINTS = 7;
/** Its contact in the pair table. */
export const K_CONTACT = 8;
/** The 2 × 2 normal mass matrix of a two-point manifold, and whether it is well conditioned (1) for the block solver. */
export const K_K11 = 9;
export const K_K12 = 10;
export const K_K22 = 11;
export const K_BLOCK = 12;
/** Relative speed of the surfaces along the tangent that friction aims at (conveyor belts), units/s. */
export const K_TANGENT_SPEED = 13;
/** Where the points start, `PS` numbers each. */
export const K_POINT = 14;
export const PS = 14;
/** Arms from each center of mass to the point, at the start of the step. */
export const P_RAX = 0;
export const P_RAY = 1;
export const P_RBX = 2;
export const P_RBY = 3;
/** Separation when detected (negative: overlapping). */
export const P_SEPARATION = 4;
export const P_NORMAL_MASS = 5;
export const P_TANGENT_MASS = 6;
/** Accumulated impulses. */
export const P_NORMAL = 7;
export const P_TANGENT = 8;
/** Largest impulse added during the step: a point that never pushed does not bounce. */
export const P_MAX = 9;
/** Normal velocity before the step (negative: approaching), for the restitution. */
export const P_APPROACH = 10;
/**
 * What the point passed during the step: the sum of the impulses each substep applied (its warm start, solve and
 * relax passes together, the accumulated impulse once relaxed), the bounce included; and the largest of them.
 */
export const P_TOTAL = 11;
export const P_TOTAL_TANGENT = 12;
export const P_PEAK = 13;

/** Most rotation of a body in a substep (Box2D): faster spins are slowed down, they would not be seen anyway. */
const MAX_TURN: number = 0.25 * Math.PI;

/** Gravity, forces, torque and damping over a substep, on the records of the `n` first bodies (`types`: their types). */
export function accelerate(s: Float64Array, types: Uint8Array, n: number, h: number): void {
    for (let i = 0; i < n; i++) {
        if (types[i] !== BodyType.Dynamic) {
            continue;
        }

        const o = i * STRIDE;
        const damping = s[o + DAMPING] as number;
        s[o + VX] = ((s[o + VX] as number) + (s[o + AX] as number) * h) * damping;
        s[o + VY] = ((s[o + VY] as number) + (s[o + AY] as number) * h) * damping;
        s[o + W] = ((s[o + W] as number) + (s[o + ALPHA] as number) * h) * (s[o + ANGULAR_DAMPING] as number);
    }
}

/** Moves and turns the bodies over a substep, in their records. */
export function integrate(s: Float64Array, types: Uint8Array, n: number, h: number): void {
    const maxW = MAX_TURN / h;

    for (let i = 0; i < n; i++) {
        if (types[i] === BodyType.Static) {
            continue;
        }

        const o = i * STRIDE;
        s[o + X] = (s[o + X] as number) + (s[o + VX] as number) * h;
        s[o + Y] = (s[o + Y] as number) + (s[o + VY] as number) * h;
        let w = s[o + W] as number;

        if (w === 0) {
            continue;
        }

        if (w > maxW || w < -maxW) {
            w = w > 0 ? maxW : -maxW;
            s[o + W] = w;
        }

        // the turn since the start of the step, as a unit complex number (Box2D: no trigonometry)
        const turn = w * h;
        const qc = s[o + QC] as number;
        const qs = s[o + QS] as number;
        const nextC = qc - turn * qs;
        const nextS = qs + turn * qc;
        const length = Math.sqrt(nextC * nextC + nextS * nextS);
        s[o + QC] = nextC / length;
        s[o + QS] = nextS / length;
        s[o + TURN] = (s[o + TURN] as number) + turn;
    }
}

/**
 * Builds constraint `m` from contact `k` of `c`: the bodies, the normal, friction, restitution, the speed of the
 * surfaces along the tangent (`tangentSpeed`, which friction aims at instead of 0), and for each point
 * its arms from the centers of mass, separation, effective masses, approach speed, and the impulses to start from:
 * those of the point with the same feature key in contact `was` of `prev`, the same pair in the last step (-1: none).
 * False when neither body can move: nothing to solve.
 */
export function prepareConstraint(
    q: Float64Array,
    m: number,
    s: Float64Array,
    c: Contacts,
    k: number,
    prev: Contacts,
    was: number,
    friction: number,
    restitution: number,
    tangentSpeed = 0,
): boolean {
    const oa = (c.ia[k] as number) * STRIDE;
    const ob = (c.ib[k] as number) * STRIDE;
    const mA = s[oa + INV_MASS] as number;
    const mB = s[ob + INV_MASS] as number;

    if (mA + mB === 0) {
        return false;
    }

    const iA = s[oa + INV_INERTIA] as number;
    const iB = s[ob + INV_INERTIA] as number;
    const nx = c.nx[k] as number;
    const ny = c.ny[k] as number;
    const count = c.points[k] as number;
    const o = m * CS;
    q[o + K_A] = oa;
    q[o + K_B] = ob;
    q[o + K_NX] = nx;
    q[o + K_NY] = ny;
    q[o + K_FRICTION] = friction;
    q[o + K_RESTITUTION] = restitution;
    q[o + K_TANGENT_SPEED] = tangentSpeed;
    q[o + K_SOFT] = mA === 0 || mB === 0 ? 3 : 0;
    q[o + K_POINTS] = count;
    q[o + K_CONTACT] = k;
    const vax = s[oa + VX] as number;
    const vay = s[oa + VY] as number;
    const wa = s[oa + W] as number;
    const vbx = s[ob + VX] as number;
    const vby = s[ob + VY] as number;
    const wb = s[ob + W] as number;

    for (let p = 0; p < count; p++) {
        const at = k * MAX_POINTS + p;
        const point = o + K_POINT + p * PS;
        const rax = (c.x[at] as number) - (s[oa + X] as number);
        const ray = (c.y[at] as number) - (s[oa + Y] as number);
        const rbx = (c.x[at] as number) - (s[ob + X] as number);
        const rby = (c.y[at] as number) - (s[ob + Y] as number);
        // arms across the normal and across the tangent (the normal turned clockwise)
        const rnA = rax * ny - ray * nx;
        const rnB = rbx * ny - rby * nx;
        const rtA = -rax * nx - ray * ny;
        const rtB = -rbx * nx - rby * ny;
        const normalMass = mA + mB + iA * rnA * rnA + iB * rnB * rnB;
        const tangentMass = mA + mB + iA * rtA * rtA + iB * rtB * rtB;
        q[point + P_RAX] = rax;
        q[point + P_RAY] = ray;
        q[point + P_RBX] = rbx;
        q[point + P_RBY] = rby;
        q[point + P_SEPARATION] = c.separation[at] as number;
        q[point + P_NORMAL_MASS] = normalMass > 0 ? 1 / normalMass : 0;
        q[point + P_TANGENT_MASS] = tangentMass > 0 ? 1 / tangentMass : 0;
        q[point + P_NORMAL] = 0;
        q[point + P_TANGENT] = 0;
        q[point + P_MAX] = 0;
        q[point + P_TOTAL] = 0;
        q[point + P_TOTAL_TANGENT] = 0;
        q[point + P_PEAK] = 0;
        const dvx = vbx - wb * rby - (vax - wa * ray);
        const dvy = vby + wb * rbx - (vay + wa * rax);
        q[point + P_APPROACH] = dvx * nx + dvy * ny;
        // warm starting by feature: the same point of the same pair in the last step
        const id = c.id[at] as number;
        const known = was < 0 ? 0 : (prev.points[was] as number);

        for (let r = 0; r < known; r++) {
            const before = was * MAX_POINTS + r;

            if (prev.id[before] === id) {
                q[point + P_NORMAL] = prev.normalImpulse[before] as number;
                q[point + P_TANGENT] = prev.tangentImpulse[before] as number;
                break;
            }
        }
    }

    if (count === 2) {
        prepareBlock(q, o, mA, mB, iA, iB);
    }

    return true;
}

/**
 * The impulses go back to the contacts: those of each point for the warm starting of the next step, and what the
 * manifold passed during the step (sums over its points, the largest, its point, the approach speed), for the game.
 */
export function storeImpulses(q: Float64Array, constraints: number, c: Contacts): void {
    const end = constraints * CS;

    for (let o = 0; o < end; o += CS) {
        const k = q[o + K_CONTACT] as number;
        const count = q[o + K_POINTS] as number;
        let normal = 0;
        let tangent = 0;
        let peak = 0;
        let strongest = 0;
        let strongestTotal = -1;
        let approach = 0;

        for (let p = 0; p < count; p++) {
            const point = o + K_POINT + p * PS;
            const total = q[point + P_TOTAL] as number;
            c.normalImpulse[k * MAX_POINTS + p] = q[point + P_NORMAL] as number;
            c.tangentImpulse[k * MAX_POINTS + p] = q[point + P_TANGENT] as number;
            normal += total;
            tangent += q[point + P_TOTAL_TANGENT] as number;
            peak = Math.max(peak, q[point + P_PEAK] as number);
            approach = Math.max(approach, -(q[point + P_APPROACH] as number));

            if (total > strongestTotal) {
                strongestTotal = total;
                strongest = p;
            }
        }

        c.normalTotal[k] = normal;
        c.tangentTotal[k] = tangent;
        c.normalPeak[k] = peak;
        c.strongest[k] = strongest;
        c.approach[k] = approach;
    }
}

/** Applies the accumulated impulses again: the solver starts from the last solution. */
export function warmStart(q: Float64Array, constraints: number, s: Float64Array): void {
    const end = constraints * CS;

    for (let o = 0; o < end; o += CS) {
        const oa = q[o + K_A] as number;
        const ob = q[o + K_B] as number;
        const mA = s[oa + INV_MASS] as number;
        const mB = s[ob + INV_MASS] as number;
        const iA = s[oa + INV_INERTIA] as number;
        const iB = s[ob + INV_INERTIA] as number;
        const nx = q[o + K_NX] as number;
        const ny = q[o + K_NY] as number;
        const end2 = o + K_POINT + (q[o + K_POINTS] as number) * PS;
        let vax = s[oa + VX] as number;
        let vay = s[oa + VY] as number;
        let wa = s[oa + W] as number;
        let vbx = s[ob + VX] as number;
        let vby = s[ob + VY] as number;
        let wb = s[ob + W] as number;

        for (let p = o + K_POINT; p < end2; p += PS) {
            const pn = q[p + P_NORMAL] as number;
            const pt = q[p + P_TANGENT] as number;
            // normal and tangent (the normal turned clockwise)
            const px = nx * pn + ny * pt;
            const py = ny * pn - nx * pt;
            vax -= px * mA;
            vay -= py * mA;
            wa -= ((q[p + P_RAX] as number) * py - (q[p + P_RAY] as number) * px) * iA;
            vbx += px * mB;
            vby += py * mB;
            wb += ((q[p + P_RBX] as number) * py - (q[p + P_RBY] as number) * px) * iB;
        }

        s[oa + VX] = vax;
        s[oa + VY] = vay;
        s[oa + W] = wa;
        s[ob + VX] = vbx;
        s[ob + VY] = vby;
        s[ob + W] = wb;
    }
}

/** What a pass of the solver needs besides the records. */
export interface SolveSettings {
    /** Duration of the substep. */
    h: number;
    /** With the soft push of overlapping bodies (solve), or without (relax). */
    bias: boolean;
    /** Fastest push speed. */
    push: number;
    /** Bias rate, mass scale and impulse scale: between moving bodies, then with a body that cannot move. */
    soft: Float64Array;
}

/** Above this condition number, the 2 × 2 normal mass matrix is left to the point by point solver (Box2D v2). */
const MAX_CONDITION = 1000;

/** The 2 × 2 normal mass matrix of a two-point manifold, from the arms of its points across the normal. */
function prepareBlock(q: Float64Array, o: number, mA: number, mB: number, iA: number, iB: number): void {
    const p0 = o + K_POINT;
    const p1 = p0 + PS;
    const nx = q[o + K_NX] as number;
    const ny = q[o + K_NY] as number;
    const rnA0 = (q[p0 + P_RAX] as number) * ny - (q[p0 + P_RAY] as number) * nx;
    const rnB0 = (q[p0 + P_RBX] as number) * ny - (q[p0 + P_RBY] as number) * nx;
    const rnA1 = (q[p1 + P_RAX] as number) * ny - (q[p1 + P_RAY] as number) * nx;
    const rnB1 = (q[p1 + P_RBX] as number) * ny - (q[p1 + P_RBY] as number) * nx;
    const k11 = mA + mB + iA * rnA0 * rnA0 + iB * rnB0 * rnB0;
    const k22 = mA + mB + iA * rnA1 * rnA1 + iB * rnB1 * rnB1;
    const k12 = mA + mB + iA * rnA0 * rnA1 + iB * rnB0 * rnB1;
    const determinant = k11 * k22 - k12 * k12;
    q[o + K_K11] = k11;
    q[o + K_K12] = k12;
    q[o + K_K22] = k22;
    q[o + K_BLOCK] = k11 * k11 < MAX_CONDITION * determinant ? 1 : 0;
}

/** New accumulated impulses of the two points, from `blockSolve()`. */
const block = { x0: 0, x1: 0 };

/**
 * The two-point LCP (Box2D v2's block solver): impulses x ≥ 0 and residuals w = A x + q ≥ 0, one of the two zero for
 * each point, with A = K / scale. The four cases in turn: both push, only the first, only the second, none. False
 * when none fits (it happens, rarely, and does not matter): the impulses are then left as they are.
 */
function blockSolve(k11: number, k12: number, k22: number, scale: number, q0: number, q1: number): boolean {
    const determinant = k11 * k22 - k12 * k12;
    // both push: x = -s K⁻¹ q
    let x0 = (-scale * (k22 * q0 - k12 * q1)) / determinant;
    let x1 = (-scale * (k11 * q1 - k12 * q0)) / determinant;

    if (x0 >= 0 && x1 >= 0) {
        block.x0 = x0;
        block.x1 = x1;
        return true;
    }

    // the first one alone
    x0 = (-scale * q0) / k11;
    const w1 = (k12 / scale) * x0 + q1;

    if (x0 >= 0 && w1 >= 0) {
        block.x0 = x0;
        block.x1 = 0;
        return true;
    }

    // the second one alone
    x1 = (-scale * q1) / k22;
    const w0 = (k12 / scale) * x1 + q0;

    if (x1 >= 0 && w0 >= 0) {
        block.x0 = 0;
        block.x1 = x1;
        return true;
    }

    if (q0 >= 0 && q1 >= 0) {
        block.x0 = 0;
        block.x1 = 0;
        return true;
    }

    return false;
}

/**
 * One pass of sequential impulses over every constraint, on the current separation of each point: the detected
 * one, updated with how far and how much the bodies moved and turned since. The points of a manifold in the same
 * state (both overlapping, or both apart) push together; otherwise one after the other. Then friction, point by
 * point, bounded by the normal impulse of the point.
 */
export function solveContacts(q: Float64Array, constraints: number, s: Float64Array, settings: SolveSettings): void {
    const inv = 1 / settings.h;
    const { bias: useBias, push, soft } = settings;
    const end = constraints * CS;

    for (let o = 0; o < end; o += CS) {
        const oa = q[o + K_A] as number;
        const ob = q[o + K_B] as number;
        const mA = s[oa + INV_MASS] as number;
        const mB = s[ob + INV_MASS] as number;
        const iA = s[oa + INV_INERTIA] as number;
        const iB = s[ob + INV_INERTIA] as number;
        const nx = q[o + K_NX] as number;
        const ny = q[o + K_NY] as number;
        let vax = s[oa + VX] as number;
        let vay = s[oa + VY] as number;
        let wa = s[oa + W] as number;
        let vbx = s[ob + VX] as number;
        let vby = s[ob + VY] as number;
        let wb = s[ob + W] as number;
        const dx = (s[ob + X] as number) - (s[oa + X] as number);
        const dy = (s[ob + Y] as number) - (s[oa + Y] as number);
        const qac = s[oa + QC] as number;
        const qas = s[oa + QS] as number;
        const qbc = s[ob + QC] as number;
        const qbs = s[ob + QS] as number;
        const at = q[o + K_SOFT] as number;
        const count = q[o + K_POINTS] as number;
        const end2 = o + K_POINT + count * PS;
        let solved = false;

        if (count === 1) {
            // one point (circles, corners): the common case, straight through
            const p = o + K_POINT;
            const rax = q[p + P_RAX] as number;
            const ray = q[p + P_RAY] as number;
            const rbx = q[p + P_RBX] as number;
            const rby = q[p + P_RBY] as number;
            const gapX = dx + (qbc * rbx - qbs * rby) - (qac * rax - qas * ray);
            const gapY = dy + (qbs * rbx + qbc * rby) - (qas * rax + qac * ray);
            const separation = gapX * nx + gapY * ny + (q[p + P_SEPARATION] as number);
            let velocityBias = 0;
            let scale = 1;
            let impulseScale = 0;

            if (separation > 0) {
                velocityBias = separation * inv;
            } else if (useBias) {
                velocityBias = Math.max((soft[at] as number) * separation, -push);
                scale = soft[at + 1] as number;
                impulseScale = soft[at + 2] as number;
            }

            let dvx = vbx - wb * rby - vax + wa * ray;
            let dvy = vby + wb * rbx - vay - wa * rax;
            const vn = dvx * nx + dvy * ny;
            const old = q[p + P_NORMAL] as number;
            const unclamped = old - (q[p + P_NORMAL_MASS] as number) * scale * (vn + velocityBias) - impulseScale * old;
            const total = Math.max(unclamped, 0);
            const dn = total - old;
            q[p + P_NORMAL] = total;

            if (dn > (q[p + P_MAX] as number)) {
                q[p + P_MAX] = dn;
            }

            const px = nx * dn;
            const py = ny * dn;
            vax -= px * mA;
            vay -= py * mA;
            wa -= (rax * py - ray * px) * iA;
            vbx += px * mB;
            vby += py * mB;
            wb += (rbx * py - rby * px) * iB;
            // friction, along the normal turned clockwise
            dvx = vbx - wb * rby - vax + wa * ray;
            dvy = vby + wb * rbx - vay - wa * rax;
            const vt = dvx * ny - dvy * nx - (q[o + K_TANGENT_SPEED] as number);
            const limit = (q[o + K_FRICTION] as number) * total;
            const oldT = q[p + P_TANGENT] as number;
            const unclampedT = oldT - vt * (q[p + P_TANGENT_MASS] as number);
            const totalT = Math.max(-limit, Math.min(limit, unclampedT));
            const dt = totalT - oldT;
            q[p + P_TANGENT] = totalT;

            if (!useBias) {
                // the last pass of the substep: what the point applied in it, warm start included
                q[p + P_TOTAL] = (q[p + P_TOTAL] as number) + total;
                q[p + P_TOTAL_TANGENT] = (q[p + P_TOTAL_TANGENT] as number) + totalT;

                if (total > (q[p + P_PEAK] as number)) {
                    q[p + P_PEAK] = total;
                }
            }

            const tx = ny * dt;
            const ty = -nx * dt;
            s[oa + VX] = vax - tx * mA;
            s[oa + VY] = vay - ty * mA;
            s[oa + W] = wa - (rax * ty - ray * tx) * iA;
            s[ob + VX] = vbx + tx * mB;
            s[ob + VY] = vby + ty * mB;
            s[ob + W] = wb + (rbx * ty - rby * tx) * iB;
            continue;
        }

        if (count === 2 && q[o + K_BLOCK] === 1) {
            const p0 = o + K_POINT;
            const p1 = p0 + PS;
            const rax0 = q[p0 + P_RAX] as number;
            const ray0 = q[p0 + P_RAY] as number;
            const rbx0 = q[p0 + P_RBX] as number;
            const rby0 = q[p0 + P_RBY] as number;
            const rax1 = q[p1 + P_RAX] as number;
            const ray1 = q[p1 + P_RAY] as number;
            const rbx1 = q[p1 + P_RBX] as number;
            const rby1 = q[p1 + P_RBY] as number;
            const gap0X = dx + (qbc * rbx0 - qbs * rby0) - (qac * rax0 - qas * ray0);
            const gap0Y = dy + (qbs * rbx0 + qbc * rby0) - (qas * rax0 + qac * ray0);
            const gap1X = dx + (qbc * rbx1 - qbs * rby1) - (qac * rax1 - qas * ray1);
            const gap1Y = dy + (qbs * rbx1 + qbc * rby1) - (qas * rax1 + qac * ray1);
            const separation0 = gap0X * nx + gap0Y * ny + (q[p0 + P_SEPARATION] as number);
            const separation1 = gap1X * nx + gap1Y * ny + (q[p1 + P_SEPARATION] as number);
            const apart = separation0 > 0;

            // both overlapping or both apart: the same softness, they push together
            if (apart === separation1 > 0 || !useBias) {
                // apart: they may close the gap in the substep, not more; relaxing: they only stop
                let bias0 = separation0 > 0 ? separation0 * inv : 0;
                let bias1 = separation1 > 0 ? separation1 * inv : 0;
                let scale = 1;
                let keep = 1;

                if (useBias && !apart) {
                    // both overlapping: the soft push
                    const rate = soft[at] as number;
                    bias0 = Math.max(rate * separation0, -push);
                    bias1 = Math.max(rate * separation1, -push);
                    scale = soft[at + 1] as number;
                    keep = 1 - (soft[at + 2] as number);
                }

                const vn0 = (vbx - wb * rby0 - vax + wa * ray0) * nx + (vby + wb * rbx0 - vay - wa * rax0) * ny;
                const vn1 = (vbx - wb * rby1 - vax + wa * ray1) * nx + (vby + wb * rbx1 - vay - wa * rax1) * ny;
                const a0 = q[p0 + P_NORMAL] as number;
                const a1 = q[p1 + P_NORMAL] as number;
                const k11 = q[o + K_K11] as number;
                const k12 = q[o + K_K12] as number;
                const k22 = q[o + K_K22] as number;
                // residuals with the impulses kept from the last pass (soft: a part of them only)
                const q0 = vn0 + bias0 - (keep * (k11 * a0 + k12 * a1)) / scale;
                const q1 = vn1 + bias1 - (keep * (k12 * a0 + k22 * a1)) / scale;
                solved = true;

                if (blockSolve(k11, k12, k22, scale, q0, q1)) {
                    const d0 = block.x0 - a0;
                    const d1 = block.x1 - a1;
                    q[p0 + P_NORMAL] = block.x0;
                    q[p1 + P_NORMAL] = block.x1;

                    if (d0 > (q[p0 + P_MAX] as number)) {
                        q[p0 + P_MAX] = d0;
                    }

                    if (d1 > (q[p1 + P_MAX] as number)) {
                        q[p1 + P_MAX] = d1;
                    }

                    const px = nx * (d0 + d1);
                    const py = ny * (d0 + d1);
                    const torqueA = (rax0 * ny - ray0 * nx) * d0 + (rax1 * ny - ray1 * nx) * d1;
                    const torqueB = (rbx0 * ny - rby0 * nx) * d0 + (rbx1 * ny - rby1 * nx) * d1;
                    vax -= px * mA;
                    vay -= py * mA;
                    wa -= torqueA * iA;
                    vbx += px * mB;
                    vby += py * mB;
                    wb += torqueB * iB;
                }
            }
        }

        for (let p = o + K_POINT; p < end2 && !solved; p += PS) {
            const rax = q[p + P_RAX] as number;
            const ray = q[p + P_RAY] as number;
            const rbx = q[p + P_RBX] as number;
            const rby = q[p + P_RBY] as number;
            // the arms turned since the start of the step: the gap between the two points along the normal
            const gapX = dx + (qbc * rbx - qbs * rby) - (qac * rax - qas * ray);
            const gapY = dy + (qbs * rbx + qbc * rby) - (qas * rax + qac * ray);
            const separation = gapX * nx + gapY * ny + (q[p + P_SEPARATION] as number);
            let bias = 0;
            let massScale = 1;
            let impulseScale = 0;

            if (separation > 0) {
                bias = separation * inv;
            } else if (useBias) {
                bias = Math.max((soft[at] as number) * separation, -push);
                massScale = soft[at + 1] as number;
                impulseScale = soft[at + 2] as number;
            }

            // relative velocity of the points along the normal; the arms stay fixed (Box2D)
            const dvx = vbx - wb * rby - (vax - wa * ray);
            const dvy = vby + wb * rbx - (vay + wa * rax);
            const vn = dvx * nx + dvy * ny;
            const old = q[p + P_NORMAL] as number;
            const mass = q[p + P_NORMAL_MASS] as number;
            const unclamped = old - mass * massScale * (vn + bias) - impulseScale * old;
            const total = Math.max(unclamped, 0);
            q[p + P_NORMAL] = total;
            const dn = total - old;

            if (dn > (q[p + P_MAX] as number)) {
                q[p + P_MAX] = dn;
            }

            const px = nx * dn;
            const py = ny * dn;
            vax -= px * mA;
            vay -= py * mA;
            wa -= (rax * py - ray * px) * iA;
            vbx += px * mB;
            vby += py * mB;
            wb += (rbx * py - rby * px) * iB;
        }

        const friction = q[o + K_FRICTION] as number;
        const tangentSpeed = q[o + K_TANGENT_SPEED] as number;
        // tangent: the normal turned clockwise
        const tx = ny;
        const ty = -nx;

        for (let p = o + K_POINT; p < end2; p += PS) {
            const rax = q[p + P_RAX] as number;
            const ray = q[p + P_RAY] as number;
            const rbx = q[p + P_RBX] as number;
            const rby = q[p + P_RBY] as number;
            const dvx = vbx - wb * rby - (vax - wa * ray);
            const dvy = vby + wb * rbx - (vay + wa * rax);
            const vt = dvx * tx + dvy * ty - tangentSpeed;
            const normal = q[p + P_NORMAL] as number;
            const limit = friction * normal;
            const old = q[p + P_TANGENT] as number;
            const unclamped = old - vt * (q[p + P_TANGENT_MASS] as number);
            const total = Math.max(-limit, Math.min(limit, unclamped));
            q[p + P_TANGENT] = total;
            const dt = total - old;

            if (!useBias) {
                q[p + P_TOTAL] = (q[p + P_TOTAL] as number) + normal;
                q[p + P_TOTAL_TANGENT] = (q[p + P_TOTAL_TANGENT] as number) + total;

                if (normal > (q[p + P_PEAK] as number)) {
                    q[p + P_PEAK] = normal;
                }
            }

            const px = tx * dt;
            const py = ty * dt;
            vax -= px * mA;
            vay -= py * mA;
            wa -= (rax * py - ray * px) * iA;
            vbx += px * mB;
            vby += py * mB;
            wb += (rbx * py - rby * px) * iB;
        }

        s[oa + VX] = vax;
        s[oa + VY] = vay;
        s[oa + W] = wa;
        s[ob + VX] = vbx;
        s[ob + VY] = vby;
        s[ob + W] = wb;
    }
}

/**
 * The bounce of point `p` adds `dn` to what it applied in the last substep: to the total, and to its peak if that
 * substep is now the strongest.
 */
function bounced(q: Float64Array, p: number, dn: number): void {
    q[p + P_TOTAL] = (q[p + P_TOTAL] as number) + dn;

    if ((q[p + P_NORMAL] as number) > (q[p + P_PEAK] as number)) {
        q[p + P_PEAK] = q[p + P_NORMAL] as number;
    }
}

/** Whether point `p` of a constraint bounces: it was approaching fast and it pushed during the step. */
function bounces(q: Float64Array, p: number, threshold: number): boolean {
    return (q[p + P_APPROACH] as number) <= -threshold && (q[p + P_MAX] as number) > 0;
}

/**
 * Bounces, once the bodies have met: the points that pushed and were approaching fast get a separating velocity of
 * restitution × their approach speed before the step, both points of a manifold together when both bounce. Done
 * after the motion, so that a speculative contact first brings the bodies together, at full speed.
 */
export function restitute(q: Float64Array, constraints: number, s: Float64Array, threshold: number): void {
    const end = constraints * CS;

    for (let o = 0; o < end; o += CS) {
        const e = q[o + K_RESTITUTION] as number;

        if (e === 0) {
            continue;
        }

        const oa = q[o + K_A] as number;
        const ob = q[o + K_B] as number;
        const mA = s[oa + INV_MASS] as number;
        const mB = s[ob + INV_MASS] as number;
        const iA = s[oa + INV_INERTIA] as number;
        const iB = s[ob + INV_INERTIA] as number;
        const nx = q[o + K_NX] as number;
        const ny = q[o + K_NY] as number;
        const count = q[o + K_POINTS] as number;
        const p0 = o + K_POINT;
        const p1 = p0 + PS;
        let solved = false;

        if (count === 2 && q[o + K_BLOCK] === 1 && bounces(q, p0, threshold) && bounces(q, p1, threshold)) {
            const wa = s[oa + W] as number;
            const wb = s[ob + W] as number;
            const dvx = (s[ob + VX] as number) - (s[oa + VX] as number);
            const dvy = (s[ob + VY] as number) - (s[oa + VY] as number);
            const rax0 = q[p0 + P_RAX] as number;
            const ray0 = q[p0 + P_RAY] as number;
            const rbx0 = q[p0 + P_RBX] as number;
            const rby0 = q[p0 + P_RBY] as number;
            const rax1 = q[p1 + P_RAX] as number;
            const ray1 = q[p1 + P_RAY] as number;
            const rbx1 = q[p1 + P_RBX] as number;
            const rby1 = q[p1 + P_RBY] as number;
            const vn0 = (dvx - wb * rby0 + wa * ray0) * nx + (dvy + wb * rbx0 - wa * rax0) * ny;
            const vn1 = (dvx - wb * rby1 + wa * ray1) * nx + (dvy + wb * rbx1 - wa * rax1) * ny;
            const a0 = q[p0 + P_NORMAL] as number;
            const a1 = q[p1 + P_NORMAL] as number;
            const k11 = q[o + K_K11] as number;
            const k12 = q[o + K_K12] as number;
            const k22 = q[o + K_K22] as number;
            const q0 = vn0 + e * (q[p0 + P_APPROACH] as number) - (k11 * a0 + k12 * a1);
            const q1 = vn1 + e * (q[p1 + P_APPROACH] as number) - (k12 * a0 + k22 * a1);
            solved = true;

            if (blockSolve(k11, k12, k22, 1, q0, q1)) {
                const d0 = block.x0 - a0;
                const d1 = block.x1 - a1;
                q[p0 + P_NORMAL] = block.x0;
                q[p1 + P_NORMAL] = block.x1;
                bounced(q, p0, d0);
                bounced(q, p1, d1);
                const px = nx * (d0 + d1);
                const py = ny * (d0 + d1);
                const torqueA = (rax0 * ny - ray0 * nx) * d0 + (rax1 * ny - ray1 * nx) * d1;
                const torqueB = (rbx0 * ny - rby0 * nx) * d0 + (rbx1 * ny - rby1 * nx) * d1;
                s[oa + VX] = (s[oa + VX] as number) - px * mA;
                s[oa + VY] = (s[oa + VY] as number) - py * mA;
                s[oa + W] = wa - torqueA * iA;
                s[ob + VX] = (s[ob + VX] as number) + px * mB;
                s[ob + VY] = (s[ob + VY] as number) + py * mB;
                s[ob + W] = wb + torqueB * iB;
            }
        }

        const end2 = p0 + count * PS;

        for (let p = p0; p < end2 && !solved; p += PS) {
            if (!bounces(q, p, threshold)) {
                continue;
            }

            const rax = q[p + P_RAX] as number;
            const ray = q[p + P_RAY] as number;
            const rbx = q[p + P_RBX] as number;
            const rby = q[p + P_RBY] as number;
            const wa = s[oa + W] as number;
            const wb = s[ob + W] as number;
            const dvx = (s[ob + VX] as number) - wb * rby - ((s[oa + VX] as number) - wa * ray);
            const dvy = (s[ob + VY] as number) + wb * rbx - ((s[oa + VY] as number) + wa * rax);
            const vn = dvx * nx + dvy * ny;
            const old = q[p + P_NORMAL] as number;
            const unclamped = old - (vn + e * (q[p + P_APPROACH] as number)) * (q[p + P_NORMAL_MASS] as number);
            const total = Math.max(unclamped, 0);
            q[p + P_NORMAL] = total;
            const dn = total - old;
            bounced(q, p, dn);
            const px = nx * dn;
            const py = ny * dn;
            s[oa + VX] = (s[oa + VX] as number) - px * mA;
            s[oa + VY] = (s[oa + VY] as number) - py * mA;
            s[oa + W] = wa - (rax * py - ray * px) * iA;
            s[ob + VX] = (s[ob + VX] as number) + px * mB;
            s[ob + VY] = (s[ob + VY] as number) + py * mB;
            s[ob + W] = wb + (rbx * py - rby * px) * iB;
        }
    }
}

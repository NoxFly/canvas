/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Body, Joint, JointKind, Transform } from "../world/builtins";
import type { Columns } from "../world/component";
import type { Query } from "../world/query";
import type { World } from "../world/world";
import {
    INV_INERTIA as RECORD_INV_INERTIA,
    INV_MASS as RECORD_INV_MASS,
    QC as RECORD_QC,
    QS as RECORD_QS,
    TURN as RECORD_TURN,
    VX as RECORD_VX,
    VY as RECORD_VY,
    W as RECORD_W,
    X as RECORD_X,
    Y as RECORD_Y,
} from "./solver";

/**
 * @internal The joints of the built-in engine: Box2D v3's joint solver, in the soft step of the contacts. Prepared
 * once per step (anchors from the centers of mass, effective masses, the softness of the springs), then per substep:
 * warm started, solved with the soft push that corrects their drift (the joint softness), then relaxed without it;
 * limits are speculative (a joint about to reach one is slowed down in time, as a contact). Springs are soft
 * constraints (frequency and damping ratio, independent of the masses), motors are bounded by their force. The
 * impulses are kept from step to step by joint (warm starting), and give the force that breaks a joint.
 */

// the layout of the body records, read once: a module binding is a getter under the test runner, slow in a loop
const X: number = RECORD_X;
const Y: number = RECORD_Y;
const VX: number = RECORD_VX;
const VY: number = RECORD_VY;
const W: number = RECORD_W;
const INV_MASS: number = RECORD_INV_MASS;
const INV_INERTIA: number = RECORD_INV_INERTIA;
const QC: number = RECORD_QC;
const QS: number = RECORD_QS;
const TURN: number = RECORD_TURN;

/** The fields of `Joint` that the game writes: a change wakes the bodies (the copy that sees every write). */
const WATCHED = [
    "kind",
    "a",
    "b",
    "anchorAX",
    "anchorAY",
    "anchorBX",
    "anchorBY",
    "axisX",
    "axisY",
    "referenceAngle",
    "length",
    "minLength",
    "maxLength",
    "enableLimit",
    "lower",
    "upper",
    "enableMotor",
    "motorSpeed",
    "maxMotorForce",
    "hertz",
    "dampingRatio",
    "targetX",
    "targetY",
    "collideConnected",
    "breakForce",
] as const;

/** The impulses a joint keeps from step to step, in a snapshot: `IMPULSES` numbers each. */
const IMPULSES = 7;

/** What a pass of the joint solver needs besides the records. */
export interface JointPass {
    /** Duration of the substep. */
    h: number;
    /** With the soft push that corrects the drift (solve), or without it (relax). */
    bias: boolean;
    /** Bias rate, mass scale and impulse scale of the joint softness (`jointHertz`, `jointDamping`). */
    soft: Float64Array;
}

/** Exact state of the joints, in a snapshot: their slots and generations, and their impulses. */
export interface JointsState {
    slots: number[];
    generations: number[];
    impulses: number[];
}

/** One joint, between steps (its impulses, what the game last wrote) and in a step (what the solver prepared). */
export class JointRow {
    public slot = 0;
    public generation = 0;
    public kind = 0;
    /** Slots of the bodies (`bodyA` -1: the world) and the offsets of their records this step. */
    public bodyA = -1;
    public bodyB = -1;
    public oa = 0;
    public ob = 0;
    /** Solved this step: a body can move (both asleep or static: kept as it is). */
    public active = false;
    /** The fields of the joint at the last step; `known` false until they are read once. */
    public readonly shadow = new Float64Array(WATCHED.length);
    public known = false;

    // prepared at the start of the step
    public mA = 0;
    public mB = 0;
    public iA = 0;
    public iB = 0;
    /** Anchors from the centers of mass, turned with the bodies, at the start of the step. */
    public rax = 0;
    public ray = 0;
    public rbx = 0;
    public rby = 0;
    /** Axis of a slider or a wheel, in the world, at the start of the step. */
    public axisX = 0;
    public axisY = 0;
    /** Angle of b relative to a, minus the reference angle, at the start of the step (−π to π). */
    public angle = 0;
    public axialMass = 0;
    public pointMass = 0;
    public motorMass = 0;
    /** Mouse: the inverse of its 2 × 2 point mass. */
    public m11 = 0;
    public m12 = 0;
    public m22 = 0;
    /** Softness of the spring: bias rate, mass scale, impulse scale. */
    public springRate = 0;
    public springMass = 1;
    public springScale = 0;
    public spring = false;
    public limit = false;
    public motor = false;
    public length = 0;
    public lower = 0;
    public upper = 0;
    public motorSpeed = 0;
    /** Most impulse of the motor (or the mouse) in a substep. */
    public maxImpulse = 0;
    public targetX = 0;
    public targetY = 0;

    // accumulated impulses, kept from step to step (warm starting)
    /** The point (revolute, weld, mouse); prismatic: across the axis, then the angle; wheel: across the axis. */
    public linearX = 0;
    public linearY = 0;
    /** Weld: the angle. */
    public angular = 0;
    /** Along the joint (distance), or of its spring (revolute, prismatic, wheel). */
    public axial = 0;
    public lowerImpulse = 0;
    public upperImpulse = 0;
    public motorImpulse = 0;
    /** The most impulse it held in a substep of this step (its force, what breaks it). */
    public peak = 0;
}

/** −π to π. */
function unwind(angle: number): number {
    let a = angle;

    while (a > Math.PI) {
        a -= 2 * Math.PI;
    }

    while (a < -Math.PI) {
        a += 2 * Math.PI;
    }

    return a;
}

/**
 * The softness of a spring of `hertz` and damping ratio `zeta` over a substep `h` (Box2D's `b2MakeSoft`): bias rate,
 * mass scale and impulse scale in `out` from `at`; a rigid constraint for 0 Hz.
 */
export function softness(hertz: number, zeta: number, h: number, out: Float64Array, at: number): void {
    if (hertz <= 0) {
        out[at] = 0;
        out[at + 1] = 1;
        out[at + 2] = 0;
        return;
    }

    const omega = 2 * Math.PI * hertz;
    const a1 = 2 * zeta + h * omega;
    const a2 = h * omega * a1;
    const a3 = 1 / (1 + a2);
    out[at] = omega / a1;
    out[at + 1] = a2 * a3;
    out[at + 2] = a3;
}

const spring = new Float64Array(3);

/**
 * The joints of a world for the built-in engine: which joints there are this step and their bodies (`collect`), their
 * preparation, warm start and solve passes over the body records, the forces that break them.
 */
export class JointSolver {
    /** This step's joints, in the order of the query; `count` of them. */
    public rows: JointRow[] = [];
    public count = 0;
    /** Body pairs that do not collide (joined without `collideConnected`): lower slot × span + higher slot. */
    public readonly apart = new Set<number>();
    /** Joints whose force passed their `breakForce` in the last step. */
    public readonly broken: number[] = [];

    readonly #world: World;
    readonly #query: Query;
    readonly #joint: Columns<typeof Joint.schema>;
    readonly #t: Columns<typeof Transform.schema>;
    readonly #b: Columns<typeof Body.schema>;
    /** The rows by joint slot, kept from step to step. */
    #bySlot: (JointRow | undefined)[] = [];

    public constructor(world: World) {
        this.#world = world;
        this.#query = world.query([Joint]);
        this.#joint = world.fields(Joint);
        this.#t = world.fields(Transform);
        this.#b = world.fields(Body);
    }

    /** The query of the joints (to observe them). */
    public get query(): Query {
        return this.#query;
    }

    /** A joint left: its row goes; returns the slots of its bodies to wake (or undefined). */
    public forget(slot: number): JointRow | undefined {
        const row = this.#bySlot[slot];
        this.#bySlot[slot] = undefined;
        return row;
    }

    /**
     * The joints of this step: those whose bodies are alive bodies, each with its row (made for a new joint). A joint
     * the game wrote since the last step wakes its bodies (`wake`); the pairs it keeps from colliding go to `apart`.
     */
    public collect(wake: (body: number) => void): void {
        const world = this.#world;
        const j = this.#joint;
        const query = this.#query;
        const span = world.capacity;
        const columns = j as unknown as Record<string, ArrayLike<number>>;
        this.apart.clear();
        this.count = 0;

        for (let i = 0; i < query.count; i++) {
            const e = query.entities[i] as number;

            if (!world.isAlive(e)) {
                continue;
            }

            const a = j.a[e] as number;
            const b = j.b[e] as number;

            if (!this.#isBody(b) || (a >= 0 && !this.#isBody(a)) || a === b) {
                continue;
            }

            const row = this.#row(e);
            const shadow = row.shadow;
            let changed = false;

            for (let f = 0; f < WATCHED.length; f++) {
                const value = (columns[WATCHED[f] as string] as ArrayLike<number>)[e] as number;

                if (shadow[f] !== value) {
                    shadow[f] = value;
                    changed = true;
                }
            }

            // a change of the game (not the first look at the joint) wakes what sleeps
            if (changed && row.known) {
                wake(b);

                if (a >= 0) {
                    wake(a);
                }
            }

            row.known = true;
            row.kind = j.kind[e] as number;
            row.bodyA = a;
            row.bodyB = b;

            if (j.collideConnected[e] !== 1 && a >= 0) {
                const low = Math.min(a, b);
                const high = Math.max(a, b);
                this.apart.add(low * span + high);
            }

            this.rows[this.count++] = row;
        }
    }

    /**
     * Prepares the joints of this step over the body records `s` (their `oa`, `ob` set by the engine): the anchors
     * from the centers of mass, the effective masses and the springs for substeps of `h`. A joint whose bodies cannot
     * move is left out (kept as it is, for when they wake).
     */
    public prepare(s: Float64Array, h: number): void {
        const j = this.#joint;
        const t = this.#t;
        const b = this.#b;

        for (let n = 0; n < this.count; n++) {
            const row = this.rows[n] as JointRow;
            const e = row.slot;
            const oa = row.oa;
            const ob = row.ob;
            const mA = s[oa + INV_MASS] as number;
            const mB = s[ob + INV_MASS] as number;
            const iA = s[oa + INV_INERTIA] as number;
            const iB = s[ob + INV_INERTIA] as number;
            row.mA = mA;
            row.mB = mB;
            row.iA = iA;
            row.iB = iB;
            row.active = mA + mB + iA + iB > 0;
            row.peak = 0;

            if (!row.active) {
                continue;
            }

            const a = row.bodyA;
            const bb = row.bodyB;
            const angleA = a < 0 ? 0 : (t.rotation[a] as number);
            const angleB = t.rotation[bb] as number;
            const cosA = Math.cos(angleA);
            const sinA = Math.sin(angleA);
            const cosB = Math.cos(angleB);
            const sinB = Math.sin(angleB);
            // the anchors from the centers of mass (the world's center is its origin)
            const lax = (j.anchorAX[e] as number) - (a < 0 ? 0 : (b.centerX[a] as number));
            const lay = (j.anchorAY[e] as number) - (a < 0 ? 0 : (b.centerY[a] as number));
            const lbx = (j.anchorBX[e] as number) - (b.centerX[bb] as number);
            const lby = (j.anchorBY[e] as number) - (b.centerY[bb] as number);
            row.rax = lax * cosA - lay * sinA;
            row.ray = lax * sinA + lay * cosA;
            row.rbx = lbx * cosB - lby * sinB;
            row.rby = lbx * sinB + lby * cosB;
            const axisX = j.axisX[e] as number;
            const axisY = j.axisY[e] as number;
            row.axisX = axisX * cosA - axisY * sinA;
            row.axisY = axisX * sinA + axisY * cosA;
            row.angle = unwind(angleB - angleA - (j.referenceAngle[e] as number));
            const hertz = j.hertz[e] as number;
            softness(hertz, j.dampingRatio[e] as number, h, spring, 0);
            row.springRate = spring[0] as number;
            row.springMass = spring[1] as number;
            row.springScale = spring[2] as number;
            row.spring = hertz > 0;
            row.limit = j.enableLimit[e] === 1;
            row.motor = j.enableMotor[e] === 1;
            row.lower = j.lower[e] as number;
            row.upper = j.upper[e] as number;
            row.motorSpeed = j.motorSpeed[e] as number;
            row.maxImpulse = (j.maxMotorForce[e] as number) * h;
            row.axialMass = 0;

            switch (row.kind) {
                case JointKind.Distance:
                    this.#prepareDistance(row, s, e);
                    break;
                case JointKind.Revolute:
                case JointKind.Weld:
                    row.axialMass = iA + iB > 0 ? 1 / (iA + iB) : 0;
                    break;
                case JointKind.Prismatic:
                case JointKind.Wheel:
                    prepareSlider(row, s);
                    break;
                default:
                    this.#prepareMouse(row, e);
            }
        }
    }

    /** Applies the impulses of the last pass again: the solver starts from the last solution. */
    public warmStart(s: Float64Array): void {
        for (let n = 0; n < this.count; n++) {
            const row = this.rows[n] as JointRow;

            if (!row.active) {
                continue;
            }

            switch (row.kind) {
                case JointKind.Distance:
                    warmDistance(row, s);
                    break;
                case JointKind.Prismatic:
                case JointKind.Wheel:
                    warmSlider(row, s);
                    break;
                default:
                    warmPoint(row, s);
            }
        }
    }

    /** One pass over every joint; the relax pass ends a substep: it keeps the most impulse of each joint. */
    public solve(s: Float64Array, pass: JointPass): void {
        for (let n = 0; n < this.count; n++) {
            const row = this.rows[n] as JointRow;

            if (!row.active) {
                continue;
            }

            solveRow(row, s, pass);

            if (!pass.bias) {
                row.peak = Math.max(row.peak, jointImpulse(row));
            }
        }
    }

    /**
     * After the step: the force each joint held (its most impulse in a substep, over the substep: a jerk counts, not
     * only the load at the end), `Joint.force`, and the joints it breaks (`broken`).
     */
    public finish(h: number): void {
        const j = this.#joint;
        this.broken.length = 0;

        for (let n = 0; n < this.count; n++) {
            const row = this.rows[n] as JointRow;

            if (!row.active) {
                continue;
            }

            const force = row.peak / h;
            j.force[row.slot] = force;

            if (force > (j.breakForce[row.slot] as number)) {
                this.broken.push(row.slot);
            }
        }
    }

    /** Forgets the impulses (`reset()`): a step without warm starting. */
    public clear(): void {
        this.#bySlot = [];
        this.count = 0;
    }

    public save(): JointsState {
        const state: JointsState = { slots: [], generations: [], impulses: [] };

        this.#bySlot.forEach((row: JointRow | undefined, slot: number) => {
            if (!row) {
                return;
            }

            state.slots.push(slot);
            state.generations.push(row.generation);
            state.impulses.push(
                row.linearX,
                row.linearY,
                row.angular,
                row.axial,
                row.lowerImpulse,
                row.upperImpulse,
                row.motorImpulse,
            );
        });

        return state;
    }

    public load(state: JointsState | undefined): void {
        this.clear();

        if (!state) {
            return;
        }

        state.slots.forEach((slot: number, i: number) => {
            const row = new JointRow();
            const at = i * IMPULSES;
            const impulses = state.impulses;
            row.slot = slot;
            row.generation = state.generations[i] ?? 0;
            row.linearX = impulses[at] ?? 0;
            row.linearY = impulses[at + 1] ?? 0;
            row.angular = impulses[at + 2] ?? 0;
            row.axial = impulses[at + 3] ?? 0;
            row.lowerImpulse = impulses[at + 4] ?? 0;
            row.upperImpulse = impulses[at + 5] ?? 0;
            row.motorImpulse = impulses[at + 6] ?? 0;
            this.#bySlot[slot] = row;
        });
    }

    /** Whether slot `e` is a living body. */
    #isBody(e: number): boolean {
        return e >= 0 && this.#world.isAlive(e) && this.#world.has(e, Body);
    }

    /** The row of joint `e`: kept from the last step, or a new one (a new joint, or a slot used again). */
    #row(e: number): JointRow {
        const generation = this.#world.generation(e);
        let row = this.#bySlot[e];

        if (!row || row.generation !== generation) {
            row = new JointRow();
            row.slot = e;
            row.generation = generation;
            this.#bySlot[e] = row;
        }

        return row;
    }

    /** A distance joint: its rest length and range, and its mass along the line between its anchors. */
    #prepareDistance(row: JointRow, s: Float64Array, e: number): void {
        const j = this.#joint;
        const min = Math.max(j.minLength[e] as number, 0);
        const max = Math.max(j.maxLength[e] as number, min);
        row.length = Math.min(Math.max(j.length[e] as number, min), max);
        row.lower = min;
        row.upper = max;
        // between two different lengths, free (a rope, a spring); at one length, rigid unless a spring
        row.limit = min < max;
        const dx = (s[row.ob + X] as number) - (s[row.oa + X] as number) + row.rbx - row.rax;
        const dy = (s[row.ob + Y] as number) - (s[row.oa + Y] as number) + row.rby - row.ray;
        const length = Math.sqrt(dx * dx + dy * dy);
        const ux = length > 1e-9 ? dx / length : 0;
        const uy = length > 1e-9 ? dy / length : 0;
        const crA = row.rax * uy - row.ray * ux;
        const crB = row.rbx * uy - row.rby * ux;
        const k = row.mA + row.mB + row.iA * crA * crA + row.iB * crB * crB;
        row.axialMass = k > 0 ? 1 / k : 0;
    }

    /** A mouse joint: its target, and the inverse of its point mass at b's anchor. */
    #prepareMouse(row: JointRow, e: number): void {
        const j = this.#joint;
        const { mB, iB, rbx, rby } = row;
        row.targetX = j.targetX[e] as number;
        row.targetY = j.targetY[e] as number;
        const k11 = mB + iB * rby * rby;
        const k12 = -iB * rbx * rby;
        const k22 = mB + iB * rbx * rbx;
        let det = k11 * k22 - k12 * k12;
        det = det !== 0 ? 1 / det : 0;
        row.m11 = det * k22;
        row.m12 = -det * k12;
        row.m22 = det * k11;
    }
}

/** One pass over one joint, by its kind. */
function solveRow(row: JointRow, s: Float64Array, pass: JointPass): void {
    switch (row.kind) {
        case JointKind.Distance:
            solveDistance(row, s, pass);
            break;
        case JointKind.Revolute:
            solveRevolute(row, s, pass);
            break;
        case JointKind.Prismatic:
            solvePrismatic(row, s, pass);
            break;
        case JointKind.Weld:
            solveWeld(row, s, pass);
            break;
        case JointKind.Mouse:
            solveMouse(row, s, pass);
            break;
        default:
            solveWheel(row, s, pass);
    }
}

/** The impulse a joint holds in a substep, along its constraints that carry the bodies. */
function jointImpulse(row: JointRow): number {
    switch (row.kind) {
        case JointKind.Distance:
            return Math.abs(row.axial + row.lowerImpulse - row.upperImpulse);
        case JointKind.Prismatic:
        case JointKind.Wheel: {
            const motor = row.kind === JointKind.Prismatic ? row.motorImpulse : 0;
            const along = row.axial + row.lowerImpulse - row.upperImpulse + motor;
            return Math.sqrt(along * along + row.linearX * row.linearX);
        }
        default:
            return Math.sqrt(row.linearX * row.linearX + row.linearY * row.linearY);
    }
}

/** A slider or a wheel: its masses along and across its axis, and of its motor (wheel). */
function prepareSlider(row: JointRow, s: Float64Array): void {
    const { mA, mB, iA, iB, rax, ray, rbx, rby, axisX, axisY } = row;
    const dx = (s[row.ob + X] as number) - (s[row.oa + X] as number) + rbx - rax;
    const dy = (s[row.ob + Y] as number) - (s[row.oa + Y] as number) + rby - ray;
    // the arms of the axis and of its perpendicular
    const a1 = (dx + rax) * axisY - (dy + ray) * axisX;
    const a2 = rbx * axisY - rby * axisX;
    const s1 = (dx + rax) * axisX + (dy + ray) * axisY;
    const s2 = rbx * axisX + rby * axisY;
    const ka = mA + mB + iA * a1 * a1 + iB * a2 * a2;
    const kp = mA + mB + iA * s1 * s1 + iB * s2 * s2;
    row.axialMass = ka > 0 ? 1 / ka : 0;
    row.pointMass = kp > 0 ? 1 / kp : 0;
    row.motorMass = iA + iB > 0 ? 1 / (iA + iB) : 0;
}

/** Everything a solve function reads of the two bodies, and writes back. */
const bodies = { vax: 0, vay: 0, wa: 0, vbx: 0, vby: 0, wb: 0, rax: 0, ray: 0, rbx: 0, rby: 0, dx: 0, dy: 0 };

/**
 * Loads the velocities of the bodies of `row`, its anchors turned with the bodies since the start of the step, and
 * the vector between them now (zero when the joint holds).
 */
function load(row: JointRow, s: Float64Array): void {
    const oa = row.oa;
    const ob = row.ob;
    const qac = s[oa + QC] as number;
    const qas = s[oa + QS] as number;
    const qbc = s[ob + QC] as number;
    const qbs = s[ob + QS] as number;
    bodies.vax = s[oa + VX] as number;
    bodies.vay = s[oa + VY] as number;
    bodies.wa = s[oa + W] as number;
    bodies.vbx = s[ob + VX] as number;
    bodies.vby = s[ob + VY] as number;
    bodies.wb = s[ob + W] as number;
    bodies.rax = qac * row.rax - qas * row.ray;
    bodies.ray = qas * row.rax + qac * row.ray;
    bodies.rbx = qbc * row.rbx - qbs * row.rby;
    bodies.rby = qbs * row.rbx + qbc * row.rby;
    bodies.dx = (s[ob + X] as number) - (s[oa + X] as number) + bodies.rbx - bodies.rax;
    bodies.dy = (s[ob + Y] as number) - (s[oa + Y] as number) + bodies.rby - bodies.ray;
}

function store(row: JointRow, s: Float64Array): void {
    const oa = row.oa;
    const ob = row.ob;
    s[oa + VX] = bodies.vax;
    s[oa + VY] = bodies.vay;
    s[oa + W] = bodies.wa;
    s[ob + VX] = bodies.vbx;
    s[ob + VY] = bodies.vby;
    s[ob + W] = bodies.wb;
}

/** Applies the linear impulse (px, py) at the anchors, from a to b. */
function push(row: JointRow, px: number, py: number): void {
    bodies.vax -= px * row.mA;
    bodies.vay -= py * row.mA;
    bodies.wa -= (bodies.rax * py - bodies.ray * px) * row.iA;
    bodies.vbx += px * row.mB;
    bodies.vby += py * row.mB;
    bodies.wb += (bodies.rbx * py - bodies.rby * px) * row.iB;
}

/** Applies an angular impulse, from a to b. */
function twist(row: JointRow, impulse: number): void {
    bodies.wa -= row.iA * impulse;
    bodies.wb += row.iB * impulse;
}

/** Relative velocity of b's anchor from a's. */
function relativeX(): number {
    return bodies.vbx - bodies.wb * bodies.rby - bodies.vax + bodies.wa * bodies.ray;
}

function relativeY(): number {
    return bodies.vby + bodies.wb * bodies.rbx - bodies.vay - bodies.wa * bodies.rax;
}

/** The current angle of b relative to a, minus the reference angle. */
function jointAngle(row: JointRow, s: Float64Array): number {
    return row.angle + (s[row.ob + TURN] as number) - (s[row.oa + TURN] as number);
}

function warmDistance(row: JointRow, s: Float64Array): void {
    load(row, s);
    const length = Math.sqrt(bodies.dx * bodies.dx + bodies.dy * bodies.dy);

    if (length <= 1e-9) {
        return;
    }

    const impulse = row.axial + row.lowerImpulse - row.upperImpulse;
    const px = (bodies.dx / length) * impulse;
    const py = (bodies.dy / length) * impulse;
    push(row, px, py);
    store(row, s);
}

/** Revolute, weld, mouse: the point impulse, and the angular one (the spring, motor and limits of a revolute). */
function warmPoint(row: JointRow, s: Float64Array): void {
    load(row, s);
    push(row, row.linearX, row.linearY);
    const angular = row.angular + row.axial + row.motorImpulse + row.lowerImpulse - row.upperImpulse;
    twist(row, angular);
    store(row, s);
}

function warmSlider(row: JointRow, s: Float64Array): void {
    load(row, s);
    const { axisAX, axisAY } = turnedAxis(row, s);
    const dax = bodies.dx + bodies.rax;
    const day = bodies.dy + bodies.ray;
    const a1 = dax * axisAY - day * axisAX;
    const a2 = bodies.rbx * axisAY - bodies.rby * axisAX;
    // the arms across the axis (along its perpendicular, the axis turned a quarter anticlockwise)
    const s1 = dax * axisAX + day * axisAY;
    const s2 = bodies.rbx * axisAX + bodies.rby * axisAY;
    const axial = row.axial + row.lowerImpulse - row.upperImpulse;
    const perp = row.linearX;
    // prismatic: the angle impulse, and no motor of the wheel's kind
    const prismatic = row.kind === JointKind.Prismatic;
    const along = prismatic ? axial + row.motorImpulse : axial;
    const turn = prismatic ? row.linearY : row.motorImpulse;
    const px = along * axisAX - perp * axisAY;
    const py = along * axisAY + perp * axisAX;
    const la = along * a1 + perp * s1 + turn;
    const lb = along * a2 + perp * s2 + turn;
    bodies.vax -= px * row.mA;
    bodies.vay -= py * row.mA;
    bodies.wa -= la * row.iA;
    bodies.vbx += px * row.mB;
    bodies.vby += py * row.mB;
    bodies.wb += lb * row.iB;
    store(row, s);
}

const axis = { axisAX: 0, axisAY: 0 };

/** The axis of a slider or a wheel, turned with a since the start of the step. */
function turnedAxis(row: JointRow, s: Float64Array): { axisAX: number; axisAY: number } {
    const qc = s[row.oa + QC] as number;
    const qs = s[row.oa + QS] as number;
    axis.axisAX = qc * row.axisX - qs * row.axisY;
    axis.axisAY = qs * row.axisX + qc * row.axisY;
    return axis;
}

/**
 * Distance: a spring toward the rest length (soft, always), or rigid at it (soft only while correcting the drift);
 * between two lengths, the lower and the upper limit, speculative: a rope pulls only once taut.
 */
function solveDistance(row: JointRow, s: Float64Array, pass: JointPass): void {
    load(row, s);
    const length = Math.sqrt(bodies.dx * bodies.dx + bodies.dy * bodies.dy);

    if (length <= 1e-9) {
        return;
    }

    const ux = bodies.dx / length;
    const uy = bodies.dy / length;
    const mass = row.axialMass;
    const soft = pass.soft;

    if (row.spring || !row.limit) {
        const vn = relativeX() * ux + relativeY() * uy;
        const stretch = length - row.length;
        let bias = 0;
        let massScale = 1;
        let impulseScale = 0;

        if (row.spring) {
            bias = row.springRate * stretch;
            massScale = row.springMass;
            impulseScale = row.springScale;
        } else if (pass.bias) {
            bias = (soft[0] as number) * stretch;
            massScale = soft[1] as number;
            impulseScale = soft[2] as number;
        }

        const impulse = -massScale * mass * (vn + bias) - impulseScale * row.axial;
        row.axial += impulse;
        push(row, impulse * ux, impulse * uy);
    }

    if (row.limit) {
        // the lower limit pushes the anchors apart, the upper one pulls them together
        for (let side = 0; side < 2; side++) {
            const lower = side === 0;
            const limit = lower ? row.lower : row.upper;

            if (!lower && limit === Number.POSITIVE_INFINITY) {
                continue;
            }

            const sign = lower ? 1 : -1;
            const gap = (length - limit) * sign;
            const vn = (relativeX() * ux + relativeY() * uy) * sign;
            const old = lower ? row.lowerImpulse : row.upperImpulse;
            const { bias, massScale, impulseScale } = limitTerms(gap, pass);
            const unclamped = old - massScale * mass * (vn + bias) - impulseScale * old;
            const total = Math.max(unclamped, 0);
            const impulse = total - old;

            if (lower) {
                row.lowerImpulse = total;
            } else {
                row.upperImpulse = total;
            }

            push(row, impulse * ux * sign, impulse * uy * sign);
        }
    }

    store(row, s);
}

const terms = { bias: 0, massScale: 1, impulseScale: 0 };

/**
 * The terms of a limit `gap` away (positive: not reached): speculative while apart (it may close the gap in the
 * substep, not more), the soft push while past it.
 */
function limitTerms(gap: number, pass: JointPass): { bias: number; massScale: number; impulseScale: number } {
    terms.bias = 0;
    terms.massScale = 1;
    terms.impulseScale = 0;

    if (gap > 0) {
        terms.bias = gap / pass.h;
    } else if (pass.bias) {
        terms.bias = (pass.soft[0] as number) * gap;
        terms.massScale = pass.soft[1] as number;
        terms.impulseScale = pass.soft[2] as number;
    }

    return terms;
}

/** The angular parts of a revolute joint: spring, motor, limits (impulses about the pin). */
function solveTurn(row: JointRow, s: Float64Array, pass: JointPass): void {
    const mass = row.axialMass;

    if (row.spring) {
        const angle = jointAngle(row, s);
        const speed = bodies.wb - bodies.wa;
        const bias = row.springRate * angle;
        const impulse = -row.springMass * mass * (speed + bias) - row.springScale * row.axial;
        row.axial += impulse;
        twist(row, impulse);
    }

    if (row.motor) {
        const speed = bodies.wb - bodies.wa;
        const old = row.motorImpulse;
        const total = clamp(old + mass * (row.motorSpeed - speed), row.maxImpulse);
        row.motorImpulse = total;
        twist(row, total - old);
    }

    if (row.limit) {
        const angle = jointAngle(row, s);

        for (let side = 0; side < 2; side++) {
            const lower = side === 0;
            const sign = lower ? 1 : -1;
            const gap = lower ? angle - row.lower : row.upper - angle;
            const speed = (bodies.wb - bodies.wa) * sign;
            const old = lower ? row.lowerImpulse : row.upperImpulse;
            const { bias, massScale, impulseScale } = limitTerms(gap, pass);
            const total = Math.max(old - mass * massScale * (speed + bias) - impulseScale * old, 0);

            if (lower) {
                row.lowerImpulse = total;
            } else {
                row.upperImpulse = total;
            }

            twist(row, (total - old) * sign);
        }
    }
}

/** −max to max. */
function clamp(value: number, max: number): number {
    return Math.max(-max, Math.min(max, value));
}

/**
 * The point of a revolute or weld joint: the anchors held together (2 × 2 effective mass), soft while correcting
 * the drift, or a spring (`rate`, `massScale`, `impulseScale` given) for a soft weld.
 */
function solvePoint(row: JointRow, rate: number, massScale: number, impulseScale: number): void {
    const { mA, mB, iA, iB } = row;
    const { rax, ray, rbx, rby } = bodies;
    const cx = relativeX() + rate * bodies.dx;
    const cy = relativeY() + rate * bodies.dy;
    const k11 = mA + mB + ray * ray * iA + rby * rby * iB;
    const k12 = -ray * rax * iA - rby * rbx * iB;
    const k22 = mA + mB + rax * rax * iA + rbx * rbx * iB;
    let det = k11 * k22 - k12 * k12;
    det = det !== 0 ? 1 / det : 0;
    const bx = det * (k22 * cx - k12 * cy);
    const by = det * (k11 * cy - k12 * cx);
    const px = -massScale * bx - impulseScale * row.linearX;
    const py = -massScale * by - impulseScale * row.linearY;
    row.linearX += px;
    row.linearY += py;
    push(row, px, py);
}

function solveRevolute(row: JointRow, s: Float64Array, pass: JointPass): void {
    load(row, s);
    solveTurn(row, s, pass);
    const soft = pass.soft;

    if (pass.bias) {
        solvePoint(row, soft[0] as number, soft[1] as number, soft[2] as number);
    } else {
        solvePoint(row, 0, 1, 0);
    }

    store(row, s);
}

/** Weld: the angle, then the point; rigid (soft only while correcting the drift), or a spring for both. */
function solveWeld(row: JointRow, s: Float64Array, pass: JointPass): void {
    load(row, s);
    const soft = pass.soft;
    let rate = 0;
    let massScale = 1;
    let impulseScale = 0;

    if (row.spring) {
        rate = row.springRate;
        massScale = row.springMass;
        impulseScale = row.springScale;
    } else if (pass.bias) {
        rate = soft[0] as number;
        massScale = soft[1] as number;
        impulseScale = soft[2] as number;
    }

    const angle = jointAngle(row, s);
    const speed = bodies.wb - bodies.wa;
    const impulse = -row.axialMass * massScale * (speed + rate * angle) - impulseScale * row.angular;
    row.angular += impulse;
    twist(row, impulse);
    solvePoint(row, rate, massScale, impulseScale);
    store(row, s);
}

/** Mouse: b's anchor pulled to the target by a spring, always soft, up to the most force. */
function solveMouse(row: JointRow, s: Float64Array, _pass: JointPass): void {
    load(row, s);
    const ob = row.ob;
    const ex = (s[ob + X] as number) + bodies.rbx - row.targetX;
    const ey = (s[ob + Y] as number) + bodies.rby - row.targetY;
    const vx = bodies.vbx - bodies.wb * bodies.rby + row.springRate * ex;
    const vy = bodies.vby + bodies.wb * bodies.rbx + row.springRate * ey;
    const bx = row.m11 * vx + row.m12 * vy;
    const by = row.m12 * vx + row.m22 * vy;
    const oldX = row.linearX;
    const oldY = row.linearY;
    let totalX = oldX - row.springMass * bx - row.springScale * oldX;
    let totalY = oldY - row.springMass * by - row.springScale * oldY;
    const size = Math.sqrt(totalX * totalX + totalY * totalY);

    if (size > row.maxImpulse) {
        totalX *= row.maxImpulse / size;
        totalY *= row.maxImpulse / size;
    }

    row.linearX = totalX;
    row.linearY = totalY;
    const px = totalX - oldX;
    const py = totalY - oldY;
    bodies.vbx += px * row.mB;
    bodies.vby += py * row.mB;
    bodies.wb += (bodies.rbx * py - bodies.rby * px) * row.iB;
    store(row, s);
}

/** What the axis of a slider or a wheel gives in a pass: the arms, the translation, the speed along it. */
const slide = { ux: 0, uy: 0, a1: 0, a2: 0, s1: 0, s2: 0, translation: 0 };

function loadSlide(row: JointRow, s: Float64Array): void {
    const { axisAX, axisAY } = turnedAxis(row, s);
    const dax = bodies.dx + bodies.rax;
    const day = bodies.dy + bodies.ray;
    slide.ux = axisAX;
    slide.uy = axisAY;
    slide.a1 = dax * axisAY - day * axisAX;
    slide.a2 = bodies.rbx * axisAY - bodies.rby * axisAX;
    slide.s1 = dax * axisAX + day * axisAY;
    slide.s2 = bodies.rbx * axisAX + bodies.rby * axisAY;
    slide.translation = bodies.dx * axisAX + bodies.dy * axisAY;
}

/** Speed of b along the axis, from a. */
function alongSpeed(): number {
    const { ux, uy, a1, a2 } = slide;
    return (bodies.vbx - bodies.vax) * ux + (bodies.vby - bodies.vay) * uy + a2 * bodies.wb - a1 * bodies.wa;
}

/** Applies an impulse along the axis, from a to b. */
function pushAlong(row: JointRow, impulse: number): void {
    const { ux, uy, a1, a2 } = slide;
    bodies.vax -= impulse * ux * row.mA;
    bodies.vay -= impulse * uy * row.mA;
    bodies.wa -= impulse * a1 * row.iA;
    bodies.vbx += impulse * ux * row.mB;
    bodies.vby += impulse * uy * row.mB;
    bodies.wb += impulse * a2 * row.iB;
}

/**
 * Along the axis of a slider or a wheel: the spring (soft), or rigid at 0 for a wheel without one; the motor of a
 * slider; the speculative limits.
 */
function solveAxis(row: JointRow, pass: JointPass): void {
    const mass = row.axialMass;
    const soft = pass.soft;
    const wheel = row.kind === JointKind.Wheel;

    if (row.motor && !wheel) {
        const old = row.motorImpulse;
        const total = clamp(old + mass * (row.motorSpeed - alongSpeed()), row.maxImpulse);
        row.motorImpulse = total;
        pushAlong(row, total - old);
    }

    // a wheel without a spring holds its place on the axis, as a pin
    if (row.spring || (wheel && !row.limit)) {
        let bias = 0;
        let massScale = 1;
        let impulseScale = 0;

        if (row.spring) {
            bias = row.springRate * slide.translation;
            massScale = row.springMass;
            impulseScale = row.springScale;
        } else if (pass.bias) {
            bias = (soft[0] as number) * slide.translation;
            massScale = soft[1] as number;
            impulseScale = soft[2] as number;
        }

        const impulse = -massScale * mass * (alongSpeed() + bias) - impulseScale * row.axial;
        row.axial += impulse;
        pushAlong(row, impulse);
    }

    if (row.limit) {
        for (let side = 0; side < 2; side++) {
            const lower = side === 0;
            const sign = lower ? 1 : -1;
            const gap = lower ? slide.translation - row.lower : row.upper - slide.translation;
            const speed = alongSpeed() * sign;
            const old = lower ? row.lowerImpulse : row.upperImpulse;
            const { bias, massScale, impulseScale } = limitTerms(gap, pass);
            const total = Math.max(old - mass * massScale * (speed + bias) - impulseScale * old, 0);

            if (lower) {
                row.lowerImpulse = total;
            } else {
                row.upperImpulse = total;
            }

            pushAlong(row, (total - old) * sign);
        }
    }
}

/**
 * Prismatic: along the axis (motor, spring, limits), then across it and the angle together (2 × 2), soft while
 * correcting the drift.
 */
function solvePrismatic(row: JointRow, s: Float64Array, pass: JointPass): void {
    load(row, s);
    loadSlide(row, s);
    solveAxis(row, pass);
    const { mA, mB, iA, iB } = row;
    const { ux, uy, s1, s2 } = slide;
    // the perpendicular: the axis turned a quarter anticlockwise
    const perpX = -uy;
    const perpY = ux;
    const across =
        (bodies.vbx - bodies.vax) * perpX + (bodies.vby - bodies.vay) * perpY + s2 * bodies.wb - s1 * bodies.wa;
    const turn = bodies.wb - bodies.wa;
    let biasX = 0;
    let biasY = 0;
    let massScale = 1;
    let impulseScale = 0;

    if (pass.bias) {
        const rate = pass.soft[0] as number;
        biasX = rate * (bodies.dx * perpX + bodies.dy * perpY);
        biasY = rate * jointAngle(row, s);
        massScale = pass.soft[1] as number;
        impulseScale = pass.soft[2] as number;
    }

    const k11 = mA + mB + iA * s1 * s1 + iB * s2 * s2;
    const k12 = iA * s1 + iB * s2;
    let k22 = iA + iB;

    if (k22 === 0) {
        // neither body turns
        k22 = 1;
    }

    let det = k11 * k22 - k12 * k12;
    det = det !== 0 ? 1 / det : 0;
    const cx = across + biasX;
    const cy = turn + biasY;
    const bx = det * (k22 * cx - k12 * cy);
    const by = det * (k11 * cy - k12 * cx);
    const ix = -massScale * bx - impulseScale * row.linearX;
    const iy = -massScale * by - impulseScale * row.linearY;
    row.linearX += ix;
    row.linearY += iy;
    const la = ix * s1 + iy;
    const lb = ix * s2 + iy;
    bodies.vax -= ix * perpX * mA;
    bodies.vay -= ix * perpY * mA;
    bodies.wa -= la * iA;
    bodies.vbx += ix * perpX * mB;
    bodies.vby += ix * perpY * mB;
    bodies.wb += lb * iB;
    store(row, s);
}

/** Wheel: the motor turns b, the axis carries the suspension, the point stays on the axis (across it). */
function solveWheel(row: JointRow, s: Float64Array, pass: JointPass): void {
    load(row, s);

    if (row.motor && row.iA + row.iB > 0) {
        const speed = bodies.wb - bodies.wa;
        const old = row.motorImpulse;
        const total = clamp(old + row.motorMass * (row.motorSpeed - speed), row.maxImpulse);
        row.motorImpulse = total;
        twist(row, total - old);
    }

    loadSlide(row, s);
    solveAxis(row, pass);
    const { ux, uy, s1, s2 } = slide;
    const perpX = -uy;
    const perpY = ux;
    const across =
        (bodies.vbx - bodies.vax) * perpX + (bodies.vby - bodies.vay) * perpY + s2 * bodies.wb - s1 * bodies.wa;
    let bias = 0;
    let massScale = 1;
    let impulseScale = 0;

    if (pass.bias) {
        bias = (pass.soft[0] as number) * (bodies.dx * perpX + bodies.dy * perpY);
        massScale = pass.soft[1] as number;
        impulseScale = pass.soft[2] as number;
    }

    const impulse = -massScale * row.pointMass * (across + bias) - impulseScale * row.linearX;
    row.linearX += impulse;
    bodies.vax -= impulse * perpX * row.mA;
    bodies.vay -= impulse * perpY * row.mA;
    bodies.wa -= impulse * s1 * row.iA;
    bodies.vbx += impulse * perpX * row.mB;
    bodies.vby += impulse * perpY * row.mB;
    bodies.wb += impulse * s2 * row.iB;
    store(row, s);
}

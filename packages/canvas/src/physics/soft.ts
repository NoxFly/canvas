/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Ropes and cloths: one entity each, whose points are simulated by XPBD in small steps (Macklin, Müller: "Small Steps
 * in Physics Simulation", 2019): at each substep the points move by their velocity, then each constraint (distances,
 * bending, attachments, contacts) is projected once with its compliance, and the velocities are what the points did.
 * The bodies are met through the `PhysicsEngine` interface only (`entitiesIn`, the collider geometry, the components):
 * the soft bodies work under any engine. A body touched or held takes part in the projections as a rigid body (the
 * generalised inverse mass of XPBD rigid bodies, Müller et al. 2020): a rope holds a lamp, a ball pushes a cloth and
 * is slowed by it; what the body was moved by is written back to its transform and velocity after the step.
 */
import { Rect } from "../core/geometry/rect";
import type { Graphics } from "../render/graphics";
import type { ImageSource } from "../render/image-source";
import { Body, BodyType, Collider, Shape, Transform, Velocity } from "../world/builtins";
import { chainSegment, chainSegmentCount, colliderOutline, createOutline } from "../world/collider-geometry";
import { defineComponent, type Ref } from "../world/component";
import type { Entity } from "../world/entity";
import { type ColliderFrame, colliderBody } from "../world/mass";
import type { PhysicsEngine, QueryFilter } from "../world/physics-engine";
import type { Query } from "../world/query";
import { registerAfterLoad, registerRef } from "../world/registry";
import type { World } from "../world/world";
import { buildTethers, createTethers, type Tethers, tetherSignature } from "./soft-tethers";

/** Values of `Soft.kind`: how it is drawn. */
export const SoftKind = { Rope: 1, Cloth: 2 } as const;

/** A point of a soft body held by a body: kept on its anchor, and the body pulled by it. */
export interface SoftAttachment {
    /** The number of the point. */
    point: number;
    /** The body that holds it. */
    body: Entity;
    /** The anchor in the body's own space (from its position, turned with it). */
    x: number;
    y: number;
}

/**
 * A rope or a cloth (`createRope`, `createCloth`): its points, its constraints and its settings, saved with the
 * entity. The points are in the world (the entity's position follows their middle). Change the settings here
 * (`entity.get(Soft).windX = 40`) or through the {@link SoftBody} of `createRope` / `createCloth`.
 */
export const Soft = defineComponent(
    "Soft",
    {
        /** `SoftKind`: 1 a rope (a line through its points), 2 a cloth (a grid of `columns` × `rows` points). */
        kind: "u8",
        columns: "i32",
        rows: "i32",
        /** Substeps per step (default 10): more, and long ropes and heavy loads stretch less. */
        iterations: "u8",
        /** Of the links (inverse stiffness, units / force): 0 (default) does not stretch. */
        compliance: "f32",
        /** Of the bending links: 0 is stiff (a rod), larger bends more easily. */
        bendCompliance: "f32",
        /** Velocity lost per second: v / (1 + dt · damping). */
        damping: "f32",
        /** Coulomb friction against the colliders (geometric mean with the body's). */
        friction: "f32",
        /** Radius of each point against the colliders, units. */
        radius: "f32",
        /** Mass of a point (the pinned ones do not move). */
        pointMass: "f64",
        gravityScale: "f32",
        /** Velocity of the air, units/s: the points are pulled toward it by `drag`. */
        windX: "f32",
        windY: "f32",
        /** Per second: the acceleration of a point is `drag × (wind − velocity)` (air resistance without wind). */
        drag: "f32",
        /** 0 to 1: how much the wind varies, in time and along it (gusts, waves on a cloth). */
        turbulence: "f32",
        /** Seconds simulated: the time of the gusts. */
        time: "f64",
        /** Collision categories of the points and those they collide with (both ways, as colliders). */
        layer: "u32",
        mask: "u32",
        /** The links from this one on are bending links (`bendCompliance`); before, stretching links (`compliance`). */
        bendStart: "i32",
        /**
         * `x, y` of each point, in the world. A step moves them into the array of `previous` and swaps the two: read
         * it from the component, do not keep it.
         */
        positions: "ref" as Ref<Float64Array>,
        velocities: "ref" as Ref<Float64Array>,
        /**
         * The positions at the start of the last step (the array `positions` was): drawing interpolates from them. Not
         * saved.
         */
        previous: "ref" as Ref<Float64Array>,
        /** 1 / mass of each point; 0: pinned where it is. */
        invMass: "ref" as Ref<Float64Array>,
        /** Pairs of point numbers that keep their distance. */
        links: "ref" as Ref<Int32Array>,
        /** Rest length of each link. */
        rest: "ref" as Ref<Float64Array>,
        /** Points held by bodies. */
        attachments: "ref" as Ref<SoftAttachment[]>,
        /** A cloth: the picture stretched over it (`v` 0 on its top row). */
        image: "ref" as Ref<ImageSource>,
    },
    { iterations: 10, damping: 0.1, friction: 0.5, gravityScale: 1, drag: 0.5, layer: 1, mask: 0xffffffff },
    { transient: ["previous"] },
);

/** A body met by the points of a soft body during its step: what it is, and how far the points moved it. */
interface Participant {
    index: number;
    invMass: number;
    invInertia: number;
    /** Center of mass at the start of the step, and the body's rotation then. */
    cx: number;
    cy: number;
    rotation: number;
    /** Center of mass in the body's own space. */
    centerX: number;
    centerY: number;
    /** Velocity of the center of mass, and angular velocity (friction against a moving surface). */
    vx: number;
    vy: number;
    angular: number;
    /**
     * What the points did to it during the step, as in XPBD: the velocity they gave it (kept for the substeps that
     * follow, and added to its own after the step), and how far it moved for it.
     */
    dvx: number;
    dvy: number;
    dw: number;
    dx: number;
    dy: number;
    turn: number;
    moved: boolean;
    /**
     * Where it is during the substep, from where the engine left it (its outline is taken there): back along its
     * velocity at the start of the step, then forward with the substeps, plus what the points did. Cos and sin kept.
     */
    ox: number;
    oy: number;
    oTurn: number;
    cos: number;
    sin: number;
    /** The same at the start of the substep (where the points came from). */
    startOx: number;
    startOy: number;
    startCos: number;
    startSin: number;
}

/** Shapes of the colliders, as the points see them. */
const ROUND = 1;
const CAPSULE = 2;
const POLYGON = 3;

/** A collider (or a segment of a chain) near a soft body, placed as at the start of the step, radius of a point added. */
interface Obstacle {
    kind: number;
    count: number;
    /** Core: a center, a segment, or a convex polygon anticlockwise. */
    points: Float64Array;
    /** Outward normal of each edge of a polygon. */
    normals: Float64Array;
    radius: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    friction: number;
    body: Participant;
}

/** A point moved less than this is where it was (no direction). */
const EPSILON = 1e-9;
/** Below these, what a body was moved by is not written back (it is at rest). */
const MOVE_EPSILON = 1e-7;

function createParticipant(): Participant {
    return {
        index: -1,
        invMass: 0,
        invInertia: 0,
        cx: 0,
        cy: 0,
        rotation: 0,
        centerX: 0,
        centerY: 0,
        vx: 0,
        vy: 0,
        angular: 0,
        dvx: 0,
        dvy: 0,
        dw: 0,
        dx: 0,
        dy: 0,
        turn: 0,
        moved: false,
        ox: 0,
        oy: 0,
        oTurn: 0,
        cos: 1,
        sin: 0,
        startOx: 0,
        startOy: 0,
        startCos: 1,
        startSin: 0,
    };
}

function createObstacle(body: Participant): Obstacle {
    return {
        kind: ROUND,
        count: 0,
        points: new Float64Array(16),
        normals: new Float64Array(16),
        radius: 0,
        minX: 0,
        minY: 0,
        maxX: 0,
        maxY: 0,
        friction: 0,
        body,
    };
}

/**
 * The simulation of the soft bodies of a World: one system of the `physics` phase, run after the engine (it moves
 * itself behind an engine made later).
 */
class SoftSolver {
    readonly #world: World;
    readonly #query: Query;
    #remove: () => void;
    #engine: PhysicsEngine | null;
    // scratch, reused from body to body and from step to step
    #start = new Float64Array(0);
    readonly #participants: Participant[] = [];
    #participantCount = 0;
    readonly #byBody = new Map<number, Participant>();
    readonly #obstacles: Obstacle[] = [];
    #obstacleCount = 0;
    /** The anchors of the attachments, from the center of mass of their body, turned as at the start of the step. */
    #anchors = new Float64Array(0);
    readonly #anchorBodies: (Participant | null)[] = [];
    /** The bodies that hold points of the soft body under way: its points do not collide with them. */
    readonly #holders = new Set<number>();
    readonly #candidates: Entity[] = [];
    readonly #area = new Rect();
    readonly #filter: QueryFilter = { mask: 0xffffffff };
    readonly #outline = createOutline();
    readonly #segment = createOutline();
    readonly #frame: ColliderFrame = { x: 0, y: 0, rotation: 0 };
    /** The tethers of each soft body, by its links (made again when its pins change). */
    readonly #tethers = new WeakMap<Int32Array, Tethers>();
    /** The duration of the step under way, and of its substeps. */
    #dt = 0;
    #h = 0;
    // the result of a contact test: the way out (world), the depth
    #normalX = 0;
    #normalY = 0;
    #depth = 0;

    public constructor(world: World) {
        this.#world = world;
        this.#query = world.query([Soft]);
        this.#engine = world.physics;
        this.#remove = world.addSystem(this.#run, { phase: "physics" });
    }

    readonly #run = (dt: number): void => {
        const world = this.#world;

        if (world.physics !== this.#engine) {
            // an engine made (or made again) after the soft bodies: they step after it from the next step on
            this.#engine = world.physics;
            this.#remove();
            this.#remove = world.addSystem(this.#run, { phase: "physics" });
        }

        if (dt <= 0) {
            return;
        }

        const list = this.#query.entities;

        for (let k = 0; k < this.#query.count; k++) {
            this.#step(list[k] as number, dt);
        }
    };

    #step(e: number, dt: number): void {
        const world = this.#world;
        const s = world.fields(Soft);
        const last = s.positions[e];
        const vel = s.velocities[e];
        const invMass = s.invMass[e];
        const links = s.links[e];
        const rest = s.rest[e];

        if (!last || !vel || !invMass || !links || !rest) {
            return;
        }

        const length = last.length;
        // two arrays in turn: the positions of the last step become `previous`, the points move in the other one. A
        // new array at each step is also what a simulation in a worker sends to the page again (it compares refs)
        let pos = s.previous[e];

        if (!pos || pos.length !== length || pos === last) {
            pos = new Float64Array(length);
        }

        pos.set(last);
        s.previous[e] = last;
        s.positions[e] = pos;

        if (this.#start.length < length) {
            this.#start = new Float64Array(length);
        }

        const start = this.#start;
        const n = length >> 1;
        const engine = world.physics;
        const gravityScale = s.gravityScale[e] as number;
        const gx = (engine?.gravity.x ?? 0) * gravityScale;
        const gy = (engine?.gravity.y ?? 0) * gravityScale;
        const substeps = Math.max(1, s.iterations[e] as number);
        const h = dt / substeps;
        const damping = 1 / (1 + h * (s.damping[e] as number));
        const alphaStretch = (s.compliance[e] as number) / (h * h);
        const alphaBend = (s.bendCompliance[e] as number) / (h * h);
        const bendStart = s.bendStart[e] as number;
        const linkCount = rest.length;
        const drag = s.drag[e] as number;
        const windX = s.windX[e] as number;
        const windY = s.windY[e] as number;
        const turbulence = s.turbulence[e] as number;
        const windSpeed = Math.hypot(windX, windY);
        let time = s.time[e] as number;

        this.#dt = dt;
        this.#h = h;
        this.#participantCount = 0;
        this.#byBody.clear();
        this.#gatherAttachments(e);
        this.#gatherObstacles(e, engine, dt, Math.hypot(gx, gy), windSpeed);
        const attachments = s.attachments[e];
        // a link that does not stretch: each point also kept within reach of what it hangs from
        const tethers = alphaStretch === 0 ? this.#tethersOf(invMass, links, rest, bendStart, attachments) : null;

        for (let step = 0; step < substeps; step++) {
            time += h;
            this.#advanceBodies((step + 1) / substeps);

            for (let i = 0; i < n; i++) {
                const x = i * 2;
                const y = x + 1;
                start[x] = pos[x] as number;
                start[y] = pos[y] as number;

                if ((invMass[i] as number) === 0) {
                    continue;
                }

                let ax = gx;
                let ay = gy;

                if (drag > 0) {
                    let airX = windX;
                    let airY = windY;

                    if (turbulence > 0 && windSpeed > 0) {
                        // waves that run down the wind, and a slow sway across it
                        const ux = windX / windSpeed;
                        const uy = windY / windSpeed;
                        const along = (pos[x] as number) * ux + (pos[y] as number) * uy;
                        const across = (pos[y] as number) * ux - (pos[x] as number) * uy;
                        const wave = Math.sin(along * 0.045 - time * 6);
                        const gust = 1 + turbulence * (0.5 * wave + 0.5 * Math.sin(across * 0.07 + time * 2.1));
                        const side = turbulence * 0.6 * windSpeed * Math.sin(wave * 1.3 + across * 0.05 + time * 3.7);
                        airX = windX * gust - uy * side;
                        airY = windY * gust + ux * side;
                    }

                    ax += drag * (airX - (vel[x] as number));
                    ay += drag * (airY - (vel[y] as number));
                }

                const vx = ((vel[x] as number) + ax * h) * damping;
                const vy = ((vel[y] as number) + ay * h) * damping;
                vel[x] = vx;
                vel[y] = vy;
                pos[x] = (pos[x] as number) + vx * h;
                pos[y] = (pos[y] as number) + vy * h;
            }

            for (let k = 0; k < linkCount; k++) {
                const i = links[k * 2] as number;
                const j = links[k * 2 + 1] as number;
                const wi = invMass[i] as number;
                const wj = invMass[j] as number;
                const sum = wi + wj;

                if (sum === 0) {
                    continue;
                }

                const dx = (pos[i * 2] as number) - (pos[j * 2] as number);
                const dy = (pos[i * 2 + 1] as number) - (pos[j * 2 + 1] as number);
                const d = Math.sqrt(dx * dx + dy * dy);

                if (d < EPSILON) {
                    continue;
                }

                const alpha = k < bendStart ? alphaStretch : alphaBend;
                const lambda = (d - (rest[k] as number)) / (sum + alpha) / d;
                pos[i * 2] = (pos[i * 2] as number) - wi * lambda * dx;
                pos[i * 2 + 1] = (pos[i * 2 + 1] as number) - wi * lambda * dy;
                pos[j * 2] = (pos[j * 2] as number) + wj * lambda * dx;
                pos[j * 2 + 1] = (pos[j * 2 + 1] as number) + wj * lambda * dy;
            }

            if (attachments) {
                this.#solveAttachments(attachments, pos, invMass);
            }

            if (tethers && tethers.sourceCount > 0) {
                this.#solveTethers(tethers, pos, invMass);
            }

            if (this.#obstacleCount > 0) {
                this.#collide(pos, start, invMass, n, h);
            }

            for (let i = 0; i < n; i++) {
                const x = i * 2;
                const y = x + 1;

                if ((invMass[i] as number) === 0) {
                    vel[x] = 0;
                    vel[y] = 0;
                    continue;
                }

                vel[x] = ((pos[x] as number) - (start[x] as number)) / h;
                vel[y] = ((pos[y] as number) - (start[y] as number)) / h;
            }
        }

        s.time[e] = time;
        this.#moveBodies();
        this.#follow(e, pos, n);
    }

    /** The tethers of a soft body, made again when its pins or its attachments change. */
    #tethersOf(
        invMass: Float64Array,
        links: Int32Array,
        rest: Float64Array,
        bendStart: number,
        attachments: SoftAttachment[] | undefined,
    ): Tethers {
        let tethers = this.#tethers.get(links);

        if (!tethers) {
            tethers = createTethers();
            this.#tethers.set(links, tethers);
        }

        const signature = tetherSignature(invMass, attachments);

        if (signature !== tethers.signature || tethers.source.length !== invMass.length) {
            buildTethers(tethers, invMass, links, rest, bendStart, attachments);
            tethers.signature = signature;
        }

        return tethers;
    }

    /**
     * The bodies at a time of the step (`fraction` 1: where the engine left them): the engine moved them over the
     * whole step before the soft bodies run, and the points meet them along that move, substep by substep.
     */
    #advanceBodies(fraction: number): void {
        const late = (1 - fraction) * this.#dt;
        const h = this.#h;

        for (let k = 0; k < this.#participantCount; k++) {
            const p = this.#participants[k] as Participant;
            p.startOx = p.ox;
            p.startOy = p.oy;
            p.startCos = p.cos;
            p.startSin = p.sin;
            // the velocity the points gave it carries it on
            p.dx += p.dvx * h;
            p.dy += p.dvy * h;
            p.turn += p.dw * h;
            p.ox = p.dx - p.vx * late;
            p.oy = p.dy - p.vy * late;
            this.#turnTo(p, p.turn - p.angular * late);
        }
    }

    #turnTo(p: Participant, turn: number): void {
        if (turn !== p.oTurn) {
            p.oTurn = turn;
            p.cos = Math.cos(turn);
            p.sin = Math.sin(turn);
        }
    }

    /** Where the anchor of attachment k is now. */
    #anchorX(p: Participant, k: number): number {
        const lx = this.#anchors[k * 2] as number;
        const ly = this.#anchors[k * 2 + 1] as number;
        return p.cx + p.ox + lx * p.cos - ly * p.sin;
    }

    #anchorY(p: Participant, k: number): number {
        const lx = this.#anchors[k * 2] as number;
        const ly = this.#anchors[k * 2 + 1] as number;
        return p.cy + p.oy + lx * p.sin + ly * p.cos;
    }

    /**
     * Each point no further from its source than its length along the links (a unilateral constraint); a point held
     * by a body pulls the body, and a body that holds a point is kept within reach of the nearest other source.
     */
    #solveTethers(tethers: Tethers, pos: Float64Array, invMass: Float64Array): void {
        const n = invMass.length;
        const sourcePoint = tethers.sourcePoint;
        const sourceAttachment = tethers.sourceAttachment;

        for (let i = 0; i < n; i++) {
            const source = tethers.source[i] as number;
            const w = invMass[i] as number;

            if (source < 0 || w === 0) {
                continue;
            }

            const k = sourceAttachment[source] as number;
            const p = k >= 0 ? (this.#anchorBodies[k] ?? null) : null;
            let tx: number;
            let ty: number;

            if (p) {
                tx = this.#anchorX(p, k);
                ty = this.#anchorY(p, k);
            } else {
                const at = sourcePoint[source] as number;
                tx = pos[at * 2] as number;
                ty = pos[at * 2 + 1] as number;
            }

            const dx = tx - (pos[i * 2] as number);
            const dy = ty - (pos[i * 2 + 1] as number);
            const d = Math.sqrt(dx * dx + dy * dy);
            const over = d - (tethers.length[i] as number);

            if (over <= 0) {
                continue;
            }

            if (!p) {
                pos[i * 2] = (pos[i * 2] as number) + (dx / d) * over;
                pos[i * 2 + 1] = (pos[i * 2 + 1] as number) + (dy / d) * over;
                continue;
            }

            this.#push(pos, w, i, dx / d, dy / d, over, p, tx - p.cx - p.ox, ty - p.cy - p.oy);
        }

        for (let a = 0; a < tethers.sourceCount; a++) {
            const k = sourceAttachment[a] as number;
            const other = tethers.sourceNearest[a] as number;
            const p = k >= 0 ? (this.#anchorBodies[k] ?? null) : null;

            if (!p || other < 0) {
                continue;
            }

            const ax = this.#anchorX(p, k);
            const ay = this.#anchorY(p, k);
            const otherK = sourceAttachment[other] as number;
            const q = otherK >= 0 ? (this.#anchorBodies[otherK] ?? null) : null;
            let bx: number;
            let by: number;

            if (q) {
                bx = this.#anchorX(q, otherK);
                by = this.#anchorY(q, otherK);
            } else {
                const at = sourcePoint[other] as number;
                bx = pos[at * 2] as number;
                by = pos[at * 2 + 1] as number;
            }

            const dx = bx - ax;
            const dy = by - ay;
            const d = Math.sqrt(dx * dx + dy * dy);
            const over = d - (tethers.sourceLength[a] as number);

            if (over <= 0 || d < EPSILON) {
                continue;
            }

            this.#pull(p, ax, ay, q, bx, by, dx / d, dy / d, over);
        }
    }

    /** Brings two anchors (a on body p, b on body q or fixed) `amount` closer along (nx, ny), from a toward b. */
    #pull(
        p: Participant,
        ax: number,
        ay: number,
        q: Participant | null,
        bx: number,
        by: number,
        nx: number,
        ny: number,
        amount: number,
    ): void {
        const rax = ax - p.cx - p.ox;
        const ray = ay - p.cy - p.oy;
        const armA = rax * ny - ray * nx;
        const wA = p.invMass + p.invInertia * armA * armA;
        let wB = 0;
        let rbx = 0;
        let rby = 0;
        let armB = 0;

        if (q) {
            rbx = bx - q.cx - q.ox;
            rby = by - q.cy - q.oy;
            armB = rbx * ny - rby * nx;
            wB = q.invMass + q.invInertia * armB * armB;
        }

        const sum = wA + wB;

        if (sum === 0) {
            return;
        }

        const lambda = amount / sum;
        this.#moveBody(p, lambda * nx, lambda * ny, lambda * armA);

        if (q && wB > 0) {
            this.#moveBody(q, -lambda * nx, -lambda * ny, -lambda * armB);
        }
    }

    /** Moves a body by the positional impulse (jx, jy) at an arm whose cross product with it is `torque`. */
    #moveBody(p: Participant, jx: number, jy: number, torque: number): void {
        if (p.invMass === 0 && p.invInertia === 0) {
            return;
        }

        const mx = p.invMass * jx;
        const my = p.invMass * jy;
        const turn = p.invInertia * torque;
        const h = this.#h;
        p.dx += mx;
        p.dy += my;
        p.ox += mx;
        p.oy += my;
        p.turn += turn;
        p.dvx += mx / h;
        p.dvy += my / h;
        p.dw += turn / h;
        this.#turnTo(p, p.oTurn + turn);
        p.moved = true;
    }

    /** A record for a body, once per soft body and step. */
    #participant(index: number): Participant {
        const known = this.#byBody.get(index);

        if (known) {
            return known;
        }

        const world = this.#world;
        let p = this.#participants[this.#participantCount];

        if (!p) {
            p = createParticipant();
            this.#participants.push(p);
        }

        this.#participantCount++;
        this.#byBody.set(index, p);
        const t = world.fields(Transform);
        const rotation = t.rotation[index] as number;
        const cos = Math.cos(rotation);
        const sin = Math.sin(rotation);
        p.index = index;
        p.rotation = rotation;
        p.dvx = 0;
        p.dvy = 0;
        p.dw = 0;
        p.dx = 0;
        p.dy = 0;
        p.turn = 0;
        p.moved = false;
        p.ox = 0;
        p.oy = 0;
        p.oTurn = 0;
        p.cos = 1;
        p.sin = 0;
        p.invMass = 0;
        p.invInertia = 0;
        p.centerX = 0;
        p.centerY = 0;
        p.vx = 0;
        p.vy = 0;
        p.angular = 0;

        if (world.has(index, Body)) {
            const b = world.fields(Body);
            p.centerX = b.centerX[index] as number;
            p.centerY = b.centerY[index] as number;

            if (b.type[index] === BodyType.Dynamic) {
                p.invMass = b.invMass[index] as number;
                p.invInertia = b.invInertia[index] as number;
            }
        }

        if (world.has(index, Velocity)) {
            const v = world.fields(Velocity);
            p.vx = v.x[index] as number;
            p.vy = v.y[index] as number;
            p.angular = v.angular[index] as number;
        }

        p.cx = (t.x[index] as number) + p.centerX * cos - p.centerY * sin;
        p.cy = (t.y[index] as number) + p.centerX * sin + p.centerY * cos;
        return p;
    }

    /** The bodies that hold points, and their anchors from their centers of mass; dead bodies let go. */
    #gatherAttachments(e: number): void {
        const world = this.#world;
        const attachments = world.fields(Soft).attachments[e];
        this.#anchorBodies.length = 0;
        this.#holders.clear();

        if (!attachments || attachments.length === 0) {
            return;
        }

        for (let k = attachments.length - 1; k >= 0; k--) {
            const body = (attachments[k] as SoftAttachment).body;

            if (!body.alive || body.world !== world) {
                attachments.splice(k, 1);
            }
        }

        if (this.#anchors.length < attachments.length * 2) {
            this.#anchors = new Float64Array(attachments.length * 4);
        }

        for (let k = 0; k < attachments.length; k++) {
            const attachment = attachments[k] as SoftAttachment;
            const p = this.#participant(attachment.body.index);
            const cos = Math.cos(p.rotation);
            const sin = Math.sin(p.rotation);
            const lx = attachment.x - p.centerX;
            const ly = attachment.y - p.centerY;
            this.#anchors[k * 2] = lx * cos - ly * sin;
            this.#anchors[k * 2 + 1] = lx * sin + ly * cos;
            this.#anchorBodies.push(p);
            this.#holders.add(p.index);
        }
    }

    /**
     * The colliders that the points may meet during the step (one `entitiesIn` around them): placed once, radius of a
     * point added; the segments of a chain one by one, those near the soft body only. The bodies the soft body hangs
     * from are left out (as two jointed bodies).
     */
    #gatherObstacles(e: number, engine: PhysicsEngine | null, dt: number, gravity: number, wind: number): void {
        this.#obstacleCount = 0;
        const world = this.#world;
        const s = world.fields(Soft);
        const mask = s.mask[e] as number;

        if (!engine || mask === 0) {
            return;
        }

        const pos = s.positions[e] as Float64Array;
        const vel = s.velocities[e] as Float64Array;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        let speed = 0;

        for (let i = 0; i < pos.length; i += 2) {
            const x = pos[i] as number;
            const y = pos[i + 1] as number;
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
            speed = Math.max(speed, Math.abs(vel[i] as number) + Math.abs(vel[i + 1] as number));
        }

        // as far as a point can go in the step, and its radius
        const reach = (speed + (gravity + (s.drag[e] as number) * wind) * dt) * dt + (s.radius[e] as number) + 1;
        const area = this.#area.set(minX - reach, minY - reach, maxX - minX + 2 * reach, maxY - minY + 2 * reach);
        this.#filter.mask = mask;
        const candidates = this.#candidates;
        candidates.length = 0;
        engine.entitiesIn(area, candidates, this.#filter);
        const layer = s.layer[e] as number;
        const c = world.fields(Collider);
        const b = world.fields(Body);
        const softFriction = s.friction[e] as number;
        const radius = s.radius[e] as number;

        for (const collider of candidates) {
            const index = collider.index;

            if (((c.mask[index] as number) & layer) === 0) {
                continue;
            }

            const owner = colliderBody(world, index, this.#frame);
            const bodyIndex = owner >= 0 ? owner : index;

            if (this.#holders.has(bodyIndex)) {
                continue;
            }

            const participant = this.#participant(bodyIndex);
            const asleep = owner >= 0 && b.sleeping[owner] === 1;

            if (asleep) {
                // a sleeping body is an obstacle: a rope that lies on it does not wake it
                participant.invMass = 0;
                participant.invInertia = 0;
            }

            const bodyFriction = owner >= 0 ? (b.friction[owner] as number) : softFriction;
            const friction = Math.sqrt(Math.max(softFriction * bodyFriction, 0));
            const outline = colliderOutline(world, index, this.#outline);
            const segments = chainSegmentCount(outline);

            if (segments === 0) {
                this.#addObstacle(outline.points, outline.count, outline.radius + radius, friction, participant);
                continue;
            }

            for (let k = 0; k < segments; k++) {
                const segment = chainSegment(outline, k, this.#segment);
                const p = segment.points;
                const ax = p[0] as number;
                const ay = p[1] as number;
                const bx = p[2] as number;
                const by = p[3] as number;

                if (
                    Math.max(ax, bx) < area.x
                    || Math.min(ax, bx) > area.x + area.width
                    || Math.max(ay, by) < area.y
                    || Math.min(ay, by) > area.y + area.height
                ) {
                    continue;
                }

                this.#addObstacle(p, 2, radius, friction, participant);
            }
        }
    }

    #addObstacle(points: Float64Array, count: number, radius: number, friction: number, body: Participant): void {
        let o = this.#obstacles[this.#obstacleCount];

        if (!o) {
            o = createObstacle(body);
            this.#obstacles.push(o);
        }

        this.#obstacleCount++;
        o.body = body;
        o.count = count;
        o.radius = radius;
        o.friction = friction;
        let kind = POLYGON;

        if (count === 1) {
            kind = ROUND;
        } else if (count === 2) {
            kind = CAPSULE;
        }

        o.kind = kind;

        if (o.points.length < count * 2) {
            o.points = new Float64Array(count * 2);
            o.normals = new Float64Array(count * 2);
        }

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        for (let i = 0; i < count; i++) {
            const x = points[i * 2] as number;
            const y = points[i * 2 + 1] as number;
            o.points[i * 2] = x;
            o.points[i * 2 + 1] = y;
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
        }

        if (kind === POLYGON) {
            for (let i = 0; i < count; i++) {
                const j = i + 1 < count ? i + 1 : 0;
                const ex = (o.points[j * 2] as number) - (o.points[i * 2] as number);
                const ey = (o.points[j * 2 + 1] as number) - (o.points[i * 2 + 1] as number);
                const length = Math.hypot(ex, ey) || 1;
                // outward normal of an anticlockwise edge
                o.normals[i * 2] = ey / length;
                o.normals[i * 2 + 1] = -ex / length;
            }
        }

        o.minX = minX - radius;
        o.minY = minY - radius;
        o.maxX = maxX + radius;
        o.maxY = maxY + radius;
    }

    /** Each held point is brought onto its anchor, and the body toward the point (rigid, both ways). */
    #solveAttachments(attachments: SoftAttachment[], pos: Float64Array, invMass: Float64Array): void {
        const anchors = this.#anchors;

        for (let k = 0; k < attachments.length; k++) {
            const p = this.#anchorBodies[k];

            if (!p) {
                continue;
            }

            const i = (attachments[k] as SoftAttachment).point;
            const lx = anchors[k * 2] as number;
            const ly = anchors[k * 2 + 1] as number;
            // the anchor where the body is during the substep
            const rx = lx * p.cos - ly * p.sin;
            const ry = lx * p.sin + ly * p.cos;
            const dx = p.cx + p.ox + rx - (pos[i * 2] as number);
            const dy = p.cy + p.oy + ry - (pos[i * 2 + 1] as number);
            const d = Math.sqrt(dx * dx + dy * dy);

            if (d < EPSILON) {
                continue;
            }

            this.#push(pos, invMass[i] as number, i, dx / d, dy / d, d, p, rx, ry);
        }
    }

    /**
     * Moves point i by `amount` along (nx, ny) relative to the body: shared by their inverse masses (the body's along
     * the normal at its arm r, from its center of mass).
     */
    #push(
        pos: Float64Array,
        w: number,
        i: number,
        nx: number,
        ny: number,
        amount: number,
        p: Participant,
        rx: number,
        ry: number,
    ): void {
        const arm = rx * ny - ry * nx;
        const bodyW = p.invMass + p.invInertia * arm * arm;
        const sum = w + bodyW;

        if (sum === 0) {
            return;
        }

        const lambda = amount / sum;
        pos[i * 2] = (pos[i * 2] as number) + w * lambda * nx;
        pos[i * 2 + 1] = (pos[i * 2 + 1] as number) + w * lambda * ny;

        if (bodyW > 0) {
            this.#moveBody(p, -lambda * nx, -lambda * ny, -lambda * arm);
        }
    }

    /** The points out of the colliders, then friction against their surface (moving with their body). */
    #collide(pos: Float64Array, start: Float64Array, invMass: Float64Array, n: number, h: number): void {
        const obstacles = this.#obstacles;

        for (let i = 0; i < n; i++) {
            const w = invMass[i] as number;

            if (w === 0) {
                continue;
            }

            for (let k = 0; k < this.#obstacleCount; k++) {
                const o = obstacles[k] as Obstacle;
                const p = o.body;
                let px = pos[i * 2] as number;
                let py = pos[i * 2 + 1] as number;
                let qx = start[i * 2] as number;
                let qy = start[i * 2 + 1] as number;

                const mapped = p.ox !== 0 || p.oy !== 0 || p.oTurn !== 0;

                if (mapped) {
                    // into the place where the outline was taken: the point from where the body is now, the start
                    // from where it was at the start of the substep
                    const ox = px - p.cx - p.ox;
                    const oy = py - p.cy - p.oy;
                    const sx = qx - p.cx - p.startOx;
                    const sy = qy - p.cy - p.startOy;
                    px = p.cx + p.cos * ox + p.sin * oy;
                    py = p.cy - p.sin * ox + p.cos * oy;
                    qx = p.cx + p.startCos * sx + p.startSin * sy;
                    qy = p.cy - p.startSin * sx + p.startCos * sy;
                }

                if (px < o.minX || px > o.maxX || py < o.minY || py > o.maxY) {
                    continue;
                }

                if (!this.#contact(o, px, py, qx, qy)) {
                    continue;
                }

                let nx = this.#normalX;
                let ny = this.#normalY;

                if (mapped) {
                    const x = nx;
                    nx = p.cos * x - p.sin * ny;
                    ny = p.sin * x + p.cos * ny;
                }

                const depth = this.#depth;
                const wx = pos[i * 2] as number;
                const wy = pos[i * 2 + 1] as number;
                const rx = wx - (p.cx + p.ox);
                const ry = wy - (p.cy + p.oy);
                this.#push(pos, w, i, nx, ny, depth, p, rx, ry);

                if (o.friction <= 0) {
                    continue;
                }

                // what the point slid along the surface during the substep, the surface's own motion taken out
                const spin = p.angular + p.dw;
                const surfaceX = p.vx + p.dvx - spin * ry;
                const surfaceY = p.vy + p.dvy + spin * rx;
                const moveX = (pos[i * 2] as number) - (start[i * 2] as number) - surfaceX * h;
                const moveY = (pos[i * 2 + 1] as number) - (start[i * 2 + 1] as number) - surfaceY * h;
                const along = moveX * nx + moveY * ny;
                const tx = moveX - along * nx;
                const ty = moveY - along * ny;
                const slide = Math.sqrt(tx * tx + ty * ty);

                if (slide < EPSILON) {
                    continue;
                }

                // static friction holds it, kinetic friction slows it (Coulomb, on the depth pushed out)
                const hold = Math.min(slide, o.friction * depth);
                this.#push(pos, w, i, -tx / slide, -ty / slide, hold, p, rx, ry);
            }
        }
    }

    /**
     * Whether point p (coming from q) is inside an obstacle: the way out (`#normalX`, `#normalY`) and how deep
     * (`#depth`). A point that crossed the core of a thin shape during the substep is sent back to the side it came
     * from.
     */
    #contact(o: Obstacle, px: number, py: number, qx: number, qy: number): boolean {
        const points = o.points;
        const r = o.radius;

        if (o.kind === ROUND) {
            const dx = px - (points[0] as number);
            const dy = py - (points[1] as number);
            const d2 = dx * dx + dy * dy;

            if (d2 >= r * r) {
                return false;
            }

            const d = Math.sqrt(d2);

            if (d < EPSILON) {
                return this.#outOf(qx - (points[0] as number), qy - (points[1] as number), r);
            }

            this.#normalX = dx / d;
            this.#normalY = dy / d;
            this.#depth = r - d;
            return true;
        }

        if (o.kind === CAPSULE) {
            return this.#capsule(points, r, px, py, qx, qy);
        }

        return this.#polygon(o, px, py, qx, qy);
    }

    /** Way out along (dx, dy) (or up when it is nothing), depth r: a point on the very center of a round shape. */
    #outOf(dx: number, dy: number, r: number): boolean {
        const d = Math.hypot(dx, dy);
        this.#normalX = d > EPSILON ? dx / d : 0;
        this.#normalY = d > EPSILON ? dy / d : 1;
        this.#depth = r;
        return true;
    }

    #capsule(points: Float64Array, r: number, px: number, py: number, qx: number, qy: number): boolean {
        const ax = points[0] as number;
        const ay = points[1] as number;
        const ex = (points[2] as number) - ax;
        const ey = (points[3] as number) - ay;
        const length2 = ex * ex + ey * ey;
        const length = Math.sqrt(length2);

        if (length < EPSILON) {
            const dx = px - ax;
            const dy = py - ay;
            const d = Math.hypot(dx, dy);

            if (d >= r) {
                return false;
            }

            return d < EPSILON ? this.#outOf(qx - ax, qy - ay, r) : this.#set(dx / d, dy / d, r - d);
        }

        // left normal of the core, the sides of the start and the end
        const nx = -ey / length;
        const ny = ex / length;
        const sideQ = (qx - ax) * nx + (qy - ay) * ny;
        const sideP = (px - ax) * nx + (py - ay) * ny;

        if (sideQ * sideP < 0) {
            // crossed the line of the core: through the core itself?
            const t = sideQ / (sideQ - sideP);
            const cx = qx + (px - qx) * t - ax;
            const cy = qy + (py - qy) * t - ay;
            const along = (cx * ex + cy * ey) / length2;

            if (along >= 0 && along <= 1) {
                const sign = sideQ > 0 ? 1 : -1;
                return this.#set(nx * sign, ny * sign, r + Math.abs(sideP));
            }
        }

        const along = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / length2));
        const dx = px - (ax + ex * along);
        const dy = py - (ay + ey * along);
        const d2 = dx * dx + dy * dy;

        if (d2 >= r * r) {
            return false;
        }

        const d = Math.sqrt(d2);

        if (d < EPSILON) {
            const sign = sideQ >= 0 ? 1 : -1;
            return this.#set(nx * sign, ny * sign, r);
        }

        return this.#set(dx / d, dy / d, r - d);
    }

    #polygon(o: Obstacle, px: number, py: number, qx: number, qy: number): boolean {
        const points = o.points;
        const normals = o.normals;
        const count = o.count;
        const r = o.radius;
        // the face the point is furthest out of, and the best one among those the start was in front of
        let best = -Infinity;
        let face = 0;
        let bestFront = -Infinity;
        let front = -1;

        for (let i = 0; i < count; i++) {
            const nx = normals[i * 2] as number;
            const ny = normals[i * 2 + 1] as number;
            const vx = points[i * 2] as number;
            const vy = points[i * 2 + 1] as number;
            const separation = (px - vx) * nx + (py - vy) * ny;

            if (separation > r) {
                return false;
            }

            if (separation > best) {
                best = separation;
                face = i;
            }

            if ((qx - vx) * nx + (qy - vy) * ny >= 0 && separation > bestFront) {
                bestFront = separation;
                front = i;
            }
        }

        if (best <= 0) {
            // inside the core: out through the face it came in by
            const exit = front >= 0 ? front : face;
            const separation = front >= 0 ? bestFront : best;
            return this.#set(normals[exit * 2] as number, normals[exit * 2 + 1] as number, r - separation);
        }

        // outside the core, inside the rounded edge: the closest point of the core
        let closest = Infinity;
        let cx = 0;
        let cy = 0;

        for (let i = 0; i < count; i++) {
            const j = i + 1 < count ? i + 1 : 0;
            const ax = points[i * 2] as number;
            const ay = points[i * 2 + 1] as number;
            const ex = (points[j * 2] as number) - ax;
            const ey = (points[j * 2 + 1] as number) - ay;
            const length2 = ex * ex + ey * ey || 1;
            const along = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / length2));
            const x = ax + ex * along;
            const y = ay + ey * along;
            const d2 = (px - x) ** 2 + (py - y) ** 2;

            if (d2 < closest) {
                closest = d2;
                cx = x;
                cy = y;
            }
        }

        if (closest >= r * r) {
            return false;
        }

        const d = Math.sqrt(closest);

        if (d < EPSILON) {
            return this.#set(normals[face * 2] as number, normals[face * 2 + 1] as number, r);
        }

        return this.#set((px - cx) / d, (py - cy) / d, r - d);
    }

    #set(nx: number, ny: number, depth: number): boolean {
        this.#normalX = nx;
        this.#normalY = ny;
        this.#depth = depth;
        return true;
    }

    /** The bodies the points moved: their new pose, and the velocity of that move added to theirs. */
    #moveBodies(): void {
        const world = this.#world;

        for (let k = 0; k < this.#participantCount; k++) {
            const p = this.#participants[k] as Participant;

            if (!p.moved) {
                continue;
            }

            const still = Math.abs(p.dx) < MOVE_EPSILON && Math.abs(p.dy) < MOVE_EPSILON;

            if (still && Math.abs(p.turn) < MOVE_EPSILON) {
                continue;
            }

            const index = p.index;
            const t = world.fields(Transform);
            const rotation = p.rotation + p.turn;
            const cos = Math.cos(rotation);
            const sin = Math.sin(rotation);
            t.x[index] = p.cx + p.dx - (p.centerX * cos - p.centerY * sin);
            t.y[index] = p.cy + p.dy - (p.centerX * sin + p.centerY * cos);
            t.rotation[index] = rotation;

            if (world.has(index, Velocity)) {
                const v = world.fields(Velocity);
                v.x[index] = (v.x[index] as number) + p.dvx;
                v.y[index] = (v.y[index] as number) + p.dvy;
                v.angular[index] = (v.angular[index] as number) + p.dw;
            }

            if (world.has(index, Body) && world.fields(Body).sleeping[index] === 1) {
                world.physics?.wake(index);
            }
        }
    }

    /** The entity sits in the middle of its points (what follows it, a camera, sees it move). */
    #follow(e: number, pos: Float64Array, n: number): void {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        for (let i = 0; i < n; i++) {
            const x = pos[i * 2] as number;
            const y = pos[i * 2 + 1] as number;
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
        }

        const t = this.#world.fields(Transform);
        t.x[e] = (minX + maxX) / 2;
        t.y[e] = (minY + maxY) / 2;
    }

    public destroy(): void {
        this.#remove();
    }
}

const solvers = new WeakMap<World, SoftSolver>();

/** @internal Adds the system of the soft bodies to a World (once). */
export function installSoft(world: World): void {
    if (!solvers.has(world)) {
        solvers.set(world, new SoftSolver(world));
    }
}

// a loaded World with soft bodies gets their system; registered with the component: only a program that uses it pays
registerAfterLoad((world: World): void => {
    if (world.query([Soft]).count > 0) {
        installSoft(world);
    }
});

/** The key under which the drawing of the soft bodies is named: a save writes `Shape.draw` by this name. */
const DRAW_KEY = "physics/soft";

/** What the drawing of a soft body keeps from frame to frame. */
interface DrawCache {
    vertices: Float64Array;
    indices: Uint16Array | Uint32Array | null;
    uvs: Float32Array | null;
    border: Float64Array | null;
}

/** By the links of a soft body: they stay while its positions change array at each step. */
const caches = new WeakMap<object, DrawCache>();

function cacheOf(world: World, e: number, positions: Float64Array): DrawCache {
    const s = world.fields(Soft);
    const key = s.links[e] ?? positions;
    let cache = caches.get(key);

    if (cache && cache.vertices.length === positions.length) {
        return cache;
    }

    cache = { vertices: new Float64Array(positions.length), indices: null, uvs: null, border: null };

    if (s.kind[e] === SoftKind.Cloth) {
        const columns = s.columns[e] as number;
        const rows = s.rows[e] as number;
        const cells = (columns - 1) * (rows - 1);
        const indices = positions.length / 2 > 65535 ? new Uint32Array(cells * 6) : new Uint16Array(cells * 6);
        const uvs = new Float32Array(positions.length);
        let k = 0;

        for (let row = 0; row < rows; row++) {
            for (let column = 0; column < columns; column++) {
                const i = row * columns + column;
                uvs[i * 2] = column / (columns - 1);
                uvs[i * 2 + 1] = row / (rows - 1);

                if (row < rows - 1 && column < columns - 1) {
                    indices[k++] = i;
                    indices[k++] = i + 1;
                    indices[k++] = i + columns;
                    indices[k++] = i + 1;
                    indices[k++] = i + columns + 1;
                    indices[k++] = i + columns;
                }
            }
        }

        cache.indices = indices;
        cache.uvs = uvs;
        cache.border = new Float64Array((2 * (columns + rows) - 4) * 2);
    }

    caches.set(key, cache);
    return cache;
}

/** The outline of a cloth, point after point around it (clockwise from the top left). */
function writeBorder(vertices: Float64Array, columns: number, rows: number, out: Float64Array): void {
    let k = 0;

    const add = (i: number): void => {
        out[k++] = vertices[i * 2] as number;
        out[k++] = vertices[i * 2 + 1] as number;
    };

    for (let column = 0; column < columns; column++) {
        add(column);
    }

    for (let row = 1; row < rows; row++) {
        add(row * columns + columns - 1);
    }

    for (let column = columns - 2; column >= 0; column--) {
        add((rows - 1) * columns + column);
    }

    for (let row = rows - 2; row > 0; row--) {
        add(row * columns);
    }
}

/**
 * The `Shape.draw` of a soft body: its points, between the last two steps, in the space of the world (the transform
 * the World drew the entity with undone). A rope: a line of the stroke; a cloth: a mesh of the fill or the picture.
 */
export function drawSoft(g: Graphics, entity: Entity, alpha: number): void {
    const world = entity.world;
    const e = entity.index;

    if (!world.has(e, Soft)) {
        return;
    }

    const s = world.fields(Soft);
    const positions = s.positions[e];

    if (!positions) {
        return;
    }

    const previous = s.previous[e] ?? positions;
    const cache = cacheOf(world, e, positions);
    const vertices = cache.vertices;
    const smooth = previous.length === positions.length;

    for (let i = 0; i < positions.length; i++) {
        const now = positions[i] as number;
        const before = smooth ? (previous[i] as number) : now;
        vertices[i] = before + (now - before) * alpha;
    }

    const t = world.fields(Transform);
    const px = t.prevX[e] as number;
    const py = t.prevY[e] as number;
    const pr = t.prevRotation[e] as number;
    const x = px + ((t.x[e] as number) - px) * alpha;
    const y = py + ((t.y[e] as number) - py) * alpha;
    const angle = pr + ((t.rotation[e] as number) - pr) * alpha;
    g.rotate(-angle).translate(-x, -y);
    const shape = world.fields(Shape);
    const fill = shape.fill[e];
    const stroke = shape.stroke[e];
    const lineWidth = shape.lineWidth[e] as number;

    if (s.kind[e] === SoftKind.Rope) {
        if (stroke !== undefined) {
            g.noFill().stroke(stroke).strokeWeight(lineWidth).lineCap("round").lineJoin("round").polyline(vertices);
        }

        return;
    }

    const image = s.image[e];
    const indices = cache.indices as Uint16Array | Uint32Array;

    if (image !== undefined) {
        g.mesh({ vertices, indices, uvs: cache.uvs as Float32Array, image });
    } else if (fill !== undefined) {
        g.noStroke().fill(fill).mesh({ vertices, indices });
    }

    if (stroke !== undefined && cache.border) {
        writeBorder(vertices, s.columns[e] as number, s.rows[e] as number, cache.border);
        g.noFill().stroke(stroke).strokeWeight(lineWidth).lineJoin("round").polygon(cache.border);
    }
}

// with the component: a page that only copies the soft bodies of a simulation in a worker (`components: [Soft]`)
// knows how to draw them
registerRef(DRAW_KEY, drawSoft);

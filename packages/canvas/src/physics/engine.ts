/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Rect, type RectLike } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import { Vec2 } from "../core/geometry/vec2";
import type { Graphics } from "../render/graphics";
import type { Camera } from "../sketch/camera";
import { Body, BodyType, Collider, ColliderKind, Transform, Velocity } from "../world/builtins";
import type { Columns } from "../world/component";
import type { Entity } from "../world/entity";
import type {
    ClosestPointOptions,
    ContactView,
    EntityContact,
    PhysicsDebug,
    PhysicsEngine,
    PhysicsEngineOptions,
    PhysicsEvents,
    PhysicsFeatures,
    PhysicsHooks,
    PhysicsSettings,
    PhysicsSnapshot,
    PhysicsStats,
    Placement,
    PointProjection,
    QueryFilter,
    RaycastHit,
    RaycastOptions,
    ShapeGeometry,
} from "../world/physics-engine";
import { ColliderQueries } from "../world/physics-queries";
import {
    applyCommonSettings,
    BoundsWalls,
    CollisionDispatcher,
    commonSettings,
    createContactView,
    createImpulseData,
    debugDefaults,
    drawPhysicsDebug,
    integratePoints,
} from "../world/physics-shared";
import type { Query } from "../world/query";
import type { World } from "../world/world";
import {
    boxPolygon,
    collideCircles,
    collidePolygonAndCircle,
    collidePolygons,
    createManifold,
    createPolygon,
} from "./narrowphase";
import { Contacts, type ContactsState } from "./pairs";
import {
    ALPHA,
    ANGULAR_DAMPING,
    AX,
    AY,
    accelerate,
    CS,
    DAMPING,
    INV_INERTIA,
    INV_MASS,
    integrate,
    MAX_POINTS,
    prepareConstraint,
    QC,
    QS,
    restitute,
    type SolveSettings,
    STRIDE,
    solveContacts,
    storeImpulses,
    TURN,
    VX,
    VY,
    W,
    warmStart,
    X,
    Y,
} from "./solver";

/** Settings of {@link createPhysics}: the common ones of every engine, and those of the built-in solver. */
export interface PhysicsOptions extends PhysicsEngineOptions {
    /**
     * Substeps of the solver in a step: the bodies move between them, so that each pass sees the
     * separations it left. More is stiffer, for tall stacks and heavy loads. Default 4.
     */
    substeps?: number;
    /** Broadphase grid cell, in units; `'auto'` (default) follows the average collider size. */
    cellSize?: number | "auto";
    /**
     * Tolerance of the contacts, in units: bodies closer than 4 × slop already get a contact (resting ones never
     * lose it), and a box keeps its reference face while the other one is not better by 0.1 × slop. Default 0.05.
     */
    slop?: number;
    /**
     * Stiffness of the contacts, as the frequency of the spring that pushes overlapping bodies
     * apart, capped at a quarter of the substep rate: 60 at 60 steps/s and 4 substeps. Higher is
     * stiffer: less sinking under heavy loads. Default 60.
     */
    contactHertz?: number;
    /** Damping ratio of that spring: above 1, it pushes without bouncing. Default 10. */
    contactDamping?: number;
    /** Fastest speed at which overlapping bodies are pushed apart, units/s. Default 300. */
    pushSpeed?: number;
}

/** The common statistics, plus those of the built-in solver. */
export interface BuiltinPhysicsStats extends PhysicsStats {
    /** Pairs whose boxes overlap (broadphase). */
    candidates: number;
    /** Groups of bodies solved together (0 until the bodies sleep by islands). */
    islands: number;
}

/** The settings of the built-in engine, by key of `toJSON()` / `configure()`. */
const OWN_SETTINGS = ["substeps", "cellSize", "slop", "contactHertz", "contactDamping", "pushSpeed"] as const;

/** What the built-in engine supports, today. */
const FEATURES: PhysicsFeatures = {
    rotation: true,
    shapes: ["circle", "box"],
    compound: false,
    sleeping: false,
    ccd: false,
    joints: [],
    breakableJoints: false,
    snapshots: true,
    determinism: "local",
    sensorContacts: "exact",
    impulses: true,
    oneWay: false,
    hooks: false,
    tangentSpeed: false,
    layerBits: 32,
};

/** Exact state of the built-in engine, in a snapshot. */
interface BuiltinState {
    contacts: ContactsState;
    silent: boolean;
}

/** A collider over more grid cells than this is tested against every other one. */
const MAX_CELLS = 64;
/** Below this approach speed (units/s), contacts do not bounce: resting bodies stay put. */
const BOUNCE_THRESHOLD = 30;
/** Gap under which two colliders count as touching (events, contactsOf). */
const TOUCH = 0.01;

// a collider's record: its shape placed in the world at the start of the step
const GS = 12;
/** Center of the shape. */
const G_X = 0;
const G_Y = 1;
/** Rotation of the shape (the body's plus the collider's angle). */
const G_COS = 2;
const G_SIN = 3;
/** Half sizes; both the radius for a circle. */
const G_HW = 4;
const G_HH = 5;
const G_CIRCLE = 6;
const G_SENSOR = 7;
const G_LAYER = 8;
const G_MASK = 9;
/** Furthest a point of the shape moves when the body turns by one radian (its distance to the center of mass). */
const G_REACH = 10;

function hash(cx: number, cy: number): number {
    const mixed = Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663);
    return mixed >>> 0;
}

/**
 * The built-in physics engine of a {@link World}: circles and boxes that turn with their bodies (inertia, torque,
 * `lockRotation`). Each step, in the world's `physics` phase: a broadphase on a sorted uniform grid and the
 * narrowphase (manifolds of one or two points, boxes by SAT and clipping), with speculative contacts for the bodies
 * about to meet (nothing goes through a wall, however fast); then Box2D v3's soft step solver (sequential impulses on
 * soft contacts over substeps, angular terms included, warm started point by point, friction and a relax pass), and
 * the bounces. Collision events follow. Implements {@link PhysicsEngine}; created by {@link createPhysics}.
 */
export class Physics implements PhysicsEngine {
    public readonly world: World;
    public readonly kind = "builtin";
    public readonly features: PhysicsFeatures = FEATURES;
    public readonly gravity: Vec2;
    public substeps: number;
    public cellSize: number | "auto";
    /** Walls around this area, or `null`. */
    public bounds: Rect | null;
    public slop: number;
    public contactHertz: number;
    public contactDamping: number;
    public pushSpeed: number;
    public readonly debug: PhysicsDebug;
    public readonly stats: BuiltinPhysicsStats = {
        bodies: 0,
        colliders: 0,
        contacts: 0,
        sleeping: 0,
        time: 0,
        candidates: 0,
        islands: 0,
    };
    public hooks: PhysicsHooks = {};

    readonly #bodies: Query;
    readonly #colliders: Query;
    readonly #points: Query;
    readonly #events: CollisionDispatcher;
    readonly #queries: ColliderQueries;
    readonly #walls: BoundsWalls;
    readonly #undo: (() => void)[] = [];
    readonly #view = createContactView();
    readonly #impulse = createImpulseData();
    /** Resting bodies fall asleep (setting `sleep`, once the engine has `features.sleeping`). */
    #sleep: boolean;
    /** After `reset()`: the next step takes the touching pairs as already touching. */
    #silent = false;

    #contacts = new Contacts();
    #previous = new Contacts();

    // per step, by dense index in the collider list
    #entity = new Uint32Array(64);
    #minX = new Float64Array(64);
    #minY = new Float64Array(64);
    #maxX = new Float64Array(64);
    #maxY = new Float64Array(64);
    #isBig = new Uint8Array(64);
    /** Records of the bodies (`STRIDE` numbers): center of mass, velocities, inverse masses, accelerations, turn. */
    #s = new Float64Array(64 * STRIDE);
    /** Records of the shapes (`GS` numbers): center, rotation, half sizes, circle, sensor, layer, mask, reach. */
    #g = new Float64Array(64 * GS);
    /** Body type of the records. */
    #type = new Uint8Array(64);
    /** Colliders in the records this step. */
    #n = 0;
    /** Constraints of the solver, CS numbers each, and their count. */
    #k = new Float64Array(64 * CS);
    #m = 0;
    /** Bias rate, mass scale and impulse scale of the soft contacts: between moving bodies, then with a static one. */
    readonly #soft = new Float64Array(6);
    readonly #solve: SolveSettings = { h: 1 / 240, bias: true, push: 300, soft: this.#soft };
    readonly #manifold = createManifold();
    readonly #polygonA = createPolygon();
    readonly #polygonB = createPolygon();
    #big: number[] = [];
    // grid: the entries (collider, cell) sorted by bucket; a bucket's entries end at start[bucket]
    #cx0 = new Int32Array(64);
    #cy0 = new Int32Array(64);
    #cx1 = new Int32Array(64);
    #cy1 = new Int32Array(64);
    #start = new Int32Array(64);
    #item = new Int32Array(256);
    #itemX = new Int32Array(256);
    #itemY = new Int32Array(256);
    #cell = 64;
    /** Duration of the current step. */
    #h = 1 / 60;
    /** Speculative distance: pairs closer than this get a contact, even at rest. */
    #margin = 0.2;
    // the world's columns: the objects stay valid, their arrays are replaced when the world grows
    readonly #t: Columns<typeof Transform.schema>;
    readonly #v: Columns<typeof Velocity.schema>;
    readonly #b: Columns<typeof Body.schema>;
    readonly #c: Columns<typeof Collider.schema>;

    public constructor(world: World, options: PhysicsOptions = {}) {
        this.world = world;
        this.#undo.push(world.attachPhysics(this));
        this.gravity = new Vec2(options.gravity?.x ?? 0, options.gravity?.y ?? 0);
        this.substeps = options.substeps ?? 4;
        this.cellSize = options.cellSize ?? "auto";
        this.bounds = options.bounds
            ? new Rect(options.bounds.x, options.bounds.y, options.bounds.width, options.bounds.height)
            : null;
        this.#sleep = options.sleep ?? true;
        this.slop = options.slop ?? 0.05;
        this.contactHertz = options.contactHertz ?? 60;
        this.contactDamping = options.contactDamping ?? 10;
        this.pushSpeed = options.pushSpeed ?? 300;
        this.debug = debugDefaults(options.debug);

        this.#t = world.fields(Transform);
        this.#v = world.fields(Velocity);
        this.#b = world.fields(Body);
        this.#c = world.fields(Collider);
        this.#bodies = world.query([Transform, Velocity, Body]);
        this.#colliders = world.query([Transform, Velocity, Body, Collider]);
        this.#points = world.query([Transform, Velocity, Body], { none: [Collider] });
        this.#events = new CollisionDispatcher(world);
        this.#queries = new ColliderQueries(world, this.#colliders);
        this.#walls = new BoundsWalls(world);
        this.#undo.push(world.addSystem(dt => this.step(dt), { phase: "physics" }));
        this.#undo.push(
            world.addDebugOverlay({
                info: () => [`physics: ${this.stats.contacts} contacts · ${this.stats.time.toFixed(2)} ms`],
                draw: (g: Graphics, camera: Camera): void => drawPhysicsDebug(g, camera, this, this.#colliders),
            }),
        );
    }

    /** Listens to an event of every collider; returns a function that stops listening. */
    public on<K extends keyof PhysicsEvents>(event: K, listener: PhysicsEvents[K]): () => void {
        return this.#events.on(event, listener);
    }

    /** The contacts of an entity at the last step (the normal goes from it to the other one). */
    public contactsOf(entity: Entity | number, out: EntityContact[] = []): EntityContact[] {
        const index = typeof entity === "number" ? entity : entity.index;
        const c = this.#contacts;

        for (let k = 0; k < c.count; k++) {
            const a = c.a[k] as number;
            const b = c.b[k] as number;

            if ((a !== index && b !== index) || !this.#touching(c, k)) {
                continue;
            }

            const other = a === index ? b : a;

            if (!this.world.isAlive(other) || !this.world.isAlive(index)) {
                continue;
            }

            const sign = a === index ? 1 : -1;
            // + 0 turns -0 into 0
            const normalX = (c.nx[k] as number) * sign + 0;
            const normalY = (c.ny[k] as number) * sign + 0;
            const self = this.world.entity(index);
            const otherEntity = this.world.entity(other);
            out.push({
                other: otherEntity,
                normalX,
                normalY,
                depth: this.#depth(c, k),
                pointX: c.px[k] as number,
                pointY: c.py[k] as number,
                body: self,
                otherBody: otherEntity,
                normalImpulse: c.normalTotal[k] as number,
                tangentImpulse: c.tangentTotal[k] as number,
                maxNormalImpulse: c.normalPeak[k] as number,
            });
        }

        return out;
    }

    public forEachContact(visit: (contact: ContactView) => void): void {
        const c = this.#contacts;
        const view = this.#view;

        for (let k = 0; k < c.count; k++) {
            const a = c.a[k] as number;
            const b = c.b[k] as number;

            if (!this.#touching(c, k) || !this.world.isAlive(a) || !this.world.isAlive(b)) {
                continue;
            }

            view.a = a;
            view.b = b;
            view.x = c.px[k] as number;
            view.y = c.py[k] as number;
            view.normalX = c.nx[k] as number;
            view.normalY = c.ny[k] as number;
            view.depth = this.#depth(c, k);
            view.sensor = c.sensor[k] === 1;
            view.pointCount = c.points[k] as number;
            view.normalImpulse = c.normalTotal[k] as number;
            view.tangentImpulse = c.tangentTotal[k] as number;
            view.maxNormalImpulse = c.normalPeak[k] as number;
            visit(view);
        }
    }

    public entitiesAt(x: number, y: number, out: Entity[] = [], filter?: QueryFilter): Entity[] {
        return this.#queries.entitiesAt(x, y, out, filter);
    }

    public entitiesIn(area: RectLike, out: Entity[] = [], filter?: QueryFilter): Entity[] {
        return this.#queries.entitiesIn(area, out, filter);
    }

    public overlap(shape: ShapeGeometry, at: Placement, out: Entity[] = [], filter?: QueryFilter): Entity[] {
        return this.#queries.overlap(shape, at, out, filter);
    }

    public raycast(from: Vec2Like, to: Vec2Like, options?: RaycastOptions, out?: RaycastHit): RaycastHit | null {
        return this.#queries.raycast(from, to, options, out);
    }

    public raycastAll(from: Vec2Like, to: Vec2Like, options?: RaycastOptions, out?: RaycastHit[]): RaycastHit[] {
        return this.#queries.raycastAll(from, to, options, out);
    }

    public shapeCast(
        shape: ShapeGeometry,
        at: Placement,
        to: Vec2Like,
        options?: RaycastOptions,
        out?: RaycastHit,
    ): RaycastHit | null {
        return this.#queries.shapeCast(shape, at, to, options, out);
    }

    public closestPoint(
        x: number,
        y: number,
        options?: ClosestPointOptions,
        out?: PointProjection,
    ): PointProjection | null {
        return this.#queries.closestPoint(x, y, options, out);
    }

    /** Does nothing until the engine has sleeping (`features.sleeping`). */
    public wake(_entity: Entity | number): void {}

    /** Does nothing until the engine has sleeping (`features.sleeping`). */
    public sleep(_entity: Entity | number): void {}

    public reset(): void {
        this.#contacts.clear();
        this.#previous.clear();
        this.#silent = true;
    }

    public toJSON(): PhysicsSettings {
        const own: Record<string, unknown> = {};

        for (const key of OWN_SETTINGS) {
            own[key] = this[key];
        }

        return commonSettings(this, this.#sleep, own);
    }

    public configure(settings: Partial<PhysicsSettings>): void {
        const own = applyCommonSettings(this, settings);

        if (typeof settings.sleep === "boolean") {
            this.#sleep = settings.sleep;
        }

        if (!own) {
            return;
        }

        const values = settings as Record<string, unknown>;

        for (const key of OWN_SETTINGS) {
            const value = values[key];

            if (typeof value === "number" || (key === "cellSize" && value === "auto")) {
                (this as Record<string, unknown>)[key] = value;
            }
        }
    }

    public snapshot(): PhysicsSnapshot {
        const data: BuiltinState = { contacts: this.#contacts.save(), silent: this.#silent };
        return { engine: this.kind, data };
    }

    public restore(state: PhysicsSnapshot): void {
        if (state.engine !== this.kind) {
            throw new Error(`Physics.restore: a snapshot of the "${state.engine}" engine, not of "${this.kind}"`);
        }

        const data = state.data as BuiltinState;
        this.#previous.clear();
        this.#contacts.load(data.contacts);
        this.#silent = data.silent;
    }

    /** Removes the physics from its world: its system, its debug overlay and its walls. */
    public destroy(): void {
        for (const undo of this.#undo.splice(0)) {
            undo();
        }

        this.#walls.destroy();
    }

    /** One step; run by the world in its `physics` phase. */
    public step(dt: number): void {
        if (dt <= 0) {
            return;
        }

        const start = performance.now();
        this.#walls.update(this.bounds);
        this.#h = dt;
        this.#broadphase();
        this.#prepare();
        // soft step: per substep, gravity, warm start, the solve with the push, the motion, then
        // a relax pass without it
        const substeps = Math.max(1, Math.round(this.substeps));
        const h = dt / substeps;
        const q = this.#k;
        const records = this.#s;
        const constraints = this.#m;
        const solve = this.#solve;
        this.#soften(h);
        solve.h = h;
        solve.push = this.pushSpeed;

        for (let i = 0; i < substeps; i++) {
            accelerate(records, this.#type, this.#n, h);
            warmStart(q, constraints, records);
            solve.bias = true;
            solveContacts(q, constraints, records, solve);
            integrate(records, this.#type, this.#n, h);
            solve.bias = false;
            solveContacts(q, constraints, records, solve);
        }

        restitute(q, constraints, records, BOUNCE_THRESHOLD);
        storeImpulses(q, constraints, this.#contacts);
        this.#scatter();
        integratePoints(this.world, this.#points, this.gravity, this.bounds, dt);
        this.#fireEvents();
        let touching = 0;

        for (let k = 0; k < this.#contacts.count; k++) {
            if (this.#touching(this.#contacts, k)) {
                touching++;
            }
        }

        this.stats.bodies = this.#bodies.count;
        this.stats.contacts = touching;
        this.stats.time = performance.now() - start;
    }

    /** Grid cell used by the last broadphase, in units. */
    public get lastCellSize(): number {
        return this.#cell;
    }

    // ── steps ────────────────────────────────────────────────────────────

    /**
     * Copies the state of the colliders into the step's records, then builds a grid over their boxes
     * and runs the narrowphase on the overlapping pairs. A record is two cache lines, in the order of
     * the collider list: the solver then reads one place per body instead of a column per field.
     */
    #broadphase(): void {
        const t = this.#t;
        const c = this.#c;
        const v = this.#v;
        const b = this.#b;
        const h = this.#h;
        const query = this.#colliders;
        const n = query.count;
        this.#reserve(n);
        const ents = this.#entity;
        const s = this.#s;
        const g = this.#g;
        const types = this.#type;
        const gx = this.gravity.x;
        const gy = this.gravity.y;
        const sub = h / this.substeps;
        // the boxes grow by half the speculative distance on each side: pairs that close overlap
        this.#margin = Math.max(4 * this.slop, TOUCH);
        const pad = this.#margin / 2;
        const minX = this.#minX;
        const minY = this.#minY;
        const maxX = this.#maxX;
        const maxY = this.#maxY;

        let n2 = 0;
        let extent = 0;
        // the area of the moving colliders: every pair has one, the rest of a static one is no use
        let dMinX = Infinity;
        let dMinY = Infinity;
        let dMaxX = -Infinity;
        let dMaxY = -Infinity;

        for (let i = 0; i < n; i++) {
            const e = query.entities[i] as number;

            if (!this.world.isAlive(e)) {
                continue;
            }

            const type = b.type[e] as number;
            const moving = type !== BodyType.Static;
            const circle = c.kind[e] === ColliderKind.Circle;
            const hw = circle ? (c.radius[e] as number) : (c.width[e] as number) / 2;
            const hh = circle ? (c.radius[e] as number) : (c.height[e] as number) / 2;
            const ox = c.offsetX[e] as number;
            const oy = c.offsetY[e] as number;
            const lx = b.centerX[e] as number;
            const ly = b.centerY[e] as number;
            const turn = t.rotation[e] as number;
            const angle = c.angle[e] as number;
            let cos = 1;
            let sin = 0;

            // a circle on its center of mass looks the same at any angle: no trigonometry for the balls
            if (turn !== 0 && !(circle && ox === 0 && oy === 0 && lx === 0 && ly === 0)) {
                cos = Math.cos(turn);
                sin = Math.sin(turn);
            }

            const px = t.x[e] as number;
            const py = t.y[e] as number;
            const centerX = px + lx * cos - ly * sin;
            const centerY = py + lx * sin + ly * cos;
            const shapeX = px + ox * cos - oy * sin;
            const shapeY = py + ox * sin + oy * cos;
            let shapeCos = cos;
            let shapeSin = sin;

            if (angle !== 0) {
                shapeCos = Math.cos(turn + angle);
                shapeSin = Math.sin(turn + angle);
            }

            const locked = type === BodyType.Dynamic && b.lockRotation[e] === 1;
            const vx = moving ? (v.x[e] as number) : 0;
            const vy = moving ? (v.y[e] as number) : 0;
            const w = moving && !locked ? (v.angular[e] as number) : 0;
            const inv = b.invMass[e] as number;
            const invInertia = b.invInertia[e] as number;
            const o = n2 * STRIDE;
            s[o + X] = centerX;
            s[o + Y] = centerY;
            s[o + VX] = vx;
            s[o + VY] = vy;
            s[o + W] = w;
            s[o + INV_MASS] = inv;
            s[o + INV_INERTIA] = invInertia;
            s[o + QC] = 1;
            s[o + QS] = 0;
            s[o + TURN] = 0;
            let ax = 0;
            let ay = 0;
            let alpha = 0;
            let damping = 1;
            let angularDamping = 1;

            if (type === BodyType.Dynamic) {
                const scale = b.gravityScale[e] as number;
                ax = gx * scale + (b.forceX[e] as number) * inv;
                ay = gy * scale + (b.forceY[e] as number) * inv;
                alpha = (b.torque[e] as number) * invInertia;
                damping = 1 / (1 + sub * (b.damping[e] as number));
                angularDamping = 1 / (1 + sub * (b.angularDamping[e] as number));
                b.forceX[e] = 0;
                b.forceY[e] = 0;
                b.torque[e] = 0;
            }

            s[o + AX] = ax;
            s[o + AY] = ay;
            s[o + ALPHA] = alpha;
            s[o + DAMPING] = damping;
            s[o + ANGULAR_DAMPING] = angularDamping;
            types[n2] = type;
            // the farthest a point of the shape is from the center of mass
            // (Math.hypot is much slower than a square root, and these never overflow)
            const armX = shapeX - centerX;
            const armY = shapeY - centerY;
            const arm = Math.sqrt(armX * armX + armY * armY);
            const reach = circle ? arm : arm + Math.sqrt(hw * hw + hh * hh);
            const og = n2 * GS;
            g[og + G_X] = shapeX;
            g[og + G_Y] = shapeY;
            g[og + G_COS] = shapeCos;
            g[og + G_SIN] = shapeSin;
            g[og + G_HW] = hw;
            g[og + G_HH] = hh;
            g[og + G_CIRCLE] = circle ? 1 : 0;
            g[og + G_SENSOR] = c.sensor[e] as number;
            g[og + G_LAYER] = c.layer[e] as number;
            g[og + G_MASK] = c.mask[e] as number;
            g[og + G_REACH] = reach;
            ents[n2] = e;
            // half sizes of the box around the turned shape
            const ex = circle ? hw : Math.abs(shapeCos) * hw + Math.abs(shapeSin) * hh;
            const ey = circle ? hw : Math.abs(shapeSin) * hw + Math.abs(shapeCos) * hh;
            // swept box: it covers the move of this step, and how far the shape may turn, for the speculative contacts
            const dx = (vx + ax * h) * h;
            const dy = (vy + ay * h) * h;
            const spin = Math.min(Math.abs(w) * h, Math.PI) * reach;
            minX[n2] = shapeX - ex - pad - spin + Math.min(dx, 0);
            minY[n2] = shapeY - ey - pad - spin + Math.min(dy, 0);
            maxX[n2] = shapeX + ex + pad + spin + Math.max(dx, 0);
            maxY[n2] = shapeY + ey + pad + spin + Math.max(dy, 0);
            extent += Math.max(ex, ey) * 2;

            if (moving) {
                dMinX = Math.min(dMinX, minX[n2] as number);
                dMinY = Math.min(dMinY, minY[n2] as number);
                dMaxX = Math.max(dMaxX, maxX[n2] as number);
                dMaxY = Math.max(dMaxY, maxY[n2] as number);
            }

            n2++;
        }

        this.#n = n2;
        this.stats.colliders = n2;

        const swap = this.#previous;
        this.#previous = this.#contacts;
        this.#contacts = swap;
        this.#contacts.clear();
        this.stats.candidates = 0;

        if (n2 < 2 || dMinX > dMaxX) {
            return;
        }

        const averageSize = extent / n2;
        const autoCell = Math.max(4, averageSize * 2);
        const cell = this.cellSize === "auto" ? autoCell : this.cellSize;
        this.#cell = cell;
        const inv = 1 / cell;
        const gx0 = Math.floor(dMinX * inv);
        const gy0 = Math.floor(dMinY * inv);
        const gx1 = Math.floor(dMaxX * inv);
        const gy1 = Math.floor(dMaxY * inv);

        // the cells of each collider, clipped to the area; one over more cells than there are
        // colliders is cheaper to test against each of them
        let entries = 0;
        const big = this.#big;
        const isBig = this.#isBig;
        const cx0s = this.#cx0;
        const cy0s = this.#cy0;
        const cx1s = this.#cx1;
        const cy1s = this.#cy1;
        big.length = 0;
        const most = Math.max(MAX_CELLS, n2);

        for (let k = 0; k < n2; k++) {
            const cx0 = Math.max(Math.floor((minX[k] as number) * inv), gx0);
            const cy0 = Math.max(Math.floor((minY[k] as number) * inv), gy0);
            const cx1 = Math.min(Math.floor((maxX[k] as number) * inv), gx1);
            const cy1 = Math.min(Math.floor((maxY[k] as number) * inv), gy1);
            cx0s[k] = cx0;
            cy0s[k] = cy0;
            cx1s[k] = cx1;
            cy1s[k] = cy1;
            const cells = (cx1 - cx0 + 1) * (cy1 - cy0 + 1);

            if (cx1 < cx0 || cy1 < cy0) {
                isBig[k] = 2; // out of the area: no pair
            } else if (cells > most) {
                isBig[k] = 1;
                big.push(k);
            } else {
                isBig[k] = 0;
                entries += cells;
            }
        }

        // buckets: the cells themselves when the area is small enough, else a hash of them
        const columns = gx1 - gx0 + 1;
        const area = columns * (gy1 - gy0 + 1);
        let buckets = 64;

        while (buckets < entries * 2) {
            buckets *= 2;
        }

        const dense = area <= buckets * 2;

        if (dense) {
            buckets = area;
        }

        const hashMask = buckets - 1;

        if (this.#start.length < buckets + 1) {
            const size = 2 ** Math.ceil(Math.log2(buckets + 1));
            this.#start = new Int32Array(size);
        }

        if (this.#item.length < entries) {
            const length = 2 ** Math.ceil(Math.log2(entries));
            this.#item = new Int32Array(length);
            this.#itemX = new Int32Array(length);
            this.#itemY = new Int32Array(length);
        }

        const start = this.#start;
        const item = this.#item;
        const itemX = this.#itemX;
        const itemY = this.#itemY;

        // counting sort of the entries by bucket: the colliders of a cell end up side by side
        start.fill(0, 0, buckets + 1);

        for (let k = 0; k < n2; k++) {
            if (isBig[k]) {
                continue;
            }

            for (let cy = cy0s[k] as number; cy <= (cy1s[k] as number); cy++) {
                for (let cx = cx0s[k] as number; cx <= (cx1s[k] as number); cx++) {
                    let at: number;

                    if (dense) {
                        at = cx - gx0 + (cy - gy0) * columns;
                    } else {
                        at = hash(cx, cy) & hashMask;
                    }

                    start[at + 1] = (start[at + 1] as number) + 1;
                }
            }
        }

        for (let at = 0; at < buckets; at++) {
            start[at + 1] = (start[at + 1] as number) + (start[at] as number);
        }

        for (let k = 0; k < n2; k++) {
            if (isBig[k]) {
                continue;
            }

            for (let cy = cy0s[k] as number; cy <= (cy1s[k] as number); cy++) {
                for (let cx = cx0s[k] as number; cx <= (cx1s[k] as number); cx++) {
                    let at: number;

                    if (dense) {
                        at = cx - gx0 + (cy - gy0) * columns;
                    } else {
                        at = hash(cx, cy) & hashMask;
                    }

                    const slot = start[at] as number;
                    start[at] = slot + 1;
                    item[slot] = k;
                    itemX[slot] = cx;
                    itemY[slot] = cy;
                }
            }
        }
        // start[at] is now the end of the bucket at, and the start of the next one

        // the pairs of each cell, each tested once: in the first cell the two colliders share
        let from = 0;

        for (let at = 0; at < buckets; at++) {
            const to = start[at] as number;

            for (let p = from; p < to - 1; p++) {
                const j = item[p] as number;
                const cx = itemX[p] as number;
                const cy = itemY[p] as number;
                const jx = cx0s[j] as number;
                const jy = cy0s[j] as number;

                for (let q = p + 1; q < to; q++) {
                    if (!dense && (itemX[q] !== cx || itemY[q] !== cy)) {
                        continue;
                    }

                    const k = item[q] as number;

                    if (Math.max(jx, cx0s[k] as number) !== cx || Math.max(jy, cy0s[k] as number) !== cy) {
                        continue;
                    }

                    this.#test(j, k);
                }
            }

            from = to;
        }

        for (const k of big) {
            for (let j = 0; j < n2; j++) {
                if (j !== k && (isBig[j] === 0 || (isBig[j] === 1 && j < k))) {
                    this.#test(j, k);
                }
            }
        }
    }

    /** Tests a pair of colliders (by record) and records its manifold. */
    #test(i: number, j: number): void {
        if (
            (this.#maxX[i] as number) < (this.#minX[j] as number)
            || (this.#maxX[j] as number) < (this.#minX[i] as number)
            || (this.#maxY[i] as number) < (this.#minY[j] as number)
            || (this.#maxY[j] as number) < (this.#minY[i] as number)
        ) {
            return;
        }

        const s = this.#s;
        const g = this.#g;
        const typeA = this.#type[i] as number;
        const typeB = this.#type[j] as number;
        let ga = i * GS;
        let gb = j * GS;

        if (typeA !== BodyType.Dynamic && typeB !== BodyType.Dynamic) {
            // only a sensor touched by a kinematic body still counts
            if ((!g[ga + G_SENSOR] && !g[gb + G_SENSOR]) || (typeA === BodyType.Static && typeB === BodyType.Static)) {
                return;
            }
        }

        if (
            !((g[ga + G_LAYER] as number) & (g[gb + G_MASK] as number))
            || !((g[gb + G_LAYER] as number) & (g[ga + G_MASK] as number))
        ) {
            return;
        }

        this.stats.candidates++;
        // the lower entity first: a pair keeps the same key from step to step
        let ea = this.#entity[i] as number;
        let eb = this.#entity[j] as number;
        let ia = i;
        let ib = j;

        if (ea > eb) {
            const e = ea;
            ea = eb;
            eb = e;
            ia = j;
            ib = i;
            ga = ia * GS;
            gb = ib * GS;
        }

        const oa = ia * STRIDE;
        const ob = ib * STRIDE;
        const sensor = g[ga + G_SENSOR] || g[gb + G_SENSOR] ? 1 : 0;
        const h = this.#h;
        const margin = this.#margin;
        const vax = s[oa + VX] as number;
        const vay = s[oa + VY] as number;
        const wa = s[oa + W] as number;
        const vbx = s[ob + VX] as number;
        const vby = s[ob + VY] as number;
        const wb = s[ob + W] as number;
        // farthest they can close in the step: their relative speed, and how fast their points turn
        const rvx = vbx - vax;
        const rvy = vby - vay;
        const relative = Math.sqrt(rvx * rvx + rvy * rvy);
        const turning = Math.abs(wa) * (g[ga + G_REACH] as number) + Math.abs(wb) * (g[gb + G_REACH] as number);
        const reach = sensor ? 0 : margin + (relative + turning) * h;
        const m = this.#manifold;
        this.#collide(ga, gb, reach);

        if (m.count === 0) {
            return;
        }

        const nx = m.normalX;
        const ny = m.normalY;
        const cax = s[oa + X] as number;
        const cay = s[oa + Y] as number;
        const cbx = s[ob + X] as number;
        const cby = s[ob + Y] as number;
        let kept = 0;

        for (let p = 0; p < m.count; p++) {
            const x = m.x[p] as number;
            const y = m.y[p] as number;
            const separation = m.separation[p] as number;
            let keep = separation <= 0;

            if (!sensor && !keep) {
                // speculative: kept if the points can meet during this step, or are about to touch (a body at rest
                // against another one, maybe a rounding error away)
                const dvx = vbx - wb * (y - cby) - (vax - wa * (y - cay));
                const dvy = vby + wb * (x - cbx) - (vay + wa * (x - cax));
                const vn = dvx * nx + dvy * ny;
                const closing = vn < 0 ? -vn * h : 0;
                keep = separation <= margin + closing;
            }

            if (keep) {
                m.x[kept] = x;
                m.y[kept] = y;
                m.separation[kept] = separation;
                m.id[kept] = m.id[p] as number;
                kept++;
            }
        }

        if (kept === 0) {
            return;
        }

        const c = this.#contacts;
        const k = c.add(ea, eb);
        c.ia[k] = ia;
        c.ib[k] = ib;
        c.nx[k] = nx;
        c.ny[k] = ny;
        c.sensor[k] = sensor;
        c.points[k] = kept;
        let deepest = 0;

        for (let p = 0; p < kept; p++) {
            const at = k * MAX_POINTS + p;
            c.x[at] = m.x[p] as number;
            c.y[at] = m.y[p] as number;
            c.separation[at] = m.separation[p] as number;
            c.id[at] = m.id[p] as number;

            if ((m.separation[p] as number) < (m.separation[deepest] as number)) {
                deepest = p;
            }
        }

        c.depth[k] = -(m.separation[deepest] as number);
        c.px[k] = m.x[deepest] as number;
        c.py[k] = m.y[deepest] as number;
    }

    /** The manifold of two shapes (by record), from a to b, in `#manifold`; pairs farther than `reach` have none. */
    #collide(ga: number, gb: number, reach: number): void {
        const g = this.#g;
        const m = this.#manifold;
        const circleA = g[ga + G_CIRCLE] === 1;
        const circleB = g[gb + G_CIRCLE] === 1;

        if (circleA && circleB) {
            const ax = g[ga + G_X] as number;
            const ay = g[ga + G_Y] as number;
            const bx = g[gb + G_X] as number;
            const by = g[gb + G_Y] as number;
            collideCircles(ax, ay, g[ga + G_HW] as number, bx, by, g[gb + G_HW] as number, reach, m);
            return;
        }

        const box = circleA ? gb : ga;
        const polygon = boxPolygon(
            this.#polygonA,
            g[box + G_X] as number,
            g[box + G_Y] as number,
            g[box + G_COS] as number,
            g[box + G_SIN] as number,
            g[box + G_HW] as number,
            g[box + G_HH] as number,
        );

        if (!circleA && !circleB) {
            const other = boxPolygon(
                this.#polygonB,
                g[gb + G_X] as number,
                g[gb + G_Y] as number,
                g[gb + G_COS] as number,
                g[gb + G_SIN] as number,
                g[gb + G_HW] as number,
                g[gb + G_HH] as number,
            );
            collidePolygons(polygon, other, this.slop, reach, m);
            return;
        }

        const round = circleA ? ga : gb;
        const cx = g[round + G_X] as number;
        const cy = g[round + G_Y] as number;
        collidePolygonAndCircle(polygon, cx, cy, g[round + G_HW] as number, reach, m);

        if (circleA) {
            // from the box to the circle: turned to go from a to b
            m.normalX = -m.normalX;
            m.normalY = -m.normalY;
        }
    }

    /**
     * Finds each contact's pair in the last step, then builds the solver's constraints, packed side by side: one per
     * manifold that pushes (sensors aside), warm started from the impulses of that pair, friction and restitution
     * mixed from the bodies.
     */
    #prepare(): void {
        const c = this.#contacts;
        const prev = this.#previous;
        const s = this.#s;
        const b = this.#b;

        if (this.#k.length < c.count * CS) {
            const capacity = 2 ** Math.ceil(Math.log2(c.count));
            this.#k = new Float64Array(capacity * CS);
        }

        const q = this.#k;
        let m = 0;
        prev.after.fill(-1, 0, prev.count);

        for (let k = 0; k < c.count; k++) {
            const a = c.a[k] as number;
            const bb = c.b[k] as number;
            const was = prev.find(a, bb);
            c.before[k] = was;

            if (was >= 0) {
                prev.after[was] = k;
            }

            for (let p = 0; p < (c.points[k] as number); p++) {
                c.normalImpulse[k * MAX_POINTS + p] = 0;
                c.tangentImpulse[k * MAX_POINTS + p] = 0;
            }

            // what the pair passes: left at 0 for a sensor, or a pair that nothing moves
            c.normalTotal[k] = 0;
            c.tangentTotal[k] = 0;
            c.normalPeak[k] = 0;
            c.approach[k] = 0;

            if (c.sensor[k]) {
                continue;
            }

            const warm = was >= 0 && !prev.sensor[was];
            const friction = Math.sqrt((b.friction[a] as number) * (b.friction[bb] as number));
            // restitution only on impact: bouncing a contact already resting would feed the jitter of
            // piles back as energy
            const resting = warm && (prev.depth[was] as number) >= -TOUCH;
            const restitution = resting ? 0 : Math.max(b.restitution[a] as number, b.restitution[bb] as number);
            const known = warm ? was : -1;

            if (prepareConstraint(q, m, s, c, k, prev, known, friction, restitution)) {
                m++;
            }
        }

        this.#m = m;
    }

    /**
     * Coefficients of the soft contacts for a substep `h`: the push of a damped spring (bias rate)
     * and how much of the full impulse it takes (mass and impulse scales). A static body makes the
     * spring twice as stiff, nothing on its side gives way.
     */
    #soften(h: number): void {
        const hertz = Math.min(this.contactHertz, 0.25 / h);
        const zeta = this.contactDamping;

        for (const [at, f] of [
            [0, hertz],
            [3, 2 * hertz],
        ] as const) {
            if (f <= 0) {
                this.#soft.set([0, 1, 0], at);
                continue;
            }

            const omega = 2 * Math.PI * f;
            const a1 = 2 * zeta + h * omega;
            const a2 = h * omega * a1;
            const a3 = 1 / (1 + a2);
            const biasRate = omega / a1;
            const massScale = a2 * a3;
            const impulseScale = a3;
            this.#soft.set([biasRate, massScale, impulseScale], at);
        }
    }

    /** Writes the records back to the world's columns: the origin of a body from its center of mass. */
    #scatter(): void {
        const s = this.#s;
        const t = this.#t;
        const v = this.#v;
        const b = this.#b;
        const ents = this.#entity;
        const types = this.#type;

        for (let i = 0; i < this.#n; i++) {
            if (types[i] === BodyType.Static) {
                continue;
            }

            const o = i * STRIDE;
            const e = ents[i] as number;
            const turn = s[o + TURN] as number;
            let rotation = t.rotation[e] as number;

            if (turn !== 0) {
                rotation += turn;
                t.rotation[e] = rotation;
            }

            const lx = b.centerX[e] as number;
            const ly = b.centerY[e] as number;
            let x = s[o + X] as number;
            let y = s[o + Y] as number;

            if (lx !== 0 || ly !== 0) {
                const cos = Math.cos(rotation);
                const sin = Math.sin(rotation);
                x -= lx * cos - ly * sin;
                y -= lx * sin + ly * cos;
            }

            t.x[e] = x;
            t.y[e] = y;
            v.x[e] = s[o + VX] as number;
            v.y[e] = s[o + VY] as number;
            v.angular[e] = s[o + W] as number;
        }
    }

    /** collisionStart for the new pairs, collisionEnd for the gone ones; none after `reset()`. */
    #fireEvents(): void {
        const c = this.#contacts;
        const prev = this.#previous;
        const events = this.#events;
        const silent = this.#silent;
        this.#silent = false;

        if (silent) {
            return;
        }

        const fire = (set: Contacts, k: number, start: boolean): void => {
            const a = set.a[k] as number;
            const b = set.b[k] as number;

            if (!events.wants(start, a, b)) {
                return;
            }

            const points: { x: number; y: number; depth: number }[] = [];

            for (let p = 0; p < (set.points[k] as number); p++) {
                const at = k * MAX_POINTS + p;
                points.push({ x: set.x[at] as number, y: set.y[at] as number, depth: -(set.separation[at] as number) });
            }

            const contact = {
                normalX: set.nx[k] as number,
                normalY: set.ny[k] as number,
                depth: this.#depth(set, k),
                x: set.px[k] as number,
                y: set.py[k] as number,
                points,
            };
            events.collision(start, a, b, contact);
        };

        // a speculative contact (still apart) is not a collision yet
        for (let k = 0; k < c.count; k++) {
            const was = c.before[k] as number;

            if (this.#touching(c, k) && !(was >= 0 && this.#touching(prev, was))) {
                fire(c, k, true);
            }
        }

        for (let k = 0; k < prev.count; k++) {
            const now = prev.after[k] as number;

            if (this.#touching(prev, k) && !(now >= 0 && this.#touching(c, now))) {
                fire(prev, k, false);
            }
        }

        this.#fireImpulses();
    }

    /**
     * `Collider.onImpulse` and `contactImpulse` for the pairs whose normal impulse of the step reaches the lower
     * `Body.impulseThreshold` of their two bodies (Infinity by default: never); at most one call per pair.
     */
    #fireImpulses(): void {
        const c = this.#contacts;
        const events = this.#events;
        const threshold = this.#b.impulseThreshold;
        const data = this.#impulse;

        for (let k = 0; k < c.count; k++) {
            const total = c.normalTotal[k] as number;

            // a sensor, or a contact that did not push
            if (total <= 0) {
                continue;
            }

            const a = c.a[k] as number;
            const b = c.b[k] as number;
            const limit = Math.min(threshold[a] as number, threshold[b] as number);

            if (total < limit || !events.wantsImpulse(a, b)) {
                continue;
            }

            const at = k * MAX_POINTS + (c.strongest[k] as number);
            data.normalX = c.nx[k] as number;
            data.normalY = c.ny[k] as number;
            data.x = c.x[at] as number;
            data.y = c.y[at] as number;
            data.normalImpulse = total;
            data.tangentImpulse = c.tangentTotal[k] as number;
            data.maxNormalImpulse = c.normalPeak[k] as number;
            data.approachSpeed = c.approach[k] as number;
            events.impulse(a, b, data);
        }
    }

    /**
     * Whether a contact is an actual touch: touching when detected, or still apart then but met during the step (the
     * solver pushed through it: a fast body that hits and bounces within the step). A speculative contact that never
     * pushed is not one.
     */
    #touching(set: Contacts, k: number): boolean {
        return (set.depth[k] as number) >= -TOUCH || (set.normalTotal[k] as number) > 0;
    }

    /** Depth of a touching contact: 0 for one that was still apart when detected. */
    #depth(set: Contacts, k: number): number {
        const depth = set.depth[k] as number;
        return depth < -TOUCH ? 0 : depth;
    }

    #reserve(n: number): void {
        if (this.#entity.length >= n) {
            return;
        }

        const size = 2 ** Math.ceil(Math.log2(n));
        this.#entity = new Uint32Array(size);
        this.#minX = new Float64Array(size);
        this.#minY = new Float64Array(size);
        this.#maxX = new Float64Array(size);
        this.#maxY = new Float64Array(size);
        this.#cx0 = new Int32Array(size);
        this.#cy0 = new Int32Array(size);
        this.#cx1 = new Int32Array(size);
        this.#cy1 = new Int32Array(size);
        this.#isBig = new Uint8Array(size);
        this.#type = new Uint8Array(size);
        this.#s = new Float64Array(size * STRIDE);
        this.#g = new Float64Array(size * GS);
    }
}

/**
 * Adds the built-in physics engine to a world (`world.physics`): bodies spawned with `body` / `collider` then fall,
 * bounce and collide.
 * ```
 * import { createWorld } from "@noxfly/canvas/world";
 * import { createPhysics } from "@noxfly/canvas/physics";
 *
 * const world = createWorld();
 * const physics = createPhysics(world, { gravity: { x: 0, y: -980 } });
 * world.spawn({ y: 200, shape: { type: "circle", radius: 10 }, body: { restitution: 0.6 } });
 * world.spawn({ shape: { type: "rect", width: 400, height: 20 }, body: "static" });
 * ```
 */
export function createPhysics(world: World, options: PhysicsOptions = {}): Physics {
    return new Physics(world, options);
}

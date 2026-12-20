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
    debugDefaults,
    drawPhysicsDebug,
    integratePoints,
} from "../world/physics-shared";
import type { Query } from "../world/query";
import type { World } from "../world/world";
import { Contacts, type ContactsState } from "./pairs";

/** Settings of {@link createPhysics}: the common ones of every engine, and those of the built-in solver. */
export interface PhysicsOptions extends PhysicsEngineOptions {
    /**
     * Substeps of the solver in a step: the bodies move between them, so that each pass sees the
     * separations it left. More is stiffer, for tall stacks and heavy loads. Default 4.
     */
    substeps?: number;
    /** Broadphase grid cell, in units; `'auto'` (default) follows the average collider size. */
    cellSize?: number | "auto";
    /** Penetration left uncorrected, which keeps resting contacts steady. Default 0.05. */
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
    rotation: false,
    shapes: ["circle", "box"],
    compound: false,
    sleeping: false,
    ccd: false,
    joints: [],
    breakableJoints: false,
    snapshots: true,
    determinism: "local",
    sensorContacts: "exact",
    impulses: false,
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

// a record: 8 numbers, one cache line
const STRIDE = 8;
const X = 0;
const Y = 1;
const VX = 2;
const VY = 3;
const INV_MASS = 4;
/** Acceleration over the step: gravity and forces. */
const AX = 5;
const AY = 6;
/** Velocity factor of the linear damping, per substep. */
const DAMPING = 7;
const OX = 0;
const OY = 1;
const HW = 2;
const HH = 3;
const CIRCLE = 4;
const SENSOR = 5;
const LAYER = 6;
const MASK = 7;

// a constraint: 16 numbers, two cache lines
const CS = 16;
const K_A = 0;
const K_B = 1;
const K_NX = 2;
const K_NY = 3;
const K_MASS = 4;
const K_RX = 5;
const K_RY = 6;
const K_SEP = 7;
const K_FRICTION = 8;
const K_NORMAL = 9;
const K_TANGENT = 10;
/** Largest impulse added during the step: a contact that never pushed does not bounce. */
const K_MAX = 11;
/** Offset of its softness in #soft: 3 when a body cannot move, stiffer. */
const K_SOFT = 12;
const K_RESTITUTION = 13;
/** Normal velocity before the step (negative: approaching), for the restitution. */
const K_APPROACH = 14;
const K_CONTACT = 15;

function hash(cx: number, cy: number): number {
    const mixed = Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663);
    return mixed >>> 0;
}

/**
 * The built-in physics engine of a {@link World}: circles and axis-aligned boxes, no rotation yet. Each step, in the
 * world's `physics` phase: a broadphase on a sorted uniform grid and the narrowphase, with speculative contacts for
 * the bodies about to meet (nothing goes through a wall, however fast); then a soft step solver (sequential impulses
 * on soft contacts over substeps, with warm starting, friction and a relax pass), and the bounces. Collision events
 * follow. Implements {@link PhysicsEngine}; created by {@link createPhysics}.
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
    /** Records of the bodies: position, velocity, inverse mass, restitution, friction, type. */
    #s = new Float64Array(64 * STRIDE);
    /** Records of the shapes: offset, half size, circle, sensor, layer, mask. */
    #g = new Float64Array(64 * STRIDE);
    /** Body type of the records. */
    #type = new Uint8Array(64);
    /** Colliders in the records this step. */
    #n = 0;
    /** Constraints of the solver, CS numbers each, and their count. */
    #k = new Float64Array(64 * CS);
    #m = 0;
    /** Bias rate, mass scale and impulse scale of the soft contacts: between moving bodies, then with a static one. */
    readonly #soft = new Float64Array(6);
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
                depth: c.depth[k] as number,
                pointX: c.px[k] as number,
                pointY: c.py[k] as number,
                body: self,
                otherBody: otherEntity,
                normalImpulse: 0,
                tangentImpulse: 0,
                maxNormalImpulse: 0,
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
            view.depth = c.depth[k] as number;
            view.sensor = c.sensor[k] === 1;
            view.pointCount = 1;
            view.normalImpulse = 0;
            view.tangentImpulse = 0;
            view.maxNormalImpulse = 0;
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
        this.#soften(h);

        for (let i = 0; i < substeps; i++) {
            this.#accelerate(h);
            this.#warmStart();
            this.#solve(h, true);
            this.#integrate(h);
            this.#solve(h, false);
        }

        this.#restitute();
        this.#scatter(dt);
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
     * and runs the narrowphase on the overlapping pairs. A record is one cache line, in the order of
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
            const px = t.x[e] as number;
            const py = t.y[e] as number;
            const vx = moving ? (v.x[e] as number) : 0;
            const vy = moving ? (v.y[e] as number) : 0;
            const inv = b.invMass[e] as number;
            const o = n2 * STRIDE;
            s[o + X] = px;
            s[o + Y] = py;
            s[o + VX] = vx;
            s[o + VY] = vy;
            s[o + INV_MASS] = inv;
            let ax = 0;
            let ay = 0;
            let damping = 1;

            if (type === BodyType.Dynamic) {
                const scale = b.gravityScale[e] as number;
                ax = gx * scale + (b.forceX[e] as number) * inv;
                ay = gy * scale + (b.forceY[e] as number) * inv;
                damping = 1 / (1 + sub * (b.damping[e] as number));
                b.forceX[e] = 0;
                b.forceY[e] = 0;
            }

            s[o + AX] = ax;
            s[o + AY] = ay;
            s[o + DAMPING] = damping;
            types[n2] = type;
            g[o + OX] = ox;
            g[o + OY] = oy;
            g[o + HW] = hw;
            g[o + HH] = hh;
            g[o + CIRCLE] = circle ? 1 : 0;
            g[o + SENSOR] = c.sensor[e] as number;
            g[o + LAYER] = c.layer[e] as number;
            g[o + MASK] = c.mask[e] as number;
            ents[n2] = e;
            // swept box: it covers the move of this step, for the speculative contacts
            const x = px + ox;
            const y = py + oy;
            const dx = (vx + ax * h) * h;
            const dy = (vy + ay * h) * h;
            minX[n2] = x - hw - pad + Math.min(dx, 0);
            minY[n2] = y - hh - pad + Math.min(dy, 0);
            maxX[n2] = x + hw + pad + Math.max(dx, 0);
            maxY[n2] = y + hh + pad + Math.max(dy, 0);
            extent += Math.max(hw, hh) * 2;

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

    /** Tests a pair of colliders (by record) and records a contact. */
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
        let oa = i * STRIDE;
        let ob = j * STRIDE;
        const typeA = this.#type[i] as number;
        const typeB = this.#type[j] as number;

        if (typeA !== BodyType.Dynamic && typeB !== BodyType.Dynamic) {
            // only a sensor touched by a kinematic body still counts
            if ((!g[oa + SENSOR] && !g[ob + SENSOR]) || (typeA === BodyType.Static && typeB === BodyType.Static)) {
                return;
            }
        }

        if (
            !((g[oa + LAYER] as number) & (g[ob + MASK] as number))
            || !((g[ob + LAYER] as number) & (g[oa + MASK] as number))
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
            oa = ia * STRIDE;
            ob = ib * STRIDE;
        }

        const ax = (s[oa + X] as number) + (g[oa + OX] as number);
        const ay = (s[oa + Y] as number) + (g[oa + OY] as number);
        const bx = (s[ob + X] as number) + (g[ob + OX] as number);
        const by = (s[ob + Y] as number) + (g[ob + OY] as number);
        const circleA = g[oa + CIRCLE] === 1;
        const circleB = g[ob + CIRCLE] === 1;

        // signed separation along the normal (negative: they overlap), normal from a to b
        let nx = 0;
        let ny = 0;
        let sep = 0;
        let px = 0;
        let py = 0;

        if (circleA && circleB) {
            const ra = g[oa + HW] as number;
            const dx = bx - ax;
            const dy = by - ay;
            const d = Math.sqrt(dx * dx + dy * dy);

            if (d > 1e-9) {
                nx = dx / d;
                ny = dy / d;
            } else {
                ny = 1;
            }

            sep = d - ra - (g[ob + HW] as number);
            px = ax + nx * ra;
            py = ay + ny * ra;
        } else if (!circleA && !circleB) {
            const hwA = g[oa + HW] as number;
            const hhA = g[oa + HH] as number;
            const hwB = g[ob + HW] as number;
            const hhB = g[ob + HH] as number;
            const dx = bx - ax;
            const dy = by - ay;
            const ox = hwA + hwB - Math.abs(dx);
            const oy = hhA + hhB - Math.abs(dy);
            // overlapping: out along the shallower axis; apart: along the axis that separates them most
            const alongX = ox > 0 && oy > 0 ? ox < oy : -ox > -oy;

            if (alongX) {
                nx = dx >= 0 ? 1 : -1;
                sep = -ox;
            } else {
                ny = dy >= 0 ? 1 : -1;
                sep = -oy;
            }

            // the contact point is the middle of the overlap of the two boxes
            const overlapMinX = Math.max(ax - hwA, bx - hwB);
            const overlapMaxX = Math.min(ax + hwA, bx + hwB);
            const overlapMinY = Math.max(ay - hhA, by - hhB);
            const overlapMaxY = Math.min(ay + hhA, by + hhB);
            px = (overlapMinX + overlapMaxX) / 2;
            py = (overlapMinY + overlapMaxY) / 2;
        } else {
            // circle against box, then the normal is turned to go from a to b
            const cx = circleA ? ax : bx;
            const cy = circleA ? ay : by;
            const qxBox = circleA ? bx : ax;
            const qyBox = circleA ? by : ay;
            const circleRecord = circleA ? oa : ob;
            const boxRecord = circleA ? ob : oa;
            const r = g[circleRecord + HW] as number;
            const hw = g[boxRecord + HW] as number;
            const hh = g[boxRecord + HH] as number;
            const qx = Math.max(qxBox - hw, Math.min(cx, qxBox + hw));
            const qy = Math.max(qyBox - hh, Math.min(cy, qyBox + hh));

            if (qx !== cx || qy !== cy) {
                const dx = qx - cx;
                const dy = qy - cy;
                const d = Math.sqrt(dx * dx + dy * dy);
                nx = dx / d;
                ny = dy / d;
                sep = d - r;
                px = qx;
                py = qy;
            } else {
                // center inside the box: out through the nearest side
                const left = cx - (qxBox - hw);
                const right = qxBox + hw - cx;
                const bottom = cy - (qyBox - hh);
                const top = qyBox + hh - cy;
                const m = Math.min(left, right, bottom, top);

                if (m === left) {
                    nx = 1;
                } else if (m === right) {
                    nx = -1;
                } else if (m === bottom) {
                    ny = 1;
                } else {
                    ny = -1;
                }

                sep = -(r + m);
                px = cx;
                py = cy;
            }

            if (!circleA) {
                nx = -nx;
                ny = -ny;
            }
        }

        const sensor = g[oa + SENSOR] || g[ob + SENSOR] ? 1 : 0;

        if (sep > 0) {
            if (sensor) {
                return;
            }

            // speculative: kept if they can meet during this step, or are about to touch (a body
            // at rest against another one, maybe a rounding error away)
            const vn =
                ((s[ob + VX] as number) - (s[oa + VX] as number)) * nx
                + ((s[ob + VY] as number) - (s[oa + VY] as number)) * ny;

            const closingDistance = vn < 0 ? -vn * this.#h : 0;

            if (sep > this.#margin + closingDistance) {
                return;
            }
        }

        const c = this.#contacts;
        const k = c.add(ea, eb);
        c.ia[k] = ia;
        c.ib[k] = ib;
        c.nx[k] = nx;
        c.ny[k] = ny;
        c.depth[k] = -sep;
        c.px[k] = px;
        c.py[k] = py;
        c.rx[k] = (s[ob + X] as number) - (s[oa + X] as number);
        c.ry[k] = (s[ob + Y] as number) - (s[oa + Y] as number);
        c.sensor[k] = sensor;
    }

    /**
     * The solver's constraints, packed side by side (one per contact that pushes, sensors aside):
     * the bodies, the normal, the effective mass, the separation, the friction, the impulses
     * (those of the last step for the same pair, to start from), restitution and approach speed.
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

            c.normalImpulse[k] = 0;
            c.tangentImpulse[k] = 0;

            if (c.sensor[k]) {
                continue;
            }

            const oa = (c.ia[k] as number) * STRIDE;
            const ob = (c.ib[k] as number) * STRIDE;
            const invA = s[oa + INV_MASS] as number;
            const invB = s[ob + INV_MASS] as number;

            if (invA + invB === 0) {
                continue;
            }

            const nx = c.nx[k] as number;
            const ny = c.ny[k] as number;
            const o = m++ * CS;
            q[o + K_A] = oa;
            q[o + K_B] = ob;
            q[o + K_NX] = nx;
            q[o + K_NY] = ny;
            q[o + K_MASS] = 1 / (invA + invB);
            q[o + K_RX] = c.rx[k] as number;
            q[o + K_RY] = c.ry[k] as number;
            q[o + K_SEP] = -(c.depth[k] as number);
            q[o + K_FRICTION] = Math.sqrt((b.friction[a] as number) * (b.friction[bb] as number));
            const warm = was >= 0 && !prev.sensor[was];
            q[o + K_NORMAL] = warm ? (prev.normalImpulse[was] as number) : 0;
            q[o + K_TANGENT] = warm ? (prev.tangentImpulse[was] as number) : 0;
            q[o + K_MAX] = 0;
            q[o + K_SOFT] = invA === 0 || invB === 0 ? 3 : 0;
            // restitution only on impact: bouncing a contact already resting would feed the jitter of
            // piles back as energy
            const resting = warm && this.#touching(prev, was);
            q[o + K_RESTITUTION] = resting ? 0 : Math.max(b.restitution[a] as number, b.restitution[bb] as number);
            q[o + K_APPROACH] =
                ((s[ob + VX] as number) - (s[oa + VX] as number)) * nx
                + ((s[ob + VY] as number) - (s[oa + VY] as number)) * ny;
            q[o + K_CONTACT] = k;
        }

        this.#m = m;
    }

    /** Gravity, forces and damping over a substep. */
    #accelerate(h: number): void {
        const s = this.#s;
        const types = this.#type;

        for (let i = 0; i < this.#n; i++) {
            if (types[i] !== BodyType.Dynamic) {
                continue;
            }

            const o = i * STRIDE;
            const damping = s[o + DAMPING] as number;
            s[o + VX] = ((s[o + VX] as number) + (s[o + AX] as number) * h) * damping;
            s[o + VY] = ((s[o + VY] as number) + (s[o + AY] as number) * h) * damping;
        }
    }

    /** Applies the accumulated impulses again: the solver starts from the last solution. */
    #warmStart(): void {
        const q = this.#k;
        const s = this.#s;
        const end = this.#m * CS;

        for (let o = 0; o < end; o += CS) {
            const pn = q[o + K_NORMAL] as number;
            const pt = q[o + K_TANGENT] as number;

            if (pn === 0 && pt === 0) {
                continue;
            }

            const oa = q[o + K_A] as number;
            const ob = q[o + K_B] as number;
            const invA = s[oa + INV_MASS] as number;
            const invB = s[ob + INV_MASS] as number;
            const nx = q[o + K_NX] as number;
            const ny = q[o + K_NY] as number;
            const ix = nx * pn - ny * pt;
            const iy = ny * pn + nx * pt;
            s[oa + VX] = (s[oa + VX] as number) - ix * invA;
            s[oa + VY] = (s[oa + VY] as number) - iy * invA;
            s[ob + VX] = (s[ob + VX] as number) + ix * invB;
            s[ob + VY] = (s[ob + VY] as number) + iy * invB;
        }
    }

    /**
     * One pass of sequential impulses over every constraint, on the current separation: the
     * detected one, updated with how far the bodies moved since. Apart, they may close the gap
     * during the substep but not more (speculative contact). Overlapping, with `bias`, a soft
     * constraint (a damped spring of `contactHertz`) pushes them apart, at `pushSpeed` at most;
     * without, the relax pass, it only stops the approach, which removes the speed the push gave.
     */
    #solve(h: number, bias: boolean): void {
        const q = this.#k;
        const s = this.#s;
        const inv = 1 / h;
        const slop = this.slop;
        const push = this.pushSpeed;
        const soft = this.#soft;
        const end = this.#m * CS;

        for (let o = 0; o < end; o += CS) {
            const oa = q[o + K_A] as number;
            const ob = q[o + K_B] as number;
            const invA = s[oa + INV_MASS] as number;
            const invB = s[ob + INV_MASS] as number;
            const nx = q[o + K_NX] as number;
            const ny = q[o + K_NY] as number;
            const mass = q[o + K_MASS] as number;
            let avx = s[oa + VX] as number;
            let avy = s[oa + VY] as number;
            let bvx = s[ob + VX] as number;
            let bvy = s[ob + VY] as number;

            const sep =
                ((s[ob + X] as number) - (s[oa + X] as number) - (q[o + K_RX] as number)) * nx
                + ((s[ob + Y] as number) - (s[oa + Y] as number) - (q[o + K_RY] as number)) * ny
                + (q[o + K_SEP] as number);
            let velocityBias = 0;
            let massScale = 1;
            let impulseScale = 0;

            if (sep > 0) {
                velocityBias = sep * inv;
            } else if (bias) {
                const at = q[o + K_SOFT] as number;
                const penetration = Math.min(sep + slop, 0);
                velocityBias = Math.max((soft[at] as number) * penetration, -push);
                massScale = soft[at + 1] as number;
                impulseScale = soft[at + 2] as number;
            }

            // normal: accumulated impulse kept positive
            const vn = (bvx - avx) * nx + (bvy - avy) * ny;
            const old = q[o + K_NORMAL] as number;
            const unclamped = old - mass * massScale * (vn + velocityBias) - impulseScale * old;
            const total = Math.max(unclamped, 0);
            q[o + K_NORMAL] = total;
            const dn = total - old;

            if (dn > (q[o + K_MAX] as number)) {
                q[o + K_MAX] = dn;
            }

            avx -= nx * dn * invA;
            avy -= ny * dn * invA;
            bvx += nx * dn * invB;
            bvy += ny * dn * invB;

            // friction along the tangent, bounded by the normal impulse
            const vt = (bvy - avy) * nx - (bvx - avx) * ny;
            const limit = (q[o + K_FRICTION] as number) * total;
            const oldT = q[o + K_TANGENT] as number;
            const unclampedT = oldT - vt * mass;
            const totalT = Math.max(-limit, Math.min(limit, unclampedT));
            q[o + K_TANGENT] = totalT;
            const dt = totalT - oldT;
            // tangent (-ny, nx)
            s[oa + VX] = avx + ny * dt * invA;
            s[oa + VY] = avy - nx * dt * invA;
            s[ob + VX] = bvx - ny * dt * invB;
            s[ob + VY] = bvy + nx * dt * invB;
        }
    }

    /** Moves the colliders over a substep, in their records. */
    #integrate(h: number): void {
        const s = this.#s;
        const types = this.#type;

        for (let i = 0; i < this.#n; i++) {
            if (types[i] === BodyType.Static) {
                continue;
            }

            const o = i * STRIDE;
            s[o + X] = (s[o + X] as number) + (s[o + VX] as number) * h;
            s[o + Y] = (s[o + Y] as number) + (s[o + VY] as number) * h;
        }
    }

    /**
     * Bounces, once the bodies have met: the contacts that pushed and were approaching fast get a
     * separating velocity of restitution × the approach speed before the step. Done after the
     * motion, so that a speculative contact first brings the bodies together, at full speed. Then
     * the impulses go back to the contacts, for the next step.
     */
    #restitute(): void {
        const q = this.#k;
        const s = this.#s;
        const c = this.#contacts;
        const end = this.#m * CS;

        for (let o = 0; o < end; o += CS) {
            const e = q[o + K_RESTITUTION] as number;
            const approach = q[o + K_APPROACH] as number;

            if (e !== 0 && approach < -BOUNCE_THRESHOLD && (q[o + K_MAX] as number) > 0) {
                const oa = q[o + K_A] as number;
                const ob = q[o + K_B] as number;
                const invA = s[oa + INV_MASS] as number;
                const invB = s[ob + INV_MASS] as number;
                const nx = q[o + K_NX] as number;
                const ny = q[o + K_NY] as number;
                const vn =
                    ((s[ob + VX] as number) - (s[oa + VX] as number)) * nx
                    + ((s[ob + VY] as number) - (s[oa + VY] as number)) * ny;
                const old = q[o + K_NORMAL] as number;
                const unclamped = old - (vn + e * approach) * (q[o + K_MASS] as number);
                const total = Math.max(unclamped, 0);
                q[o + K_NORMAL] = total;
                const dn = total - old;
                s[oa + VX] = (s[oa + VX] as number) - nx * dn * invA;
                s[oa + VY] = (s[oa + VY] as number) - ny * dn * invA;
                s[ob + VX] = (s[ob + VX] as number) + nx * dn * invB;
                s[ob + VY] = (s[ob + VY] as number) + ny * dn * invB;
            }

            const k = q[o + K_CONTACT] as number;
            c.normalImpulse[k] = q[o + K_NORMAL] as number;
            c.tangentImpulse[k] = q[o + K_TANGENT] as number;
        }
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

    /** Writes the records back to the world's columns. */
    #scatter(dt: number): void {
        const s = this.#s;
        const t = this.#t;
        const v = this.#v;
        const ents = this.#entity;
        const types = this.#type;

        for (let i = 0; i < this.#n; i++) {
            if (types[i] === BodyType.Static) {
                continue;
            }

            const o = i * STRIDE;
            const e = ents[i] as number;
            t.x[e] = s[o + X] as number;
            t.y[e] = s[o + Y] as number;
            t.rotation[e] = (t.rotation[e] as number) + (v.angular[e] as number) * dt;
            v.x[e] = s[o + VX] as number;
            v.y[e] = s[o + VY] as number;
        }
    }

    /** collisionStart for the new pairs, collisionEnd for the gone ones; none after `reset()`. */
    #fireEvents(): void {
        const c = this.#contacts;
        const prev = this.#previous;
        const events = this.#events;
        const silent = this.#silent;
        this.#silent = false;
        const contact = { normalX: 0, normalY: 0, depth: 0, x: 0, y: 0 };

        const fire = (set: Contacts, k: number, start: boolean): void => {
            contact.normalX = set.nx[k] as number;
            contact.normalY = set.ny[k] as number;
            contact.depth = set.depth[k] as number;
            contact.x = set.px[k] as number;
            contact.y = set.py[k] as number;
            events.collision(start, set.a[k] as number, set.b[k] as number, contact);
        };

        if (silent) {
            return;
        }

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
    }

    /** Whether a contact is an actual touch, not a speculative one. */
    #touching(set: Contacts, k: number): boolean {
        return (set.depth[k] as number) >= -TOUCH;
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
        this.#g = new Float64Array(size * STRIDE);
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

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
import {
    Body,
    BodyType,
    Ccd,
    Collider,
    ColliderKind,
    ContactHooks,
    OneWay,
    Transform,
    Velocity,
} from "../world/builtins";
import { ColliderTree, itemEntity, itemPart } from "../world/collider-tree";
import type { Columns } from "../world/component";
import type { Entity } from "../world/entity";
import { type ConvexOutline, type DistanceResult, shapeDistance } from "../world/gjk";
import { Parent } from "../world/hierarchy-components";
import { type ColliderFrame, colliderBody } from "../world/mass";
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
    type WallsState,
} from "../world/physics-shared";
import type { Query } from "../world/query";
import type { World } from "../world/world";
import { collideChainCircle, collideChainPolygon, placeChainSegment, SEGMENT_SIZE } from "./chain-shape";
import { CHAIN, ContactEdit, DISABLED, FILTER, MODIFY, MOVING, ONE_WAY } from "./contact-hooks";
import { outlineSupport, placeSwept, type Sweep, timeOfImpact } from "./continuous";
import { Islands, Rest, type RestState } from "./islands";
import { type JointPass, type JointRow, JointSolver, type JointsState, softness } from "./joints";
import {
    boxPolygon,
    collideCircles,
    collideShapes,
    createManifold,
    createPolygon,
    type Polygon,
    placePolygon,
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
    /**
     * A body rests while its fastest point is slower than this, units/s (its velocity, its turn, and how far the
     * solver moved it in the step). Default 5.
     */
    sleepSpeed?: number;
    /** And while it turns slower than this, radians/s. Default 0.5. */
    sleepAngularSpeed?: number;
    /** An island falls asleep once all its bodies have rested this long, seconds. Default 0.5. */
    sleepTime?: number;
    /**
     * Stiffness of the joints, as the frequency of the spring that pulls them back together when they drift, capped
     * at half the substep rate. Higher is stiffer: a loaded chain stretches less. Default 60.
     */
    jointHertz?: number;
    /** Damping ratio of that spring. Default 2. */
    jointDamping?: number;
}

/** The common statistics, plus those of the built-in solver. */
export interface BuiltinPhysicsStats extends PhysicsStats {
    /** Pairs whose boxes overlap (broadphase). */
    candidates: number;
    /**
     * Islands of the last step: groups of dynamic bodies joined by their contacts and joints, which sleep and wake together,
     * awake or asleep (0 with `sleep: false`).
     */
    islands: number;
    /**
     * Fast bodies of the last step, swept by the continuous collision detection: those that moved or turned by more than
     * half their thinnest size (0 while every body is slow: nothing else is done).
     */
    continuous: number;
    /** Of those, the ones moved back to their time of impact. */
    rewound: number;
}

/** The settings of the built-in engine, by key of `toJSON()` / `configure()`. */
const OWN_SETTINGS = [
    "substeps",
    "cellSize",
    "slop",
    "contactHertz",
    "contactDamping",
    "pushSpeed",
    "sleepSpeed",
    "sleepAngularSpeed",
    "sleepTime",
    "jointHertz",
    "jointDamping",
] as const;

/** What the built-in engine supports, today. */
const FEATURES: PhysicsFeatures = {
    rotation: true,
    shapes: ["circle", "box", "polygon", "capsule", "segment", "chain"],
    compound: true,
    sleeping: true,
    ccd: true,
    joints: ["distance", "revolute", "prismatic", "weld", "mouse", "wheel"],
    breakableJoints: true,
    snapshots: true,
    determinism: "local",
    sensorContacts: "exact",
    impulses: true,
    oneWay: true,
    hooks: true,
    tangentSpeed: true,
    layerBits: 32,
};

/** Exact state of the built-in engine, in a snapshot. */
interface BuiltinState {
    contacts: ContactsState;
    silent: boolean;
    /** The walls of `bounds`: entities of the world, given back with it. */
    walls: WallsState;
    /** How long each body has rested, where the sleeping ones lie (missing before the sleep: they settle again). */
    rest?: RestState;
    /** The impulses of the joints (missing before the joints: they start from 0). */
    joints?: JointsState;
}

/** A collider over more grid cells than this is tested against every other one. */
const MAX_CELLS = 64;
/** Below this approach speed (units/s), contacts do not bounce: resting bodies stay put. */
const BOUNCE_THRESHOLD = 30;
/** Gap under which two colliders count as touching (events, contactsOf). */
const TOUCH = 0.01;
/** A body record of the step: awake; asleep, out of the solver; asleep, its contacts to be found (created asleep). */
const AWAKE = 0;
const ASLEEP = 1;
const SETTLING = 2;
/** How much the moves of the solver count against sleep, next to the true velocity (Box2D v3). */
const POSITION_SLEEP_FACTOR = 0.5;

// a collider's record: its shape placed in the world at the start of the step
const GS = 14;
/** Center of the shape. */
const G_X = 0;
const G_Y = 1;
/** Rotation of the shape (the body's plus the collider's angle). */
const G_COS = 2;
const G_SIN = 3;
/** Half sizes of a box; the radius of a circle (both); a capsule's radius and the half length of its core. */
const G_HW = 4;
const G_HH = 5;
/** `ColliderKind`. */
const G_KIND = 6;
const G_SENSOR = 7;
const G_LAYER = 8;
const G_MASK = 9;
/** Furthest a point of the shape moves when the body turns by one radian (its distance to the center of mass). */
const G_REACH = 10;
/** Rounding of the shape: a circle's or a capsule's radius, 0 otherwise. */
const G_RADIUS = 11;
/** What the collider asks for: bits `ONE_WAY`, `FILTER`, `MODIFY`, `MOVING`, `CHAIN`. */
const G_FLAGS = 12;
/** The segment of a chain, plus 1; 0 for any other shape. */
const G_PART = 13;
/** The points of a polygon or segment collider that has none. */
const NO_POINTS = new Float64Array(0);

function hash(cx: number, cy: number): number {
    const mixed = Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663);
    return mixed >>> 0;
}

/**
 * The built-in physics engine of a {@link World}: circles and boxes that turn with their bodies (inertia, torque,
 * `lockRotation`). Each step, in the world's `physics` phase: a broadphase on a sorted uniform grid and the
 * narrowphase (manifolds of one or two points, boxes by SAT and clipping), with speculative contacts for the bodies
 * about to meet; then Box2D v3's soft step solver (sequential impulses on soft contacts and joints over substeps,
 * angular terms included, warm started point by point, friction and a relax pass), the bounces, and the continuous
 * collision detection of the fast bodies (`Body.ccd`: swept to their time of impact). Collision events follow. Implements {@link PhysicsEngine}; created by {@link createPhysics}.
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
    public sleepSpeed: number;
    public sleepAngularSpeed: number;
    public sleepTime: number;
    public jointHertz: number;
    public jointDamping: number;
    public readonly debug: PhysicsDebug;
    public readonly stats: BuiltinPhysicsStats = {
        bodies: 0,
        colliders: 0,
        contacts: 0,
        sleeping: 0,
        time: 0,
        candidates: 0,
        islands: 0,
        continuous: 0,
        rewound: 0,
    };
    public hooks: PhysicsHooks = {};

    readonly #bodies: Query;
    /** Colliders on their own body. */
    readonly #colliders: Query;
    /** Colliders of compound bodies: children without a body, carried by an ancestor's. */
    readonly #parts: Query;
    /** Every collider (queries, debug). */
    readonly #all: Query;
    readonly #points: Query;
    readonly #events: CollisionDispatcher;
    readonly #queries: ColliderQueries;
    readonly #walls: BoundsWalls;
    readonly #undo: (() => void)[] = [];
    readonly #view = createContactView();
    /** Whether a body got a record this step (it carries colliders). */
    readonly #carries = (e: number): boolean => this.#stampOf[e] === this.#stamp;
    readonly #impulse = createImpulseData();
    /** Resting bodies fall asleep (setting `sleep`, once the engine has `features.sleeping`). */
    #sleep: boolean;
    /** After `reset()`: the next step takes the touching pairs as already touching. */
    #silent = false;

    #contacts = new Contacts();
    #previous = new Contacts();

    // per step, by dense index in the collider list
    #entity = new Uint32Array(64);
    /** Record of the body that carries each collider. */
    #bodyOf = new Int32Array(64);
    #minX = new Float64Array(64);
    #minY = new Float64Array(64);
    #maxX = new Float64Array(64);
    #maxY = new Float64Array(64);
    #isBig = new Uint8Array(64);
    /** Records of the bodies (`STRIDE` numbers): center of mass, velocities, inverse masses, accelerations, turn. */
    #s = new Float64Array(64 * STRIDE);
    /** Records of the shapes (`GS` numbers): center, rotation, sizes, kind, sensor, layer, mask, reach, radius. */
    #g = new Float64Array(64 * GS);
    /** Body type, entity and pose (x, y, cos, sin) of the body records. */
    #type = new Uint8Array(64);
    #body = new Uint32Array(64);
    #pose = new Float64Array(64 * 4);
    /** Body records this step. */
    #records = 0;
    /** Body record of an entity (by slot), valid when its stamp is the step's. */
    #slotOf = new Int32Array(64);
    #stampOf = new Uint32Array(64);
    #stamp = 0;
    /** Sum of the shapes' sizes, for the grid cell. */
    #extent = 0;
    readonly #frame: ColliderFrame = { x: 0, y: 0, rotation: 0 };
    /** Constraints of the solver, CS numbers each, and their count. */
    #k = new Float64Array(64 * CS);
    #m = 0;
    /** Bias rate, mass scale and impulse scale of the soft contacts: between moving bodies, then with a static one. */
    readonly #soft = new Float64Array(6);
    readonly #solve: SolveSettings = { h: 1 / 240, bias: true, push: 300, soft: this.#soft };
    readonly #manifold = createManifold();
    readonly #polygonA = createPolygon();
    readonly #polygonB = createPolygon();
    /** The core of a capsule, in its own space. */
    readonly #core = new Float64Array(4);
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
    readonly #oneWay: Columns<typeof OneWay.schema>;
    /** Segments of the chains, `SEGMENT_SIZE` numbers by shape record (`chain-shape.ts`), and a chain's points placed. */
    #chain = new Float64Array(64 * SEGMENT_SIZE);
    #chainPoints = new Float64Array(64);
    /** Body records that `OneWay` lets through this step (`Body.dropThrough`). */
    #dropping = new Uint8Array(64);
    /** The contact given to `hooks.preSolve`. */
    readonly #edit = new ContactEdit();
    /** Chain pairs by entity pair (their segments are contacts apart): a touching contact, for the events. */
    readonly #chainNow = new Map<number, number>();
    readonly #chainBefore = new Map<number, number>();
    readonly #chainImpulse = new Map<number, number>();
    readonly #chainTotal = new Map<number, number>();
    /** The islands of the last step (by body record), and what the sleep keeps from step to step (by entity slot). */
    readonly #islands = new Islands();
    readonly #rest = new Rest();
    /** Per body record: `AWAKE`, `ASLEEP` or `SETTLING`; the type the solver sees (static while asleep). */
    #asleep = new Uint8Array(64);
    #motion = new Uint8Array(64);
    /** Per body record: woken this step (a partner gone), or kept awake (touched by a kinematic body that moves). */
    #keep = new Uint8Array(64);
    /** Per island root: it has a body awake (it wakes whole); the least rest of its bodies. */
    #awake = new Uint8Array(64);
    #lowest = new Float64Array(64);
    /** Per body record: its farthest point from its center of mass; its center of mass at the start of the step. */
    #size = new Float64Array(64);
    #from = new Float64Array(64 * 2);
    /** Colliders and bodies gone since the last step: their sleeping pairs end and wake their partners. */
    readonly #removed = new Set<number>();
    /** Body records asleep this step (`ASLEEP` or `SETTLING`). */
    #sleepers = 0;
    /** The joints, and what a pass over them needs (the joint softness). */
    readonly #joints: JointSolver;
    readonly #jointPass: JointPass = { h: 1 / 240, bias: true, soft: new Float64Array(3) };
    /** The record of the world (a static point at the origin) for the joints to it, this step; -1 before one needs it. */
    #ground = -1;
    // continuous collision detection
    /** Per body record: its thinnest size (the least distance from a shape's middle to its outline, 0 for a segment). */
    #thin = new Float64Array(64);
    /** Per body record: fast this step, swept against the static bodies (1) or against every body (2); 0 otherwise. */
    #fast = new Uint8Array(64);
    /** Per body record: the earliest time of impact found for a fast body, as a fraction of the step (1: none). */
    #fraction = new Float64Array(64);
    /**
     * Shape records this step: those of the grid, then the still ones met (`#stillPairs`); whether the grid was built
     * over the first ones (a step without moving bodies has none).
     */
    #shapes = 0;
    #gridBuilt = false;
    /** Shape records of the grid this step (the first ones): the others are the still ones met. */
    #moving = 0;
    // the grid of the step: its cells, the first and last of the area, the columns, direct or hashed buckets
    #gridX0 = 0;
    #gridY0 = 0;
    #gridX1 = -1;
    #gridY1 = -1;
    #columns = 0;
    #dense = true;
    #hashMask = 0;
    /** The shape records near a sweep (`#nearby`), each once: a record was met when its stamp is the query's. */
    readonly #found: number[] = [];
    #seen = new Uint32Array(64);
    #query = 0;
    /** The fast shape and the other one at the start and at the end of the step; a moved copy; the middle of a shape. */
    readonly #ccdA = createPolygon();
    readonly #ccdB = createPolygon();
    readonly #startA: ConvexOutline = { points: this.#ccdA.vertices, count: 0, radius: 0 };
    readonly #startB: ConvexOutline = { points: this.#ccdB.vertices, count: 0, radius: 0 };
    readonly #gap: DistanceResult = { distance: 0, ax: 0, ay: 0, bx: 0, by: 0, normalX: 0, normalY: 0 };
    readonly #endA: ConvexOutline = { points: new Float64Array(16), count: 0, radius: 0 };
    readonly #endB: ConvexOutline = { points: new Float64Array(16), count: 0, radius: 0 };
    readonly #moved: ConvexOutline = { points: new Float64Array(16), count: 0, radius: 0 };
    readonly #middle: ConvexOutline = { points: new Float64Array(2), count: 1, radius: 0 };
    readonly #sweepA: Sweep = { x: 0, y: 0, dx: 0, dy: 0, turn: 0 };
    readonly #sweepB: Sweep = { x: 0, y: 0, dx: 0, dy: 0, turn: 0 };
    /** The colliders in two AABB trees: the still ones meet the moving ones there, the queries read both. */
    readonly #tree: ColliderTree;
    /** By leaf of the still tree: the shape record made for it this step (when its stamp is the step's). */
    #stillStamp = new Uint32Array(64);
    #stillRecord = new Int32Array(64);
    /** The moving shape record looking into the still tree, and its box. */
    #near = 0;
    readonly #nearBox = new Rect();
    readonly #meetStill = (proxy: number): void => this.#meet(proxy);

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
        this.sleepSpeed = options.sleepSpeed ?? 5;
        this.sleepAngularSpeed = options.sleepAngularSpeed ?? 0.5;
        this.sleepTime = options.sleepTime ?? 0.5;
        this.jointHertz = options.jointHertz ?? 60;
        this.jointDamping = options.jointDamping ?? 2;
        this.debug = debugDefaults(options.debug);

        this.#t = world.fields(Transform);
        this.#v = world.fields(Velocity);
        this.#b = world.fields(Body);
        this.#c = world.fields(Collider);
        this.#oneWay = world.fields(OneWay);
        this.#bodies = world.query([Transform, Velocity, Body]);
        this.#colliders = world.query([Transform, Velocity, Body, Collider]);
        this.#parts = world.query([Transform, Collider, Parent], { none: [Body] });
        this.#all = world.query([Transform, Collider]);
        this.#points = world.query([Transform, Velocity, Body], { none: [Collider] });
        this.#events = new CollisionDispatcher(world);
        this.#tree = new ColliderTree(world, this.#all);
        this.#undo.push(() => this.#tree.destroy());
        this.#queries = new ColliderQueries(world, this.#all, true, this.#tree);
        this.#walls = new BoundsWalls(world);
        const gone = { removed: (e: number): void => this.#gone(e) };
        this.#undo.push(this.#all.observe(gone), this.#bodies.observe(gone));
        this.#joints = new JointSolver(world);
        // a joint gone (destroyed, broken, or with one of its bodies) lets its bodies go: they wake
        const unjoined = { removed: (e: number): void => this.#unjoin(e) };
        this.#undo.push(this.#joints.query.observe(unjoined));
        this.#undo.push(world.addSystem(dt => this.step(dt), { phase: "physics" }));
        this.#undo.push(
            world.addDebugOverlay({
                info: (): string[] => this.#debugLines(),
                draw: (g: Graphics, camera: Camera): void => drawPhysicsDebug(g, camera, this, this.#all),
            }),
        );
    }

    /** Listens to an event of every collider; returns a function that stops listening. */
    public on<K extends keyof PhysicsEvents>(event: K, listener: PhysicsEvents[K]): () => void {
        return this.#events.on(event, listener);
    }

    /**
     * The contacts of an entity at the last step (the normal goes from it to the other one): of a collider, or of a
     * body with all its colliders (a compound body).
     */
    public contactsOf(entity: Entity | number, out: EntityContact[] = []): EntityContact[] {
        const index = typeof entity === "number" ? entity : entity.index;
        const c = this.#contacts;

        if (!this.world.isAlive(index)) {
            return out;
        }

        for (let k = 0; k < c.count; k++) {
            const a = c.a[k] as number;
            const b = c.b[k] as number;

            if (!this.#touching(c, k) || !this.world.isAlive(a) || !this.world.isAlive(b)) {
                continue;
            }

            const bodyA = this.#carrier(a);
            const bodyB = this.#carrier(b);
            const onA = a === index || bodyA === index;

            if (!onA && b !== index && bodyB !== index) {
                continue;
            }

            const sign = onA ? 1 : -1;
            // + 0 turns -0 into 0
            const normalX = (c.nx[k] as number) * sign + 0;
            const normalY = (c.ny[k] as number) * sign + 0;
            const otherEntity = this.world.entity(onA ? b : a);
            out.push({
                other: otherEntity,
                normalX,
                normalY,
                depth: this.#depth(c, k),
                pointX: c.px[k] as number,
                pointY: c.py[k] as number,
                body: this.world.entity(onA ? bodyA : bodyB),
                otherBody: this.world.entity(onA ? bodyB : bodyA),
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

    /** Wakes the body of an entity (a collider, or a body) at once; its island wakes with it at the next step. */
    public wake(entity: Entity | number): void {
        const body = this.#bodyIndex(entity);

        if (body >= 0) {
            this.#b.sleeping[body] = 0;
            this.#rest.forget(body);
        }
    }

    /**
     * Puts the body of an entity to sleep at once, with the bodies of its island at the last step (none: the body
     * alone, its contacts found at the next step). Nothing with `sleep: false`, or for a body that is not dynamic.
     */
    public sleep(entity: Entity | number): void {
        const body = this.#bodyIndex(entity);

        if (!this.#sleep || body < 0 || this.#b.type[body] !== BodyType.Dynamic) {
            return;
        }

        const record = this.#recordAt(body);
        const islands = this.#islands;

        if (record < 0 || record >= islands.count) {
            this.#putToSleep(body, false);
            return;
        }

        const root = islands.find(record);

        for (let r = 0; r < islands.count; r++) {
            if (this.#type[r] === BodyType.Dynamic && islands.find(r) === root) {
                this.#putToSleep(this.#body[r] as number, true);
            }
        }
    }

    public reset(): void {
        this.#contacts.clear();
        this.#previous.clear();
        this.#rest.clear();
        this.#islands.count = 0;
        this.#joints.clear();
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
        const data: BuiltinState = {
            contacts: this.#contacts.save(),
            silent: this.#silent,
            walls: this.#walls.save(),
            rest: this.#rest.save(this.world.capacity),
            joints: this.#joints.save(),
        };
        return { engine: this.kind, data };
    }

    public restore(state: PhysicsSnapshot): void {
        if (state.engine !== this.kind) {
            throw new Error(`Physics.restore: a snapshot of the "${state.engine}" engine, not of "${this.kind}"`);
        }

        const data = state.data as BuiltinState;
        this.#previous.clear();
        this.#contacts.load(data.contacts);
        this.#walls.load(data.walls);
        this.#silent = data.silent;
        this.#islands.count = 0;
        this.#joints.load(data.joints);

        if (data.rest) {
            this.#rest.load(data.rest);
        } else {
            this.#rest.clear();
        }

        // a snapshot made before the sleep: the bodies of the pairs from their colliders
        if (!data.contacts.bodyA) {
            const c = this.#contacts;

            for (let k = 0; k < c.count; k++) {
                c.bodyA[k] = this.#carrier(c.a[k] as number);
                c.bodyB[k] = this.#carrier(c.b[k] as number);
            }
        }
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
        const joints = this.#joints;
        // a joint the game wrote wakes its bodies, before their records say whether they sleep
        joints.collect(this.#wakeBody);
        this.#broadphase();
        this.#jointRecords();
        this.#joinIslands();
        this.#prepare();
        // soft step: per substep, gravity, warm start, the solve with the push, the motion, then
        // a relax pass without it; the joints before the contacts in each pass
        const substeps = Math.max(1, Math.round(this.substeps));
        const h = dt / substeps;
        const q = this.#k;
        const records = this.#s;
        const constraints = this.#m;
        const solve = this.#solve;
        const pass = this.#jointPass;
        this.#soften(h);
        solve.h = h;
        solve.push = this.pushSpeed;
        pass.h = h;
        softness(Math.min(this.jointHertz, 0.5 / h), this.jointDamping, h, pass.soft, 0);
        joints.prepare(records, h);
        const jointed = joints.count > 0;

        for (let i = 0; i < substeps; i++) {
            accelerate(records, this.#motion, this.#records, h);

            if (jointed) {
                joints.warmStart(records);
            }

            warmStart(q, constraints, records);
            solve.bias = true;
            pass.bias = true;

            if (jointed) {
                joints.solve(records, pass);
            }

            solveContacts(q, constraints, records, solve);
            integrate(records, this.#motion, this.#records, h);
            solve.bias = false;
            pass.bias = false;

            if (jointed) {
                joints.solve(records, pass);
            }

            solveContacts(q, constraints, records, solve);
        }

        restitute(q, constraints, records, BOUNCE_THRESHOLD);
        storeImpulses(q, constraints, this.#contacts);
        joints.finish(h);
        // the fast bodies back to their time of impact, before their records are written to the world
        this.#continuous();
        this.#scatter();
        // a compound body without a collider of its own is a body, not a point
        integratePoints(this.world, this.#points, this.gravity, this.bounds, dt, this.#carries);
        this.#fallAsleep(dt);
        this.#fireEvents();
        this.#breakJoints();
        let touching = 0;

        for (let k = 0; k < this.#contacts.count; k++) {
            if (this.#touching(this.#contacts, k)) {
                touching++;
            }
        }

        this.stats.bodies = this.#bodies.count;
        this.stats.contacts = touching;
        // the queries check the boxes of the moving colliders again
        this.#tree.touch();
        this.stats.time = performance.now() - start;
    }

    /** Grid cell used by the last broadphase, in units. */
    public get lastCellSize(): number {
        return this.#cell;
    }

    // ── steps ────────────────────────────────────────────────────────────

    /**
     * Copies the state of the moving colliders into the step's records, then builds a grid over their boxes and runs
     * the narrowphase on the overlapping pairs; the still colliders (static, or on a sleeping body) wait in an AABB tree,
     * where each moving box looks for them (`#stillPairs`): they get a record only when one comes near. A record is two
     * cache lines, in the order of the collider list: the solver then reads one place per body instead of a column per
     * field.
     */
    #broadphase(): void {
        const own = this.#colliders;
        const parts = this.#parts;
        const n = own.count + parts.count;
        this.#reserve(n);
        this.#reserveSlots(this.world.capacity);
        this.#stamp = (this.#stamp + 1) >>> 0 || 1;
        // the boxes grow by half the speculative distance on each side: pairs that close overlap
        this.#margin = Math.max(4 * this.slop, TOUCH);
        this.#records = 0;
        this.#sleepers = 0;
        this.#extent = 0;
        let n2 = 0;
        let colliders = 0;
        const frame = this.#frame;
        const tree = this.#tree;
        const bodyType = this.#b.type;
        // the still colliders as the game left them, the new ones in their tree
        tree.sync(false);

        for (let i = 0; i < own.count; i++) {
            const e = own.entities[i] as number;

            if (!this.world.isAlive(e)) {
                continue;
            }

            colliders++;

            // a static collider waits in the still tree, without a record
            if (bodyType[e] === BodyType.Static && tree.isStill(e)) {
                continue;
            }

            const record = this.#recordOf(e, this.#c.kind[e] === ColliderKind.Circle);

            // and a sleeping one, once its record says that it still sleeps
            if (this.#asleep[record] === ASLEEP && tree.isStill(e)) {
                continue;
            }

            frame.x = this.#c.offsetX[e] as number;
            frame.y = this.#c.offsetY[e] as number;
            frame.rotation = this.#c.angle[e] as number;
            n2 += this.#addShape(n2, e, record, frame);
        }

        // the parts of compound bodies: children without a body, carried by an ancestor's
        for (let i = 0; i < parts.count; i++) {
            const e = parts.entities[i] as number;

            if (!this.world.isAlive(e)) {
                continue;
            }

            const body = colliderBody(this.world, e, frame);

            if (body < 0 || !this.world.isAlive(body) || !this.world.has(body, Velocity)) {
                continue;
            }

            const record = this.#recordOf(body, false);
            // the record may come from the body's own circle, placed without turning it
            const turn = this.#t.rotation[body] as number;
            this.#pose[record * 4 + 2] = Math.cos(turn);
            this.#pose[record * 4 + 3] = Math.sin(turn);
            n2 += this.#addShape(n2, e, record, frame);
            colliders++;
        }

        const minX = this.#minX;
        const minY = this.#minY;
        const maxX = this.#maxX;
        const maxY = this.#maxY;
        const types = this.#type;
        const asleep = this.#asleep;
        const bodyOf = this.#bodyOf;
        // the area of the moving colliders: every pair has one, the rest of a static or sleeping one is no use
        let dMinX = Infinity;
        let dMinY = Infinity;
        let dMaxX = -Infinity;
        let dMaxY = -Infinity;

        for (let k = 0; k < n2; k++) {
            const r = bodyOf[k] as number;

            if (types[r] !== BodyType.Static && asleep[r] !== ASLEEP) {
                dMinX = Math.min(dMinX, minX[k] as number);
                dMinY = Math.min(dMinY, minY[k] as number);
                dMaxX = Math.max(dMaxX, maxX[k] as number);
                dMaxY = Math.max(dMaxY, maxY[k] as number);
            }
        }

        this.stats.colliders = colliders;
        this.#shapes = n2;
        this.#moving = n2;
        this.#gridBuilt = false;

        const swap = this.#previous;
        this.#previous = this.#contacts;
        this.#contacts = swap;
        this.#contacts.clear();
        this.stats.candidates = 0;
        this.#carryFrozen();

        // nothing moves: no pair to find
        if (dMinX > dMaxX) {
            return;
        }

        const extent = this.#extent;
        this.#stillPairs(n2);

        if (n2 < 2) {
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
        this.#gridX0 = gx0;
        this.#gridY0 = gy0;
        this.#gridX1 = gx1;
        this.#gridY1 = gy1;
        this.#columns = columns;
        this.#dense = dense;
        this.#hashMask = hashMask;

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
        this.#gridBuilt = true;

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

    /**
     * The record of a body in this step, made the first time one of its colliders is met: its center of mass, its
     * pose (`#pose`) for the shapes it carries, whether it sleeps, and, awake, its velocities, inverse masses,
     * accelerations and damping (`#motionOf`). `round`: its only collider is a circle on its origin, no need to turn.
     */
    #recordOf(e: number, round: boolean): number {
        if (this.#stampOf[e] === this.#stamp) {
            return this.#slotOf[e] as number;
        }

        const t = this.#t;
        const b = this.#b;
        const s = this.#s;
        const r = this.#records++;
        this.#stampOf[e] = this.#stamp;
        this.#slotOf[e] = r;
        const type = b.type[e] as number;
        const lx = b.centerX[e] as number;
        const ly = b.centerY[e] as number;
        const turn = t.rotation[e] as number;
        let cos = 1;
        let sin = 0;

        // a circle on its center of mass looks the same at any angle: no trigonometry for the balls
        if (turn !== 0 && !(round && lx === 0 && ly === 0)) {
            cos = Math.cos(turn);
            sin = Math.sin(turn);
        }

        const px = t.x[e] as number;
        const py = t.y[e] as number;
        const o = r * STRIDE;
        const centerX = px + lx * cos - ly * sin;
        const centerY = py + lx * sin + ly * cos;
        s[o + X] = centerX;
        s[o + Y] = centerY;
        s[o + QC] = 1;
        s[o + QS] = 0;
        s[o + TURN] = 0;
        this.#from[r * 2] = centerX;
        this.#from[r * 2 + 1] = centerY;
        this.#size[r] = 0;
        this.#thin[r] = Number.POSITIVE_INFINITY;
        this.#keep[r] = 0;
        this.#type[r] = type;
        this.#body[r] = e;
        const pose = this.#pose;
        pose[r * 4] = px;
        pose[r * 4 + 1] = py;
        pose[r * 4 + 2] = cos;
        pose[r * 4 + 3] = sin;
        let asleep = AWAKE;

        if (type === BodyType.Dynamic) {
            asleep = this.#sleepOf(e);
        } else if (b.sleeping[e] === 1) {
            // only dynamic bodies sleep
            b.sleeping[e] = 0;
            this.#rest.forget(e);
        }

        this.#asleep[r] = asleep;

        if (asleep !== AWAKE) {
            this.#sleepers++;
        }

        if (asleep === AWAKE) {
            this.#motionOf(r, e);
        } else {
            this.#still(r);
        }

        return r;
    }

    /**
     * The motion of body record `r` (entity `e`): its velocities, inverse masses, accelerations over the step
     * (gravity, forces, torque, cleared here) and damping, and whether it drops through the `OneWay` colliders.
     */
    #motionOf(r: number, e: number): void {
        const v = this.#v;
        const b = this.#b;
        const s = this.#s;
        const h = this.#h;
        const sub = h / this.substeps;
        const type = this.#type[r] as number;
        const moving = type !== BodyType.Static;
        const locked = type === BodyType.Dynamic && b.lockRotation[e] === 1;
        const inv = b.invMass[e] as number;
        const invInertia = b.invInertia[e] as number;
        const o = r * STRIDE;
        this.#motion[r] = type;
        s[o + VX] = moving ? (v.x[e] as number) : 0;
        s[o + VY] = moving ? (v.y[e] as number) : 0;
        s[o + W] = moving && !locked ? (v.angular[e] as number) : 0;
        s[o + INV_MASS] = inv;
        s[o + INV_INERTIA] = invInertia;
        let ax = 0;
        let ay = 0;
        let alpha = 0;
        let damping = 1;
        let angularDamping = 1;

        if (type === BodyType.Dynamic) {
            const scale = b.gravityScale[e] as number;
            ax = this.gravity.x * scale + (b.forceX[e] as number) * inv;
            ay = this.gravity.y * scale + (b.forceY[e] as number) * inv;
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
        const drop = b.dropThrough[e] as number;
        this.#dropping[r] = drop > 0 ? 1 : 0;

        if (drop > 0) {
            b.dropThrough[e] = Math.max(drop - h, 0);
        }
    }

    /** A sleeping body record: still, out of the solver (as heavy as a static body) and of the motion. */
    #still(r: number): void {
        const s = this.#s;
        const o = r * STRIDE;
        this.#motion[r] = BodyType.Static;
        s[o + VX] = 0;
        s[o + VY] = 0;
        s[o + W] = 0;
        s[o + INV_MASS] = 0;
        s[o + INV_INERTIA] = 0;
        s[o + AX] = 0;
        s[o + AY] = 0;
        s[o + ALPHA] = 0;
        s[o + DAMPING] = 1;
        s[o + ANGULAR_DAMPING] = 1;
        this.#dropping[r] = 0;
    }

    /**
     * Whether dynamic body `e` sleeps this step: `ASLEEP` where the engine left it, `SETTLING` when created asleep
     * (or after `reset()`: its contacts are found again before it counts as still), `AWAKE` otherwise. A write of the
     * game wakes it: its position, velocity or forces, `dropThrough`, `canSleep` set to 0, `sleeping` set to 0.
     */
    #sleepOf(e: number): number {
        const b = this.#b;
        const rest = this.#rest;
        const known = rest.known[e] === 1;

        if (b.sleeping[e] !== 1) {
            // woken by the game: it rests again from 0
            if (known) {
                rest.forget(e);
            }

            return AWAKE;
        }

        const v = this.#v;
        let disturbed =
            !this.#sleep
            || b.canSleep[e] !== 1
            || v.x[e] !== 0
            || v.y[e] !== 0
            || v.angular[e] !== 0
            || b.forceX[e] !== 0
            || b.forceY[e] !== 0
            || b.torque[e] !== 0
            || (b.dropThrough[e] as number) > 0;

        if (!disturbed && known) {
            const t = this.#t;
            const pose = rest.pose;
            disturbed = t.x[e] !== pose[e * 3] || t.y[e] !== pose[e * 3 + 1] || t.rotation[e] !== pose[e * 3 + 2];
        }

        if (disturbed) {
            b.sleeping[e] = 0;
            rest.forget(e);
            return AWAKE;
        }

        return known ? ASLEEP : SETTLING;
    }

    /**
     * The record of collider `e` (at `k`), carried by body record `r` at `frame` (the place of its shape on the body):
     * its shape placed in the world, and its box swept over the step (its move, and how far it may turn, for the
     * speculative contacts). A chain takes one record per segment, from `k` on; returns the records taken.
     */
    #addShape(k: number, e: number, r: number, frame: ColliderFrame): number {
        // room for it: a chain before it may have taken more records than the colliders counted
        this.#reserve(k + 1);
        const c = this.#c;
        const g = this.#g;
        const s = this.#s;
        const pose = this.#pose;
        const o = r * STRIDE;
        const px = pose[r * 4] as number;
        const py = pose[r * 4 + 1] as number;
        const cos = pose[r * 4 + 2] as number;
        const sin = pose[r * 4 + 3] as number;
        const kind = c.kind[e] as number;
        const ox = frame.x;
        const oy = frame.y;
        const shapeX = px + ox * cos - oy * sin;
        const shapeY = py + ox * sin + oy * cos;
        let shapeCos = cos;
        let shapeSin = sin;

        if (frame.rotation !== 0) {
            const turn = (this.#t.rotation[this.#body[r] as number] as number) + frame.rotation;
            shapeCos = Math.cos(turn);
            shapeSin = Math.sin(turn);
        }

        const flags = this.#flagsOf(e);

        if (kind === ColliderKind.Chain) {
            return this.#addChain(k, e, r, shapeX, shapeY, shapeCos, shapeSin, flags);
        }

        const centerX = s[o + X] as number;
        const centerY = s[o + Y] as number;
        // the farthest a point of the shape is from the center of mass
        // (Math.hypot is much slower than a square root, and these never overflow)
        const armX = shapeX - centerX;
        const armY = shapeY - centerY;
        const arm = Math.sqrt(armX * armX + armY * armY);
        const radius = c.radius[e] as number;
        let hw = radius;
        let hh = radius;
        // the box around the shape, from its center
        let loX = -radius;
        let loY = -radius;
        let hiX = radius;
        let hiY = radius;
        let reach = arm;
        // the least distance from the shape's middle to its outline: a circle's or a capsule's radius
        let thin = radius;

        if (kind === ColliderKind.Box) {
            hw = (c.width[e] as number) / 2;
            hh = (c.height[e] as number) / 2;
            hiX = Math.abs(shapeCos) * hw + Math.abs(shapeSin) * hh;
            hiY = Math.abs(shapeSin) * hw + Math.abs(shapeCos) * hh;
            loX = -hiX;
            loY = -hiY;
            reach = arm + Math.sqrt(hw * hw + hh * hh);
            thin = Math.min(hw, hh);
        } else if (kind === ColliderKind.Capsule) {
            // half the core, along the capsule's own y
            hh = Math.max((c.height[e] as number) / 2 - radius, 0);
            hiX = Math.abs(shapeSin) * hh + radius;
            hiY = Math.abs(shapeCos) * hh + radius;
            loX = -hiX;
            loY = -hiY;
            reach = arm + hh + radius;
        } else if (kind === ColliderKind.Polygon || kind === ColliderKind.Segment) {
            const local = c.points[e] ?? NO_POINTS;
            loX = loY = Infinity;
            hiX = hiY = -Infinity;
            reach = 0;

            for (let i = 0; i < local.length; i += 2) {
                const lx = local[i] as number;
                const ly = local[i + 1] as number;
                const x = lx * shapeCos - ly * shapeSin;
                const y = lx * shapeSin + ly * shapeCos;
                loX = Math.min(loX, x);
                loY = Math.min(loY, y);
                hiX = Math.max(hiX, x);
                hiY = Math.max(hiY, y);
                const dx = armX + x;
                const dy = armY + y;
                reach = Math.max(reach, Math.sqrt(dx * dx + dy * dy));
            }

            if (local.length === 0) {
                loX = loY = hiX = hiY = 0;
            }

            thin = kind === ColliderKind.Polygon ? insideDistance(local) : 0;
        }

        const og = k * GS;
        g[og + G_X] = shapeX;
        g[og + G_Y] = shapeY;
        g[og + G_COS] = shapeCos;
        g[og + G_SIN] = shapeSin;
        g[og + G_HW] = hw;
        g[og + G_HH] = hh;
        g[og + G_KIND] = kind;
        g[og + G_SENSOR] = c.sensor[e] as number;
        g[og + G_LAYER] = c.layer[e] as number;
        g[og + G_MASK] = c.mask[e] as number;
        g[og + G_REACH] = reach;
        g[og + G_RADIUS] = kind === ColliderKind.Polygon || kind === ColliderKind.Segment ? 0 : radius;
        g[og + G_FLAGS] = flags;
        g[og + G_PART] = 0;
        this.#entity[k] = e;
        this.#bodyOf[k] = r;
        this.#extent += Math.max(hiX - loX, hiY - loY);
        this.#sweep(k, r, shapeX + loX, shapeY + loY, shapeX + hiX, shapeY + hiY, reach);
        // the farthest point of the body (a circle turns its outline, not its place)
        const far = kind === ColliderKind.Circle ? reach + radius : reach;
        this.#size[r] = Math.max(this.#size[r] as number, far);
        this.#thin[r] = Math.min(this.#thin[r] as number, thin);
        return 1;
    }

    /**
     * The records of a chain collider (`e`, placed at shapeX, shapeY, turned by cos, sin): one per segment from `k` on,
     * each with its two ghost vertices in `#chain`; returns their number.
     */
    #addChain(
        k: number,
        e: number,
        r: number,
        shapeX: number,
        shapeY: number,
        cos: number,
        sin: number,
        flags: number,
    ): number {
        const local = this.#c.points[e] ?? NO_POINTS;
        const count = local.length / 2;
        const loop = this.#c.loop[e] === 1 && count >= 3;
        const segments = loop ? count : count - 1;

        if (segments < 1) {
            return 0;
        }

        this.#reserve(k + segments);

        if (this.#chainPoints.length < local.length) {
            this.#chainPoints = new Float64Array(local.length);
        }

        const placed = this.#chainPoints;

        for (let i = 0; i < count; i++) {
            const lx = local[i * 2] as number;
            const ly = local[i * 2 + 1] as number;
            placed[i * 2] = shapeX + lx * cos - ly * sin;
            placed[i * 2 + 1] = shapeY + lx * sin + ly * cos;
        }

        for (let i = 0; i < segments; i++) {
            this.#placeSegment(k + i, e, r, i, placed, count, loop, flags, cos, sin);
        }

        // a chain has no thickness: any move of a dynamic body made of one is fast
        this.#thin[r] = 0;

        return segments;
    }

    /**
     * The record `k` of segment `i` of a chain collider (`e`, carried by body record `r`), from its `count` points
     * placed in the world: its two ends, its two ghost vertices in `#chain`, its swept box.
     */
    #placeSegment(
        k: number,
        e: number,
        r: number,
        i: number,
        placed: Float64Array,
        count: number,
        loop: boolean,
        flags: number,
        cos: number,
        sin: number,
    ): void {
        const s = this.#s;
        const o = r * STRIDE;
        const centerX = s[o + X] as number;
        const centerY = s[o + Y] as number;
        const g = this.#g;
        const chain = this.#chain;
        const at = k * SEGMENT_SIZE;
        placeChainSegment(placed, count, loop, i, chain, at);
        const x1 = chain[at] as number;
        const y1 = chain[at + 1] as number;
        const x2 = chain[at + 2] as number;
        const y2 = chain[at + 3] as number;
        const reach1 = Math.sqrt((x1 - centerX) ** 2 + (y1 - centerY) ** 2);
        const reach2 = Math.sqrt((x2 - centerX) ** 2 + (y2 - centerY) ** 2);
        const og = k * GS;
        g[og + G_X] = (x1 + x2) / 2;
        g[og + G_Y] = (y1 + y2) / 2;
        g[og + G_COS] = cos;
        g[og + G_SIN] = sin;
        g[og + G_HW] = 0;
        g[og + G_HH] = 0;
        g[og + G_KIND] = ColliderKind.Chain;
        g[og + G_SENSOR] = this.#c.sensor[e] as number;
        g[og + G_LAYER] = this.#c.layer[e] as number;
        g[og + G_MASK] = this.#c.mask[e] as number;
        g[og + G_REACH] = Math.max(reach1, reach2);
        g[og + G_RADIUS] = 0;
        g[og + G_FLAGS] = flags | CHAIN;
        g[og + G_PART] = i + 1;
        this.#entity[k] = e;
        this.#bodyOf[k] = r;
        const loX = Math.min(x1, x2);
        const loY = Math.min(y1, y2);
        const hiX = Math.max(x1, x2);
        const hiY = Math.max(y1, y2);
        this.#extent += Math.max(hiX - loX, hiY - loY);
        this.#sweep(k, r, loX, loY, hiX, hiY, Math.max(reach1, reach2));
        this.#size[r] = Math.max(this.#size[r] as number, reach1, reach2);
    }

    /**
     * The pairs of the moving shape records (below `moving`) with the still colliders: each box, swept over the step and
     * grown by half the speculative distance, looks into the still tree, as the grid would have met it.
     */
    #stillPairs(moving: number): void {
        const still = this.#tree.still;

        if (still.count === 0) {
            return;
        }

        const pad = this.#margin / 2;
        const box = this.#nearBox;

        for (let k = 0; k < moving; k++) {
            const r = this.#bodyOf[k] as number;

            // the part of a static or sleeping body: a still one never moves into it
            if (this.#type[r] === BodyType.Static || this.#asleep[r] === ASLEEP) {
                continue;
            }

            const minX = (this.#minX[k] as number) - pad;
            const minY = (this.#minY[k] as number) - pad;
            const width = (this.#maxX[k] as number) + pad - minX;
            const height = (this.#maxY[k] as number) + pad - minY;
            this.#near = k;
            still.query(box.set(minX, minY, width, height), this.#meetStill);
        }
    }

    /** A leaf of the still tree met by moving shape record `#near`: the record of that still collider, then the pair. */
    #meet(proxy: number): void {
        const k = this.#stillShape(proxy);

        if (k >= 0) {
            this.#test(this.#near, k);
        }
    }

    /**
     * The shape record of a leaf of the still tree this step, made the first time it is met; -1 when its collider is in
     * the grid (its body awake this step: woken by the game, or created asleep and settling) or gone.
     */
    #stillShape(proxy: number): number {
        const item = this.#tree.still.item(proxy);
        const e = itemEntity(item);
        const r = this.#recordAt(e);

        if (r >= 0 && this.#type[r] !== BodyType.Static && this.#asleep[r] !== ASLEEP) {
            return -1;
        }

        if (!this.#colliders.has(e)) {
            return -1;
        }

        if (proxy >= this.#stillStamp.length) {
            const size = 2 ** Math.ceil(Math.log2(proxy + 1));
            this.#stillStamp = grown(this.#stillStamp, size);
            this.#stillRecord = grown(this.#stillRecord, size);
        }

        let k = this.#stillRecord[proxy] as number;

        if (this.#stillStamp[proxy] !== this.#stamp) {
            k = this.#addStill(e, itemPart(item));
            this.#stillStamp[proxy] = this.#stamp;
            this.#stillRecord[proxy] = k;
        }

        return k;
    }

    /** The shape record of a still collider (`part`: a segment of a chain, -1 for a whole shape), after the others. */
    #addStill(e: number, part: number): number {
        const c = this.#c;
        const r = this.#recordOf(e, c.kind[e] === ColliderKind.Circle);
        const k = this.#shapes;
        // made during the sweeps of the fast bodies, it is not one of them
        this.#fast[r] = 0;

        if (part < 0) {
            const frame = this.#frame;
            frame.x = c.offsetX[e] as number;
            frame.y = c.offsetY[e] as number;
            frame.rotation = c.angle[e] as number;
            this.#shapes += this.#addShape(k, e, r, frame);
            return k;
        }

        // a segment of a chain, from the points the tree keeps placed
        const outline = this.#tree.outline(e);

        if (!outline) {
            return -1;
        }

        this.#reserve(k + 1);
        const turn = (this.#t.rotation[e] as number) + (c.angle[e] as number);
        const loop = c.loop[e] === 1 && outline.count >= 3;
        const flags = this.#flagsOf(e);
        this.#placeSegment(k, e, r, part, outline.points, outline.count, loop, flags, Math.cos(turn), Math.sin(turn));
        this.#shapes++;
        return k;
    }

    /** The box of shape record `k` (from its world box), grown by half the speculative distance and swept over the step. */
    #sweep(k: number, r: number, loX: number, loY: number, hiX: number, hiY: number, reach: number): void {
        const s = this.#s;
        const h = this.#h;
        const o = r * STRIDE;
        const pad = this.#margin / 2;
        const vx = s[o + VX] as number;
        const vy = s[o + VY] as number;
        const dx = (vx + (s[o + AX] as number) * h) * h;
        const dy = (vy + (s[o + AY] as number) * h) * h;
        const spin = Math.min(Math.abs(s[o + W] as number) * h, Math.PI) * reach;
        this.#minX[k] = loX - pad - spin + Math.min(dx, 0);
        this.#minY[k] = loY - pad - spin + Math.min(dy, 0);
        this.#maxX[k] = hiX + pad + spin + Math.max(dx, 0);
        this.#maxY[k] = hiY + pad + spin + Math.max(dy, 0);
    }

    /** What collider `e` asks of the step: `OneWay` (not on a sensor), its hooks, a moving surface. */
    #flagsOf(e: number): number {
        const c = this.#c;
        let flags = 0;

        if (c.sensor[e] !== 1 && this.world.has(e, OneWay)) {
            flags |= ONE_WAY;
        }

        const hooks = c.hooks[e] as number;

        if (hooks & ContactHooks.Filter) {
            flags |= FILTER;
        }

        if (hooks & ContactHooks.Modify) {
            flags |= MODIFY;
        }

        if (c.tangentSpeed[e] !== 0) {
            flags |= MOVING;
        }

        return flags;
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

        const ra = this.#bodyOf[i] as number;
        const rb = this.#bodyOf[j] as number;

        // two parts of the same body never meet; a sleeping pair is the one of the last step (`#carryFrozen`)
        if (ra === rb || this.#frozen(ra, rb) || this.#joinedApart(ra, rb)) {
            return;
        }

        const s = this.#s;
        const g = this.#g;
        const typeA = this.#type[ra] as number;
        const typeB = this.#type[rb] as number;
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
        let ia = ra;
        let ib = rb;

        if (ea > eb) {
            const e = ea;
            ea = eb;
            eb = e;
            ia = rb;
            ib = ra;
            ga = j * GS;
            gb = i * GS;
        }

        const flags = (g[ga + G_FLAGS] as number) | (g[gb + G_FLAGS] as number);
        // a chain's segment: the other shape is never one (chains and segments do not meet)
        const part = Math.max(g[ga + G_PART] as number, g[gb + G_PART] as number);
        const filter = this.hooks.filterPair;

        if (flags & FILTER && filter && !filter(ea, eb)) {
            return;
        }

        const sensor = g[ga + G_SENSOR] || g[gb + G_SENSOR] ? 1 : 0;

        // a sensor sees what overlaps it, platforms included
        if (flags & ONE_WAY && !sensor && !this.#oneWayKeeps(ea, eb, part, ga, gb, ia, ib)) {
            return;
        }

        const oa = ia * STRIDE;
        const ob = ib * STRIDE;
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
        const k = c.add(ea, eb, part);
        c.flags[k] = flags;
        c.ia[k] = ia;
        c.ib[k] = ib;
        c.bodyA[k] = this.#body[ia] as number;
        c.bodyB[k] = this.#body[ib] as number;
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

        // two balls: the common case, straight through
        if (g[ga + G_KIND] === ColliderKind.Circle && g[gb + G_KIND] === ColliderKind.Circle) {
            const ax = g[ga + G_X] as number;
            const ay = g[ga + G_Y] as number;
            const bx = g[gb + G_X] as number;
            const by = g[gb + G_Y] as number;
            collideCircles(ax, ay, g[ga + G_HW] as number, bx, by, g[gb + G_HW] as number, reach, this.#manifold);
            return;
        }

        const kindA = g[ga + G_KIND] as number;
        const kindB = g[gb + G_KIND] as number;

        if (kindA === ColliderKind.Chain || kindB === ColliderKind.Chain) {
            this.#collideChain(kindA === ColliderKind.Chain ? ga : gb, kindA === ColliderKind.Chain ? gb : ga, reach);

            // from the segment to the other shape: turned to go from a to b
            if (kindB === ColliderKind.Chain) {
                this.#manifold.normalX = -this.#manifold.normalX;
                this.#manifold.normalY = -this.#manifold.normalY;
            }

            return;
        }

        const polygonA = this.#polygon(ga, this.#polygonA);
        const polygonB = this.#polygon(gb, this.#polygonB);
        collideShapes(polygonA, polygonB, this.slop, reach, this.#manifold);
    }

    /** The manifold of a chain's segment (record `gs`) and another shape (`go`), from the segment: none with a segment. */
    #collideChain(gs: number, go: number, reach: number): void {
        const g = this.#g;
        const m = this.#manifold;
        const kind = g[go + G_KIND] as number;
        const at = (gs / GS) * SEGMENT_SIZE;

        if (kind === ColliderKind.Segment || kind === ColliderKind.Chain) {
            m.count = 0;
            return;
        }

        if (kind === ColliderKind.Circle) {
            const x = g[go + G_X] as number;
            const y = g[go + G_Y] as number;
            collideChainCircle(this.#chain, at, x, y, g[go + G_RADIUS] as number, reach, m);
            return;
        }

        const polygon = this.#polygon(go, this.#polygonB);
        collideChainPolygon(this.#chain, at, polygon, this.slop, reach, m);
    }

    /**
     * Whether a pair with a `OneWay` collider gets its contact this step (records `ga`, `gb` of colliders `ea`, `eb`,
     * carried by body records `ia`, `ib`): never while the body drops through (`Body.dropThrough`); always while it
     * had one at the last step (a body resting on the platform stays on it, however loaded); else when the body is
     * past the platform's solid side, within its margin, and does not move away from it (a body that jumps through
     * gets no contact, nor any event, as it leaves the top).
     */
    #oneWayKeeps(ea: number, eb: number, part: number, ga: number, gb: number, ia: number, ib: number): boolean {
        const g = this.#g;
        const passA = (g[ga + G_FLAGS] as number) & ONE_WAY && this.#dropping[ib] === 1;
        const passB = (g[gb + G_FLAGS] as number) & ONE_WAY && this.#dropping[ia] === 1;

        if (passA || passB) {
            return false;
        }

        if (this.#previous.find(ea, eb, part) >= 0) {
            return true;
        }

        if ((g[ga + G_FLAGS] as number) & ONE_WAY && !this.#oneWayAllows(ea, ga, gb, ia, ib)) {
            return false;
        }

        return !((g[gb + G_FLAGS] as number) & ONE_WAY && !this.#oneWayAllows(eb, gb, ga, ib, ia));
    }

    /**
     * The rule of `OneWay` (`oneWayAllows`) for the platform `platform` (shape record `gp`, body record `rp`) and the
     * shape of record `gb` (body record `rb`), which must not move away from the solid side.
     */
    #oneWayAllows(platform: number, gp: number, gb: number, rp: number, rb: number): boolean {
        const g = this.#g;
        const ow = this.#oneWay;
        const lx = ow.normalX[platform] as number;
        const ly = ow.normalY[platform] as number;
        const cos = g[gp + G_COS] as number;
        const sin = g[gp + G_SIN] as number;
        const nx = lx * cos - ly * sin;
        const ny = lx * sin + ly * cos;
        const s = this.#s;
        const op = rp * STRIDE;
        const ob = rb * STRIDE;
        const awayX = (s[ob + VX] as number) - (s[op + VX] as number);
        const awayY = (s[ob + VY] as number) - (s[op + VY] as number);

        if (awayX * nx + awayY * ny > 0) {
            return false;
        }

        const top = this.#support(gp, nx, ny);
        const bottom = -this.#support(gb, -nx, -ny);
        return bottom >= top - (ow.margin[platform] as number);
    }

    /** The farthest a shape (record `at`) reaches along (dx, dy): the largest dot product of its points. */
    #support(at: number, dx: number, dy: number): number {
        const g = this.#g;
        const kind = g[at + G_KIND] as number;
        const x = g[at + G_X] as number;
        const y = g[at + G_Y] as number;
        const cos = g[at + G_COS] as number;
        const sin = g[at + G_SIN] as number;
        const center = x * dx + y * dy;

        if (kind === ColliderKind.Circle) {
            return center + (g[at + G_RADIUS] as number);
        }

        if (kind === ColliderKind.Box) {
            const along = Math.abs((g[at + G_HW] as number) * (cos * dx + sin * dy));
            const across = Math.abs((g[at + G_HH] as number) * (cos * dy - sin * dx));
            return center + along + across;
        }

        if (kind === ColliderKind.Capsule) {
            const core = Math.abs((g[at + G_HH] as number) * (cos * dy - sin * dx));
            return center + core + (g[at + G_RADIUS] as number);
        }

        if (kind === ColliderKind.Chain) {
            const chain = this.#chain;
            const o = (at / GS) * SEGMENT_SIZE;
            const first = (chain[o] as number) * dx + (chain[o + 1] as number) * dy;
            const second = (chain[o + 2] as number) * dx + (chain[o + 3] as number) * dy;
            return Math.max(first, second);
        }

        const polygon = this.#polygon(at, this.#polygonA);
        const v = polygon.vertices;
        let best = -Infinity;

        for (let i = 0; i < polygon.count; i++) {
            best = Math.max(best, (v[i * 2] as number) * dx + (v[i * 2 + 1] as number) * dy);
        }

        return polygon.count > 0 ? best : center;
    }

    /**
     * The shape of a record as a polygon in the world: a box, a polygon, a segment, a capsule's core (rounded) or a
     * circle (one vertex, rounded).
     */
    #polygon(at: number, out: Polygon): Polygon {
        const g = this.#g;
        const kind = g[at + G_KIND] as number;
        const x = g[at + G_X] as number;
        const y = g[at + G_Y] as number;
        const cos = g[at + G_COS] as number;
        const sin = g[at + G_SIN] as number;

        if (kind === ColliderKind.Box) {
            return boxPolygon(out, x, y, cos, sin, g[at + G_HW] as number, g[at + G_HH] as number);
        }

        if (kind === ColliderKind.Circle) {
            out.vertices[0] = x;
            out.vertices[1] = y;
            out.count = 1;
            out.radius = g[at + G_RADIUS] as number;
            return out;
        }

        if (kind === ColliderKind.Capsule) {
            const core = this.#core;
            const half = g[at + G_HH] as number;
            core[1] = -half;
            core[3] = half;
            return placePolygon(out, core, 2, x, y, cos, sin, g[at + G_RADIUS] as number);
        }

        const record = at / GS;
        const points = this.#c.points[this.#entity[record] as number] ?? NO_POINTS;
        return placePolygon(out, points, points.length / 2, x, y, cos, sin, 0);
    }

    /**
     * Finds each contact's pair in the last step, then builds the solver's constraints, packed side by side: one per
     * manifold that pushes (sensors aside), warm started from the impulses of that pair, friction and restitution
     * mixed from the bodies, the speed of their surfaces summed; then `hooks.preSolve` may change them, or leave the
     * contact out of this step.
     */
    #prepare(): void {
        const c = this.#contacts;
        const prev = this.#previous;
        const s = this.#s;
        const b = this.#b;
        const surface = this.#c.tangentSpeed;
        const preSolve = this.hooks.preSolve;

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
            // a sleeping pair was copied from its contact of the last step
            let was = c.before[k] as number;

            if (c.frozen[k] !== 1) {
                was = prev.find(a, bb, c.part[k] as number);
                c.before[k] = was;
            }

            if (was >= 0) {
                prev.after[was] = k;
            }

            // a sleeping pair keeps what it had: its impulses warm start it when it wakes
            if (this.#dormant(c, k)) {
                continue;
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
            // the bodies that carry the two colliders (themselves, unless compound)
            const bodyA = this.#body[c.ia[k] as number] as number;
            const bodyB = this.#body[c.ib[k] as number] as number;
            const flags = c.flags[k] as number;
            let friction = Math.sqrt((b.friction[bodyA] as number) * (b.friction[bodyB] as number));
            let restitution = Math.max(b.restitution[bodyA] as number, b.restitution[bodyB] as number);
            let tangentSpeed = 0;

            if (flags & MOVING) {
                tangentSpeed = (surface[a] as number) + (surface[bb] as number);
            }

            if (flags & MODIFY && preSolve) {
                c.flags[k] = flags & ~DISABLED;
                const edit = this.#edit;
                edit.point(c, k, bodyA, bodyB);
                edit.approachSpeed = this.#approachSpeed(c, k);
                edit.friction = friction;
                edit.restitution = restitution;
                edit.tangentSpeed = tangentSpeed;
                preSolve(edit);

                if (!edit.enabled) {
                    // nor is it met by the continuous detection
                    c.flags[k] = flags | DISABLED;
                    continue;
                }

                friction = Math.max(edit.friction, 0);
                restitution = Math.max(edit.restitution, 0);
                tangentSpeed = edit.tangentSpeed;
            }

            // restitution only on impact: bouncing a contact already resting would feed the jitter of
            // piles back as energy
            const resting = warm && (prev.depth[was] as number) >= -TOUCH;

            if (resting) {
                restitution = 0;
            }

            const known = warm ? was : -1;

            if (prepareConstraint(q, m, s, c, k, prev, known, friction, restitution, tangentSpeed)) {
                m++;
            }
        }

        this.#m = m;
    }

    /** How fast the points of contact `k` close before the step, units/s: 0 when they part. */
    #approachSpeed(c: Contacts, k: number): number {
        const s = this.#s;
        const oa = (c.ia[k] as number) * STRIDE;
        const ob = (c.ib[k] as number) * STRIDE;
        const nx = c.nx[k] as number;
        const ny = c.ny[k] as number;
        let fastest = 0;

        for (let p = 0; p < (c.points[k] as number); p++) {
            const x = c.x[k * MAX_POINTS + p] as number;
            const y = c.y[k * MAX_POINTS + p] as number;
            const rax = x - (s[oa + X] as number);
            const ray = y - (s[oa + Y] as number);
            const rbx = x - (s[ob + X] as number);
            const rby = y - (s[ob + Y] as number);
            const dvx =
                (s[ob + VX] as number)
                - (s[ob + W] as number) * rby
                - (s[oa + VX] as number)
                + (s[oa + W] as number) * ray;
            const dvy =
                (s[ob + VY] as number)
                + (s[ob + W] as number) * rbx
                - (s[oa + VY] as number)
                - (s[oa + W] as number) * rax;
            fastest = Math.max(fastest, -(dvx * nx + dvy * ny));
        }

        return fastest;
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
        const bodies = this.#body;
        // a sleeping body is left where it lies
        const types = this.#motion;

        for (let i = 0; i < this.#records; i++) {
            if (types[i] === BodyType.Static) {
                continue;
            }

            const o = i * STRIDE;
            const e = bodies[i] as number;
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

    /**
     * collisionStart for the new pairs, collisionEnd for the gone ones; none after `reset()`. A chain and a body are one
     * pair, whatever the segments they touch: a body that slides from one segment to the next gets no event.
     */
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
            events.collision(start, a, b, contact, this.#carrier(a), this.#carrier(b));
        };

        const chains = this.#chainNow;
        const chainsBefore = this.#chainBefore;
        this.#touchingChains(c, chains);
        this.#touchingChains(prev, chainsBefore);
        const span = this.world.capacity;

        // a speculative contact (still apart) is not a collision yet
        for (let k = 0; k < c.count; k++) {
            const was = c.before[k] as number;

            if ((c.flags[k] as number) & CHAIN) {
                const key = (c.a[k] as number) * span + (c.b[k] as number);

                if (chains.get(key) === k && !chainsBefore.has(key)) {
                    fire(c, k, true);
                }
            } else if (this.#touching(c, k) && !(was >= 0 && this.#touching(prev, was))) {
                fire(c, k, true);
            }
        }

        for (let k = 0; k < prev.count; k++) {
            const now = prev.after[k] as number;

            if ((prev.flags[k] as number) & CHAIN) {
                const key = (prev.a[k] as number) * span + (prev.b[k] as number);

                if (chainsBefore.get(key) === k && !chains.has(key)) {
                    fire(prev, k, false);
                }
            } else if (this.#touching(prev, k) && !(now >= 0 && this.#touching(c, now))) {
                fire(prev, k, false);
            }
        }

        this.#fireImpulses();
    }

    /** The touching pairs of a chain in `set`, by entity pair: their first touching contact. */
    #touchingChains(set: Contacts, out: Map<number, number>): void {
        const span = this.world.capacity;
        out.clear();

        for (let k = 0; k < set.count; k++) {
            if (!((set.flags[k] as number) & CHAIN) || !this.#touching(set, k)) {
                continue;
            }

            const key = (set.a[k] as number) * span + (set.b[k] as number);

            if (!out.has(key)) {
                out.set(key, k);
            }
        }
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
        const strongest = this.#chainImpulse;
        const sums = this.#chainTotal;
        const span = this.world.capacity;
        strongest.clear();
        sums.clear();

        // a chain and a body are one pair: the impulses of its segments summed, at the point of the strongest
        for (let k = 0; k < c.count; k++) {
            if (!((c.flags[k] as number) & CHAIN) || this.#dormant(c, k)) {
                continue;
            }

            const key = (c.a[k] as number) * span + (c.b[k] as number);
            const best = strongest.get(key);
            const total = c.normalTotal[k] as number;
            sums.set(key, (sums.get(key) ?? 0) + total);

            if (best === undefined || total > (c.normalTotal[best] as number)) {
                strongest.set(key, k);
            }
        }

        for (let k = 0; k < c.count; k++) {
            let total = c.normalTotal[k] as number;
            const a = c.a[k] as number;
            const b = c.b[k] as number;

            if ((c.flags[k] as number) & CHAIN) {
                const key = a * span + b;

                if (strongest.get(key) !== k) {
                    continue;
                }

                total = sums.get(key) ?? total;
            }

            // a sensor, a contact that did not push, or a sleeping pair (it passed nothing this step)
            if (total <= 0 || this.#dormant(c, k)) {
                continue;
            }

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
            events.impulse(a, b, data, this.#carrier(a), this.#carrier(b));
        }
    }

    // ── sleep ────────────────────────────────────────────────────────────

    /**
     * Copies the sleeping pairs of the last step as they were (`Contacts.copy`): their bodies have not moved, nothing
     * is tested again. A pair whose collider or body is gone ends, and wakes the sleeping bodies it held up.
     */
    #carryFrozen(): void {
        const removed = this.#removed;

        // nothing sleeps: no pair to keep, nobody to wake
        if (this.#sleepers === 0) {
            removed.clear();
            return;
        }

        const prev = this.#previous;
        const c = this.#contacts;
        const gone = removed.size > 0;

        for (let j = 0; j < prev.count; j++) {
            const bodyA = prev.bodyA[j] as number;
            const bodyB = prev.bodyB[j] as number;
            const ra = this.#recordFor(bodyA);
            const rb = this.#recordFor(bodyB);
            let lost = ra < 0 || rb < 0;

            if (gone && !lost) {
                lost =
                    removed.has(prev.a[j] as number)
                    || removed.has(prev.b[j] as number)
                    || removed.has(bodyA)
                    || removed.has(bodyB);
            }

            if (lost) {
                this.#rouse(ra, bodyA);
                this.#rouse(rb, bodyB);
            } else if (this.#frozen(ra, rb)) {
                c.copy(prev, j, ra, rb);
            }
        }

        removed.clear();
    }

    /** The lines of the debug panel: the contacts and the step; the sleep on a line of its own, when on. */
    #debugLines(): string[] {
        const { stats } = this;
        const lines = [`physics: ${stats.contacts} contacts · ${stats.time.toFixed(2)} ms`];

        if (this.#sleep) {
            lines.push(`sleep: ${stats.sleeping} asleep · ${stats.islands} islands`);
        }

        return lines;
    }

    /** Wakes the island of body record `r` (body `e`) in this step; `e` itself when it has no record (it lost its collider). */
    #rouse(r: number, e: number): void {
        if (r >= 0) {
            this.#keep[r] = 1;
        } else if (this.world.isAlive(e) && this.world.has(e, Body)) {
            this.#b.sleeping[e] = 0;
            this.#rest.forget(e);
        }
    }

    /**
     * The islands of this step: a union-find over the contacts between dynamic bodies (sensors aside; the sleeping
     * pairs too, so that a sleeping pile stays one island). An island with a body awake wakes whole: an awake body
     * touches it, or the game woke one of its bodies. A dynamic body that touches a kinematic one moving stays awake.
     */
    #joinIslands(): void {
        if (!this.#sleep) {
            this.#islands.count = 0;
            return;
        }

        const n = this.#records;
        const islands = this.#islands;
        const c = this.#contacts;
        const types = this.#type;
        const asleep = this.#asleep;
        const keep = this.#keep;
        islands.reset(n);

        for (let k = 0; k < c.count; k++) {
            if (c.sensor[k]) {
                continue;
            }

            const ra = c.ia[k] as number;
            const rb = c.ib[k] as number;
            const dynamicA = types[ra] === BodyType.Dynamic;
            const dynamicB = types[rb] === BodyType.Dynamic;

            if (dynamicA && dynamicB) {
                islands.union(ra, rb);
            } else if (dynamicA && !this.#isStill(rb)) {
                keep[ra] = 1;
            } else if (dynamicB && !this.#isStill(ra)) {
                keep[rb] = 1;
            }
        }

        this.#joinJoined();

        if (this.#sleepers === 0) {
            return;
        }

        const awake = this.#awake;
        awake.fill(0, 0, n);

        for (let r = 0; r < n; r++) {
            if (types[r] === BodyType.Dynamic && (asleep[r] === AWAKE || keep[r] === 1)) {
                awake[islands.find(r)] = 1;
            }
        }

        for (let r = 0; r < n; r++) {
            if (asleep[r] !== AWAKE && awake[islands.find(r)] === 1) {
                this.#wake(r);
            }
        }
    }

    /** Wakes body record `r` in this step: back in the solver, its motion read again, its rest from 0. */
    #wake(r: number): void {
        const e = this.#body[r] as number;
        this.#asleep[r] = AWAKE;
        this.#b.sleeping[e] = 0;
        this.#rest.forget(e);
        this.#motionOf(r, e);
    }

    /**
     * The rest of the bodies after the solve. A body rests while its fastest point is slower than `sleepSpeed` (its
     * velocity and its turn, or the moves of the solver when they are faster: a body pushed out of an overlap is not
     * at rest; Box2D v3) and it turns slower than `sleepAngularSpeed`; an island falls asleep once all its bodies have
     * rested `sleepTime`: still, out of the solver, its pairs kept as they are.
     */
    #fallAsleep(dt: number): void {
        if (!this.#sleep) {
            this.stats.sleeping = 0;
            this.stats.islands = 0;
            return;
        }

        const n = this.#records;
        const islands = this.#islands;
        const types = this.#type;
        const asleep = this.#asleep;
        const lowest = this.#lowest;
        const s = this.#s;
        const t = this.#t;
        const b = this.#b;
        const rest = this.#rest;
        const timer = rest.timer;
        const from = this.#from;
        const size = this.#size;
        let sleeping = 0;
        let count = 0;
        lowest.fill(Number.POSITIVE_INFINITY, 0, n);

        for (let r = 0; r < n; r++) {
            if (types[r] !== BodyType.Dynamic) {
                continue;
            }

            const root = islands.find(r);
            const e = this.#body[r] as number;

            if (root === r) {
                count++;
            }

            if (asleep[r] !== AWAKE) {
                sleeping++;

                // created asleep, and nothing woke it: it lies where it is, its contacts found
                if (asleep[r] === SETTLING) {
                    rest.remember(e, t.x[e] as number, t.y[e] as number, t.rotation[e] as number);
                }

                continue;
            }

            const o = r * STRIDE;
            const vx = s[o + VX] as number;
            const vy = s[o + VY] as number;
            const w = Math.abs(s[o + W] as number);
            const far = size[r] as number;
            const speed = Math.sqrt(vx * vx + vy * vy) + far * w;
            const dx = (s[o + X] as number) - (from[r * 2] as number);
            const dy = (s[o + Y] as number) - (from[r * 2 + 1] as number);
            const turned = Math.abs(Math.sin(s[o + TURN] as number));
            const moved = Math.sqrt(dx * dx + dy * dy) + far * turned;
            const sleepVelocity = Math.max(speed, (POSITION_SLEEP_FACTOR * moved) / dt);
            const resting =
                b.canSleep[e] === 1
                && this.#keep[r] === 0
                && sleepVelocity <= this.sleepSpeed
                && w <= this.sleepAngularSpeed;
            const rested = resting ? (timer[e] as number) + dt : 0;
            timer[e] = rested;
            lowest[root] = Math.min(lowest[root] as number, rested);
        }

        for (let r = 0; r < n; r++) {
            const quiet = types[r] === BodyType.Dynamic && asleep[r] === AWAKE;

            if (quiet && (lowest[islands.find(r)] as number) >= this.sleepTime) {
                this.#putToSleep(this.#body[r] as number, true);
                sleeping++;
            }
        }

        this.stats.sleeping = sleeping;
        this.stats.islands = count;
    }

    /**
     * Puts body `e` to sleep, still where it lies. `known`: its contacts are those of the last step (kept as they
     * are), else they are found at the next step first.
     */
    #putToSleep(e: number, known: boolean): void {
        const t = this.#t;
        const v = this.#v;
        v.x[e] = 0;
        v.y[e] = 0;
        v.angular[e] = 0;
        this.#b.sleeping[e] = 1;

        if (known) {
            this.#rest.remember(e, t.x[e] as number, t.y[e] as number, t.rotation[e] as number);
        } else {
            this.#rest.forget(e);
        }
    }

    /** Whether body record `r` stays still in this step: asleep, static, or kinematic without a velocity. */
    #isStill(r: number): boolean {
        const type = this.#type[r];

        if (this.#asleep[r] === ASLEEP || type === BodyType.Static) {
            return true;
        }

        if (type !== BodyType.Kinematic) {
            return false;
        }

        const s = this.#s;
        const o = r * STRIDE;
        return s[o + VX] === 0 && s[o + VY] === 0 && s[o + W] === 0;
    }

    /** A sleeping pair: neither body moves and one of them sleeps; its contact is the one of the last step. */
    #frozen(ra: number, rb: number): boolean {
        if (this.#asleep[ra] !== ASLEEP && this.#asleep[rb] !== ASLEEP) {
            return false;
        }

        return this.#isStill(ra) && this.#isStill(rb);
    }

    /** Whether contact `k` of this step is a sleeping pair kept from the last one, whose bodies did not wake. */
    #dormant(c: Contacts, k: number): boolean {
        if (c.frozen[k] !== 1) {
            return false;
        }

        return this.#asleep[c.ia[k] as number] !== AWAKE || this.#asleep[c.ib[k] as number] !== AWAKE;
    }

    /** The record of body `e` in this step; a static body that waits in the still tree gets it now. */
    #recordFor(e: number): number {
        const r = this.#recordAt(e);

        if (r >= 0 || !this.world.isAlive(e) || !this.#tree.isStill(e) || this.#b.type[e] !== BodyType.Static) {
            return r;
        }

        if (!this.#colliders.has(e)) {
            return r;
        }

        return this.#recordOf(e, this.#c.kind[e] === ColliderKind.Circle);
    }

    /** The record of body `e` in this step (or the last one, between two steps), or -1. */
    #recordAt(e: number): number {
        if (e >= this.#stampOf.length || this.#stampOf[e] !== this.#stamp) {
            return -1;
        }

        return this.#slotOf[e] as number;
    }

    /** The body of an entity: itself, or the ancestor that carries a compound part; -1 for none. */
    #bodyIndex(entity: Entity | number): number {
        const index = typeof entity === "number" ? entity : entity.index;

        if (!this.world.isAlive(index)) {
            return -1;
        }

        return colliderBody(this.world, index, this.#frame);
    }

    /** A collider or a body left (destroyed, or a component removed): its sleeping pairs end at the next step. */
    #gone(e: number): void {
        this.#removed.add(e);
        this.#rest.forget(e);
    }

    /**
     * Whether a contact is an actual touch: touching when detected, or still apart then but met during the step (the
     * solver pushed through it: a fast body that hits and bounces within the step). A speculative contact that never
     * pushed is not one.
     */
    #touching(set: Contacts, k: number): boolean {
        return (set.depth[k] as number) >= -TOUCH || (set.normalTotal[k] as number) > 0;
    }

    /** The body that carries a living collider: itself, or the ancestor of a compound part (itself without one). */
    #carrier(e: number): number {
        if (!this.world.isAlive(e) || this.world.has(e, Body)) {
            return e;
        }

        const body = colliderBody(this.world, e, this.#frame);
        return body >= 0 ? body : e;
    }

    /** Depth of a touching contact: 0 for one that was still apart when detected. */
    #depth(set: Contacts, k: number): number {
        const depth = set.depth[k] as number;
        return depth < -TOUCH ? 0 : depth;
    }

    // ── continuous collision detection ───────────────────────────────────

    /**
     * Continuous collision detection (Box2D v3): a dynamic body that moved or turned by more than half its thinnest
     * size in the step is swept from where it was to where it ends, its shapes moved and turned along the way; against
     * the static bodies (`Ccd.Static`), then, for the projectiles (`Ccd.All`), against every other body where it ends.
     * The earliest time of impact moves it back there, its velocity kept: its speculative contacts stop it at the next
     * step. A slow body costs one test.
     */
    #continuous(): void {
        const n = this.#records;
        const s = this.#s;
        const ccd = this.#b.ccd;
        const from = this.#from;
        const fast = this.#fast;
        let count = 0;
        let projectiles = 0;

        for (let r = 0; r < n; r++) {
            fast[r] = 0;

            if (this.#motion[r] !== BodyType.Dynamic) {
                continue;
            }

            const level = ccd[this.#body[r] as number] as number;

            if (level === Ccd.Off) {
                continue;
            }

            const o = r * STRIDE;
            const dx = (s[o + X] as number) - (from[r * 2] as number);
            const dy = (s[o + Y] as number) - (from[r * 2 + 1] as number);
            const turned = Math.abs(s[o + TURN] as number) * (this.#size[r] as number);
            const moved = Math.sqrt(dx * dx + dy * dy) + turned;

            if (moved < 0.5 * (this.#thin[r] as number)) {
                continue;
            }

            fast[r] = level >= Ccd.All ? Ccd.All : Ccd.Static;
            this.#fraction[r] = 1;
            count++;

            if (level >= Ccd.All) {
                projectiles++;
            }
        }

        this.stats.continuous = count;
        this.stats.rewound = 0;

        if (count === 0) {
            return;
        }

        this.#sweepBodies(Ccd.Static);

        // the projectiles meet the other bodies where they end, the fast ones moved back first
        if (projectiles > 0) {
            this.#sweepBodies(Ccd.All);
        }
    }

    /** Sweeps the shapes of the fast bodies of `level`, then moves each of them back to its earliest time of impact. */
    #sweepBodies(level: number): void {
        const fast = this.#fast;
        const bodyOf = this.#bodyOf;

        for (let k = 0; k < this.#shapes; k++) {
            if (fast[bodyOf[k] as number] === level) {
                this.#sweepShape(k, level);
            }
        }

        const s = this.#s;
        const from = this.#from;

        for (let r = 0; r < this.#records; r++) {
            const t = this.#fraction[r] as number;

            if (fast[r] !== level || t >= 1) {
                continue;
            }

            // back along the sweep: the center of mass on its line, the turn in proportion
            const o = r * STRIDE;
            const x0 = from[r * 2] as number;
            const y0 = from[r * 2 + 1] as number;
            const turn = (s[o + TURN] as number) * t;
            s[o + X] = x0 + ((s[o + X] as number) - x0) * t;
            s[o + Y] = y0 + ((s[o + Y] as number) - y0) * t;
            s[o + TURN] = turn;
            s[o + QC] = Math.cos(turn);
            s[o + QS] = Math.sin(turn);
            this.stats.rewound++;
        }
    }

    /**
     * The earliest time of impact of shape record `k`, carried by a fast body, against the shapes near its sweep that
     * it may meet (`#sweepable`), kept in `#fraction` for its body. A shape already touching another one at the start
     * (resting, sliding) is stopped only if it goes deeper by a quarter of its body's thinnest size (signed distance,
     * EPA), or if its middle would go in (Box2D's only test there).
     */
    #sweepShape(k: number, level: number): void {
        const g = this.#g;
        const ak = k * GS;

        if (g[ak + G_SENSOR]) {
            return;
        }

        const r = this.#bodyOf[k] as number;
        const sweep = this.#sweepA;
        this.#sweepOf(r, sweep);
        const start = this.#startOutline(k, this.#startA);
        const end = placeSwept(start, sweep, 1, this.#endA);
        const reach = g[ak + G_REACH] as number;
        // the box of the sweep: of the shape at both ends, grown by how far a point turning between them leaves the line
        const half = Math.abs(sweep.turn) / 2;
        const bulge = half >= Math.PI / 2 ? reach : reach * (1 - Math.cos(half));
        const grow = bulge + this.slop;
        const loX = -Math.max(outlineSupport(start, -1, 0), outlineSupport(end, -1, 0)) - grow;
        const hiX = Math.max(outlineSupport(start, 1, 0), outlineSupport(end, 1, 0)) + grow;
        const loY = -Math.max(outlineSupport(start, 0, -1), outlineSupport(end, 0, -1)) - grow;
        const hiY = Math.max(outlineSupport(start, 0, 1), outlineSupport(end, 0, 1)) + grow;
        const found = this.#nearby(loX, loY, hiX, hiY);
        const target = this.slop;
        // touching at the start, how much deeper the shape may go before it is stopped
        const sink = Math.max(0.25 * (this.#thin[r] as number), target);

        for (let i = 0; i < found.length; i++) {
            const j = found[i] as number;

            if (!this.#sweepable(k, j, r, level)) {
                continue;
            }

            const rb = this.#bodyOf[j] as number;
            const other = this.#endOutline(j, rb);

            if (!this.#sweepAllows(k, j, r, rb, start, end, other)) {
                continue;
            }

            if (level === Ccd.All && this.#motion[rb] !== BodyType.Static && this.#sweptOver(start, j, other, sink)) {
                continue;
            }

            const limit = this.#fraction[r] as number;
            let t = timeOfImpact(start, sweep, reach, other, target, sink, limit, this.#moved);

            // touching at the start, and not deeper: its middle is still kept from going in (Box2D), as deep as it
            // already is, whatever the signed distance says once most of a thin shape is through
            if (t === -2) {
                const core = this.#middle;
                const middleX = meanOf(start, 0);
                const middleY = meanOf(start, 1);
                const armX = middleX - sweep.x;
                const armY = middleY - sweep.y;
                core.points[0] = middleX;
                core.points[1] = middleY;
                core.radius = 0.25 * (this.#thin[r] as number);
                const arm = Math.sqrt(armX * armX + armY * armY);
                t = timeOfImpact(core, sweep, arm, other, target, Number.POSITIVE_INFINITY, limit, this.#moved);
            }

            if (t > 0 && t < limit) {
                this.#fraction[r] = t;
            }
        }
    }

    /**
     * Whether fast shape `k` (body record `r`) is swept against shape `j`: another body's, not a sensor, in its layers
     * and mask, not joined to it without `collide`, let by `hooks.filterPair`, not left out by `preSolve` this step;
     * static for `Ccd.Static`, any but another projectile for `Ccd.All`.
     */
    #sweepable(k: number, j: number, r: number, level: number): boolean {
        const g = this.#g;
        const ak = k * GS;
        const bj = j * GS;
        const rb = this.#bodyOf[j] as number;

        if (rb === r || g[bj + G_SENSOR]) {
            return false;
        }

        if (
            !((g[ak + G_LAYER] as number) & (g[bj + G_MASK] as number))
            || !((g[bj + G_LAYER] as number) & (g[ak + G_MASK] as number))
        ) {
            return false;
        }

        if (level === Ccd.Static ? this.#type[rb] !== BodyType.Static : this.#fast[rb] === Ccd.All) {
            return false;
        }

        if (this.#joinedApart(r, rb)) {
            return false;
        }

        const flags = (g[ak + G_FLAGS] as number) | (g[bj + G_FLAGS] as number);

        if (!(flags & (FILTER | MODIFY))) {
            return true;
        }

        const ea = Math.min(this.#entity[k] as number, this.#entity[j] as number);
        const eb = Math.max(this.#entity[k] as number, this.#entity[j] as number);
        const filter = this.hooks.filterPair;

        if (flags & FILTER && filter && !filter(ea, eb)) {
            return false;
        }

        const part = Math.max(g[ak + G_PART] as number, g[bj + G_PART] as number);
        const contact = this.#contacts.find(ea, eb, part);
        return contact < 0 || !((this.#contacts.flags[contact] as number) & DISABLED);
    }

    /**
     * Whether fast shape `k` (from `start` to `end`) may be stopped by shape `j` where it ends (`other`): a chain's
     * segment only when the shape's middle crosses it from its solid side (Box2D: no pause on a chain it slides along);
     * a `OneWay` collider only by the rule of 7j at the start of the step, the body coming closer to its solid side.
     */
    #sweepAllows(
        k: number,
        j: number,
        r: number,
        rb: number,
        start: ConvexOutline,
        end: ConvexOutline,
        other: ConvexOutline,
    ): boolean {
        const g = this.#g;
        const flagsA = g[k * GS + G_FLAGS] as number;
        const flagsB = g[j * GS + G_FLAGS] as number;

        if (flagsB & CHAIN) {
            const p = other.points;
            const p1x = p[0] as number;
            const p1y = p[1] as number;
            const ex = (p[2] as number) - p1x;
            const ey = (p[3] as number) - p1y;
            const length = Math.sqrt(ex * ex + ey * ey) || 1;
            // how far the shape's middle is in front of the segment (its solid side), at both ends of the sweep
            const before = (ey * (meanOf(start, 0) - p1x) - ex * (meanOf(start, 1) - p1y)) / length;
            const after = (ey * (meanOf(end, 0) - p1x) - ex * (meanOf(end, 1) - p1y)) / length;
            const core = 0.25 * (this.#thin[r] as number);

            // started behind, or hardly closer and still clear at the end (Box2D v3.1)
            if (before < 0 || (before - after < core && after > core)) {
                return false;
            }
        }

        if (!((flagsA | flagsB) & ONE_WAY)) {
            return true;
        }

        const ea = Math.min(this.#entity[k] as number, this.#entity[j] as number);
        const eb = Math.max(this.#entity[k] as number, this.#entity[j] as number);
        const part = Math.max(g[k * GS + G_PART] as number, g[j * GS + G_PART] as number);

        // a pair solid in this step stays so
        if (this.#contacts.find(ea, eb, part) >= 0) {
            return true;
        }

        if (flagsB & ONE_WAY && !this.#oneWaySweeps(j, rb, r, this.#startOutline(j, this.#startB), other, start, end)) {
            return false;
        }

        if (!(flagsA & ONE_WAY)) {
            return true;
        }

        // a fast one-way collider: the other body comes closer to its solid side (the other shape keeps its place)
        const otherStart = this.#startOutline(j, this.#startB);
        return this.#oneWaySweeps(k, r, rb, start, end, otherStart, other);
    }

    /**
     * The rule of `OneWay` over a sweep: platform shape `p` (body record `rp`, at `platformStart` then `platformEnd`)
     * and a body (record `rb`, from `bodyStart` to `bodyEnd`): not dropping through; past the solid side at the start,
     * within the margin (`oneWayAllows`); its lowest point along the normal coming closer to the platform's top.
     */
    #oneWaySweeps(
        p: number,
        rp: number,
        rb: number,
        platformStart: ConvexOutline,
        platformEnd: ConvexOutline,
        bodyStart: ConvexOutline,
        bodyEnd: ConvexOutline,
    ): boolean {
        if (this.#dropping[rb] === 1) {
            return false;
        }

        const g = this.#g;
        const ow = this.#oneWay;
        const e = this.#entity[p] as number;
        const lx = ow.normalX[e] as number;
        const ly = ow.normalY[e] as number;
        const cos = g[p * GS + G_COS] as number;
        const sin = g[p * GS + G_SIN] as number;
        const nx = lx * cos - ly * sin;
        const ny = lx * sin + ly * cos;
        const topStart = outlineSupport(platformStart, nx, ny);
        const bottomStart = -outlineSupport(bodyStart, -nx, -ny);

        if (bottomStart < topStart - (ow.margin[e] as number)) {
            return false;
        }

        // the normal at the end: turned with the platform
        const turn = this.#motion[rp] === BodyType.Static ? 0 : (this.#s[rp * STRIDE + TURN] as number);
        const turnCos = Math.cos(turn);
        const turnSin = Math.sin(turn);
        const endX = nx * turnCos - ny * turnSin;
        const endY = nx * turnSin + ny * turnCos;
        const gapEnd = -outlineSupport(bodyEnd, -endX, -endY) - outlineSupport(platformEnd, endX, endY);
        return gapEnd < bottomStart - topStart;
    }

    /**
     * Whether shape `j`, on a moving body (from where it starts to `otherEnd`), swept over where the projectile shape
     * `start` starts: seen from there, it ends on the other side, or deeper than `sink` in it. Stopped against where
     * that body ends, the projectile would be put behind it: its contact of the step holds it instead.
     */
    #sweptOver(start: ConvexOutline, j: number, otherEnd: ConvexOutline, sink: number): boolean {
        const gap = this.#gap;
        const before = shapeDistance(start, this.#startOutline(j, this.#startB), gap);
        const nx = gap.normalX;
        const ny = gap.normalY;
        const after = shapeDistance(start, otherEnd, gap);
        const facing = nx * gap.normalX + ny * gap.normalY;
        return facing < 0 || after < Math.min(before, 0) - sink;
    }

    /** The sweep of body record `r` over the step: its center of mass at the start, its move and its turn. */
    #sweepOf(r: number, out: Sweep): Sweep {
        const s = this.#s;
        const o = r * STRIDE;
        out.x = this.#from[r * 2] as number;
        out.y = this.#from[r * 2 + 1] as number;
        out.dx = (s[o + X] as number) - out.x;
        out.dy = (s[o + Y] as number) - out.y;
        out.turn = s[o + TURN] as number;
        return out;
    }

    /** The outline of shape record `k` where its body was at the start of the step. */
    #startOutline(k: number, out: ConvexOutline): ConvexOutline {
        const at = k * GS;
        const points = out.points;

        if (this.#g[at + G_KIND] === ColliderKind.Chain) {
            const chain = this.#chain;
            const o = k * SEGMENT_SIZE;
            points[0] = chain[o] as number;
            points[1] = chain[o + 1] as number;
            points[2] = chain[o + 2] as number;
            points[3] = chain[o + 3] as number;
            out.count = 2;
            out.radius = 0;
            return out;
        }

        // the polygons of the continuous detection write straight into their outlines
        const polygon = out === this.#startA ? this.#ccdA : this.#ccdB;
        this.#polygon(at, polygon);
        out.count = polygon.count;
        out.radius = polygon.radius;
        return out;
    }

    /** The outline of shape record `j` where its body (record `rb`) ends the step (moved back, if it was fast). */
    #endOutline(j: number, rb: number): ConvexOutline {
        const start = this.#startOutline(j, this.#startB);

        if (this.#motion[rb] === BodyType.Static) {
            return start;
        }

        return placeSwept(start, this.#sweepOf(rb, this.#sweepB), 1, this.#endB);
    }

    /**
     * The shape records whose boxes overlap a box, each once (from the grid of the step, or all of its shapes when the
     * box leaves the grid's area or covers too many of its cells; then the still colliders, from their tree).
     */
    #nearby(loX: number, loY: number, hiX: number, hiY: number): number[] {
        const found = this.#nearMoving(loX, loY, hiX, hiY);

        if (this.#tree.still.count > 0) {
            this.#tree.still.query(this.#nearBox.set(loX, loY, hiX - loX, hiY - loY), this.#findStill);
        }

        return found;
    }

    /** A leaf of the still tree near a sweep: its shape record joins `#found`. */
    readonly #findStill = (proxy: number): void => {
        const k = this.#stillShape(proxy);

        if (k >= 0) {
            this.#found.push(k);
        }
    };

    /** The shape records of the grid whose boxes overlap a box, each once. */
    #nearMoving(loX: number, loY: number, hiX: number, hiY: number): number[] {
        const found = this.#found;
        found.length = 0;
        const minX = this.#minX;
        const minY = this.#minY;
        const maxX = this.#maxX;
        const maxY = this.#maxY;
        const inv = 1 / this.#cell;
        const cx0 = Math.floor(loX * inv);
        const cy0 = Math.floor(loY * inv);
        const cx1 = Math.floor(hiX * inv);
        const cy1 = Math.floor(hiY * inv);
        const cells = (cx1 - cx0 + 1) * (cy1 - cy0 + 1);
        const inside =
            this.#gridBuilt
            && cx0 >= this.#gridX0
            && cy0 >= this.#gridY0
            && cx1 <= this.#gridX1
            && cy1 <= this.#gridY1
            && cells <= MAX_CELLS;

        if (!inside) {
            for (let k = 0; k < this.#moving; k++) {
                const apart =
                    (maxX[k] as number) < loX
                    || (minX[k] as number) > hiX
                    || (maxY[k] as number) < loY
                    || (minY[k] as number) > hiY;

                if (!apart) {
                    found.push(k);
                }
            }

            return found;
        }

        const query = (this.#query + 1) >>> 0 || 1;
        this.#query = query;
        const seen = this.#seen;
        const start = this.#start;
        const item = this.#item;
        const itemX = this.#itemX;
        const itemY = this.#itemY;
        const dense = this.#dense;

        for (let cy = cy0; cy <= cy1; cy++) {
            for (let cx = cx0; cx <= cx1; cx++) {
                let at: number;

                if (dense) {
                    at = cx - this.#gridX0 + (cy - this.#gridY0) * this.#columns;
                } else {
                    at = hash(cx, cy) & this.#hashMask;
                }

                const end = start[at] as number;
                const begin = at > 0 ? (start[at - 1] as number) : 0;

                for (let p = begin; p < end; p++) {
                    const k = item[p] as number;

                    if (seen[k] === query || (!dense && (itemX[p] !== cx || itemY[p] !== cy))) {
                        continue;
                    }

                    seen[k] = query;
                    const apart =
                        (maxX[k] as number) < loX
                        || (minX[k] as number) > hiX
                        || (maxY[k] as number) < loY
                        || (minY[k] as number) > hiY;

                    if (!apart) {
                        found.push(k);
                    }
                }
            }
        }

        // those over too many cells are in no cell; those out of the grid's area cannot meet a box inside it
        for (const k of this.#big) {
            const apart =
                (maxX[k] as number) < loX
                || (minX[k] as number) > hiX
                || (maxY[k] as number) < loY
                || (minY[k] as number) > hiY;

            if (!apart) {
                found.push(k);
            }
        }

        return found;
    }

    // ── joints ───────────────────────────────────────────────────────────

    /** Wakes a body (a joint the game wrote). */
    readonly #wakeBody = (e: number): void => this.wake(e);

    /**
     * The body records of the joints: a body without a collider (a point) gets one, so that the solver moves it; the
     * joints to the world share a static record at the origin.
     */
    #jointRecords(): void {
        const joints = this.#joints;
        this.#ground = -1;

        if (joints.count === 0) {
            return;
        }

        this.#reserve(this.#records + 2 * joints.count + 1);

        for (let n = 0; n < joints.count; n++) {
            const row = joints.rows[n] as JointRow;
            const rb = this.#recordOf(row.bodyB, false);
            const ra = row.bodyA < 0 ? this.#groundRecord() : this.#recordOf(row.bodyA, false);
            row.oa = ra * STRIDE;
            row.ob = rb * STRIDE;
        }
    }

    /** The record of the world, made the first time a joint needs it in this step: static, at the origin. */
    #groundRecord(): number {
        if (this.#ground >= 0) {
            return this.#ground;
        }

        const r = this.#records++;
        const o = r * STRIDE;
        this.#s.fill(0, o, o + STRIDE);
        this.#s[o + QC] = 1;
        this.#s[o + DAMPING] = 1;
        this.#s[o + ANGULAR_DAMPING] = 1;
        this.#type[r] = BodyType.Static;
        this.#motion[r] = BodyType.Static;
        this.#asleep[r] = AWAKE;
        this.#keep[r] = 0;
        this.#size[r] = 0;
        this.#thin[r] = Number.POSITIVE_INFINITY;
        this.#dropping[r] = 0;
        this.#body[r] = 0;
        this.#ground = r;
        return r;
    }

    /**
     * The joints in the islands: two dynamic bodies joined sleep and wake together; a dynamic body joined to a
     * kinematic one that moves stays awake.
     */
    #joinJoined(): void {
        const joints = this.#joints;
        const islands = this.#islands;
        const types = this.#type;
        const keep = this.#keep;

        for (let n = 0; n < joints.count; n++) {
            const row = joints.rows[n] as JointRow;
            const ra = row.oa / STRIDE;
            const rb = row.ob / STRIDE;
            const dynamicA = types[ra] === BodyType.Dynamic;
            const dynamicB = types[rb] === BodyType.Dynamic;

            if (dynamicA && dynamicB) {
                islands.union(ra, rb);
            } else if (dynamicA && !this.#isStill(rb)) {
                keep[ra] = 1;
            } else if (dynamicB && !this.#isStill(ra)) {
                keep[rb] = 1;
            }
        }
    }

    /** Whether the bodies of records `ra`, `rb` are joined without `collideConnected`: their colliders do not meet. */
    #joinedApart(ra: number, rb: number): boolean {
        const apart = this.#joints.apart;

        if (apart.size === 0) {
            return false;
        }

        const a = this.#body[ra] as number;
        const b = this.#body[rb] as number;
        const key = Math.min(a, b) * this.world.capacity + Math.max(a, b);
        return apart.has(key);
    }

    /** The joints whose force passed their `breakForce`: `onBreak`, `jointBreak`, then destroyed. */
    #breakJoints(): void {
        const broken = this.#joints.broken;

        for (let i = 0; i < broken.length; i++) {
            this.#events.jointBreak(broken[i] as number);
        }

        broken.length = 0;
    }

    /** A joint left: its bodies wake (one may be gone with it). */
    #unjoin(e: number): void {
        const row = this.#joints.forget(e);

        if (!row) {
            return;
        }

        this.wake(row.bodyB);

        if (row.bodyA >= 0) {
            this.wake(row.bodyA);
        }
    }

    /** Room for `n` shape records (and as many body records), the ones already made kept: a chain adds records. */
    #reserve(n: number): void {
        if (this.#entity.length >= n) {
            return;
        }

        const size = 2 ** Math.ceil(Math.log2(n));
        this.#entity = grown(this.#entity, size);
        this.#minX = grown(this.#minX, size);
        this.#minY = grown(this.#minY, size);
        this.#maxX = grown(this.#maxX, size);
        this.#maxY = grown(this.#maxY, size);
        this.#cx0 = new Int32Array(size);
        this.#cy0 = new Int32Array(size);
        this.#cx1 = new Int32Array(size);
        this.#cy1 = new Int32Array(size);
        this.#isBig = new Uint8Array(size);
        this.#type = grown(this.#type, size);
        this.#body = grown(this.#body, size);
        this.#bodyOf = grown(this.#bodyOf, size);
        this.#dropping = grown(this.#dropping, size);
        this.#asleep = grown(this.#asleep, size);
        this.#motion = grown(this.#motion, size);
        this.#keep = grown(this.#keep, size);
        this.#awake = new Uint8Array(size);
        this.#lowest = new Float64Array(size);
        this.#size = grown(this.#size, size);
        this.#thin = grown(this.#thin, size);
        // kept: still shapes get records while the fast bodies are swept
        this.#fast = grown(this.#fast, size);
        this.#fraction = grown(this.#fraction, size);
        this.#seen = grown(this.#seen, size);
        this.#from = grown(this.#from, size * 2);
        this.#pose = grown(this.#pose, size * 4);
        this.#s = grown(this.#s, size * STRIDE);
        this.#g = grown(this.#g, size * GS);
        this.#chain = grown(this.#chain, size * SEGMENT_SIZE);
    }

    /** Room for the body record (and the rest) of every entity slot. */
    #reserveSlots(capacity: number): void {
        this.#rest.reserve(capacity);

        if (this.#slotOf.length >= capacity) {
            return;
        }

        this.#slotOf = new Int32Array(capacity);
        this.#stampOf = new Uint32Array(capacity);
    }
}

/**
 * The least distance from the mean of a convex polygon's points `[x0, y0, x1, y1…]` to its edges: how thin it is, at
 * most (the mean is inside, not always its widest point).
 */
function insideDistance(points: Float64Array): number {
    const count = points.length / 2;

    if (count < 3) {
        return 0;
    }

    let mx = 0;
    let my = 0;

    for (let i = 0; i < count; i++) {
        mx += points[i * 2] as number;
        my += points[i * 2 + 1] as number;
    }

    mx /= count;
    my /= count;
    let least = Number.POSITIVE_INFINITY;

    for (let i = 0; i < count; i++) {
        const j = i + 1 < count ? i + 1 : 0;
        const x = points[i * 2] as number;
        const y = points[i * 2 + 1] as number;
        const ex = (points[j * 2] as number) - x;
        const ey = (points[j * 2 + 1] as number) - y;
        const length = Math.sqrt(ex * ex + ey * ey);

        if (length > 0) {
            const across = Math.abs(ex * (my - y) - ey * (mx - x));
            least = Math.min(least, across / length);
        }
    }

    return least === Number.POSITIVE_INFINITY ? 0 : least;
}

/** The mean of an outline's points along x (0) or y (1): a point inside it. */
function meanOf(outline: ConvexOutline, axis: number): number {
    let sum = 0;

    for (let i = 0; i < outline.count; i++) {
        sum += outline.points[i * 2 + axis] as number;
    }

    return sum / outline.count;
}

/** A longer copy of a typed array. */
function grown<T extends Float64Array | Int32Array | Uint32Array | Uint8Array>(array: T, length: number): T {
    const next = new (array.constructor as new (n: number) => T)(length);
    next.set(array);
    return next;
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

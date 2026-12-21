/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Color } from "../core/color/color";
import { Rect } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import type { BlendMode, FilterInput } from "../render/filter";
import type { Graphics } from "../render/graphics";
import type { Paint } from "../render/paint";
import { frameSize } from "../render/sprite";
import type { Camera } from "../sketch/camera";
import type { Plugin } from "../sketch/plugin";
import type { Sketch } from "../sketch/sketch";
import type { Ticker } from "../sketch/ticker";
import {
    Behavior,
    Body,
    type BodyOptions,
    BodyType,
    CCD_NAMES,
    Collider,
    ColliderKind,
    type ColliderSpec,
    type CollisionCallback,
    type EntityDraw,
    type EntityUpdate,
    Joint,
    JointKind,
    type JointSpec,
    OneWay,
    Shape,
    ShapeKind,
    type ShapeSpec,
    Sprite,
    type SpriteSpec,
    Transform,
    Velocity,
} from "./builtins";
import type { Columns, ComponentType, Schema, Values } from "./component";
import { Composite } from "./composite";
import { Entity } from "./entity";
import { Hierarchy, type InheritOptions, Parent, Scale } from "./hierarchy";
import {
    bodyColliders,
    convexHull,
    MAX_POLYGON_VERTICES,
    type MassProperties,
    massProperties,
    simplifyHull,
} from "./mass";
import type { PhysicsEngine } from "./physics-engine";
import { Query } from "./query";
import { type CompositeView, type HierarchyView, ShapeRenderer } from "./render";
import { Store } from "./store";

/** When a system runs within a step, in this order. */
export type SystemPhase = "preUpdate" | "update" | "physics" | "postUpdate";

/** Logic run at each step over the world's arrays. */
export type System = (dt: number, world: World) => void;

/** Drawing run after the shapes, in world space; `camera` is `null` when `draw()` is called by hand. */
export type DrawSystem = (g: Graphics, alpha: number, camera: Camera | null, world: World) => void;

export interface QueryOptions {
    /** Components the entities must not have. */
    none?: readonly ComponentType[];
}

export interface SystemOptions {
    /** Default `'update'`. */
    phase?: SystemPhase;
}

export interface WorldOptions {
    /** Plugin name, unique within a sketch. Default `'world'`. */
    name?: string;
    /** Entities allocated up front; the world doubles it when full. Default 1024. */
    capacity?: number;
    /** Draws the shapes before the sketch's `draw` (as a plugin). Default `true`. */
    render?: boolean;
    /** Draws positions interpolated between the last two steps. Default `true`. */
    interpolate?: boolean;
}

/** Settings of {@link World.spawn}: every field is optional. */
export interface SpawnOptions {
    x?: number;
    y?: number;
    /** Radians. */
    rotation?: number;
    /** Units per second: adds `Velocity`. */
    velocity?: Vec2Like;
    /** Radians per second: adds `Velocity`. */
    angularVelocity?: number;
    /** Adds `Shape`; filled in white unless `fill` or `stroke` is given. */
    shape?: ShapeSpec;
    fill?: Paint | null;
    stroke?: Paint | null;
    lineWidth?: number;
    /** 0–1. */
    alpha?: number;
    /**
     * Drawing order: higher layers on top; within a layer, in the order the entities got their shape. Default 0.
     * The layer of an entity with a parent orders it inside its actor, which is drawn as a block.
     */
    layer?: number;
    visible?: boolean;
    /**
     * Makes the entity a child of another: `x`, `y`, `rotation` and `scale` are then relative to the parent, and it
     * follows it (see {@link World.setParent}). A body cannot have a parent; a child with a `collider` adds it to the
     * body of its nearest ancestor that has one (a compound body).
     */
    parent?: Entity;
    /** With a `parent`: what it takes from the parent's rotation and scale (both by default); its position always follows. */
    inherit?: InheritOptions;
    /** Scale of the entity (a number, or one per axis); relative to the parent's when it has one. Adds `Scale`. */
    scale?: number | Vec2Like;
    /**
     * With a `parent`: the point of the entity's content (in its own space) that sits on its position, and that it
     * turns around. A part with `pivot: { x: 0, y: 8 }` is drawn 8 units lower than its position, so that it swings
     * around its top.
     */
    pivot?: Vec2Like;
    /** A frame of a sprite sheet drawn on the entity (adds `Shape` and `Sprite`): see {@link World.setSprite}. */
    sprite?: SpriteSpec;
    /** Per-entity logic, at each step (adds `Behavior`). */
    onUpdate?: EntityUpdate;
    /** Custom drawing in the entity's space, after its shape (adds `Shape`). */
    onDraw?: EntityDraw;
    /** A physical body (see `createPhysics` of `@noxfly/canvas/physics`): a type, or settings. Adds `Body` and `Velocity`. */
    body?: "static" | "dynamic" | "kinematic" | BodyOptions;
    /**
     * Collision shape; by default the shape's (a polygon gets its convex hull, cut down to 8 vertices). `true`, or
     * without `type`: the shape's, with the settings given (`collider: { onImpulse }`). A collider without `body`
     * makes a static body; on a child (`parent`), it is a part of the body of its nearest ancestor that has one (a
     * compound body: its mass and inertia add up), and a child gets a collider only from this option. `false`: a body
     * that does not collide (a particle).
     */
    collider?: ColliderSpec | boolean;
    /**
     * Filters of `@noxfly/canvas/filters` (a filter, or a list applied in order), for the entity and its children:
     * a color filter costs no layer, one that reads its neighbours (`blur`, `outline`…) draws them into a layer.
     * Adds `Composite`.
     */
    filter?: FilterInput | null;
    /**
     * How the entity is blended with what is under it (`"add"`, `"multiply"`, `"screen"`…); its children take it
     * too, one by one, unless `isolate`. Adds `Composite`.
     */
    blend?: BlendMode;
    /**
     * Opacity of the entity with its children, as a whole (0–1): its parts do not show through each other. On an
     * entity without children, the same as `alpha`. Adds `Composite`.
     */
    opacity?: number;
    /** With children: they are put together first, then blended and filtered as one. Adds `Composite`. */
    isolate?: boolean;
    /** When the collider starts touching another one (throws without a collider). */
    onCollisionStart?: CollisionCallback;
    /** When it stops touching it (throws without a collider). */
    onCollisionEnd?: CollisionCallback;
    /**
     * Makes the entity a joint between two bodies (see {@link World.setJoint}): it then has only a `Joint`, the other
     * settings are ignored. Destroyed with either body.
     */
    joint?: JointSpec;
}

/** Settings of {@link World.setParent}. */
export interface SetParentOptions {
    /** Stays where it is in the world (default `true`); `false`: its position is read as relative to the new parent. */
    keepWorld?: boolean;
    /** What it takes from the parent's rotation and scale; kept from before when not given. */
    inherit?: InheritOptions;
}

/** @internal What {@link World.raw} gives: the world's own arrays, written by a restore. */
export interface WorldRaw {
    readonly capacity: number;
    /** Slots in use: the ones above have never been. */
    readonly next: number;
    readonly count: number;
    /** Inside a system: a snapshot is not taken then. */
    readonly locked: boolean;
    /** By slot: 0 free, 1 alive (2 dying, inside a system only). */
    readonly state: Uint8Array;
    readonly generation: Uint32Array;
    /** Free slots, the next one taken last. */
    readonly free: number[];
    /** By component id. */
    readonly stores: readonly (Store | undefined)[];
    readonly facades: (Entity | undefined)[];
    readonly queries: readonly Query[];
    /** Its `lists()` of children. */
    readonly hierarchy: Hierarchy;
}

/** Extra lines and drawing for the debug plugin (see `world.addDebugOverlay`). */
export interface DebugOverlay {
    info?(): readonly string[];
    draw?(g: Graphics, camera: Camera): void;
}

/**
 * @internal Kinds of the records of {@link World.takeJournal}: `Create index generation`, `Release index`, `Add index
 * component`, `Remove index component`, `Parent index old new` (component ids of the world that recorded them).
 */
export const JournalOp = { Create: 1, Release: 2, Add: 3, Remove: 4, Parent: 5 } as const;

const DEAD = 0;
const ALIVE = 1;
const DYING = 2;

const PHASES: readonly SystemPhase[] = ["preUpdate", "update", "physics", "postUpdate"];

/** `JointKind` of the joints that take an `anchor` (one point shared by the two bodies). */
const JOINT_KINDS: Readonly<Record<"revolute" | "prismatic" | "weld" | "wheel", number>> = {
    revolute: JointKind.Revolute,
    prismatic: JointKind.Prismatic,
    weld: JointKind.Weld,
    wheel: JointKind.Wheel,
};

/** The fields of a `Joint` that `setJoint` does not compute, at their defaults. */
const JOINT_RESET: Partial<Values<typeof Joint.schema>> = {
    axisX: 0,
    axisY: 1,
    length: 0,
    minLength: 0,
    maxLength: Number.POSITIVE_INFINITY,
    enableLimit: 0,
    lower: 0,
    upper: 0,
    enableMotor: 0,
    motorSpeed: 0,
    maxMotorForce: Number.POSITIVE_INFINITY,
    targetX: 0,
    targetY: 0,
    force: 0,
};

/** Mass of a body without a collider, per unit of density (a point weighs as a unit area). */
const POINT_AREA = 1;
const DEFAULT_DENSITY = 0.001;

/**
 * Entities and their components, stored as one typed array per field (SoA), and the systems that
 * update them. Use it as a sketch plugin (`sketch.use(world)`): it steps at each simulation step
 * and draws the shapes before the sketch's `draw`, under every camera.
 *
 * Two ways to use it, side by side:
 * - **objects**, for a few hundred entities: `world.spawn({ x, y, shape, onUpdate })` returns an
 *   {@link Entity} whose accessors read and write the arrays (`ball.x += 10`);
 * - **systems**, for thousands: `world.query([Transform, Velocity])` and `world.fields(Transform)`
 *   give the entity indices and the arrays, for a plain loop.
 *
 * Several sketches may use the same world if they share a ticker: it steps once per step.
 */
export class World implements Plugin {
    public readonly name: string;
    /** Draws the shapes before the sketch's `draw`. */
    public render: boolean;
    /** Draws positions interpolated between the last two steps. */
    public interpolate: boolean;
    /** Stops the simulation (systems, physics, `onUpdate`) while it is drawn as it is: a scene under a pause menu. */
    public paused = false;

    #capacity: number;
    #state: Uint8Array;
    #generation: Uint32Array;
    readonly #free: number[] = [];
    #next = 0;
    #count = 0;

    readonly #stores: (Store | undefined)[] = [];
    readonly #queries = new Map<string, Query>();
    readonly #byComponent: Query[][] = [];
    readonly #everything: Query[] = [];
    readonly #systems: Record<SystemPhase, System[]> = { preUpdate: [], update: [], physics: [], postUpdate: [] };
    readonly #drawSystems: DrawSystem[] = [];
    readonly #overlays: DebugOverlay[] = [];
    readonly #facades: (Entity | undefined)[] = [];

    #locked = 0;
    readonly #pendingDestroy: number[] = [];
    readonly #pendingRemove: [number, ComponentType][] = [];

    #time = 0;
    #stepCount = 0;
    #lastTicker: Ticker | null = null;
    #lastStep = -1;

    readonly #transforms: Query;
    readonly #movers: Query;
    readonly #behaviors: Query;
    readonly #drawables: Query;
    readonly #sprites: Query;
    readonly #scaled: Query;
    readonly #composites: Query;
    readonly #hierarchy: Hierarchy;
    readonly #renderer = new ShapeRenderer();
    readonly #bounds = new Rect();
    readonly #mass: MassProperties = { mass: 0, area: 0, centerX: 0, centerY: 0, inertia: 0 };
    readonly #parts: number[] = [];
    #physics: PhysicsEngine | null = null;
    /** The changes of structure recorded for a worker, or `null` (a condition per change, nothing per step). */
    #journal: number[] | null = null;
    /** The arrays were written as a whole (a restore) since the journal was last taken. */
    #resynced = false;
    /** Stepped by someone else (a simulation): it does not step as a plugin, and draws with this interpolation. */
    #driven: (() => number) | null = null;

    readonly #isAlive = (index: number): boolean => this.#state[index] === ALIVE;
    readonly #isLocked = (): boolean => this.#locked > 0;

    public constructor(options: WorldOptions = {}) {
        this.name = options.name ?? "world";
        this.render = options.render ?? true;
        this.interpolate = options.interpolate ?? true;
        this.#capacity = Math.max(1, Math.ceil(options.capacity ?? 1024));
        this.#state = new Uint8Array(this.#capacity);
        this.#generation = new Uint32Array(this.#capacity);

        this.#transforms = this.query([Transform]);
        this.#movers = this.query([Transform, Velocity], { none: [Body] });
        this.#behaviors = this.query([Behavior]);
        this.#drawables = this.query([Transform, Shape]);
        this.#sprites = this.query([Sprite]);
        this.#scaled = this.query([Scale]);
        this.#composites = this.query([Composite]);
        this.#hierarchy = new Hierarchy(this);
        this.addSystem(this.#runBehaviors, { phase: "update" });
        this.addSystem(this.#animate, { phase: "update" });
        this.addSystem(this.#move, { phase: "physics" });
        this.addSystem(() => this.#hierarchy.update(), { phase: "postUpdate" });
    }

    // ── state ────────────────────────────────────────────────────────────

    /** Number of living entities. */
    public get count(): number {
        return this.#count;
    }

    /** Entity slots allocated (grows by doubling). */
    public get capacity(): number {
        return this.#capacity;
    }

    /** Simulated time in seconds (sum of the steps). */
    public get time(): number {
        return this.#time;
    }

    /** Number of steps run. */
    public get stepCount(): number {
        return this.#stepCount;
    }

    /** @internal Sets the clock of the simulation (`time`, `stepCount`): a loaded file goes on from its own. */
    public setTime(time: number, stepCount: number): void {
        this.#time = time;
        this.#stepCount = stepCount;
    }

    /**
     * @internal The inner state, for the exact snapshots of `@noxfly/canvas/save` and the workers: the arrays are the
     * world's own (write into them, then call {@link resync}). Grows the world to `capacity` first.
     */
    public raw(capacity = 0): WorldRaw {
        if (capacity > this.#capacity) {
            this.#grow(capacity);
        }

        return {
            capacity: this.#capacity,
            next: this.#next,
            count: this.#count,
            locked: this.#locked > 0,
            state: this.#state,
            generation: this.#generation,
            free: this.#free,
            stores: this.#stores,
            facades: this.#facades,
            queries: [...this.#queries.values()],
            hierarchy: this.#hierarchy,
        };
    }

    /**
     * @internal After the arrays of {@link raw} were written: the slots in use and the living count, the queries (in
     * the order given, or else matched again in slot order) and the lists of children.
     */
    public resync(
        next: number,
        count: number,
        orders: ReadonlyMap<Query, ArrayLike<number>>,
        children?: Int32Array,
    ): void {
        this.#next = next;
        this.#count = count;
        this.#resynced = true;

        for (const query of this.#queries.values()) {
            let order = orders.get(query);

            if (!order) {
                const matching: number[] = [];

                for (let i = 0; i < next; i++) {
                    if (this.#state[i] === ALIVE && this.#matches(i, query)) {
                        matching.push(i);
                    }
                }

                order = matching;
            }

            query.reorder(order);
        }

        this.#hierarchy.rebuild(children);
    }

    /** The physics engine of the world (`createPhysics` of `@noxfly/canvas/physics`, or another one), or `null`. */
    public get physics(): PhysicsEngine | null {
        return this.#physics;
    }

    /**
     * For physics engines: makes `engine` the physics of the world (`world.physics`); returns a function that undoes it.
     * Throws when the world already has one: one engine per world.
     */
    public attachPhysics(engine: PhysicsEngine): () => void {
        if (this.#physics && this.#physics !== engine) {
            throw new Error(
                `World: "${this.name}" already has a physics engine (${this.#physics.kind}): destroy it first`,
            );
        }

        this.#physics = engine;
        return (): void => {
            if (this.#physics === engine) {
                this.#physics = null;
            }
        };
    }

    // ── entities ─────────────────────────────────────────────────────────

    /** Creates an entity with the given components (default values); returns its index. */
    public create(...types: ComponentType[]): number {
        const index = this.#allocate();
        this.#state[index] = ALIVE;
        this.#count++;
        this.#journal?.push(JournalOp.Create, index, this.#generation[index] as number);

        for (const query of this.#everything) {
            query.add(index);
        }

        for (const type of types) {
            this.add(index, type);
        }

        return index;
    }

    /**
     * Destroys an entity. Inside a system (or a draw), it leaves the queries when the system returns,
     * but `isAlive()` is false right away.
     */
    public destroy(index: number): this {
        if (this.#state[index] !== ALIVE) {
            return this;
        }

        this.#state[index] = DYING;
        this.#count--;
        this.#hierarchy.onDestroy(index);
        this.#destroyJoints(index);

        if (this.#locked > 0) {
            this.#pendingDestroy.push(index);
        } else {
            this.#release(index);
        }

        return this;
    }

    /** Destroys every entity. */
    public clear(): this {
        for (let i = 0; i < this.#next; i++) {
            this.destroy(i);
        }

        return this;
    }

    public isAlive(index: number): boolean {
        return this.#state[index] === ALIVE;
    }

    /** Bumped each time the slot `index` is freed: tells a stored index from a reused one. */
    public generation(index: number): number {
        return this.#generation[index] ?? 0;
    }

    /** The object facade of a living entity (always the same object for it). */
    public entity(index: number): Entity {
        this.#assertAlive(index, "entity");
        let facade = this.#facades[index];

        if (!facade) {
            facade = new Entity(this, index, this.#generation[index] as number);
            this.#facades[index] = facade;
        }

        return facade;
    }

    /**
     * Creates an entity from object settings and returns its facade.
     * ```
     * const ball = world.spawn({ x: 0, y: 100, velocity: { x: 50, y: 0 }, shape: { type: "circle", radius: 8 }, fill: "tomato" });
     * ```
     */
    public spawn(options: SpawnOptions = {}): Entity {
        if (options.joint) {
            const joint = this.create();
            this.setJoint(joint, options.joint);
            return this.entity(joint);
        }

        const listens = options.onCollisionStart !== undefined || options.onCollisionEnd !== undefined;

        if (options.parent && options.body) {
            throw new Error(
                "World.spawn: an entity with a parent cannot have a body (join bodies with joints; a child collider adds to its parent's body)",
            );
        }

        if (listens && !this.#getsCollider(options)) {
            throw new Error(
                "World.spawn: onCollisionStart / onCollisionEnd need a collider (or a circle, rect or polygon shape)",
            );
        }

        const index = this.create();
        const x = options.x ?? 0;
        const y = options.y ?? 0;
        const rotation = options.rotation ?? 0;
        this.add(index, Transform, { x, y, rotation });

        if (options.velocity || options.angularVelocity !== undefined) {
            this.add(index, Velocity, {
                x: options.velocity?.x ?? 0,
                y: options.velocity?.y ?? 0,
                angular: options.angularVelocity ?? 0,
            });
        }

        if (options.scale !== undefined) {
            const sx = typeof options.scale === "number" ? options.scale : options.scale.x;
            const sy = typeof options.scale === "number" ? options.scale : options.scale.y;
            this.add(index, Scale, { x: sx, y: sy });
        }

        const { shape, onDraw } = options;

        if (
            shape
            || onDraw
            || options.sprite
            || options.fill
            || options.stroke
            || options.layer !== undefined
            || options.pivot
        ) {
            const plain = options.fill === undefined && options.stroke === undefined;
            const values: Partial<Values<typeof Shape.schema>> = {};
            const fill = plain && shape && shape.type !== "none" ? "#ffffff" : options.fill;

            if (fill) {
                values.fill = fill;
            }

            if (options.stroke) {
                values.stroke = options.stroke;
            }

            if (options.lineWidth !== undefined) {
                values.lineWidth = options.lineWidth;
            }

            if (options.alpha !== undefined) {
                values.alpha = options.alpha;
            }

            if (options.layer !== undefined) {
                values.layer = options.layer;
            }

            if (options.visible !== undefined) {
                values.visible = options.visible ? 1 : 0;
            }

            if (onDraw) {
                values.draw = onDraw;
            }

            if (options.pivot) {
                values.pivotX = options.pivot.x;
                values.pivotY = options.pivot.y;
            }

            this.add(index, Shape, values);
            this.setShape(index, shape ?? { type: "none" });

            if (options.sprite) {
                this.setSprite(index, options.sprite);
            }
        }

        if (options.onUpdate) {
            this.add(index, Behavior, { update: options.onUpdate });
        }

        if (
            options.filter
            || options.blend !== undefined
            || options.opacity !== undefined
            || options.isolate !== undefined
        ) {
            this.#spawnComposite(index, options);
        }

        if (options.body || options.collider || listens) {
            this.#spawnBody(index, options);
        }

        if (options.parent) {
            this.setParent(index, options.parent.index, {
                keepWorld: false,
                ...(options.inherit ? { inherit: options.inherit } : {}),
            });
        }

        return this.entity(index);
    }

    // ── hierarchy ────────────────────────────────────────────────────────

    /**
     * Makes an entity the child of another (`null`: a root again). By default it stays where it is in the world
     * (`keepWorld: false`: its `Transform` and `Scale` are read as relative to the new parent). Its world transform
     * is computed from the parent's at the end of each step, and right away here. Children are destroyed with
     * their parent. Throws if it would make a cycle, or if the entity has a body.
     */
    public setParent(index: number, parent: number | null, options: SetParentOptions = {}): this {
        this.#assertAlive(index, "setParent");
        const before = this.#bodyAbove(index);
        const oldParent = this.#hierarchy.parentOf(index);
        this.#hierarchy.setParent(index, parent ?? -1, options.keepWorld ?? true, options.inherit);
        const after = this.#bodyAbove(index);
        const newParent = this.#hierarchy.parentOf(index);

        if (this.#journal && newParent !== oldParent) {
            this.#journal.push(JournalOp.Parent, index, oldParent, newParent);
        }

        // the colliders of the moved branch leave one compound body for another
        if (before !== after) {
            for (const body of [before, after]) {
                if (body >= 0) {
                    this.#updateMass(body);
                }
            }
        }

        return this;
    }

    /** The entity itself when it has a `Body`, else its nearest ancestor that has one, or -1. */
    #bodyAbove(index: number): number {
        for (let at = index; at >= 0; at = this.#hierarchy.parentOf(at)) {
            if (this.has(at, Body)) {
                return at;
            }
        }

        return -1;
    }

    /** Changes what a child takes from its parent's rotation and scale (see {@link SpawnOptions.inherit}). */
    public setInherit(index: number, inherit: InheritOptions): this {
        this.#assertAlive(index, "setInherit");
        this.#hierarchy.setInherit(index, inherit);
        return this;
    }

    /** The slot of the parent of an entity, or `-1` for a root. */
    public parentOf(index: number): number {
        return this.#hierarchy.parentOf(index);
    }

    /** The slots of the children of an entity. */
    public childrenOf(index: number): readonly number[] {
        return this.#hierarchy.childrenOf(index);
    }

    /** @internal Sets a child's position and rotation from the world (`NaN`: unchanged). */
    public moveInWorld(index: number, x: number, y: number, rotation: number, snap: boolean): void {
        this.#hierarchy.moveWorld(index, x, y, rotation, snap);
    }

    /** @internal Sets a child's scale from the world (`NaN`: unchanged). */
    public scaleInWorld(index: number, x: number, y: number): void {
        this.#hierarchy.scaleWorld(index, x, y);
    }

    /** @internal Places the descendants of an entity after its own transform changed. */
    public placeChildren(index: number, snap: boolean): void {
        this.#hierarchy.placeChildren(index, snap);
    }

    /** Computes the world transform of every child now (done at the end of each step anyway). */
    public updateTransforms(): this {
        this.#hierarchy.update();
        return this;
    }

    /**
     * @internal Makes `entity` the object that `world.entity(index)` and `spawn()` return for a living entity: a subclass of
     * {@link Entity} with more methods (the actors of a scene).
     */
    public useFacade(index: number, entity: Entity): void {
        this.#assertAlive(index, "useFacade");

        if (entity.index !== index || entity.world !== this) {
            throw new Error("World.useFacade: the facade is not of this entity");
        }

        this.#facades[index] = entity;
    }

    /**
     * The collider of a shape: `shape`, or else the entity's `Shape`; a polygon gets its convex hull, cut down to 8
     * vertices. Null when there is none.
     */
    #shapeCollider(index: number, shape?: ShapeSpec): ColliderSpec | null {
        if (shape?.type === "circle") {
            return { type: "circle", radius: shape.radius };
        }

        if (shape?.type === "rect") {
            return { type: "box", width: shape.width, height: shape.height };
        }

        if (shape?.type === "polygon") {
            return { type: "polygon", points: simplifyHull(convexHull(shape.points), MAX_POLYGON_VERTICES) };
        }

        const s = this.fields(Shape);
        const kind = shape || !this.has(index, Shape) ? undefined : s.kind[index];

        if (kind === ShapeKind.Circle) {
            return { type: "circle", radius: s.radius[index] as number };
        }

        if (kind === ShapeKind.Polygon) {
            const flat = s.points[index] ?? new Float64Array(0);
            const points: Vec2Like[] = [];

            for (let i = 0; i + 1 < flat.length; i += 2) {
                points.push({ x: flat[i] as number, y: flat[i + 1] as number });
            }

            return { type: "polygon", points: simplifyHull(convexHull(points), MAX_POLYGON_VERTICES) };
        }

        if (kind === ShapeKind.Rect) {
            return { type: "box", width: s.width[index] as number, height: s.height[index] as number };
        }

        return null;
    }

    /** Whether `spawn(options)` gives the entity a collider: its own, or (a root only) the one of its shape. */
    #getsCollider(options: SpawnOptions): boolean {
        if (options.collider !== undefined) {
            return options.collider !== false;
        }

        const type = options.shape?.type;
        const shaped = type === "circle" || type === "rect" || type === "polygon";
        return shaped && !options.parent;
    }

    #spawnBody(index: number, options: SpawnOptions): void {
        const settings: BodyOptions =
            typeof options.body === "string" ? { type: options.body } : (options.body ?? { type: "static" });
        let spec: ColliderSpec | null = null;

        if (options.collider === true) {
            spec = this.#shapeCollider(index, options.shape);

            if (!spec) {
                throw new Error("World.spawn: collider: true needs a circle, rect or polygon shape");
            }
        } else if (options.collider) {
            const own = options.collider;
            // without a type, the geometry of the shape given to spawn
            const shape = own.type === undefined ? this.#shapeCollider(index, options.shape) : null;
            spec = shape ? { ...own, ...shape } : own;
        } else if (options.collider === undefined && !options.parent) {
            spec = this.#shapeCollider(index, options.shape);
        }

        if (spec) {
            this.setCollider(index, spec);

            if (options.onCollisionStart) {
                this.set(index, Collider, { onStart: options.onCollisionStart });
            }

            if (options.onCollisionEnd) {
                this.set(index, Collider, { onEnd: options.onCollisionEnd });
            }
        }

        // a child's collider is a part of its ancestor's body: set by setParent, right after
        if (!options.parent) {
            this.setBody(index, { type: "dynamic", ...settings });
        }
    }

    /**
     * Makes an entity a physical body (adds `Body` and `Velocity`), or changes the settings of its body: those given
     * only. Its mass, inertia and center of mass are computed again from its collider; a `mass` given sets the
     * collider's density so that it weighs that much.
     */
    public setBody(index: number, options: BodyOptions["type"] | BodyOptions = {}): this {
        const settings: BodyOptions = typeof options === "string" ? { type: options } : options;
        const created = !this.has(index, Body);

        if (!this.has(index, Velocity)) {
            this.add(index, Velocity);
        }

        const values: Partial<Values<typeof Body.schema>> = {};

        if (settings.type === "static") {
            values.type = BodyType.Static;
        } else if (settings.type === "kinematic") {
            values.type = BodyType.Kinematic;
        } else if (settings.type === "dynamic" || created) {
            values.type = BodyType.Dynamic;
        }

        for (const key of [
            "restitution",
            "friction",
            "gravityScale",
            "damping",
            "angularDamping",
            "impulseThreshold",
        ] as const) {
            if (settings[key] !== undefined) {
                values[key] = settings[key];
            }
        }

        if (settings.lockRotation !== undefined) {
            values.lockRotation = settings.lockRotation ? 1 : 0;
        }

        if (settings.canSleep !== undefined) {
            values.canSleep = settings.canSleep ? 1 : 0;
        }

        if (settings.ccd !== undefined) {
            values.ccd = Math.max(CCD_NAMES.indexOf(settings.ccd), 0);
        }

        this.add(index, Body, values);
        // its own collider and those of its children without a body (compound)
        const colliders = bodyColliders(this, index, this.#parts);
        const hasCollider = colliders.length > 0;

        if (settings.density !== undefined) {
            for (const e of colliders) {
                this.fields(Collider).density[e] = settings.density;
            }
        }

        let explicit = settings.mass;

        if (explicit === undefined && created && !hasCollider) {
            explicit = (settings.density ?? DEFAULT_DENSITY) * POINT_AREA;
        }

        this.#updateMass(index, explicit);

        // after the mass, which wakes the body: the engine sees the hint at its next step
        if (settings.sleeping !== undefined) {
            this.fields(Body).sleeping[index] = settings.sleeping ? 1 : 0;
        }

        return this;
    }

    /**
     * Mass, inertia and center of mass of a body from its collider (`massProperties`); `mass` overrides the mass,
     * the inertia and the density following it. Its shape changed: a sleeping body wakes, for the engine to see it.
     */
    #updateMass(index: number, mass?: number): void {
        this.#physics?.wake(index);

        const b = this.fields(Body);
        const props = this.#mass;
        const colliders = bodyColliders(this, index, this.#parts);

        if (colliders.length > 0) {
            massProperties(this, index, props);

            if (mass !== undefined && props.mass > 0) {
                const scale = mass / props.mass;
                const c = this.fields(Collider);

                for (const e of colliders) {
                    c.density[e] = (c.density[e] as number) * scale;
                }

                props.inertia *= scale;
            }

            if (mass !== undefined) {
                props.mass = mass;
            } else if (props.mass <= 0) {
                // segments only: no area, the mass of a point
                props.mass = DEFAULT_DENSITY * POINT_AREA;
            }
        } else {
            props.mass = mass ?? (b.mass[index] as number);
            props.inertia = 0;
            props.centerX = 0;
            props.centerY = 0;
        }

        const dynamic = b.type[index] === BodyType.Dynamic;
        const massValue = Math.max(props.mass, 1e-9);
        const turns = dynamic && props.inertia > 0 && b.lockRotation[index] !== 1;
        b.mass[index] = massValue;
        b.invMass[index] = dynamic ? 1 / massValue : 0;
        b.inertia[index] = props.inertia;
        b.invInertia[index] = turns ? 1 / props.inertia : 0;
        b.centerX[index] = props.centerX;
        b.centerY[index] = props.centerY;
    }

    /**
     * Sets the collision shape of an entity (`Collider` added if missing); the mass properties of the body that carries
     * it follow (the entity's own, or its ancestor's for a child without a body: a compound body). Without `type`, the
     * geometry comes from the entity's shape: a circle, a box for a rectangle, the convex hull of a polygon (cut down
     * to 8 vertices). A `polygon` collider is the convex hull of its points, which must have 8 vertices at most.
     */
    public setCollider(index: number, spec: ColliderSpec): this {
        const values: Partial<Values<typeof Collider.schema>> = {
            offsetX: spec.offset?.x ?? 0,
            offsetY: spec.offset?.y ?? 0,
            angle: spec.angle ?? 0,
            sensor: spec.sensor ? 1 : 0,
        };
        const geometry = spec.type === undefined ? this.#shapeCollider(index) : spec;

        if (geometry?.type === "circle") {
            values.kind = ColliderKind.Circle;
            values.radius = geometry.radius;
            values.width = values.height = geometry.radius * 2;
        } else if (geometry?.type === "box") {
            values.kind = ColliderKind.Box;
            values.width = geometry.width;
            values.height = geometry.height;
            values.radius = Math.hypot(geometry.width, geometry.height) / 2;
        } else if (geometry?.type === "polygon") {
            const hull = convexHull(geometry.points);

            if (hull.length < 3 || hull.length > MAX_POLYGON_VERTICES) {
                throw new Error(
                    `World.setCollider: a polygon collider needs 3 to ${MAX_POLYGON_VERTICES} vertices on its convex hull, not ${hull.length}`,
                );
            }

            this.#placeColliderPoints(values, hull);
            values.kind = ColliderKind.Polygon;
        } else if (geometry?.type === "capsule") {
            values.kind = ColliderKind.Capsule;
            values.radius = geometry.radius;
            values.width = geometry.radius * 2;
            values.height = Math.max(geometry.height, geometry.radius * 2);
        } else if (geometry?.type === "segment") {
            this.#placeColliderPoints(values, [geometry.a, geometry.b]);
            values.kind = ColliderKind.Segment;
        } else if (geometry?.type === "chain") {
            const loop = geometry.loop === true;
            const least = loop ? 3 : 2;
            const points = distinctPoints(geometry.points, loop);

            if (points.length < least) {
                throw new Error(
                    `World.setCollider: a ${loop ? "loop" : "chain"} needs ${least} distinct points at least, not ${points.length}`,
                );
            }

            this.#placeColliderPoints(values, points);
            values.kind = ColliderKind.Chain;
            values.loop = loop ? 1 : 0;
        } else if (geometry) {
            // JavaScript callers: a type of a later version, or a typo, rather than a box of NaN
            const type = String((geometry as { type: unknown }).type);
            throw new Error(
                `World.setCollider: unknown collider type "${type}" (supported: "circle", "box", "polygon", "capsule", "segment", "chain")`,
            );
        } else {
            throw new Error(
                "World.setCollider: no collider type, and no circle, rect or polygon shape to take it from",
            );
        }

        if (spec.onImpulse !== undefined) {
            values.onImpulse = spec.onImpulse;
        }

        if (spec.layer !== undefined) {
            values.layer = spec.layer;
        }

        if (spec.mask !== undefined) {
            values.mask = spec.mask;
        }

        if (spec.hooks !== undefined) {
            values.hooks = spec.hooks;
        }

        if (spec.tangentSpeed !== undefined) {
            values.tangentSpeed = spec.tangentSpeed;
        }

        this.add(index, Collider, values);

        if (values.points === undefined) {
            this.fields(Collider).points[index] = undefined;
        }

        if (spec.oneWay !== undefined) {
            this.#setOneWay(index, spec.oneWay);
        }

        const body = this.#bodyAbove(index);

        if (body >= 0) {
            this.#updateMass(body);
        }

        return this;
    }

    /**
     * Adds `OneWay` to a collider, or removes it (`false`). `true` takes the side up, or for a segment the left of
     * a→b (up when a is left of b).
     */
    #setOneWay(index: number, oneWay: NonNullable<ColliderSpec["oneWay"]>): void {
        if (oneWay === false) {
            if (this.has(index, OneWay)) {
                this.remove(index, OneWay);
            }

            return;
        }

        const settings = oneWay === true ? {} : oneWay;
        let normal = settings.normal;
        const c = this.fields(Collider);
        const points = c.points[index];

        if (!normal && c.kind[index] === ColliderKind.Segment && points) {
            // the left of a→b
            normal = {
                x: -((points[3] as number) - (points[1] as number)),
                y: (points[2] as number) - (points[0] as number),
            };
        }

        const values: Partial<Values<typeof OneWay.schema>> = { normalX: 0, normalY: 1 };

        if (normal) {
            const length = Math.hypot(normal.x, normal.y) || 1;
            values.normalX = normal.x / length;
            values.normalY = normal.y / length;
        }

        if (settings.margin !== undefined) {
            values.margin = settings.margin;
        }

        this.add(index, OneWay, values);
    }

    /** The points of a polygon or a segment collider, and its size: the box around them, the farthest one. */
    #placeColliderPoints(values: Partial<Values<typeof Collider.schema>>, list: readonly Vec2Like[]): void {
        const points = new Float64Array(list.length * 2);
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        let radius = 0;

        list.forEach((p: Vec2Like, i: number) => {
            points[i * 2] = p.x;
            points[i * 2 + 1] = p.y;
            minX = Math.min(minX, p.x);
            minY = Math.min(minY, p.y);
            maxX = Math.max(maxX, p.x);
            maxY = Math.max(maxY, p.y);
            radius = Math.max(radius, Math.hypot(p.x, p.y));
        });

        values.points = points;
        values.width = maxX - minX;
        values.height = maxY - minY;
        values.radius = radius;
    }

    /**
     * Makes an entity a joint between two bodies (`Joint` added if missing, every field set again). The points and
     * axes of `spec` are in the world, where the bodies are now: they are turned into each body's own space, and the
     * angle between the bodies now is the one at rest. The joint is destroyed with either body.
     * ```
     * world.setJoint(hinge, { type: "revolute", a: null, b: door, anchor: { x: 0, y: 0 }, limits: [-1.2, 1.2] });
     * ```
     */
    public setJoint(index: number, spec: JointSpec): this {
        const a = spec.type === "mouse" ? -1 : this.#jointBody(spec.a ?? null, "a");
        const b = this.#jointBody(spec.b, "b");

        if (b < 0 || a === b) {
            throw new Error("World.setJoint: b must be a body, other than a");
        }

        const t = this.fields(Transform);
        const angleA = a < 0 ? 0 : (t.rotation[a] as number);
        const angleB = t.rotation[b] as number;
        const atB = { x: t.x[b] as number, y: t.y[b] as number };
        // every field again: a joint set twice keeps nothing of the first spec
        const values: Partial<Values<typeof Joint.schema>> = {
            ...JOINT_RESET,
            a,
            b,
            referenceAngle: angleB - angleA,
            collideConnected: "collide" in spec && spec.collide ? 1 : 0,
            breakForce: spec.breakForce ?? Number.POSITIVE_INFINITY,
            hertz: spec.spring?.hertz ?? 0,
            dampingRatio: spec.spring?.damping ?? 0.7,
        };
        let anchorA: Vec2Like;
        let anchorB: Vec2Like;

        if (spec.type === "distance") {
            if (a < 0 && !spec.anchorA) {
                throw new Error("World.setJoint: a distance joint to the world (a: null) needs anchorA");
            }

            anchorA = spec.anchorA ?? { x: t.x[a] as number, y: t.y[a] as number };
            anchorB = spec.anchorB ?? atB;
            const length = spec.length ?? Math.hypot(anchorB.x - anchorA.x, anchorB.y - anchorA.y);
            const ranged = spec.spring !== undefined || spec.min !== undefined || spec.max !== undefined;
            values.kind = JointKind.Distance;
            values.length = Math.max(length, 0);
            values.minLength = Math.max(spec.min ?? (ranged ? 0 : length), 0);
            values.maxLength = spec.max ?? (ranged ? Number.POSITIVE_INFINITY : length);
        } else if (spec.type === "mouse") {
            anchorA = spec.target;
            anchorB = spec.anchor ?? spec.target;
            values.kind = JointKind.Mouse;
            values.targetX = spec.target.x;
            values.targetY = spec.target.y;
            values.maxMotorForce = spec.maxForce ?? Number.POSITIVE_INFINITY;
            values.hertz = spec.spring?.hertz ?? 5;
        } else {
            anchorA = spec.anchor ?? atB;
            anchorB = anchorA;
            values.kind = JOINT_KINDS[spec.type];

            if (spec.type !== "weld") {
                this.#jointDrive(values, spec, angleA);
            }
        }

        const localA = this.#jointLocal(a, anchorA);
        const localB = this.#jointLocal(b, anchorB);
        values.anchorAX = localA.x;
        values.anchorAY = localA.y;
        values.anchorBX = localB.x;
        values.anchorBY = localB.y;
        this.add(index, Joint, values);
        // a ref left unset is undefined: the one of a former spec goes
        this.fields(Joint).onBreak[index] = spec.onBreak;
        // a new joint between sleeping bodies: they wake, for the engine to see it
        this.#physics?.wake(b);

        if (a >= 0) {
            this.#physics?.wake(a);
        }

        return this;
    }

    /** The limits, motor and axis of a revolute, prismatic or wheel joint (`angleA`: the angle of body a now). */
    #jointDrive(
        values: Partial<Values<typeof Joint.schema>>,
        spec: Extract<JointSpec, { type: "revolute" | "prismatic" | "wheel" }>,
        angleA: number,
    ): void {
        if (spec.limits) {
            values.enableLimit = 1;
            values.lower = Math.min(spec.limits[0], spec.limits[1]);
            values.upper = Math.max(spec.limits[0], spec.limits[1]);
        }

        if (spec.motor) {
            values.enableMotor = 1;
            values.motorSpeed = spec.motor.speed;
            values.maxMotorForce = spec.motor.maxForce;
        }

        if (spec.type === "revolute") {
            return;
        }

        const axis = spec.axis ?? (spec.type === "wheel" ? { x: 0, y: 1 } : { x: 1, y: 0 });
        const length = Math.hypot(axis.x, axis.y) || 1;
        const cos = Math.cos(-angleA);
        const sin = Math.sin(-angleA);
        const x = axis.x / length;
        const y = axis.y / length;
        // in a's space
        values.axisX = x * cos - y * sin;
        values.axisY = x * sin + y * cos;
    }

    /** The slot of a body of a joint (-1: the world, for `null`); throws for an entity without a body. */
    #jointBody(body: Entity | number | null, name: string): number {
        if (body === null) {
            return -1;
        }

        const index = typeof body === "number" ? body : body.index;

        if (!this.isAlive(index) || !this.has(index, Body)) {
            throw new Error(`World.setJoint: ${name} (entity ${index}) is not a living body`);
        }

        return index;
    }

    /** A point of the world in the own space of body `body` (itself for the world, -1). */
    #jointLocal(body: number, point: Vec2Like): Vec2Like {
        if (body < 0) {
            return { x: point.x, y: point.y };
        }

        const t = this.fields(Transform);
        const dx = point.x - (t.x[body] as number);
        const dy = point.y - (t.y[body] as number);
        const angle = t.rotation[body] as number;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
    }

    /** Sets the geometry of an entity's `Shape` (added if missing). */
    public setShape(index: number, spec: ShapeSpec): this {
        if (!this.has(index, Shape)) {
            this.add(index, Shape);
        }

        const s = this.fields(Shape);
        s.points[index] = undefined;

        switch (spec.type) {
            case "circle":
                s.kind[index] = ShapeKind.Circle;
                s.width[index] = s.height[index] = spec.radius * 2;
                s.radius[index] = spec.radius;
                break;
            case "rect":
                s.kind[index] = ShapeKind.Rect;
                s.width[index] = spec.width;
                s.height[index] = spec.height;
                s.radius[index] = Math.hypot(spec.width, spec.height) / 2;
                break;
            case "polygon": {
                const points = new Float64Array(spec.points.length * 2);
                let radius = 0;

                spec.points.forEach((p, i) => {
                    points[i * 2] = p.x;
                    points[i * 2 + 1] = p.y;
                    radius = Math.max(radius, Math.hypot(p.x, p.y));
                });

                s.kind[index] = ShapeKind.Polygon;
                s.points[index] = points;
                s.width[index] = s.height[index] = radius * 2;
                s.radius[index] = radius;
                break;
            }
            default:
                s.kind[index] = ShapeKind.None;
                s.width[index] = s.height[index] = s.radius[index] = 0;
        }

        return this;
    }

    /**
     * Draws a frame of a sprite sheet on an entity (`Shape` added if missing), centered on its position, in its
     * layer, culled with the camera. Calling it again changes the fields given. An `animation` or an `animator` plays by itself.
     */
    public setSprite(index: number, spec: SpriteSpec): this {
        if (!this.has(index, Shape)) {
            this.add(index, Shape);
        }

        const values: Partial<Values<typeof Sprite.schema>> = { sheet: spec.sheet, frame: spec.frame ?? 0 };

        if (spec.animation) {
            values.animation = spec.animation;
            values.time = 0;
        }

        if (spec.animator) {
            values.animator = spec.animator;
            values.frame = spec.animator.frame;
        }

        for (const key of ["flipX", "flipY"] as const) {
            if (spec[key] !== undefined) {
                values[key] = spec[key] ? 1 : 0;
            }
        }

        for (const key of ["tint", "width", "height", "scale", "anchorX", "anchorY"] as const) {
            if (spec[key] !== undefined) {
                (values as Record<string, unknown>)[key] = spec[key];
            }
        }

        this.add(index, Sprite, values);
        this.#sizeSprite(index);
        return this;
    }

    // ── components ───────────────────────────────────────────────────────

    /** Adds a component (default values, then `values`); on an entity that has it, sets `values`. */
    public add<S extends Schema>(index: number, type: ComponentType<S>, values?: Partial<Values<S>>): this {
        this.#assertAlive(index, "add");
        const store = this.#store(type);

        if (store.has[index]) {
            if (values) {
                store.assign(index, values);
            }

            return this;
        }

        store.init(index, values);
        store.has[index] = 1;
        this.#journal?.push(JournalOp.Add, index, type.id);

        if ((type as ComponentType) === Transform) {
            const t = (store as unknown as Store<typeof Transform.schema>).columns;
            t.prevX[index] = t.x[index] as number;
            t.prevY[index] = t.y[index] as number;
            t.prevRotation[index] = t.rotation[index] as number;
        }

        this.#refresh(index, type);
        return this;
    }

    /** Sets some fields of a component the entity has. */
    public set<S extends Schema>(index: number, type: ComponentType<S>, values: Partial<Values<S>>): this {
        if (!this.has(index, type)) {
            throw new Error(`World: entity ${index} has no ${type.name}`);
        }

        this.#store(type).assign(index, values);
        return this;
    }

    /** A copy of the values of a component the entity has. */
    public get<S extends Schema>(index: number, type: ComponentType<S>): Values<S> {
        if (!this.has(index, type)) {
            throw new Error(`World: entity ${index} has no ${type.name}`);
        }

        const columns = this.fields(type) as unknown as Record<string, ArrayLike<unknown>>;
        const values: Record<string, unknown> = {};

        for (const field of type.fields) {
            values[field] = columns[field]?.[index];
        }

        return values as Values<S>;
    }

    /** Removes a component; inside a system, when it returns. */
    public remove(index: number, type: ComponentType): this {
        if (!this.has(index, type)) {
            return this;
        }

        if (this.#locked > 0) {
            this.#pendingRemove.push([index, type]);
        } else {
            this.#detach(index, type);
        }

        return this;
    }

    public has(index: number, type: ComponentType): boolean {
        return this.#stores[type.id]?.has[index] === 1;
    }

    /** The components of an entity, in the order they were defined. */
    public componentsOf(index: number): ComponentType[] {
        const types: ComponentType[] = [];

        for (const store of this.#stores) {
            if (store?.has[index] === 1) {
                types.push(store.type);
            }
        }

        return types;
    }

    /**
     * The arrays of a component, one per field, indexed by entity. The returned object stays valid,
     * its arrays are replaced when the world grows: write `t.x[e]`, not `const { x } = t`.
     */
    public fields<S extends Schema>(type: ComponentType<S>): Columns<S> {
        return this.#store(type).columns;
    }

    // ── queries and systems ──────────────────────────────────────────────

    /**
     * The entities that have every component of `all` (every entity when empty) and none of
     * `options.none`. Queries are cached: the same arguments give the same `Query`.
     */
    public query(all: readonly ComponentType[], options: QueryOptions = {}): Query {
        const none = options.none ?? [];
        const allIds = all.map(c => c.id).sort((a, b) => a - b);
        const noneIds = none.map(c => c.id).sort((a, b) => a - b);
        const key = `${allIds}|${noneIds}`;
        let query = this.#queries.get(key);

        if (query) {
            return query;
        }

        query = new Query(all, none, this.#capacity, this.#isAlive, this.#isLocked);
        this.#queries.set(key, query);

        if (all.length === 0) {
            this.#everything.push(query);
        }

        for (const type of [...all, ...none]) {
            const list = this.#byComponent[type.id] ?? [];
            list.push(query);
            this.#byComponent[type.id] = list;
        }

        for (let i = 0; i < this.#next; i++) {
            if (this.#state[i] !== DEAD && this.#matches(i, query)) {
                query.add(i);
            }
        }

        return query;
    }

    /** Adds a system to a phase (after the others of that phase); returns a function that removes it. */
    public addSystem(system: System, options: SystemOptions = {}): () => void {
        const list = this.#systems[options.phase ?? "update"];

        if (!list) {
            throw new Error(`World: unknown phase "${options.phase}"`);
        }

        list.push(system);
        return (): void => {
            const i = list.indexOf(system);

            if (i >= 0) {
                list.splice(i, 1);
            }
        };
    }

    /** Adds drawing after the shapes; returns a function that removes it. */
    public addDrawSystem(system: DrawSystem): () => void {
        this.#drawSystems.push(system);
        return (): void => {
            const i = this.#drawSystems.indexOf(system);

            if (i >= 0) {
                this.#drawSystems.splice(i, 1);
            }
        };
    }

    // ── step and draw ────────────────────────────────────────────────────

    /** Runs one step: keeps the previous transforms, then the systems phase by phase. */
    public step(dt: number): this {
        this.#time += dt;
        this.#stepCount++;
        const t = this.fields(Transform);
        const list = this.#transforms.entities;
        const n = this.#transforms.count;

        for (let i = 0; i < n; i++) {
            const e = list[i] as number;
            t.prevX[e] = t.x[e] as number;
            t.prevY[e] = t.y[e] as number;
            t.prevRotation[e] = t.rotation[e] as number;
        }

        for (const phase of PHASES) {
            for (const system of this.#systems[phase].slice()) {
                this.#run(() => system(dt, this));
            }
        }

        return this;
    }

    /**
     * Draws the shapes (by layer, then in the order they got their shape), then the draw systems, in the
     * current space of `g`. With a camera, entities out of its view are skipped. Called by the plugin
     * unless `render` is false.
     */
    public draw(g: Graphics, alpha = 1, camera: Camera | null = null): this {
        const bounds = camera ? camera.visibleBounds(this.#bounds) : null;
        const interpolation = this.interpolate ? alpha : 1;
        const depth = g.stackDepth;
        g.push();

        this.#run(() => {
            this.#renderer.render(
                g,
                this.#drawables,
                this.fields(Transform),
                this.fields(Shape),
                interpolation,
                bounds,
                this.#isAlive,
                index => this.entity(index),
                this.#drawSprite,
                this.#hierarchyView(),
                this.#compositeView(),
            );

            for (const system of this.#drawSystems.slice()) {
                g.push();
                system(g, alpha, camera, this);
                g.pop();
            }
        });

        g.popTo(depth);
        return this;
    }

    // ── debug ────────────────────────────────────────────────────────────

    /** Adds lines and drawing to the debug plugin's overlay; returns a function that removes them. */
    public addDebugOverlay(overlay: DebugOverlay): () => void {
        this.#overlays.push(overlay);
        return (): void => {
            const i = this.#overlays.indexOf(overlay);

            if (i >= 0) {
                this.#overlays.splice(i, 1);
            }
        };
    }

    /** @internal */
    public debugInfo(): readonly string[] {
        const lines = [`${this.name}: ${this.#count} entities`];

        for (const overlay of this.#overlays) {
            if (overlay.info) {
                lines.push(...overlay.info());
            }
        }

        return lines;
    }

    /** @internal */
    public debugDraw(g: Graphics, camera: Camera): void {
        for (const overlay of this.#overlays) {
            if (!overlay.draw) {
                continue;
            }

            const depth = g.stackDepth;
            g.push();
            overlay.draw(g, camera);
            g.popTo(depth);
        }
    }

    // ── plugin ───────────────────────────────────────────────────────────

    /** @internal Steps once per step of the ticker, even when several sketches share the world. */
    public beforeUpdate(dt: number, sketch: Sketch): void {
        if (this.paused || this.#driven) {
            return;
        }

        const ticker = sketch.ticker;

        if (ticker === this.#lastTicker && ticker.stepCount === this.#lastStep) {
            return;
        }

        this.#lastTicker = ticker;
        this.#lastStep = ticker.stepCount;
        this.step(dt);
    }

    /** @internal */
    public beforeDraw(g: Graphics, camera: Camera, sketch: Sketch): void {
        if (!this.render) {
            return;
        }

        let alpha = this.#driven ? this.#driven() : sketch.ticker.alpha;

        if (this.paused) {
            alpha = 1;
        }

        this.draw(g, alpha, camera);
    }

    // ── simulation in a worker ───────────────────────────────────────────

    /**
     * @internal Records the changes of structure from now on (`true`: a new journal) or stops; read them with
     * {@link takeJournal}. Nothing is recorded by default: a World that no worker reads pays one condition per change.
     */
    public record(on: boolean): void {
        this.#journal = on ? [] : null;
        this.#resynced = false;
    }

    /**
     * @internal The changes recorded since the last call (see {@link JournalOp}), and a new journal; `null` when the
     * arrays were written as a whole since ({@link resync}, a restore): the whole state must be sent instead.
     */
    public takeJournal(): number[] | null {
        const journal = this.#journal;
        const whole = this.#resynced;
        this.#journal = journal ? [] : null;
        this.#resynced = false;

        if (whole) {
            return null;
        }

        return journal;
    }

    /**
     * @internal Replays the changes of structure of another world (its journal), at the same slots and generations:
     * `types` gives the component of each id written there (`undefined`: not kept here). Grows to `capacity` first.
     * The values are not written: they come with the columns.
     */
    public applyJournal(ops: ArrayLike<number>, types: readonly (ComponentType | undefined)[], capacity: number): void {
        if (capacity > this.#capacity) {
            this.#grow(capacity);
        }

        let i = 0;

        while (i < ops.length) {
            const op = ops[i] as number;
            const index = ops[i + 1] as number;

            if (op === JournalOp.Create) {
                this.#createAt(index, ops[i + 2] as number);
                i += 3;
            } else if (op === JournalOp.Release) {
                if (this.#state[index] === ALIVE) {
                    this.#count--;
                    this.#release(index);
                }

                i += 2;
            } else if (op === JournalOp.Parent) {
                const parent = ops[i + 3] as number;

                if (this.has(index, Parent)) {
                    this.fields(Parent).parent[index] = parent;
                }

                this.#hierarchy.link(index, ops[i + 2] as number, parent);
                i += 4;
            } else {
                const type = types[ops[i + 2] as number];

                if (type && this.#state[index] === ALIVE) {
                    if (op === JournalOp.Add) {
                        this.add(index, type);
                    } else if (this.has(index, type)) {
                        this.#detach(index, type);
                    }
                }

                i += 3;
            }
        }
    }

    /**
     * @internal Hands the stepping to someone else (a simulation): the world no longer steps as a plugin, and draws
     * with the interpolation `alpha()` gives. `null`: back to normal.
     */
    public drive(alpha: (() => number) | null): void {
        this.#driven = alpha;
    }

    // ── internals ────────────────────────────────────────────────────────

    /** What the renderer needs to order the actors and draw the scaled entities; `null` when there are none. */
    #hierarchyView(): HierarchyView | null {
        if (this.#hierarchy.count === 0 && this.#scaled.count === 0) {
            return null;
        }

        return {
            parent: this.fields(Parent),
            hasParent: this.#store(Parent).has,
            scale: this.fields(Scale),
            hasScale: this.#store(Scale).has,
            hasShape: this.#store(Shape).has,
        };
    }

    /** The filters, blend modes and opacities of the entities, for the renderer; `null` when none has any. */
    #compositeView(): CompositeView | null {
        if (this.#composites.count === 0) {
            return null;
        }

        return {
            columns: this.fields(Composite),
            has: this.#store(Composite).has,
            hasChildren: (index: number): boolean => this.#hierarchy.childrenOf(index).length > 0,
        };
    }

    #spawnComposite(index: number, options: SpawnOptions): void {
        const values: Partial<Values<typeof Composite.schema>> = {};

        if (options.filter) {
            values.filter = options.filter;
        }

        if (options.blend !== undefined) {
            values.blend = options.blend;
        }

        if (options.opacity !== undefined) {
            values.opacity = Math.min(Math.max(options.opacity, 0), 1);
        }

        if (options.isolate !== undefined) {
            values.isolate = options.isolate ? 1 : 0;
        }

        this.add(index, Composite, values);
    }

    /** Sets the kind and the culling radius of an entity with a sprite: the largest frame of its sheet. */
    #sizeSprite(index: number): void {
        const sprite = this.fields(Sprite);
        const shape = this.fields(Shape);
        const sheet = sprite.sheet[index];

        if (!sheet) {
            return;
        }

        const scale = sprite.scale[index] as number;
        const width = sprite.width[index] as number;
        const height = sprite.height[index] as number;
        let radius = 0;

        for (let f = 0; f < sheet.count; f++) {
            const [frameWidth, frameHeight] = frameSize(sheet.frame(f));
            const w = width > 0 ? width : frameWidth * scale;
            const h = height > 0 ? height : frameHeight * scale;
            radius = Math.max(radius, Math.hypot(w, h) / 2);
        }

        shape.kind[index] = ShapeKind.Sprite;
        shape.radius[index] = radius;
        shape.width[index] = shape.height[index] = radius * 2;
    }

    /** Draws the sprite of an entity, in its space. */
    readonly #drawSprite = (g: Graphics, index: number): void => {
        const sprite = this.fields(Sprite);
        const sheet = sprite.sheet[index];

        if (!sheet || !this.has(index, Sprite)) {
            return;
        }

        const width = sprite.width[index] as number;
        const height = sprite.height[index] as number;
        g.sprite(sheet, sprite.frame[index] ?? 0, 0, 0, {
            ...(width > 0 ? { width } : {}),
            ...(height > 0 ? { height } : {}),
            scale: sprite.scale[index] as number,
            anchorX: sprite.anchorX[index] as number,
            anchorY: sprite.anchorY[index] as number,
            flipX: sprite.flipX[index] === 1,
            flipY: sprite.flipY[index] === 1,
            ...(sprite.tint[index] === undefined ? {} : { tint: sprite.tint[index] as Color | string }),
        });
    };

    /** Advances the animations. */
    readonly #animate = (dt: number): void => {
        const sprite = this.fields(Sprite);
        const list = this.#sprites.entities;

        for (let i = 0; i < this.#sprites.count; i++) {
            const e = list[i] as number;
            const animator = sprite.animator[e];
            const animation = sprite.animation[e];

            if (animator) {
                animator.update(dt);
                sprite.frame[e] = animator.frame;
            } else if (animation) {
                const time = (sprite.time[e] as number) + dt;
                sprite.time[e] = time;
                sprite.frame[e] = animation.frameAt(time);
            }
        }
    };

    readonly #runBehaviors = (dt: number): void => {
        const update = this.fields(Behavior).update;
        const list = this.#behaviors.entities;

        for (let i = 0; i < this.#behaviors.count; i++) {
            const e = list[i] as number;
            const fn = update[e];

            if (fn && this.#state[e] === ALIVE) {
                fn(this.entity(e), dt, this);
            }
        }
    };

    readonly #move = (dt: number): void => {
        const t = this.fields(Transform);
        const v = this.fields(Velocity);
        const list = this.#movers.entities;
        const n = this.#movers.count;

        for (let i = 0; i < n; i++) {
            const e = list[i] as number;
            t.x[e] = (t.x[e] as number) + (v.x[e] as number) * dt;
            t.y[e] = (t.y[e] as number) + (v.y[e] as number) * dt;
            t.rotation[e] = (t.rotation[e] as number) + (v.angular[e] as number) * dt;
        }
    };

    /** A free slot (the last one freed first), or a new one: one place to bound the slots a world takes. */
    #allocate(): number {
        const index = this.#free.pop();

        if (index !== undefined) {
            return index;
        }

        if (this.#next === this.#capacity) {
            this.#grow(this.#capacity * 2);
        }

        return this.#next++;
    }

    /** A creation replayed from another world: this slot, this generation. */
    #createAt(index: number, generation: number): void {
        if (index >= this.#capacity) {
            this.#grow(Math.max(this.#capacity * 2, index + 1));
        }

        const free = this.#free;
        // the other world took the slot freed last, as this one would have
        const at = free[free.length - 1] === index ? free.length - 1 : free.lastIndexOf(index);

        if (at >= 0) {
            free.splice(at, 1);
        }

        this.#next = Math.max(this.#next, index + 1);
        this.#state[index] = ALIVE;
        this.#generation[index] = generation;
        this.#count++;

        for (const query of this.#everything) {
            query.add(index);
        }
    }

    #store<S extends Schema>(type: ComponentType<S>): Store<S> {
        let store = this.#stores[type.id];

        if (!store) {
            store = new Store(type, this.#capacity) as unknown as Store;
            this.#stores[type.id] = store;
        }

        return store as unknown as Store<S>;
    }

    #assertAlive(index: number, action: string): void {
        if (this.#state[index] !== ALIVE) {
            throw new Error(`World.${action}: entity ${index} is not alive`);
        }
    }

    #matches(index: number, query: Query): boolean {
        for (const type of query.all) {
            if (this.#stores[type.id]?.has[index] !== 1) {
                return false;
            }
        }

        for (const type of query.none) {
            if (this.#stores[type.id]?.has[index] === 1) {
                return false;
            }
        }

        return true;
    }

    #refresh(index: number, type: ComponentType): void {
        for (const query of this.#byComponent[type.id] ?? []) {
            if (this.#matches(index, query)) {
                query.add(index);
            } else {
                query.delete(index);
            }
        }
    }

    #detach(index: number, type: ComponentType): void {
        this.#journal?.push(JournalOp.Remove, index, type.id);
        this.#stores[type.id]?.clear(index);
        this.#refresh(index, type);
    }

    /** Destroys the joints of a body that is being destroyed: a joint dies with either of its bodies. */
    #destroyJoints(index: number): void {
        // no joint was ever made: nothing to look at
        if (!this.#stores[Joint.id]) {
            return;
        }

        const joint = this.fields(Joint);
        const joints = this.query([Joint]);
        const doomed: number[] = [];

        for (let i = 0; i < joints.count; i++) {
            const e = joints.entities[i] as number;

            if (this.#state[e] === ALIVE && (joint.a[e] === index || joint.b[e] === index)) {
                doomed.push(e);
            }
        }

        for (const e of doomed) {
            this.destroy(e);
        }
    }

    #release(index: number): void {
        // a part of a compound body: the body loses its mass
        const part = this.has(index, Collider) && !this.has(index, Body);
        const carrier = part ? this.#bodyAbove(this.#hierarchy.parentOf(index)) : -1;
        this.#hierarchy.onRelease(index);

        for (const store of this.#stores) {
            if (store?.has[index]) {
                store.clear(index);
            }
        }

        for (const query of this.#queries.values()) {
            query.delete(index);
        }

        this.#state[index] = DEAD;
        const nextGeneration = (this.#generation[index] as number) + 1;
        // >>> 0 wraps around past the largest Uint32
        this.#generation[index] = nextGeneration >>> 0;
        this.#facades[index] = undefined;
        this.#free.push(index);
        this.#journal?.push(JournalOp.Release, index);

        if (carrier >= 0 && this.#state[carrier] === ALIVE) {
            this.#updateMass(carrier);
        }
    }

    /** Runs `fn` with structural removals deferred until it returns. */
    #run(fn: () => void): void {
        if (this.#locked === 0) {
            // the queries are read as they are during `fn`: remove their holes first
            for (const query of this.#queries.values()) {
                query.compact();
            }
        }

        this.#locked++;

        try {
            fn();
        } finally {
            if (--this.#locked === 0) {
                this.#flush();
            }
        }
    }

    #flush(): void {
        while (this.#pendingRemove.length > 0 || this.#pendingDestroy.length > 0) {
            for (const [index, type] of this.#pendingRemove.splice(0)) {
                if (this.#state[index] !== DEAD && this.has(index, type)) {
                    this.#detach(index, type);
                }
            }

            for (const index of this.#pendingDestroy.splice(0)) {
                this.#release(index);
            }
        }
    }

    #grow(capacity: number): void {
        const state = new Uint8Array(capacity);
        state.set(this.#state);
        this.#state = state;
        const generation = new Uint32Array(capacity);
        generation.set(this.#generation);
        this.#generation = generation;

        for (const store of this.#stores) {
            store?.grow(capacity);
        }

        for (const query of this.#queries.values()) {
            query.grow(capacity);
        }

        this.#capacity = capacity;
    }
}

/**
 * Creates a {@link World}; add it to a sketch with `sketch.use(world)` (or `plugins: [world]`).
 *
 * @example
 * const world = createWorld();
 * world.spawn({ x: 0, y: 0, shape: { type: "circle", radius: 20 }, fill: "tomato" });
 * createSketch({ plugins: [world] }); // the world updates and draws its entities
 */
export function createWorld(options: WorldOptions = {}): World {
    return new World(options);
}

/** The points of a chain without the ones that repeat the point before them (and, in a loop, the first one). */
function distinctPoints(points: readonly Vec2Like[], loop: boolean): Vec2Like[] {
    const out: Vec2Like[] = [];

    for (const point of points) {
        const last = out[out.length - 1];

        if (!last || Math.abs(point.x - last.x) > 1e-9 || Math.abs(point.y - last.y) > 1e-9) {
            out.push(point);
        }
    }

    const first = out[0];
    const last = out[out.length - 1];

    if (
        loop
        && out.length > 1
        && first
        && last
        && Math.abs(first.x - last.x) <= 1e-9
        && Math.abs(first.y - last.y) <= 1e-9
    ) {
        out.pop();
    }

    return out;
}

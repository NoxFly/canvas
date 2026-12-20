/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The contract between a {@link World} and a physics engine: the built-in one (`createPhysics` of
 * `@noxfly/canvas/physics`), the fake engine of the tests, or a future adapter of another engine. Types only.
 *
 * The components are the contract: an engine reads `Transform`, `Velocity`, `Body` and `Collider` at the start of
 * each step (any write of the game since the last step, raw writes in the columns included) and writes `Transform`
 * and `Velocity` of the moving bodies at the end. Everything else (scene, picking, lights, helpers) only talks to
 * this interface and to the collider geometry of `@noxfly/canvas/world`.
 */
import type { Rect, RectLike } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import type { Vec2 } from "../core/geometry/vec2";
import type { Contact } from "./builtins";
import type { Entity } from "./entity";
import type { World } from "./world";

export type BodyTypeName = "static" | "dynamic" | "kinematic";
export type ColliderShapeName = "circle" | "box" | "polygon" | "capsule" | "segment" | "chain";
export type JointTypeName = "distance" | "revolute" | "prismatic" | "weld" | "mouse" | "wheel";

/** Geometry of a collider or of a query shape, in its own space (centered on its placement). */
export type ShapeGeometry =
    | { type: "circle"; radius: number }
    | { type: "box"; width: number; height: number }
    | { type: "polygon"; points: readonly Vec2Like[] }
    /** Vertical: two half circles of `radius` joined, `height` from top to bottom. */
    | { type: "capsule"; radius: number; height: number }
    | { type: "segment"; a: Vec2Like; b: Vec2Like };

/** Where a query shape is placed. */
export interface Placement {
    x: number;
    y: number;
    /** Radians. Default 0. */
    rotation?: number;
}

export interface QueryFilter {
    /** Category bits the query sees. Default: all. */
    mask?: number;
    /** Whether sensors count. Default false. */
    sensors?: boolean;
    /** Body types kept. Default: all. */
    bodies?: readonly BodyTypeName[];
    /** Ignored: a collider, or a body with all its colliders. */
    exclude?: Entity | number | readonly (Entity | number)[];
    /** Last test, on the candidates only. */
    predicate?: (collider: Entity) => boolean;
}

export interface RaycastOptions extends QueryFilter {
    /** A ray that starts inside a shape hits it at fraction 0. Default true. */
    solid?: boolean;
    /**
     * Default true: a `OneWay` collider stops the ray or the cast only when met from its solid side and not already
     * overlapped at the start beyond its margin; false: like any collider. Needs `features.oneWay`.
     */
    oneWay?: boolean;
}

export interface ClosestPointOptions extends QueryFilter {
    /** Default Infinity. */
    maxDistance?: number;
}

export interface RaycastHit {
    /** The collider hit, and the body that carries it (the same entity unless compound). */
    entity: Entity;
    body: Entity;
    x: number;
    y: number;
    /** Unit, out of the surface (the opposite of the ray at fraction 0). */
    normalX: number;
    normalY: number;
    /** 0 at `from`, 1 at `to`. */
    fraction: number;
    /** Distance from `from`, in units. */
    distance: number;
}

export interface PointProjection {
    entity: Entity;
    body: Entity;
    /** Closest point on the collider's outline. */
    x: number;
    y: number;
    /** 0 inside. */
    distance: number;
    inside: boolean;
}

/** A contact of an entity at the last step, seen from it: the normal goes from it to `other`. */
export interface EntityContact {
    other: Entity;
    normalX: number;
    normalY: number;
    depth: number;
    /** Deepest point. */
    pointX: number;
    pointY: number;
    body: Entity;
    otherBody: Entity;
    /** Impulses of the last step, summed over the manifold; 0 for a sensor or without `features.impulses`. */
    normalImpulse: number;
    tangentImpulse: number;
    maxNormalImpulse: number;
}

/** One touching contact of the last step; the same object is reused from call to call. */
export interface ContactView {
    /** Slots of the two colliders, a < b. */
    a: number;
    b: number;
    /** Deepest point. */
    x: number;
    y: number;
    /** From a to b. */
    normalX: number;
    normalY: number;
    depth: number;
    sensor: boolean;
    /** 1 or 2. */
    pointCount: number;
    /**
     * Momentum the solver passed through the contact during the step (mass × units/s), summed over its points and
     * substeps: about m·g·dt for a body at rest, much more for a hit. 0 without `features.impulses`.
     */
    normalImpulse: number;
    /** Same for friction (signed, along the tangent: the normal turned clockwise). */
    tangentImpulse: number;
    /** Largest impulse one point received in one substep: the peak of a shock that the rest of the step may hide. */
    maxNormalImpulse: number;
}

/** A contact after the step that solved it; the same object is reused: copy what you keep. */
export interface ContactImpulse {
    /** From a to b. */
    normalX: number;
    normalY: number;
    /** The point of the largest impulse. */
    x: number;
    y: number;
    normalImpulse: number;
    tangentImpulse: number;
    maxNormalImpulse: number;
    /** Closing speed along the normal before the step, units/s (positive: approaching). */
    approachSpeed: number;
    body: Entity;
    otherBody: Entity;
}

/** The normal of `contact` goes from `a` to `b`. */
export type CollisionListener = (a: Entity, b: Entity, contact: Contact) => void;
export type ImpulseListener = (a: Entity, b: Entity, impulse: ContactImpulse) => void;

export interface PhysicsEvents {
    collisionStart: CollisionListener;
    collisionEnd: CollisionListener;
    /** After the step, for each solid contact whose `normalImpulse` reaches the lower `impulseThreshold` of its bodies. */
    contactImpulse: ImpulseListener;
    /** The joint is destroyed right after its listeners (and its `onBreak`). */
    jointBreak: (joint: Entity) => void;
}

/** A contact about to be solved (`preSolve`); the same object is reused from call to call. */
export interface ContactModifier {
    /** Slots of the two colliders and of their bodies (`world.entity(slot)` for a facade). */
    readonly a: number;
    readonly b: number;
    readonly bodyA: number;
    readonly bodyB: number;
    /** From a to b. */
    readonly normalX: number;
    readonly normalY: number;
    readonly pointCount: number;
    pointX(i: number): number;
    pointY(i: number): number;
    /** Negative: overlapping; positive: a speculative point, still apart. */
    separation(i: number): number;
    readonly approachSpeed: number;
    /** False: not solved this step (no push, no impulse); events are unchanged. */
    enabled: boolean;
    /** Start with the mixed values of the bodies; changed for this contact and this step only. */
    friction: number;
    restitution: number;
    /** Relative surface speed along the tangent, units/s; starts from the two `Collider.tangentSpeed`. */
    tangentSpeed: number;
}

/** Code called during the step for the colliders flagged in `Collider.hooks` (`features.hooks`). */
export interface PhysicsHooks {
    /** Every step, for each candidate pair with a `ContactHooks.Filter` collider; false: no contact this step. */
    filterPair?(a: number, b: number): boolean;
    /** Every step, for each contact (speculative included) with a `ContactHooks.Modify` collider, after `OneWay`. */
    preSolve?(contact: ContactModifier): void;
}

/** What the debug plugin draws (F3). */
export interface PhysicsDebug {
    /** Outlines: dynamic green, static grey, kinematic blue, sensors yellow. Default `true`. */
    colliders: boolean;
    /** Contact points and normals. Default `true`. */
    contacts: boolean;
    /** Velocity of the moving bodies, as the distance covered in 0.1 s. Default `false`. */
    velocities: boolean;
    /** Bounding boxes of the colliders. Default `false`. */
    aabbs: boolean;
    /** Joints. Default `true`. */
    joints: boolean;
    /** Sleeping bodies dimmed. Default `true`. */
    sleeping: boolean;
    /** Contact normals drawn thicker with the impulse they passed in the last step (`features.impulses`). Default `false`. */
    impulses: boolean;
}

export interface PhysicsStats {
    /** Bodies, with or without a collider. */
    bodies: number;
    /** Colliders, walls included. */
    colliders: number;
    /** Touching contacts. */
    contacts: number;
    sleeping: number;
    /** Duration of the last step, ms. */
    time: number;
}

/** What an engine supports beyond the guaranteed core: examples and tests skip the rest. */
export interface PhysicsFeatures {
    /** Bodies turn (inertia, torque); boxes turn with their body. */
    readonly rotation: boolean;
    /** The collider shapes it handles: another one throws at the next step. */
    readonly shapes: readonly ColliderShapeName[];
    /** Colliders on children without a body, attached to the body of their ancestor. */
    readonly compound: boolean;
    readonly sleeping: boolean;
    /** `Body.ccd`: continuous collision detection, rotation included. */
    readonly ccd: boolean;
    readonly joints: readonly JointTypeName[];
    readonly breakableJoints: boolean;
    /** `snapshot()` / `restore()` are there. */
    readonly snapshots: boolean;
    readonly determinism: "none" | "local" | "cross-platform";
    /**
     * "exact": sensors get the true normal, depth and points; "approximate": the normal from center to center,
     * a depth of 0 and the point halfway between the centers.
     */
    readonly sensorContacts: "exact" | "approximate";
    /** Impulses in `contactsOf` / `forEachContact`, `contactImpulse` and `onImpulse`. */
    readonly impulses: boolean;
    /** `OneWay` colliders and `Body.dropThrough`; without it, a `OneWay` collider throws at the next step. */
    readonly oneWay: boolean;
    /** `physics.hooks` (`filterPair`, `preSolve`). */
    readonly hooks: boolean;
    /** `Collider.tangentSpeed`. */
    readonly tangentSpeed: boolean;
    /**
     * Collision categories it handles (`Collider.layer` and `mask` bits): a `layer` beyond them throws at the next
     * step. 32 for the built-in engine; keep to the first 16 for code that runs under any engine.
     */
    readonly layerBits: number;
}

/** The settings of an engine as data (scene files, the editor). */
export interface PhysicsSettings {
    /** The `kind` of the engine that wrote it. */
    engine: string;
    gravity: { x: number; y: number };
    bounds: { x: number; y: number; width: number; height: number } | null;
    sleep: boolean;
    /** Engine-specific: `substeps`, `slop`… for the built-in engine. */
    [setting: string]: unknown;
}

/** Exact internal state, for replays: structured-cloneable. */
export interface PhysicsSnapshot {
    readonly engine: string;
    readonly data: unknown;
}

/** Settings every engine takes at creation; each engine adds its own. */
export interface PhysicsEngineOptions {
    /** Units per second². Default `{ x: 0, y: 0 }`; in a Y-up world, `{ x: 0, y: -980 }` falls down. */
    gravity?: Vec2Like;
    /** Walls around this area: four static bodies, kept in place (and back after `world.clear()`). Default `null`. */
    bounds?: RectLike | null;
    /** Resting bodies fall asleep (`features.sleeping`). Default `true`. */
    sleep?: boolean;
    debug?: Partial<PhysicsDebug>;
}

/**
 * A physics engine plugged into a {@link World}: one per world (`world.physics`). It runs in the world's `physics`
 * phase; `destroy()` takes it out.
 */
export interface PhysicsEngine {
    readonly world: World;
    /** `"builtin"`, `"fake"` (tests), a future adapter… (debug line, tests, saved settings). */
    readonly kind: string;
    readonly features: PhysicsFeatures;
    /** Changed in place (`physics.gravity.y = 0`), read at each step. */
    readonly gravity: Vec2;
    /** Assigning rebuilds the walls at the next step; `null` removes them. */
    bounds: Rect | null;
    readonly debug: PhysicsDebug;
    readonly stats: PhysicsStats;
    /** Changed in place or replaced; read at each step. Default `{}`. Not saved (code, like `onStart`). */
    hooks: PhysicsHooks;

    /** One step; run by the world's `physics` phase, never by hand while attached. */
    step(dt: number): void;
    /** Leaves the world (system, overlay, walls) and frees what it holds. */
    destroy(): void;
    /** Returns a function that stops listening. */
    on<K extends keyof PhysicsEvents>(event: K, listener: PhysicsEvents[K]): () => void;

    /** Touching contacts of an entity (a collider, or a body with all its colliders) at the last step. */
    contactsOf(entity: Entity | number, out?: EntityContact[]): EntityContact[];
    /** Every touching contact of the last step, through one reused view (debug, helpers). */
    forEachContact(visit: (contact: ContactView) => void): void;

    /** Colliders that hold the point. */
    entitiesAt(x: number, y: number, out?: Entity[], filter?: QueryFilter): Entity[];
    /** Colliders whose shape overlaps the rectangle (exact, not only their boxes). */
    entitiesIn(area: RectLike, out?: Entity[], filter?: QueryFilter): Entity[];
    /** Colliders that overlap a shape placed in the world. */
    overlap(shape: ShapeGeometry, at: Placement, out?: Entity[], filter?: QueryFilter): Entity[];
    /** First hit on the segment from `from` to `to`. */
    raycast(from: Vec2Like, to: Vec2Like, options?: RaycastOptions, out?: RaycastHit): RaycastHit | null;
    /** Every hit on the segment, nearest first. */
    raycastAll(from: Vec2Like, to: Vec2Like, options?: RaycastOptions, out?: RaycastHit[]): RaycastHit[];
    /** First hit of a shape moved from `at` to `to` (a thick ray: ground checks, line of sight). */
    shapeCast(
        shape: ShapeGeometry,
        at: Placement,
        to: Vec2Like,
        options?: RaycastOptions,
        out?: RaycastHit,
    ): RaycastHit | null;
    /** Closest collider outline. */
    closestPoint(x: number, y: number, options?: ClosestPointOptions, out?: PointProjection): PointProjection | null;

    /** Wakes a sleeping body up (`features.sleeping`; does nothing otherwise). */
    wake(entity: Entity | number): void;
    /** Puts a body to sleep (`features.sleeping`; does nothing otherwise). */
    sleep(entity: Entity | number): void;
    /**
     * Forgets the internal state and rebuilds it from the components (after a load, or a restore without an engine
     * snapshot). The pairs touching at the next step are taken as already touching: no `collisionStart` for them.
     */
    reset(): void;
    /** The settings as data. */
    toJSON(): PhysicsSettings;
    /** Applies settings (`gravity`, `bounds`, `sleep`, and its own keys; the keys of another engine are ignored). */
    configure(settings: Partial<PhysicsSettings>): void;
    /** Exact internal state (`features.snapshots`). */
    snapshot?(): PhysicsSnapshot;
    /** Throws for a snapshot of another engine. */
    restore?(state: PhysicsSnapshot): void;
}

/** What `createScene({ physics })` and the helpers take to build an engine for their world: synchronous. */
export type PhysicsFactory = (world: World) => PhysicsEngine;

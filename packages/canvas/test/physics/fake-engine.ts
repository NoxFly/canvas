/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The fake physics engine of the tests: plain integration and overlap detection through the shared collider geometry,
 * no solver and no optional capability. It proves that what sits on the {@link PhysicsEngine} interface (scene,
 * picking, helpers, the conformance suite) does not depend on the built-in engine.
 */
import { Rect, type RectLike } from "../../src/core/geometry/rect";
import type { Vec2Like } from "../../src/core/geometry/vec-like";
import { Vec2 } from "../../src/core/geometry/vec2";
import { Body, BodyType, Collider, Joint, Transform, Velocity } from "../../src/world/builtins";
import { colliderOutline, createOutline, type DistanceResult, shapeDistance } from "../../src/world/collider-geometry";
import type { Entity } from "../../src/world/entity";
import { Parent } from "../../src/world/hierarchy";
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
    PhysicsStats,
    Placement,
    PointProjection,
    QueryFilter,
    RaycastHit,
    RaycastOptions,
    ShapeGeometry,
} from "../../src/world/physics-engine";
import { ColliderQueries } from "../../src/world/physics-queries";
import {
    applyCommonSettings,
    approximateContact,
    BoundsWalls,
    CollisionDispatcher,
    checkColliders,
    checkCompound,
    checkJoints,
    checkLayers,
    commonSettings,
    createContactView,
    debugDefaults,
    integratePoints,
} from "../../src/world/physics-shared";
import type { Query } from "../../src/world/query";
import type { World } from "../../src/world/world";

/** Gap under which two colliders count as touching. */
const TOUCH = 0.01;

const FEATURES: PhysicsFeatures = {
    rotation: false,
    // every shape, through the collider geometry; no compound body (a clear error at the step)
    shapes: ["circle", "box", "polygon", "capsule", "segment"],
    compound: false,
    sleeping: false,
    ccd: false,
    joints: [],
    breakableJoints: false,
    snapshots: false,
    determinism: "local",
    sensorContacts: "approximate",
    // no solver: impulses at 0 in contactsOf / forEachContact, no contactImpulse (the conformance suite checks it)
    impulses: false,
    oneWay: false,
    hooks: false,
    tangentSpeed: false,
    layerBits: 16,
};

/** A touching pair of the last step, a < b; the normal goes from a to b. */
interface FakeContact {
    a: number;
    b: number;
    normalX: number;
    normalY: number;
    depth: number;
    x: number;
    y: number;
    sensor: boolean;
}

export class FakePhysics implements PhysicsEngine {
    public readonly world: World;
    public readonly kind = "fake";
    public readonly features: PhysicsFeatures;
    public readonly gravity: Vec2;
    public bounds: Rect | null;
    public readonly debug: PhysicsDebug;
    public readonly stats: PhysicsStats = { bodies: 0, colliders: 0, contacts: 0, sleeping: 0, time: 0 };
    public hooks: PhysicsHooks = {};

    readonly #bodies: Query;
    readonly #colliders: Query;
    readonly #parts: Query;
    readonly #joints: Query;
    readonly #events: CollisionDispatcher;
    readonly #queries: ColliderQueries;
    readonly #walls: BoundsWalls;
    readonly #undo: (() => void)[] = [];
    readonly #view = createContactView();
    readonly #outlineA = createOutline();
    readonly #outlineB = createOutline();
    readonly #distance: DistanceResult = { distance: 0, ax: 0, ay: 0, bx: 0, by: 0, normalX: 0, normalY: 0 };
    #sleep: boolean;
    #silent = false;
    #contacts = new Map<string, FakeContact>();

    public constructor(world: World, options: PhysicsEngineOptions = {}, features: Partial<PhysicsFeatures> = {}) {
        this.world = world;
        this.features = { ...FEATURES, ...features };
        this.#undo.push(world.attachPhysics(this));
        this.gravity = new Vec2(options.gravity?.x ?? 0, options.gravity?.y ?? 0);
        const area: RectLike | null = options.bounds ?? null;
        this.bounds = area ? new Rect(area.x, area.y, area.width, area.height) : null;
        this.#sleep = options.sleep ?? true;
        this.debug = debugDefaults(options.debug);
        this.#bodies = world.query([Transform, Velocity, Body]);
        this.#colliders = world.query([Transform, Velocity, Body, Collider]);
        this.#parts = world.query([Transform, Collider, Parent], { none: [Body] });
        this.#joints = world.query([Joint]);
        this.#events = new CollisionDispatcher(world);
        this.#queries = new ColliderQueries(world, this.#colliders);
        this.#walls = new BoundsWalls(world);
        this.#undo.push(world.addSystem((dt: number) => this.step(dt), { phase: "physics" }));
    }

    public step(dt: number): void {
        if (dt <= 0) {
            return;
        }

        this.#walls.update(this.bounds);
        checkLayers(this.world, this.#colliders, this.features.layerBits, this.kind);
        checkCompound(this.world, this.#parts, this.kind);
        checkColliders(this.world, this.#colliders, this.features, this.kind);
        checkJoints(this.world, this.#joints, this.features, this.kind);
        integratePoints(this.world, this.#bodies, this.gravity, this.bounds, dt);
        const previous = this.#contacts;
        this.#contacts = this.#detect();
        this.#fireEvents(previous);
        this.stats.bodies = this.#bodies.count;
        this.stats.colliders = this.#colliders.count;
        this.stats.contacts = this.#contacts.size;
    }

    public destroy(): void {
        for (const undo of this.#undo.splice(0)) {
            undo();
        }

        this.#walls.destroy();
    }

    public on<K extends keyof PhysicsEvents>(event: K, listener: PhysicsEvents[K]): () => void {
        return this.#events.on(event, listener);
    }

    public contactsOf(entity: Entity | number, out: EntityContact[] = []): EntityContact[] {
        const index = typeof entity === "number" ? entity : entity.index;

        for (const c of this.#contacts.values()) {
            if (c.a !== index && c.b !== index) {
                continue;
            }

            const sign = c.a === index ? 1 : -1;
            const self = this.world.entity(index);
            const other = this.world.entity(c.a === index ? c.b : c.a);
            out.push({
                other,
                normalX: c.normalX * sign + 0,
                normalY: c.normalY * sign + 0,
                depth: c.depth,
                pointX: c.x,
                pointY: c.y,
                body: self,
                otherBody: other,
                normalImpulse: 0,
                tangentImpulse: 0,
                maxNormalImpulse: 0,
            });
        }

        return out;
    }

    public forEachContact(visit: (contact: ContactView) => void): void {
        const view = this.#view;

        for (const c of this.#contacts.values()) {
            view.a = c.a;
            view.b = c.b;
            view.x = c.x;
            view.y = c.y;
            view.normalX = c.normalX;
            view.normalY = c.normalY;
            view.depth = c.depth;
            view.sensor = c.sensor;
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

    public wake(_entity: Entity | number): void {}

    public sleep(_entity: Entity | number): void {}

    public reset(): void {
        this.#contacts.clear();
        this.#silent = true;
    }

    public toJSON(): PhysicsSettings {
        return commonSettings(this, this.#sleep, {});
    }

    public configure(settings: Partial<PhysicsSettings>): void {
        applyCommonSettings(this, settings);

        if (typeof settings.sleep === "boolean") {
            this.#sleep = settings.sleep;
        }
    }

    /** Every pair, tested by the geometry: fine for the few colliders of a test. */
    #detect(): Map<string, FakeContact> {
        const contacts = new Map<string, FakeContact>();
        const list = this.#colliders.entities;
        const n = this.#colliders.count;

        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                const a = Math.min(list[i] as number, list[j] as number);
                const b = Math.max(list[i] as number, list[j] as number);
                const contact = this.#test(a, b);

                if (contact) {
                    contacts.set(`${a},${b}`, contact);
                }
            }
        }

        return contacts;
    }

    #test(a: number, b: number): FakeContact | null {
        const world = this.world;
        const body = world.fields(Body);
        const col = world.fields(Collider);
        const typeA = body.type[a];
        const typeB = body.type[b];
        const sensor = col.sensor[a] === 1 || col.sensor[b] === 1;
        const bothStill = typeA !== BodyType.Dynamic && typeB !== BodyType.Dynamic;

        if (bothStill && (!sensor || (typeA === BodyType.Static && typeB === BodyType.Static))) {
            return null;
        }

        const layers =
            (col.layer[a] as number) & (col.mask[b] as number) && (col.layer[b] as number) & (col.mask[a] as number);

        if (!layers) {
            return null;
        }

        const distance = this.#distance;
        shapeDistance(colliderOutline(world, a, this.#outlineA), colliderOutline(world, b, this.#outlineB), distance);

        if (distance.distance > TOUCH) {
            return null;
        }

        const contact: FakeContact = { a, b, normalX: 0, normalY: 0, depth: 0, x: 0, y: 0, sensor };

        // solids: the normal and the depth of the signed distance (GJK apart, EPA overlapping); sensors: approximate
        if (!sensor) {
            contact.normalX = distance.normalX;
            contact.normalY = distance.normalY;
            contact.depth = -distance.distance;
            contact.x = (distance.ax + distance.bx) / 2;
            contact.y = (distance.ay + distance.by) / 2;
        } else {
            approximateContact(world, a, b, contact);
        }

        return contact;
    }

    #fireEvents(previous: Map<string, FakeContact>): void {
        const silent = this.#silent;
        this.#silent = false;

        if (silent) {
            return;
        }

        for (const [key, contact] of this.#contacts) {
            if (!previous.has(key)) {
                this.#events.collision(true, contact.a, contact.b, contact);
            }
        }

        for (const [key, contact] of previous) {
            if (!this.#contacts.has(key)) {
                this.#events.collision(false, contact.a, contact.b, contact);
            }
        }
    }
}

/**
 * `features` announces more than the fake engine has, for code that only reads them: its integration turns the bodies
 * by their angular velocity, enough for the vehicles (`rotation: true`), which write the velocities themselves.
 */
export function createFakePhysics(
    world: World,
    options: PhysicsEngineOptions = {},
    features: Partial<PhysicsFeatures> = {},
): FakePhysics {
    return new FakePhysics(world, options, features);
}

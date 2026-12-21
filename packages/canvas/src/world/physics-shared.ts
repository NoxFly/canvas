/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * @internal What every physics engine needs and does the same way, so that they behave alike: the walls of `bounds`,
 * the bodies without a collider (points), the collision events, the checks of what an engine supports, the rule of the
 * one-way colliders, and the debug drawing (`drawOutline`, also used by `ColliderHelper`). Not exported by
 * `@noxfly/canvas/world`: imported by the engines.
 */
import { Rect } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import type { Graphics } from "../render/graphics";
import type { Camera } from "../sketch/camera";
import {
    Body,
    BodyType,
    Collider,
    type Contact,
    Joint,
    JointKind,
    OneWay,
    Transform,
    Transient,
    Velocity,
} from "./builtins";
import { chainSegmentCount, colliderOutline, colliderPose, createOutline, outlineAabb } from "./collider-geometry";
import type { Entity } from "./entity";
import type { ConvexOutline } from "./gjk";
import { type ColliderFrame, colliderBody } from "./mass";
import type {
    CollisionListener,
    ContactImpulse,
    ContactView,
    ImpulseListener,
    PhysicsDebug,
    PhysicsEngine,
    PhysicsEvents,
    PhysicsFeatures,
    PhysicsSettings,
} from "./physics-engine";
import type { Query } from "./query";
import type { World } from "./world";

/** Debug drawing by default. */
export function debugDefaults(debug: Partial<PhysicsDebug> = {}): PhysicsDebug {
    return {
        colliders: true,
        contacts: true,
        velocities: false,
        aabbs: false,
        joints: true,
        sleeping: true,
        impulses: false,
        ...debug,
    };
}

/** A new view for `forEachContact`. */
export function createContactView(): ContactView {
    return {
        a: 0,
        b: 0,
        x: 0,
        y: 0,
        normalX: 0,
        normalY: 0,
        depth: 0,
        sensor: false,
        pointCount: 1,
        normalImpulse: 0,
        tangentImpulse: 0,
        maxNormalImpulse: 0,
    };
}

/** The common settings as data (`toJSON()`), plus the engine's own. */
export function commonSettings(engine: PhysicsEngine, sleep: boolean, own: Record<string, unknown>): PhysicsSettings {
    const bounds = engine.bounds;
    const area = bounds ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } : null;
    return { ...own, engine: engine.kind, gravity: { x: engine.gravity.x, y: engine.gravity.y }, bounds: area, sleep };
}

/** Applies the common settings of `configure()`; returns whether the engine's own keys apply too. */
export function applyCommonSettings(engine: PhysicsEngine, settings: Partial<PhysicsSettings>): boolean {
    if (settings.gravity) {
        engine.gravity.set(settings.gravity.x, settings.gravity.y);
    }

    if (settings.bounds !== undefined) {
        const area = settings.bounds;
        engine.bounds = area ? new Rect(area.x, area.y, area.width, area.height) : null;
    }

    return settings.engine === undefined || settings.engine === engine.kind;
}

/**
 * Four static boxes around an area, as thick as it is large: nothing gets through. Kept in place, and back after
 * `world.clear()`.
 */
/** The walls of an engine in its snapshot: their slots, and the area they were made for. */
export interface WallsState {
    readonly slots: readonly number[];
    readonly area: readonly number[];
}

export class BoundsWalls {
    readonly #world: World;
    #walls: Entity[] = [];
    readonly #for = new Rect(Number.NaN, 0, 0, 0);

    public constructor(world: World) {
        this.#world = world;
    }

    /** Builds, moves or removes the walls so that they match `bounds`. */
    public update(bounds: Rect | null): void {
        const same =
            bounds !== null
            && bounds.x === this.#for.x
            && bounds.y === this.#for.y
            && bounds.width === this.#for.width
            && bounds.height === this.#for.height;

        if (same && this.#walls.every(wall => wall.alive)) {
            return;
        }

        this.destroy();

        if (!bounds) {
            return;
        }

        this.#for.set(bounds.x, bounds.y, bounds.width, bounds.height);
        this.#walls = spawnBoundsWalls(this.#world, bounds);
    }

    public save(): WallsState {
        const slots = this.#walls.map((wall: Entity): number => wall.index);
        const area = [this.#for.x, this.#for.y, this.#for.width, this.#for.height];
        return { slots, area };
    }

    /** After the world was restored: the walls are the entities of these slots again (not new ones). */
    public load(state: WallsState): void {
        const world = this.#world;
        const [x = Number.NaN, y = 0, width = 0, height = 0] = state.area;
        this.#walls = state.slots
            .filter((slot: number): boolean => world.isAlive(slot))
            .map((slot: number): Entity => world.entity(slot));
        this.#for.set(x, y, width, height);
    }

    public destroy(): void {
        for (const wall of this.#walls) {
            wall.destroy();
        }

        this.#walls = [];
        this.#for.set(Number.NaN, 0, 0, 0);
    }
}

/** The four walls around `rect`: static boxes, the side ones covering the corners. */
export function spawnBoundsWalls(world: World, rect: Rect): Entity[] {
    const { x, y, width: w, height: h } = rect;
    const t = Math.max(w, h);
    const body = { type: "static", restitution: 0, friction: 0.2 } as const;

    const box = (cx: number, cy: number, bw: number, bh: number): Entity => {
        const wall = world.spawn({ x: cx, y: cy, body, collider: { type: "box", width: bw, height: bh } });
        // made by the engine: not saved, not destroyed by a load
        return wall.add(Transient);
    };

    const centerX = x + w / 2;
    const centerY = y + h / 2;
    const sideHeight = h + 2 * t;
    return [
        box(x - t / 2, centerY, t, sideHeight),
        box(x + w + t / 2, centerY, t, sideHeight),
        box(centerX, y - t / 2, w, t),
        box(centerX, y + h + t / 2, w, t),
    ];
}

/**
 * Bodies without a collider are points: gravity, forces, torque and damping, then the motion; the dynamic ones are kept
 * inside the bounds (the walls stop the others). `skip`: bodies the engine moves itself (a compound body whose
 * colliders are all on its children).
 */
export function integratePoints(
    world: World,
    points: Query,
    gravity: Vec2Like,
    bounds: Rect | null,
    dt: number,
    skip?: (e: number) => boolean,
): void {
    const t = world.fields(Transform);
    const v = world.fields(Velocity);
    const b = world.fields(Body);
    const x0 = bounds ? bounds.x : -Infinity;
    const y0 = bounds ? bounds.y : -Infinity;
    const x1 = bounds ? bounds.x + bounds.width : Infinity;
    const y1 = bounds ? bounds.y + bounds.height : Infinity;
    const list = points.entities;
    const n = points.count;

    for (let i = 0; i < n; i++) {
        const e = list[i] as number;
        const type = b.type[e];

        if (type === BodyType.Static || skip?.(e)) {
            continue;
        }

        if (type === BodyType.Dynamic) {
            const inv = b.invMass[e] as number;
            const gs = b.gravityScale[e] as number;
            let vx = (v.x[e] as number) + (gravity.x * gs + (b.forceX[e] as number) * inv) * dt;
            let vy = (v.y[e] as number) + (gravity.y * gs + (b.forceY[e] as number) * inv) * dt;
            const damping = b.damping[e] as number;

            if (damping > 0) {
                const f = 1 / (1 + dt * damping);
                vx *= f;
                vy *= f;
            }

            v.x[e] = vx;
            v.y[e] = vy;
            // a point has no inertia (0): only a body given one turns by its torque
            const angular = (v.angular[e] as number) + (b.torque[e] as number) * (b.invInertia[e] as number) * dt;
            const angularDamping = b.angularDamping[e] as number;
            v.angular[e] = angularDamping > 0 ? angular / (1 + dt * angularDamping) : angular;
            b.forceX[e] = 0;
            b.forceY[e] = 0;
            b.torque[e] = 0;
        }

        let x = (t.x[e] as number) + (v.x[e] as number) * dt;
        let y = (t.y[e] as number) + (v.y[e] as number) * dt;
        t.rotation[e] = (t.rotation[e] as number) + (v.angular[e] as number) * dt;

        if (type === BodyType.Dynamic) {
            const bounce = b.restitution[e] as number;

            if (x < x0 || x > x1) {
                x = x < x0 ? x0 : x1;
                v.x[e] = -(v.x[e] as number) * bounce;
            }

            if (y < y0 || y > y1) {
                y = y < y0 ? y0 : y1;
                v.y[e] = -(v.y[e] as number) * bounce;
            }
        }

        t.x[e] = x;
        t.y[e] = y;
    }
}

/**
 * Throws, at the first step, when a child without a body carries a collider (a compound body) and the engine does not
 * handle them (`features.compound`), rather than a part silently left out.
 */
export function checkCompound(world: World, parts: Query, kind: string): void {
    for (let i = 0; i < parts.count; i++) {
        const e = parts.entities[i] as number;

        if (colliderBody(world, e) >= 0) {
            throw new Error(
                `Physics (${kind}): entity ${e} is a collider on a child of a body (a compound body), this engine does not handle them (features.compound)`,
            );
        }
    }
}

/**
 * Throws when a collider uses a collision category beyond what the engine handles (`features.layerBits`): at the
 * first step, with a clear message, rather than a contact silently missed.
 */
export function checkLayers(world: World, colliders: Query, bits: number, kind: string): void {
    if (bits >= 32) {
        return;
    }

    const layer = world.fields(Collider).layer;
    const allowed = 2 ** bits - 1;

    for (let i = 0; i < colliders.count; i++) {
        const e = colliders.entities[i] as number;
        const value = layer[e] as number;

        if (value > allowed) {
            throw new Error(
                `Physics (${kind}): entity ${e} has the collision layer 0x${value.toString(16)}, this engine handles ${bits} categories (up to 0x${allowed.toString(16)})`,
            );
        }
    }
}

/** The names of `ColliderKind`, as `features.shapes` lists them. */
const SHAPE_NAMES = ["", "circle", "box", "polygon", "capsule", "segment", "chain"] as const;

/**
 * Throws, at the first step, for what a collider needs and the engine does not have: a shape out of `features.shapes`,
 * a `OneWay` without `features.oneWay`; rather than a collider silently left out or solid both ways.
 */
export function checkColliders(world: World, colliders: Query, features: PhysicsFeatures, kind: string): void {
    const shapes = world.fields(Collider).kind;

    for (let i = 0; i < colliders.count; i++) {
        const e = colliders.entities[i] as number;
        const name = SHAPE_NAMES[shapes[e] as number] ?? "";

        if (!features.shapes.includes(name as PhysicsFeatures["shapes"][number])) {
            throw new Error(
                `Physics (${kind}): entity ${e} is a "${name}" collider, this engine does not handle it (features.shapes)`,
            );
        }

        if (!features.oneWay && world.has(e, OneWay)) {
            throw new Error(
                `Physics (${kind}): entity ${e} is a OneWay collider, this engine does not handle them (features.oneWay)`,
            );
        }
    }
}

/** The names of `JointKind`, as `features.joints` lists them. */
const JOINT_NAMES = ["", "distance", "revolute", "prismatic", "weld", "mouse", "wheel"] as const;

/**
 * Throws, at the first step, for a joint the engine does not have (`features.joints`), or a breakable one without
 * `features.breakableJoints`; rather than bodies silently left apart, or a joint that never breaks.
 */
export function checkJoints(world: World, joints: Query, features: PhysicsFeatures, kind: string): void {
    const j = world.fields(Joint);

    for (let i = 0; i < joints.count; i++) {
        const e = joints.entities[i] as number;

        if (!world.isAlive(e)) {
            continue;
        }

        const name = JOINT_NAMES[j.kind[e] as number] ?? "";

        if (!features.joints.includes(name as PhysicsFeatures["joints"][number])) {
            throw new Error(
                `Physics (${kind}): entity ${e} is a "${name}" joint, this engine does not handle it (features.joints)`,
            );
        }

        if (!features.breakableJoints && (j.breakForce[e] as number) < Number.POSITIVE_INFINITY) {
            throw new Error(
                `Physics (${kind}): entity ${e} is a joint with a breakForce, this engine does not break joints (features.breakableJoints)`,
            );
        }
    }
}

const oneWayPose: { x: number; y: number; rotation: number } = { x: 0, y: 0, rotation: 0 };

/**
 * The outward normal of the solid side of a `OneWay` collider, in the world (it turns with its body and its
 * `angle`), and its margin; false when it has no `OneWay`.
 */
export function oneWayOf(world: World, e: number, out: { normalX: number; normalY: number; margin: number }): boolean {
    if (!world.has(e, OneWay)) {
        return false;
    }

    const o = world.fields(OneWay);
    const { rotation } = colliderPose(world, e, oneWayPose);
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const nx = o.normalX[e] as number;
    const ny = o.normalY[e] as number;
    out.normalX = nx * cos - ny * sin;
    out.normalY = nx * sin + ny * cos;
    out.margin = o.margin[e] as number;
    return true;
}

/**
 * The rule of the one-way colliders (the same for every engine and for the queries): a body comes from the solid
 * side of a platform of normal n when its lowest point along n is not under the platform's highest one by more than
 * `margin`: `support(body, −n) · n ≥ support(platform, n) · n − margin`. Geometric, through the supports: right at
 * the corners of a thick box, for a capsule, for a body that turns.
 */
export function oneWayAllows(
    platform: ConvexOutline,
    normalX: number,
    normalY: number,
    body: ConvexOutline,
    margin: number,
): boolean {
    const top = outlineExtent(platform, normalX, normalY);
    const bottom = -outlineExtent(body, -normalX, -normalY);
    return bottom >= top - margin;
}

/** How far an outline reaches along (dx, dy), unit: the largest dot product of its points, plus its radius. */
export function outlineExtent(outline: ConvexOutline, dx: number, dy: number): number {
    const points = outline.points;
    let best = -Infinity;

    for (let i = 0; i < outline.count; i++) {
        const dot = (points[i * 2] as number) * dx + (points[i * 2 + 1] as number) * dy;

        if (dot > best) {
            best = dot;
        }
    }

    return best + outline.radius;
}

/** The approximate contact of a sensor: from center to center, no depth, the point halfway. */
export function approximateContact(
    world: World,
    a: number,
    b: number,
    out: { normalX: number; normalY: number; depth: number; x: number; y: number },
): void {
    const pa = colliderPose(world, a);
    const pb = colliderPose(world, b);
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const length = Math.hypot(dx, dy);
    out.normalX = length > 0 ? dx / length : 0;
    out.normalY = length > 0 ? dy / length : 1;
    out.depth = 0;
    out.x = (pa.x + pb.x) / 2;
    out.y = (pa.y + pb.y) / 2;
}

/**
 * The listeners of an engine, and the collision and impulse events in the order of the contract: `Collider.onStart`
 * / `onEnd` (`onImpulse`) of each side, then the listeners of `physics.on`. An entity destroyed by a callback gets
 * no more calls.
 */
export class CollisionDispatcher {
    public readonly listeners: { [K in keyof PhysicsEvents]: PhysicsEvents[K][] } = {
        collisionStart: [],
        collisionEnd: [],
        contactImpulse: [],
        jointBreak: [],
    };

    readonly #world: World;
    /** The one object given to the impulse callbacks (its bodies set before each call). */
    readonly #hit = createImpulseData() as ContactImpulse;

    public constructor(world: World) {
        this.#world = world;
    }

    public on<K extends keyof PhysicsEvents>(event: K, listener: PhysicsEvents[K]): () => void {
        const list = this.listeners[event] as PhysicsEvents[K][];
        list.push(listener);
        return (): void => {
            const i = list.indexOf(listener);

            if (i >= 0) {
                list.splice(i, 1);
            }
        };
    }

    /** Whether a collision event between `a` and `b` would call anything. */
    public wants(start: boolean, a: number, b: number): boolean {
        const col = this.#world.fields(Collider);
        const list = start ? this.listeners.collisionStart : this.listeners.collisionEnd;
        const onA = start ? col.onStart[a] : col.onEnd[a];
        const onB = start ? col.onStart[b] : col.onEnd[b];
        return list.length > 0 || onA !== undefined || onB !== undefined;
    }

    /**
     * Fires `collisionStart` (or `collisionEnd`) for the colliders `a` and `b`; the normal goes from a to b. Without
     * `points`, the manifold is the deepest point alone.
     */
    public collision(
        start: boolean,
        a: number,
        b: number,
        contact: {
            normalX: number;
            normalY: number;
            depth: number;
            x: number;
            y: number;
            points?: readonly { x: number; y: number; depth: number }[];
        },
        bodyA = a,
        bodyB = b,
    ): void {
        const world = this.#world;

        if (!world.isAlive(a) || !world.isAlive(b) || !this.wants(start, a, b)) {
            return;
        }

        const col = world.fields(Collider);
        const onA = start ? col.onStart[a] : col.onEnd[a];
        const onB = start ? col.onStart[b] : col.onEnd[b];
        const list = start ? this.listeners.collisionStart : this.listeners.collisionEnd;
        const ea = world.entity(a);
        const eb = world.entity(b);
        const ba = world.entity(bodyA);
        const bb = world.entity(bodyB);
        const { normalX: nx, normalY: ny, depth, x, y } = contact;
        const points = contact.points ?? [{ x, y, depth }];

        const make = (sign: number, body: Entity, otherBody: Entity): Contact => {
            // + 0 turns -0 into 0
            const normal = { x: nx * sign + 0, y: ny * sign + 0 };
            return { normal, depth, point: { x, y }, points, body, otherBody };
        };

        if (onA && world.isAlive(a) && world.isAlive(b)) {
            onA(eb, make(1, ba, bb));
        }

        if (onB && world.isAlive(a) && world.isAlive(b)) {
            onB(ea, make(-1, bb, ba));
        }

        for (const listener of list.slice() as CollisionListener[]) {
            if (world.isAlive(a) && world.isAlive(b)) {
                listener(ea, eb, make(1, ba, bb));
            }
        }
    }

    /** Whether an impulse event between `a` and `b` would call anything. */
    public wantsImpulse(a: number, b: number): boolean {
        const on = this.#world.fields(Collider).onImpulse;
        return this.listeners.contactImpulse.length > 0 || on[a] !== undefined || on[b] !== undefined;
    }

    /**
     * Fires `Collider.onImpulse` of `a`, then of `b` (each with the normal from itself to the other), then the
     * `contactImpulse` listeners (the normal from a to b), through one reused {@link ContactImpulse}. The engine
     * has checked the threshold.
     */
    public impulse(a: number, b: number, data: ImpulseData, bodyA = a, bodyB = b): void {
        const world = this.#world;

        if (!world.isAlive(a) || !world.isAlive(b) || !this.wantsImpulse(a, b)) {
            return;
        }

        const on = world.fields(Collider).onImpulse;
        const onA = on[a];
        const onB = on[b];
        const ea = world.entity(a);
        const eb = world.entity(b);
        const ba = world.entity(bodyA);
        const bb = world.entity(bodyB);
        const hit = this.#hit;

        const seen = (sign: number, body: Entity, otherBody: Entity): ContactImpulse => {
            Object.assign(hit, data);
            // + 0 turns -0 into 0
            hit.normalX = data.normalX * sign + 0;
            hit.normalY = data.normalY * sign + 0;
            hit.body = body;
            hit.otherBody = otherBody;
            return hit;
        };

        if (onA) {
            onA(eb, seen(1, ba, bb));
        }

        if (onB && world.isAlive(a) && world.isAlive(b)) {
            onB(ea, seen(-1, bb, ba));
        }

        for (const listener of this.listeners.contactImpulse.slice() as ImpulseListener[]) {
            if (world.isAlive(a) && world.isAlive(b)) {
                listener(ea, eb, seen(1, ba, bb));
            }
        }
    }

    /** A joint broke: its `onBreak`, then the `jointBreak` listeners, then it is destroyed. */
    public jointBreak(joint: number): void {
        const world = this.#world;

        if (!world.isAlive(joint)) {
            return;
        }

        const entity = world.entity(joint);
        const onBreak = world.fields(Joint).onBreak[joint];

        if (onBreak) {
            onBreak(entity);
        }

        for (const listener of this.listeners.jointBreak.slice()) {
            if (world.isAlive(joint)) {
                listener(entity);
            }
        }

        world.destroy(joint);
    }
}

/** What an engine tells {@link CollisionDispatcher.impulse} about a contact: a {@link ContactImpulse} without its bodies. */
export type ImpulseData = Omit<ContactImpulse, "body" | "otherBody">;

/** A new {@link ImpulseData}, for an engine to fill. */
export function createImpulseData(): ImpulseData {
    return {
        normalX: 0,
        normalY: 0,
        x: 0,
        y: 0,
        normalImpulse: 0,
        tangentImpulse: 0,
        maxNormalImpulse: 0,
        approachSpeed: 0,
    };
}

const debugOutline = createOutline();
const debugFrame: ColliderFrame = { x: 0, y: 0, rotation: 0 };
const debugBox = new Rect();
const debugOneWay = { normalX: 0, normalY: 1, margin: 0 };

/**
 * The debug drawing of an engine, through the collider geometry and `forEachContact`: colliders (dynamic green,
 * static grey, kinematic blue, sensors yellow; sleeping bodies dimmed), bounding boxes, velocities and contacts (their
 * normals thicker with their impulse, with `debug.impulses`).
 */
export function drawPhysicsDebug(g: Graphics, camera: Camera, engine: PhysicsEngine, colliders: Query): void {
    const { debug, world } = engine;
    const t = world.fields(Transform);
    const v = world.fields(Velocity);
    const b = world.fields(Body);
    const col = world.fields(Collider);
    const px = 1 / camera.zoom;
    g.noFill().strokeWeight(px);

    if (debug.colliders) {
        for (const e of colliders) {
            // the body that carries it: itself, or the ancestor of a compound part
            const body = colliderBody(world, e, debugFrame);

            if (body < 0) {
                continue;
            }

            // static by default; a sensor shows as such whatever its body type
            let color = "#9aa5b1";

            if (col.sensor[e]) {
                color = "#ffd166";
            } else if (b.type[body] === BodyType.Dynamic) {
                color = "#7bd389";
            } else if (b.type[body] === BodyType.Kinematic) {
                color = "#4cc9f0";
            }

            // a sleeping body dimmed
            if (debug.sleeping && b.sleeping[body] === 1) {
                color += "59";
            }

            const angle = (t.rotation[body] as number) + debugFrame.rotation;
            g.stroke(color);
            const outline = colliderOutline(world, e, debugOutline);
            drawOutline(g, outline, angle);
            drawSolidSide(g, outline, oneWayOf(world, e, debugOneWay) ? debugOneWay : null, px);
        }
    }

    if (debug.aabbs) {
        g.stroke("#ffffff40");

        for (const e of colliders) {
            const box = outlineAabb(colliderOutline(world, e, debugOutline), debugBox);
            g.rect(box.x, box.y, box.width, box.height);
        }
    }

    if (debug.velocities) {
        g.stroke("#ff9f1c");

        for (const e of world.query([Transform, Velocity, Body])) {
            if (b.type[e] === BodyType.Static) {
                continue;
            }

            const x = t.x[e] as number;
            const y = t.y[e] as number;
            const endX = x + (v.x[e] as number) * 0.1;
            const endY = y + (v.y[e] as number) * 0.1;
            g.line(x, y, endX, endY);
        }
    }

    if (debug.joints) {
        g.stroke("#c77dff");
        drawJoints(g, world, px);
    }

    if (debug.contacts) {
        g.stroke("#ff4d6d");
        const impulses = debug.impulses;

        engine.forEachContact(contact => {
            const endX = contact.x + contact.normalX * 8 * px;
            const endY = contact.y + contact.normalY * 8 * px;

            if (impulses) {
                // the normal grows thicker with what the contact passed: a resting body, a hit
                const weight = Math.min(8, 1 + Math.sqrt(contact.normalImpulse) / 4);
                g.strokeWeight(weight * px);
            }

            g.line(contact.x, contact.y, endX, endY);
            g.strokeWeight(px).circle(contact.x, contact.y, 2 * px);
        });
    }
}

/** A point of a joint in the world: `local` in the space of `body` (the world's for -1). */
function jointPoint(world: World, body: number, x: number, y: number, out: { x: number; y: number }): void {
    if (body < 0 || !world.isAlive(body)) {
        out.x = x;
        out.y = y;
        return;
    }

    const t = world.fields(Transform);
    const angle = t.rotation[body] as number;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    out.x = (t.x[body] as number) + x * cos - y * sin;
    out.y = (t.y[body] as number) + x * sin + y * cos;
}

const jointA = { x: 0, y: 0 };
const jointB = { x: 0, y: 0 };

/**
 * Draws the joints of a world (debug, `ColliderHelper`), from their components: a distance joint as a line between
 * its anchors; a pin (revolute, weld, prismatic, wheel) as the arms from each body to it, a ring, and the axis of a
 * slider or a wheel; the pull of a mouse joint toward its target. `unit`: one screen pixel in world units; in the
 * stroke of `g`.
 */
export function drawJoints(g: Graphics, world: World, unit: number): void {
    const j = world.fields(Joint);
    const t = world.fields(Transform);
    g.noFill();

    for (const e of world.query([Joint])) {
        const kind = j.kind[e] as number;
        const a = j.a[e] as number;
        const b = j.b[e] as number;
        jointPoint(world, a, j.anchorAX[e] as number, j.anchorAY[e] as number, jointA);
        jointPoint(world, b, j.anchorBX[e] as number, j.anchorBY[e] as number, jointB);

        if (kind === JointKind.Distance) {
            g.line(jointA.x, jointA.y, jointB.x, jointB.y);
            g.circle(jointA.x, jointA.y, 2 * unit).circle(jointB.x, jointB.y, 2 * unit);
            continue;
        }

        if (kind === JointKind.Mouse) {
            const x = j.targetX[e] as number;
            const y = j.targetY[e] as number;
            g.line(jointB.x, jointB.y, x, y).circle(jointB.x, jointB.y, 2 * unit);
            g.line(x - 4 * unit, y, x + 4 * unit, y).line(x, y - 4 * unit, x, y + 4 * unit);
            continue;
        }

        // the arms from each body to its anchor (they part when the joint gives)
        if (a >= 0 && world.isAlive(a)) {
            g.line(t.x[a] as number, t.y[a] as number, jointA.x, jointA.y);
        }

        if (world.isAlive(b)) {
            g.line(t.x[b] as number, t.y[b] as number, jointB.x, jointB.y);
        }

        g.circle(jointB.x, jointB.y, 3 * unit);

        if (kind === JointKind.Prismatic || kind === JointKind.Wheel) {
            const angle = a >= 0 && world.isAlive(a) ? (t.rotation[a] as number) : 0;
            const ax = j.axisX[e] as number;
            const ay = j.axisY[e] as number;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            const dx = (ax * cos - ay * sin) * 16 * unit;
            const dy = (ax * sin + ay * cos) * 16 * unit;
            g.line(jointA.x - dx, jointA.y - dy, jointA.x + dx, jointA.y + dy);
        }
    }
}

/**
 * Draws the solid side of a collider: an arrow along the normal of a one-way one (`oneWay`, from the middle of its
 * box), a tick on the solid side of each segment of a chain. `unit`: one screen pixel in world units.
 */
export function drawSolidSide(
    g: Graphics,
    outline: ConvexOutline,
    oneWay: { normalX: number; normalY: number } | null,
    unit: number,
): void {
    const points = outline.points;
    const segments = chainSegmentCount(outline);

    for (let i = 0; i < segments; i++) {
        const j = i + 1 < outline.count ? i + 1 : 0;
        const ax = points[i * 2] as number;
        const ay = points[i * 2 + 1] as number;
        const ex = (points[j * 2] as number) - ax;
        const ey = (points[j * 2 + 1] as number) - ay;
        const length = Math.hypot(ex, ey) || 1;
        const middleX = ax + ex / 2;
        const middleY = ay + ey / 2;
        // the left of the way it runs
        const tipX = middleX - (ey / length) * 6 * unit;
        const tipY = middleY + (ex / length) * 6 * unit;
        g.line(middleX, middleY, tipX, tipY);
    }

    if (!oneWay) {
        return;
    }

    const box = outlineAabb(outline, debugBox);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const nx = oneWay.normalX;
    const ny = oneWay.normalY;
    const tipX = x + nx * 14 * unit;
    const tipY = y + ny * 14 * unit;
    // the head: two strokes back from the tip, 30° off the normal
    const backX = -nx * 5 * unit;
    const backY = -ny * 5 * unit;
    const sideX = -ny * 3 * unit;
    const sideY = nx * 3 * unit;
    g.line(x, y, tipX, tipY);
    g.line(tipX, tipY, tipX + backX + sideX, tipY + backY + sideY);
    g.line(tipX, tipY, tipX + backX - sideX, tipY + backY - sideY);
}

/** Draws an outline: a circle with its radius line toward `angle`, a capsule, a segment, a chain or a polygon. */
export function drawOutline(g: Graphics, outline: ConvexOutline, angle = Number.NaN): void {
    const points = outline.points;
    const r = outline.radius;
    const x0 = points[0] as number;
    const y0 = points[1] as number;

    if (outline.chain) {
        const line = points.subarray(0, outline.count * 2);

        if (outline.chain === 2) {
            g.polygon(line);
        } else {
            g.polyline(line);
        }

        return;
    }

    if (outline.count === 1) {
        g.circle(x0, y0, r);

        if (!Number.isNaN(angle)) {
            const endX = x0 + Math.cos(angle) * r;
            const endY = y0 + Math.sin(angle) * r;
            g.line(x0, y0, endX, endY);
        }

        return;
    }

    if (outline.count === 2) {
        const x1 = points[2] as number;
        const y1 = points[3] as number;

        if (r === 0) {
            g.line(x0, y0, x1, y1);
            return;
        }

        const length = Math.hypot(x1 - x0, y1 - y0) || 1;
        const nx = ((y1 - y0) / length) * r;
        const ny = (-(x1 - x0) / length) * r;
        const direction = Math.atan2(y1 - y0, x1 - x0);
        g.line(x0 + nx, y0 + ny, x1 + nx, y1 + ny).line(x0 - nx, y0 - ny, x1 - nx, y1 - ny);
        g.arc(x1, y1, r, direction - Math.PI / 2, direction + Math.PI / 2);
        g.arc(x0, y0, r, direction + Math.PI / 2, direction + (3 * Math.PI) / 2);
        return;
    }

    const isBox =
        outline.count === 4
        && r === 0
        && points[1] === points[3]
        && points[2] === points[4]
        && points[5] === points[7]
        && points[6] === points[0];

    if (isBox) {
        const width = (points[2] as number) - x0;
        const height = (points[5] as number) - y0;
        g.rect(x0, y0, width, height);
        return;
    }

    g.polygon(points.subarray(0, outline.count * 2));
}

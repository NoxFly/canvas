/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import { Body, BodyType, Collider, ColliderKind, OneWay, Transform, Velocity } from "../world/builtins";
import {
    type ColliderPose,
    type ConvexOutline,
    chainSegment,
    chainSegmentCount,
    colliderOutline,
    colliderPose,
    createOutline,
    type DistanceResult,
    shapeDistance,
    shapeOutline,
    support,
} from "../world/collider-geometry";
import type { Entity } from "../world/entity";
import type {
    PhysicsEngine,
    Placement,
    QueryFilter,
    RaycastHit,
    RaycastOptions,
    ShapeGeometry,
} from "../world/physics-engine";
import type { World } from "../world/world";
import { Character } from "./component";

/** Settings of {@link createCharacter}; those left out keep the entity's `Character` values, or the defaults. */
export interface CharacterOptions {
    /** Up for the character (default 0, 1): what a floor, a wall and a ceiling are. */
    up?: Vec2Like;
    /** Steepest slope walked up, radians (default π/4); steeper is a wall it slides down. */
    maxSlope?: number;
    /** Highest step climbed while on the ground, units (default 0: none). */
    step?: number;
    /** Distance it is pulled down to stay on the ground walking down a slope or a step, units (default 4). */
    snap?: number;
    /** Gap kept between the character and what it touches, units (default 0.5). */
    skin?: number;
    /** 0 to 1: how hard it pushes dynamic bodies, as a body of its own mass (default 1; 0: they are walls). */
    push?: number;
    /** Carried by the moving body it stands on (default true). */
    carry?: boolean;
}

/** What one `move()` did; the same object is reused from call to call. */
export interface CharacterMove {
    /** The move applied, units: the slide, the steps, the snap to the ground, the push out of an overlap, the ride. */
    x: number;
    y: number;
    /** On a floor it can walk on, after the move. */
    grounded: boolean;
    /** Its head met something: a jump should stop going up. */
    ceiling: boolean;
    /** A wall (or a slope too steep) on its right (1) or on its left (-1), along `up` turned clockwise; 0: none. */
    wall: -1 | 0 | 1;
    /** What the move ran into, in order (reused objects: copy what you keep). */
    hits: RaycastHit[];
}

/** Attempts of the slide, of the push out of an overlap. */
const ITERATIONS = 4;
/** Under this length, a move is nothing. */
const EPSILON = 1e-9;

/** The controllers of a world, and the two systems that apply their moves. */
interface Registry {
    /** The duration of the step under way (or of the last one). */
    dt: number;
    readonly controllers: Map<number, CharacterController>;
    readonly undo: (() => void)[];
}

const registries = new WeakMap<World, Registry>();

/**
 * Moves a kinematic body where the game wants it to go, as far as it can (collide and slide): it walks up slopes and
 * steps, stays on the ground going down, slides down what is too steep, rides moving platforms, passes up through
 * one-way platforms and pushes dynamic bodies. It works through the `PhysicsEngine` interface only (`shapeCast`,
 * `overlap`) and the collider geometry, under any engine. Made by {@link createCharacter}.
 */
export class CharacterController {
    public readonly world: World;
    /** The character: its collider is the shape that moves; its body is kinematic. */
    public readonly entity: Entity;
    readonly #index: number;
    readonly #registry: Registry;
    /** The move asked during this step, applied by the engine through the velocity. */
    #pendingX = 0;
    #pendingY = 0;
    // where the collider is during the move, and its shape
    #x = 0;
    #y = 0;
    #rotation = 0;
    #shape: ShapeGeometry = { type: "circle", radius: 0 };
    readonly #pose: ColliderPose = { x: 0, y: 0, rotation: 0 };
    readonly #at: Placement = { x: 0, y: 0, rotation: 0 };
    readonly #to: Vec2Like = { x: 0, y: 0 };
    readonly #points: Vec2Like[] = [];
    #source: Float64Array | undefined;
    readonly #outline = createOutline();
    readonly #other = createOutline();
    readonly #segment = createOutline();
    readonly #distance: DistanceResult = { distance: 0, ax: 0, ay: 0, bx: 0, by: 0, normalX: 0, normalY: 0 };
    readonly #extent: Vec2Like = { x: 0, y: 0 };
    readonly #oneWay = { normalX: 0, normalY: 1, margin: 0 };
    // what the queries see: the solid colliders its mask sees but its own, from the solid side of one-way ones; while
    // it drops through them, none of them; the ride leaves out the body it stands on
    readonly #exclude: number[];
    readonly #rideExclude: number[];
    readonly #filter: RaycastOptions;
    readonly #dropFilter: RaycastOptions;
    readonly #rideFilter: RaycastOptions;
    readonly #rideDropFilter: RaycastOptions;
    readonly #overlapFilter: QueryFilter;
    readonly #overlaps: Entity[] = [];
    readonly #hit: RaycastHit;
    readonly #pool: RaycastHit[] = [];
    readonly #result: CharacterMove = { x: 0, y: 0, grounded: false, ceiling: false, wall: 0, hits: [] };
    readonly #groundNormal: Vec2Like = { x: 0, y: 0 };
    readonly #groundVelocity: Vec2Like = { x: 0, y: 0 };
    readonly #up: Vec2Like = { x: 0, y: 1 };
    // the frame and the settings of the move under way
    #physics: PhysicsEngine | null = null;
    #activeFilter: RaycastOptions;
    #upX = 0;
    #upY = 1;
    #cosSlope = 0;
    #skin = 0;
    #landed = false;
    #stepped = false;
    #lastNormalX = 0;
    #lastNormalY = 0;
    #hasLast = false;

    /** Use {@link createCharacter}. */
    public constructor(world: World, entity: Entity) {
        this.world = world;
        this.entity = entity;
        this.#index = entity.index;
        this.#registry = registryOf(world);
        this.#exclude = [entity.index];
        this.#rideExclude = [entity.index, -1];
        const notOneWay = (collider: Entity): boolean => !world.has(collider.index, OneWay);
        this.#filter = { exclude: this.#exclude, oneWay: true };
        this.#dropFilter = { exclude: this.#exclude, oneWay: true, predicate: notOneWay };
        this.#rideFilter = { exclude: this.#rideExclude, oneWay: true };
        this.#rideDropFilter = { exclude: this.#rideExclude, oneWay: true, predicate: notOneWay };
        this.#overlapFilter = { exclude: this.#exclude, bodies: ["static", "kinematic"] };
        this.#activeFilter = this.#filter;
        this.#hit = { entity, body: entity, x: 0, y: 0, normalX: 0, normalY: 0, fraction: 0, distance: 0 };
    }

    // ── settings (the `Character` component) ─────────────────────────────

    /** Up for the character, unit (a reused object: set `up` to change it). */
    public get up(): Vec2Like {
        const c = this.world.fields(Character);
        this.#up.x = c.upX[this.#index] as number;
        this.#up.y = c.upY[this.#index] as number;
        return this.#up;
    }

    public set up(value: Vec2Like) {
        const length = Math.hypot(value.x, value.y) || 1;
        this.world.set(this.#index, Character, { upX: value.x / length, upY: value.y / length });
    }

    /** Steepest slope walked up, radians. */
    public get maxSlope(): number {
        return this.world.fields(Character).maxSlope[this.#index] as number;
    }

    public set maxSlope(value: number) {
        this.world.fields(Character).maxSlope[this.#index] = value;
    }

    /** Highest step climbed, units. */
    public get step(): number {
        return this.world.fields(Character).step[this.#index] as number;
    }

    public set step(value: number) {
        this.world.fields(Character).step[this.#index] = Math.max(value, 0);
    }

    /** Distance it is pulled down to stay on the ground, units. */
    public get snap(): number {
        return this.world.fields(Character).snap[this.#index] as number;
    }

    public set snap(value: number) {
        this.world.fields(Character).snap[this.#index] = Math.max(value, 0);
    }

    /** Gap kept from what it touches, units. */
    public get skin(): number {
        return this.world.fields(Character).skin[this.#index] as number;
    }

    public set skin(value: number) {
        this.world.fields(Character).skin[this.#index] = Math.max(value, 0);
    }

    /** How hard it pushes dynamic bodies, 0 to 1. */
    public get push(): number {
        return this.world.fields(Character).push[this.#index] as number;
    }

    public set push(value: number) {
        this.world.fields(Character).push[this.#index] = Math.max(value, 0);
    }

    /** Carried by the moving body it stands on. */
    public get carry(): boolean {
        return this.world.fields(Character).carry[this.#index] === 1;
    }

    public set carry(value: boolean) {
        this.world.fields(Character).carry[this.#index] = value ? 1 : 0;
    }

    // ── state (written by `move()`) ──────────────────────────────────────

    /** On a floor it can walk on, after the last move. */
    public get grounded(): boolean {
        return this.world.fields(Character).grounded[this.#index] === 1;
    }

    /** The normal of that floor; 0, 0 in the air (a reused object). */
    public get groundNormal(): Vec2Like {
        const c = this.world.fields(Character);
        this.#groundNormal.x = c.groundNormalX[this.#index] as number;
        this.#groundNormal.y = c.groundNormalY[this.#index] as number;
        return this.#groundNormal;
    }

    /** The body under its feet (`null` in the air). */
    public get ground(): Entity | null {
        const slot = this.world.fields(Character).ground[this.#index] as number;

        if (slot < 0 || !this.world.isAlive(slot)) {
            return null;
        }

        return this.world.entity(slot);
    }

    /** The velocity of the point of the ground it stands on, units/s (a reused object). */
    public get groundVelocity(): Vec2Like {
        const c = this.world.fields(Character);
        this.#groundVelocity.x = c.groundVX[this.#index] as number;
        this.#groundVelocity.y = c.groundVY[this.#index] as number;
        return this.#groundVelocity;
    }

    /** Stops applying its moves (the `Character` component stays, for a later `createCharacter`). */
    public destroy(): void {
        const registry = this.#registry;

        if (registry.controllers.get(this.#index) === this) {
            registry.controllers.delete(this.#index);
        }

        if (registry.controllers.size === 0) {
            for (const undo of registry.undo.splice(0)) {
                undo();
            }

            registries.delete(this.world);
        }
    }

    // ── the move ─────────────────────────────────────────────────────────

    /**
     * Moves the character by (dx, dy) as far as it can go: the result says where it went and what it met. Call it
     * once per step in `update` (several calls in a step add up); gravity and jumps are the game's: keep a vertical
     * speed, zero it while `grounded`. The engine moves the body through its velocity in the next `physics` phase.
     */
    public move(dx: number, dy: number): CharacterMove {
        const world = this.world;
        const e = this.#index;
        const physics = world.physics;

        if (!physics) {
            throw new Error("CharacterController.move: the world has no physics engine (createPhysics(world))");
        }

        if (!world.isAlive(e) || world.entity(e) !== this.entity) {
            throw new Error("CharacterController.move: its entity was destroyed");
        }

        this.#physics = physics;
        const c = world.fields(Character);
        const length = Math.hypot(c.upX[e] as number, c.upY[e] as number) || 1;
        this.#upX = (c.upX[e] as number) / length;
        this.#upY = (c.upY[e] as number) / length;
        this.#cosSlope = Math.cos(c.maxSlope[e] as number);
        this.#skin = c.skin[e] as number;
        const wasGrounded = c.grounded[e] === 1;
        const dropping = (world.fields(Body).dropThrough[e] as number) > 0;
        this.#activeFilter = dropping ? this.#dropFilter : this.#filter;
        this.#seeMask(world.fields(Collider).mask[e] as number);
        this.#prepareShape();
        const startX = this.#x;
        const startY = this.#y;
        const result = this.#result;
        result.ceiling = false;
        result.wall = 0;
        result.hits.length = 0;
        this.#landed = false;
        this.#stepped = false;
        this.#hasLast = false;

        // 1. out of what overlaps it (a moving platform pushed it)
        this.#depenetrate(dropping);
        // 2. the ride: the move over the step of the point of the body it stands on where the character is (it stays
        // put in the frame of that body), applied after the slide
        const rideX = this.#ride(wasGrounded, 0);
        const rideY = this.#ride(wasGrounded, 1);
        const riding = c.ground[e] as number;
        // 3. and 4. the slide, with the steps
        const step = c.step[e] as number;
        this.#slide(dx, dy, wasGrounded && step > 0, true);
        // 5. back onto the ground, going down a slope or a step
        const snap = c.snap[e] as number;
        const rising = dx * this.#upX + dy * this.#upY > EPSILON;

        if (wasGrounded && snap > 0 && !rising && !this.#landed && !this.#stepped) {
            this.#snap(snap);
        }

        // 6. the state, where it stands now
        this.#detectGround();
        // the ride, in the frame of the body it stands on: only the other bodies stop it
        this.#applyRide(rideX, rideY, riding, dropping);
        const movedX = this.#x - startX;
        const movedY = this.#y - startY;
        this.#pendingX += movedX;
        this.#pendingY += movedY;
        this.#writeVelocity();
        result.x = movedX;
        result.y = movedY;
        result.grounded = c.grounded[e] === 1;
        this.#physics = null;
        return result;
    }

    /** The queries see what its collider collides with (`mask`: other characters left out by a layer of their own). */
    #seeMask(mask: number): void {
        this.#filter.mask = mask;
        this.#dropFilter.mask = mask;
        this.#rideFilter.mask = mask;
        this.#rideDropFilter.mask = mask;
        this.#overlapFilter.mask = mask;
    }

    /** The shape of its collider, placed where it will be after the moves of this step. */
    #prepareShape(): void {
        const world = this.world;
        const e = this.#index;
        const col = world.fields(Collider);
        const pose = colliderPose(world, e, this.#pose);
        this.#x = pose.x + this.#pendingX;
        this.#y = pose.y + this.#pendingY;
        this.#rotation = pose.rotation;
        const kind = col.kind[e];

        if (kind === ColliderKind.Circle) {
            this.#shape = { type: "circle", radius: col.radius[e] as number };
        } else if (kind === ColliderKind.Box) {
            this.#shape = { type: "box", width: col.width[e] as number, height: col.height[e] as number };
        } else if (kind === ColliderKind.Capsule) {
            this.#shape = { type: "capsule", radius: col.radius[e] as number, height: col.height[e] as number };
        } else if (kind === ColliderKind.Polygon) {
            this.#shape = { type: "polygon", points: this.#polygon(col.points[e]) };
        } else {
            throw new Error("CharacterController: a character is a circle, a box, a capsule or a polygon");
        }
    }

    /** The points of a polygon collider as objects, made again only when its array changes. */
    #polygon(source: Float64Array | undefined): Vec2Like[] {
        const points = this.#points;

        if (source === this.#source) {
            return points;
        }

        this.#source = source;
        points.length = 0;

        for (let i = 0; source && i < source.length; i += 2) {
            points.push({ x: source[i] as number, y: source[i + 1] as number });
        }

        return points;
    }

    #placement(x: number, y: number): Placement {
        const at = this.#at;
        at.x = x;
        at.y = y;
        at.rotation = this.#rotation;
        return at;
    }

    /** The first hit of the shape moved from where it is by (dx, dy). */
    #cast(dx: number, dy: number, filter: RaycastOptions = this.#activeFilter): RaycastHit | null {
        const to = this.#to;
        to.x = this.#x + dx;
        to.y = this.#y + dy;
        const at = this.#placement(this.#x, this.#y);
        return (this.#physics as PhysicsEngine).shapeCast(this.#shape, at, to, filter, this.#hit);
    }

    /**
     * Moves by `fraction` of (dx, dy), to where the cast met the surface, then back out by the skin: straight up off a
     * floor it can walk on (the move across stays whole), along the normal off anything else.
     */
    #advance(dx: number, dy: number, hit: RaycastHit): void {
        const skin = this.#skin;
        const across = hit.normalX * this.#upX + hit.normalY * this.#upY;
        this.#x += dx * hit.fraction;
        this.#y += dy * hit.fraction;

        if (across >= this.#cosSlope - 1e-6 && across > 0) {
            // straight up by skin / cos: the gap along the normal is the skin
            const lift = skin / across;
            this.#x += this.#upX * lift;
            this.#y += this.#upY * lift;
            return;
        }

        this.#x += hit.normalX * skin;
        this.#y += hit.normalY * skin;
    }

    /** Pushes the character out of the static and kinematic colliders it overlaps, deepest first. */
    #depenetrate(dropping: boolean): void {
        const world = this.world;
        const physics = this.#physics as PhysicsEngine;
        const skin = this.#skin;
        const distance = this.#distance;

        for (let iteration = 0; iteration < ITERATIONS; iteration++) {
            const at = this.#placement(this.#x, this.#y);
            const outline = shapeOutline(this.#shape, at, this.#outline);
            const list = physics.overlap(this.#shape, at, this.#overlaps, this.#overlapFilter);
            let depth = 0;
            let outX = 0;
            let outY = 0;

            for (const other of list) {
                const e = other.index;
                const shape = colliderOutline(world, e, this.#other);

                if (this.#oneWayOf(e)) {
                    // the rule of the engines: only when it comes from the solid side, pushed along the normal
                    const one = this.#oneWay;
                    const top = this.#reach(shape, one.normalX, one.normalY);
                    const bottom = -this.#reach(outline, -one.normalX, -one.normalY);

                    if (!dropping && bottom >= top - one.margin && top - bottom > depth) {
                        depth = top - bottom;
                        outX = one.normalX;
                        outY = one.normalY;
                    }

                    continue;
                }

                const segments = chainSegmentCount(shape);

                for (let i = 0; i < Math.max(segments, 1); i++) {
                    const part = segments > 0 ? chainSegment(shape, i, this.#segment) : shape;

                    // a chain pushes from its solid side only, the left of each segment
                    if (segments > 0 && !this.#leftOf(part)) {
                        continue;
                    }

                    const gap = shapeDistance(outline, part, distance);

                    if (-gap > depth) {
                        depth = -gap;
                        outX = -distance.normalX;
                        outY = -distance.normalY;
                    }
                }
            }

            list.length = 0;

            if (depth <= 0) {
                return;
            }

            this.#x += outX * (depth + skin);
            this.#y += outY * (depth + skin);
        }
    }

    /** Whether the character's center is on the solid side (the left) of a segment. */
    #leftOf(segment: { points: Float64Array }): boolean {
        const p = segment.points;
        const ex = (p[2] as number) - (p[0] as number);
        const ey = (p[3] as number) - (p[1] as number);
        const side = ex * (this.#y - (p[1] as number)) - ey * (this.#x - (p[0] as number));
        return side > 0;
    }

    /** The normal of the solid side of a `OneWay` collider in the world, and its margin; false without one. */
    #oneWayOf(e: number): boolean {
        if (!this.world.has(e, OneWay)) {
            return false;
        }

        const o = this.world.fields(OneWay);
        const { rotation } = colliderPose(this.world, e, this.#pose);
        const cos = Math.cos(rotation);
        const sin = Math.sin(rotation);
        const nx = o.normalX[e] as number;
        const ny = o.normalY[e] as number;
        const length = Math.hypot(nx, ny) || 1;
        this.#oneWay.normalX = (nx * cos - ny * sin) / length;
        this.#oneWay.normalY = (nx * sin + ny * cos) / length;
        this.#oneWay.margin = o.margin[e] as number;
        return true;
    }

    /** How far an outline reaches along the unit (dx, dy). */
    #reach(outline: ConvexOutline, dx: number, dy: number): number {
        const point = support(outline, dx, dy, this.#extent);
        return point.x * dx + point.y * dy;
    }

    /**
     * Moves by (dx, dy), sliding over what it meets (at most 4 casts): along a floor it can walk on at the same
     * speed across (up a slope as fast as on the flat), along a wall without climbing it, under a ceiling. On the
     * ground, a wall low enough is a step climbed (`steps`); `push` gives dynamic bodies their impulse.
     */
    #slide(dx: number, dy: number, steps: boolean, push: boolean): void {
        const ux = this.#upX;
        const uy = this.#upY;
        // right: up turned clockwise
        const rx = uy;
        const ry = -ux;
        let remX = dx;
        let remY = dy;

        for (let iteration = 0; iteration < ITERATIONS; iteration++) {
            const length = Math.hypot(remX, remY);

            if (length < EPSILON) {
                return;
            }

            const hit = this.#cast(remX, remY);

            if (!hit) {
                this.#x += remX;
                this.#y += remY;
                return;
            }

            if (push) {
                this.#push(hit, remX, remY);
            }

            this.#record(hit);
            this.#advance(remX, remY, hit);
            // what is left of the move
            remX *= 1 - hit.fraction;
            remY *= 1 - hit.fraction;
            const nx = hit.normalX;
            const ny = hit.normalY;
            const across = nx * ux + ny * uy;
            const along = remX * rx + remY * ry;
            const lift = remX * ux + remY * uy;

            if (across >= this.#cosSlope - 1e-6) {
                // a floor: the move across goes on along it, the fall stops
                const normalRight = nx * rx + ny * ry;
                const rise = (-along * normalRight) / across;
                remX = rx * along + ux * rise;
                remY = ry * along + uy * rise;
                this.#landed = true;
            } else {
                const into = remX * nx + remY * ny;
                remX -= nx * into;
                remY -= ny * into;

                if (across <= -this.#cosSlope) {
                    this.#result.ceiling = true;
                } else {
                    const side = nx * rx + ny * ry;
                    const towardWall = along * side < 0;

                    // a step climbed is no wall
                    if (steps && !this.#stepped && towardWall && this.#climb(Math.sign(along), Math.abs(along))) {
                        return;
                    }

                    if (Math.abs(side) > 1e-6) {
                        this.#result.wall = side < 0 ? 1 : -1;
                    }

                    // never climbs a wall or a slope too steep: no more height than the move asked
                    const allowed = Math.max(lift, 0);
                    const height = remX * ux + remY * uy;

                    if (height > allowed) {
                        remX -= ux * (height - allowed);
                        remY -= uy * (height - allowed);
                    }
                }
            }

            // in a corner, a move back into the previous surface stops
            if (this.#hasLast && remX * this.#lastNormalX + remY * this.#lastNormalY < -EPSILON) {
                return;
            }

            this.#hasLast = true;
            this.#lastNormalX = nx;
            this.#lastNormalY = ny;
        }
    }

    /**
     * A step: up by `step`, across (at least far enough for a rounded bottom to stand on the edge), down onto a floor
     * it can walk on. False, and nothing moves, when there is no room or no floor.
     */
    #climb(side: number, across: number): boolean {
        const e = this.#index;
        const c = this.world.fields(Character);
        const step = c.step[e] as number;
        const snap = c.snap[e] as number;
        const skin = this.#skin;
        const ux = this.#upX;
        const uy = this.#upY;
        const rx = uy * side;
        const ry = -ux * side;
        const startX = this.#x;
        const startY = this.#y;
        // a rounded bottom stands on an edge once the edge is within maxSlope of its lowest point
        const radius = shapeOutline(this.#shape, this.#placement(startX, startY), this.#outline).radius;
        const width = radius * (1 - Math.sqrt(1 - this.#cosSlope * this.#cosSlope)) + 2 * skin;
        const probe = Math.max(across, width);
        const up = this.#cast(ux * step, uy * step);
        const lift = up ? up.fraction * step - skin : step;

        if (lift <= skin) {
            return false;
        }

        this.#x += ux * lift;
        this.#y += uy * lift;
        const ahead = this.#cast(rx * probe, ry * probe);
        const forward = ahead ? ahead.fraction * probe - skin : probe;

        if (forward < Math.min(width, probe)) {
            this.#x = startX;
            this.#y = startY;
            return false;
        }

        this.#x += rx * forward;
        this.#y += ry * forward;
        const reach = lift + snap + skin;
        const down = this.#cast(-ux * reach, -uy * reach);
        const floor = down !== null && down.normalX * ux + down.normalY * uy >= this.#cosSlope - 1e-6;

        if (!floor) {
            this.#x = startX;
            this.#y = startY;
            return false;
        }

        this.#advance(-ux * reach, -uy * reach, down);
        const gain = (this.#x - startX) * ux + (this.#y - startY) * uy;

        if (gain <= EPSILON) {
            this.#x = startX;
            this.#y = startY;
            return false;
        }

        this.#record(down);
        this.#stepped = true;
        this.#landed = true;
        return true;
    }

    /**
     * Back down onto the ground, by `snap` at most: a slide downward (it may slip off a rounded edge) kept only when
     * it ends on a floor it can walk on.
     */
    #snap(snap: number): void {
        const startX = this.#x;
        const startY = this.#y;
        const hits = this.#result.hits.length;
        const reach = snap + this.#skin;
        this.#hasLast = false;
        this.#slide(-this.#upX * reach, -this.#upY * reach, false, false);

        if (!this.#landed) {
            this.#x = startX;
            this.#y = startY;
            this.#result.hits.length = hits;
        }
    }

    /** The state: a short cast down finds the floor under its feet, its normal, its body and the speed of the point. */
    #detectGround(): void {
        const world = this.world;
        const e = this.#index;
        const c = world.fields(Character);
        const skin = this.#skin;
        // the gap of the skin, measured straight down on the steepest floor it walks
        const reach = skin + skin / Math.max(this.#cosSlope, 0.2);
        const hit = this.#cast(-this.#upX * reach, -this.#upY * reach);
        const floor = hit !== null && hit.normalX * this.#upX + hit.normalY * this.#upY >= this.#cosSlope - 1e-6;

        if (!hit || !floor) {
            c.grounded[e] = 0;
            c.groundNormalX[e] = 0;
            c.groundNormalY[e] = 0;
            c.ground[e] = -1;
            c.groundVX[e] = 0;
            c.groundVY[e] = 0;
            return;
        }

        const body = hit.body.index;
        c.grounded[e] = 1;
        c.groundNormalX[e] = hit.normalX;
        c.groundNormalY[e] = hit.normalY;
        c.ground[e] = body;
        // the velocity of the body at the character: a point fixed in its frame
        c.groundVX[e] = this.#pointVelocity(body, this.#x, this.#y, 0);
        c.groundVY[e] = this.#pointVelocity(body, this.#x, this.#y, 1);
    }

    /** The velocity along x (0) or y (1) of the point (x, y) of a body: its linear velocity plus ω × r. */
    #pointVelocity(body: number, x: number, y: number, axis: number): number {
        const world = this.world;

        if (!world.has(body, Body) || world.fields(Body).type[body] === BodyType.Static) {
            return 0;
        }

        const t = world.fields(Transform);
        const b = world.fields(Body);
        const v = world.fields(Velocity);
        const angle = t.rotation[body] as number;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const localX = b.centerX[body] as number;
        const localY = b.centerY[body] as number;
        const centerX = (t.x[body] as number) + localX * cos - localY * sin;
        const centerY = (t.y[body] as number) + localX * sin + localY * cos;
        const spin = v.angular[body] as number;

        if (axis === 0) {
            return (v.x[body] as number) - spin * (y - centerY);
        }

        return (v.y[body] as number) + spin * (x - centerX);
    }

    /** The move over the step of the point of its ground where it is, along x (0) or y (1); 0 when it does not ride. */
    #ride(wasGrounded: boolean, axis: number): number {
        const world = this.world;
        const e = this.#index;
        const c = world.fields(Character);
        const ground = c.ground[e] as number;
        const dt = this.#registry.dt;

        if (!wasGrounded || c.carry[e] !== 1 || ground < 0 || !world.isAlive(ground) || dt <= 0) {
            return 0;
        }

        const speed = this.#pointVelocity(ground, this.#x, this.#y, axis);
        return speed * dt;
    }

    /** Moves by the ride, stopped by the bodies other than the one it stands on. */
    #applyRide(dx: number, dy: number, riding: number, dropping: boolean): void {
        if (Math.abs(dx) + Math.abs(dy) < EPSILON) {
            return;
        }

        this.#rideExclude[1] = riding;
        const filter = dropping ? this.#rideDropFilter : this.#rideFilter;
        const hit = this.#cast(dx, dy, filter);

        if (hit) {
            this.#advance(dx, dy, hit);
            return;
        }

        this.#x += dx;
        this.#y += dy;
    }

    /**
     * The impulse of a soft hit between two masses on a dynamic body met: `push · Δv · mₚ·m / (mₚ + m)`, at the
     * point of contact, Δv the speed the character closes in on it.
     */
    #push(hit: RaycastHit, dx: number, dy: number): void {
        const world = this.world;
        const body = hit.body.index;
        const e = this.#index;
        const strength = world.fields(Character).push[e] as number;
        const dt = this.#registry.dt;

        if (strength <= 0 || dt <= 0 || !world.has(body, Body)) {
            return;
        }

        const b = world.fields(Body);

        if (b.type[body] !== BodyType.Dynamic) {
            return;
        }

        // into the body: against the normal of its surface
        const nx = -hit.normalX;
        const ny = -hit.normalY;
        const closing = (dx * nx + dy * ny) / dt;
        const bodySpeed =
            this.#pointVelocity(body, hit.x, hit.y, 0) * nx + this.#pointVelocity(body, hit.x, hit.y, 1) * ny;
        const speed = closing - bodySpeed;

        if (speed <= 0) {
            return;
        }

        const mass = b.mass[body] as number;
        const own = b.mass[e] as number;
        const impulse = (strength * speed * own * mass) / (own + mass);
        const v = world.fields(Velocity);
        const t = world.fields(Transform);
        v.x[body] = (v.x[body] as number) + nx * impulse * (b.invMass[body] as number);
        v.y[body] = (v.y[body] as number) + ny * impulse * (b.invMass[body] as number);
        // turns it when the point is away from its center of mass
        const angle = t.rotation[body] as number;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const localX = b.centerX[body] as number;
        const localY = b.centerY[body] as number;
        const armX = hit.x - ((t.x[body] as number) + localX * cos - localY * sin);
        const armY = hit.y - ((t.y[body] as number) + localX * sin + localY * cos);
        const moment = armX * ny - armY * nx;
        v.angular[body] = (v.angular[body] as number) + moment * impulse * (b.invInertia[body] as number);
    }

    /** Keeps a copy of a hit in `hits`. */
    #record(hit: RaycastHit): void {
        const hits = this.#result.hits;
        let copy = this.#pool[hits.length];

        if (!copy) {
            copy = { ...hit };
            this.#pool.push(copy);
        } else {
            Object.assign(copy, hit);
        }

        hits.push(copy);
    }

    /** The velocity that makes the engine move the body by the moves of this step. */
    #writeVelocity(): void {
        const dt = this.#registry.dt;

        if (dt <= 0) {
            return;
        }

        const v = this.world.fields(Velocity);
        v.x[this.#index] = this.#pendingX / dt;
        v.y[this.#index] = this.#pendingY / dt;
    }

    /** @internal Start of a step (`preUpdate`): the moves asked since the last step, at the step's duration. */
    public beginStep(): void {
        if (this.#pendingX !== 0 || this.#pendingY !== 0) {
            this.#writeVelocity();
        }
    }

    /** @internal End of a step (`postUpdate`): the engine moved it; it stays still until the next move. */
    public endStep(): void {
        this.#pendingX = 0;
        this.#pendingY = 0;
        const v = this.world.fields(Velocity);
        v.x[this.#index] = 0;
        v.y[this.#index] = 0;
    }
}

/** The controllers of a world and their systems, made with the first one. */
function registryOf(world: World): Registry {
    let registry = registries.get(world);

    if (registry) {
        return registry;
    }

    const made: Registry = { dt: 0, controllers: new Map(), undo: [] };
    registry = made;
    registries.set(world, made);

    const begin = (dt: number): void => {
        made.dt = dt;

        for (const controller of made.controllers.values()) {
            controller.beginStep();
        }
    };

    const end = (): void => {
        for (const [index, controller] of made.controllers) {
            if (world.isAlive(index) && world.entity(index) === controller.entity) {
                controller.endStep();
            } else {
                made.controllers.delete(index);
            }
        }
    };

    made.undo.push(world.addSystem(begin, { phase: "preUpdate" }), world.addSystem(end, { phase: "postUpdate" }));
    return registry;
}

/**
 * Makes an entity a kinematic character and returns its controller: call `move(dx, dy)` at each step. The entity
 * needs a collider (a capsule is best: it slides over edges); its body becomes kinematic. An entity that already has
 * a `Character` (a loaded save) keeps its settings and its state, the options given change them. The world needs a
 * physics engine (`world.physics`) by the first `move()`.
 * ```
 * const hero = world.spawn({ y: 80, collider: { type: "capsule", radius: 12, height: 44 }, body: "kinematic" });
 * const controller = createCharacter(world, hero, { maxSlope: Math.PI / 4, step: 10, snap: 8 });
 * ```
 */
export function createCharacter(
    world: World,
    entity: Entity | number,
    options: CharacterOptions = {},
): CharacterController {
    const index = typeof entity === "number" ? entity : entity.index;
    const facade = world.entity(index);

    if (!world.has(index, Collider)) {
        throw new Error('createCharacter: the entity needs a collider (collider: { type: "capsule", … })');
    }

    if (!world.has(index, Body) || world.fields(Body).type[index] !== BodyType.Kinematic) {
        world.setBody(index, "kinematic");
    }

    const values: Partial<Record<keyof typeof Character.schema, number>> = {};

    if (options.up) {
        const length = Math.hypot(options.up.x, options.up.y) || 1;
        values.upX = options.up.x / length;
        values.upY = options.up.y / length;
    }

    for (const key of ["maxSlope", "step", "snap", "skin", "push"] as const) {
        const value = options[key];

        if (value !== undefined) {
            values[key] = key === "maxSlope" ? value : Math.max(value, 0);
        }
    }

    if (options.carry !== undefined) {
        values.carry = options.carry ? 1 : 0;
    }

    if (world.has(index, Character)) {
        world.set(index, Character, values);
    } else {
        world.add(index, Character, values);
    }

    const registry = registryOf(world);
    const existing = registry.controllers.get(index);

    if (existing && existing.entity === facade) {
        return existing;
    }

    const controller = new CharacterController(world, facade);
    registry.controllers.set(index, controller);
    return controller;
}

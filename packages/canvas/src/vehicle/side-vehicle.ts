/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Graphics } from "../render/graphics";
import { Body, BodyType, Collider, Transform, Velocity } from "../world/builtins";
import type { Entity } from "../world/entity";
import type { PhysicsEngine, RaycastHit, RaycastOptions, ShapeGeometry } from "../world/physics-engine";
import type { SpawnOptions, World } from "../world/world";
import { Vehicle, VehicleMode, Wheel } from "./components";
import {
    type ChassisPlacement,
    chassisOf,
    engineOf,
    existingController,
    loadedWheels,
    pickLook,
    spawnChassis,
    VehicleController,
    type WheelLook,
} from "./controller";
import { createStrut, prepareStrut, type Strut, solveStrut } from "./suspension";
import {
    type BodyFrame,
    createFrame,
    createRow,
    type FrictionRow,
    prepareRow,
    readFrame,
    rowVelocity,
    solveRow,
} from "./tire";

/** A wheel of {@link createVehicle}. */
export interface WheelOptions extends WheelLook {
    /** Where its suspension is attached, in the chassis' space: the wheel hangs `rest` below at full extension. */
    x: number;
    y: number;
    radius: number;
    suspension?: {
        /** Travel of the suspension, units (default the radius). */
        rest?: number;
        /** Frequency of the chassis bouncing on its wheels, Hz (default 4). */
        hertz?: number;
        /** Damping ratio (default 0.6; 1 stops without bouncing). */
        damping?: number;
    };
    /** Friction coefficient of the tire (default 1): its force is at most `grip` × the load of its suspension. */
    grip?: number;
    /** Driven by the motor (default false). */
    drive?: boolean;
    /** How it finds the ground: a ray (default) or a cast circle of its radius (big wheels, bumpy ground). */
    cast?: "ray" | "circle";
    /** The mass that spins, for its inertia ½·m·r² (default a tenth of the chassis' mass). */
    mass?: number;
}

/** Settings of {@link createVehicle}. */
export interface VehicleOptions extends ChassisPlacement {
    wheels: readonly WheelOptions[];
    motor?: {
        /** Torque on each driven wheel (default: enough to lift twice the chassis' weight, before the grip). */
        torque?: number;
        /** Fastest turn of the driven wheels, rad/s (default 40). */
        maxSpeed?: number;
    };
    brake?: {
        /** Torque of the brake on each wheel (default twice the motor's). */
        torque?: number;
    };
    /** Torque that turns the chassis with the throttle while no wheel is on the ground (default: 6 rad/s²). */
    airControl?: number;
}

/** Iterations of the constraints of the wheels in a step (they are coupled through the chassis). */
const ITERATIONS = 8;
/** Turn lost per second by a wheel (its bearing, the air). */
const AXLE_DAMPING = 0.5;
/** The least n · u of a ground: steeper than 84° across the strut, the push n / (n · u) would have no bound. */
const MIN_FACING = 0.1;
/** A vehicle at rest falls asleep after this long under these speeds (units/s, rad/s), like the bodies of the engine. */
const SLEEP_TIME = 0.5;
const SLEEP_SPEED = 2;
const SLEEP_ANGULAR_SPEED = 0.05;
const NAME = "createVehicle";

/** What a wheel holds during a step. */
interface WheelStep {
    readonly ground: BodyFrame;
    readonly strut: Strut;
    readonly tire: FrictionRow;
    readonly hit: RaycastHit;
    grounded: boolean;
    /** Length of the spring, from the attachment to the hub. */
    length: number;
    /** n · u of its ground: the load on the tire is the impulse of the spring / n · u. */
    facing: number;
    /** Inertia of its turn. */
    inertia: number;
    motorImpulse: number;
    brakeImpulse: number;
}

function wheelStep(wheel: Entity): WheelStep {
    return {
        ground: createFrame(),
        strut: createStrut(),
        tire: createRow(),
        hit: { entity: wheel, body: wheel, x: 0, y: 0, normalX: 0, normalY: 0, fraction: 0, distance: 0 },
        grounded: false,
        length: 0,
        facing: 1,
        inertia: 1,
        motorImpulse: 0,
        brakeImpulse: 0,
    };
}

/**
 * The model of the side view: each wheel finds the ground by a ray (or a circle) down the chassis, its suspension is
 * an implicit soft spring that only pushes, its tire a friction row bounded by `grip` × the load, that couples the
 * turn of the wheel to the ground; the motor and the brake act on that turn. Solved together over a few iterations.
 */
function sideModel(chassis: Entity, wheels: readonly Entity[]): (controller: VehicleController, dt: number) => void {
    const steps = wheels.map(wheelStep);
    const own = createFrame();
    const filter: RaycastOptions = { exclude: chassis.index, oneWay: true };
    // where the center of mass was at the last step, to learn how the engine moves a body under gravity
    const last = { x: Number.NaN, y: Number.NaN, h: 0, share: 0, speed: Number.POSITIVE_INFINITY, rest: 0 };

    return (controller: VehicleController, h: number): void => {
        if (h <= 0) {
            return;
        }

        const world = controller.world;
        const physics = engineOf(world, NAME);
        const e = chassis.index;
        const vehicle = world.fields(Vehicle);
        const w = world.fields(Wheel);
        const b = world.fields(Body);
        const throttle = vehicle.throttle[e] as number;

        if (b.sleeping[e] === 1) {
            if (throttle === 0 && !groundMoves(world, wheels)) {
                last.x = Number.NaN;
                return;
            }

            physics.wake(e);
        }

        const t = world.fields(Transform);
        const v = world.fields(Velocity);
        const angle = t.rotation[e] as number;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        // up the chassis; the wheels hang down it
        const ux = -sin;
        const uy = cos;
        const chassisX = t.x[e] as number;
        const chassisY = t.y[e] as number;
        filter.mask = world.has(e, Collider) ? (world.fields(Collider).mask[e] as number) : 0xffffffff;
        readFrame(world, e, own);
        // the springs see the velocity the chassis will move at during the step: gravity included, taken in advance
        const scale = b.gravityScale[e] as number;
        const share = 1 + integrationShare(last, own, v.x[e] as number, v.y[e] as number, physics, scale);
        const fallX = physics.gravity.x * scale * h * share;
        const fallY = physics.gravity.y * scale * h * share;
        last.x = own.cx;
        last.y = own.cy;
        last.h = h;
        v.x[e] = (v.x[e] as number) + fallX;
        v.y[e] = (v.y[e] as number) + fallY;
        const carried = (b.mass[e] as number) / wheels.length;
        const brake = vehicle.brake[e] as number;
        const brakeMax = brake * (vehicle.brakeTorque[e] as number) * h;
        const motorMax = Math.abs(throttle) * (vehicle.motorTorque[e] as number) * h;
        const target = Math.sign(throttle) * (vehicle.maxSpeed[e] as number);
        let grounded = 0;

        for (let i = 0; i < wheels.length; i++) {
            const s = steps[i] as WheelStep;
            const k = (wheels[i] as Entity).index;
            const radius = w.radius[k] as number;
            const rest = w.rest[k] as number;
            const localX = w.attachX[k] as number;
            const localY = w.attachY[k] as number;
            const attachX = chassisX + localX * cos - localY * sin;
            const attachY = chassisY + localX * sin + localY * cos;
            const mass = Math.max(w.mass[k] as number, 1e-9);
            s.inertia = 0.5 * mass * radius * radius;
            s.motorImpulse = 0;
            s.brakeImpulse = 0;
            w.spin[k] = (w.spin[k] as number) / (1 + h * AXLE_DAMPING);
            const hit = castWheel(physics, filter, w.cast[k] === 1, radius, rest, attachX, attachY, ux, uy, s.hit);
            // a surface that faces the strut less than this is a wall the wheel runs into, not a ground to roll on
            const facing = hit ? hit.normalX * ux + hit.normalY * uy : 0;
            s.grounded = hit !== null && facing > MIN_FACING;
            s.facing = facing;

            if (!hit || !s.grounded) {
                s.length = rest;
                continue;
            }

            grounded++;
            // the ray stops at the tire, the circle at the hub
            s.length = w.cast[k] === 1 ? hit.fraction * rest : hit.distance - radius;
            readFrame(world, hit.body.index, s.ground);
            const strut = s.strut;
            strut.hubX = attachX - ux * s.length;
            strut.hubY = attachY - uy * s.length;
            strut.contactX = hit.x;
            strut.contactY = hit.y;
            strut.dirX = hit.normalX / facing;
            strut.dirY = hit.normalY / facing;
            strut.offset = s.length - rest;
            prepareStrut(strut, own, s.ground, carried, w.hertz[k] as number, w.dampingRatio[k] as number, h);
            // along the ground, forward: the normal turned clockwise
            const extra = (radius * radius) / s.inertia;
            prepareRow(s.tire, own, s.ground, hit.x, hit.y, hit.normalY, -hit.normalX, extra);
        }

        for (let iteration = 0; iteration < ITERATIONS; iteration++) {
            for (let i = 0; i < wheels.length; i++) {
                const s = steps[i] as WheelStep;
                const k = (wheels[i] as Entity).index;

                if (s.grounded) {
                    solveStrut(world, s.strut, own, s.ground);
                    const radius = w.radius[k] as number;
                    const slip = rowVelocity(world, s.tire, own, s.ground) - (w.spin[k] as number) * radius;
                    const max = ((w.grip[k] as number) * s.strut.impulse) / s.facing;
                    const impulse = solveRow(world, s.tire, own, s.ground, slip, max);
                    w.spin[k] = (w.spin[k] as number) - (radius * impulse) / s.inertia;
                }

                // last, so that the turn of the wheel ends within the motor's speed and stopped by the brake
                if (motorMax > 0 && w.drive[k] === 1) {
                    s.motorImpulse = turnWheel(w.spin, k, s.inertia, target, s.motorImpulse, motorMax);
                }

                if (brakeMax > 0) {
                    s.brakeImpulse = turnWheel(w.spin, k, s.inertia, 0, s.brakeImpulse, brakeMax);
                }
            }
        }

        if (grounded === 0 && throttle !== 0) {
            const control = (vehicle.airControl[e] as number) * throttle * h * (b.invInertia[e] as number);
            v.angular[e] = (v.angular[e] as number) + control;
        }

        v.x[e] = (v.x[e] as number) - fallX;
        v.y[e] = (v.y[e] as number) - fallY;
        writeWheels(world, wheels, steps, own, h);
        settle(physics, e, last, grounded === wheels.length && throttle === 0 && stillGround(world, wheels), h);
    };
}

/**
 * Puts a vehicle at rest to sleep: its chassis is held by impulses given before the step, so the engine never sees
 * its velocity at rest (with substeps, it ends a step with a part of g·h). At rest: the throttle released, every wheel
 * on a still ground, the center of mass moving under `SLEEP_SPEED` (measured over the steps) for `SLEEP_TIME`.
 */
function settle(
    physics: PhysicsEngine,
    e: number,
    last: { speed: number; rest: number },
    still: boolean,
    h: number,
): void {
    const spin = Math.abs(physics.world.fields(Velocity).angular[e] as number);

    if (!still || !physics.features.sleeping || last.speed > SLEEP_SPEED || spin > SLEEP_ANGULAR_SPEED) {
        last.rest = 0;
        return;
    }

    last.rest += h;

    if (last.rest >= SLEEP_TIME) {
        last.rest = 0;
        physics.sleep(e);
    }
}

/** Whether every wheel stands on a body that does not move (static, or asleep). */
function stillGround(world: World, wheels: readonly Entity[]): boolean {
    const w = world.fields(Wheel);
    const b = world.fields(Body);

    for (const wheel of wheels) {
        const g = w.ground[wheel.index] as number;

        if (g >= 0 && world.isAlive(g) && world.has(g, Body) && b.type[g] !== BodyType.Static && b.sleeping[g] !== 1) {
            return false;
        }
    }

    return true;
}

/**
 * How an engine moves a body under gravity over a step, as a share s of g·h: the body moves at its velocity at the start
 * plus (1 + s)·g·h on average (0 for one integration per step, −3/8 for the four substeps of the built-in engine),
 * while its velocity ends at + g·h. Read from the last step (the move of the center of mass against the velocity it
 * ended with), kept within [−½, 0]: a contact of the chassis cannot make it more than that. Without it, the dampers
 * would see a body at rest as falling, and hold it too high.
 */
function integrationShare(
    last: { x: number; y: number; h: number; share: number; speed: number },
    own: BodyFrame,
    vx: number,
    vy: number,
    physics: PhysicsEngine,
    scale: number,
): number {
    const gx = physics.gravity.x * scale;
    const gy = physics.gravity.y * scale;
    const gravity = Math.hypot(gx, gy);

    if (!Number.isFinite(last.x) || last.h <= 0) {
        last.speed = Number.POSITIVE_INFINITY;
        return last.share;
    }

    const meanX = (own.cx - last.x) / last.h;
    const meanY = (own.cy - last.y) / last.h;
    last.speed = Math.hypot(meanX, meanY);

    if (gravity === 0) {
        return last.share;
    }

    const ahead = ((meanX - vx) * gx + (meanY - vy) * gy) / gravity;
    last.share = Math.min(Math.max(ahead / (gravity * last.h), -0.5), 0);
    return last.share;
}

/** The first hit of a wheel down from its attachment: a ray to the bottom of the tire, or the tire as a circle. */
function castWheel(
    physics: PhysicsEngine,
    filter: RaycastOptions,
    circle: boolean,
    radius: number,
    rest: number,
    x: number,
    y: number,
    ux: number,
    uy: number,
    out: RaycastHit,
): RaycastHit | null {
    const to = castTo;

    if (circle) {
        castCircle.radius = radius;
        castAt.x = x;
        castAt.y = y;
        to.x = x - ux * rest;
        to.y = y - uy * rest;
        return physics.shapeCast(castCircle, castAt, to, filter, out);
    }

    to.x = x - ux * (rest + radius);
    to.y = y - uy * (rest + radius);
    castAt.x = x;
    castAt.y = y;
    return physics.raycast(castAt, to, filter, out);
}

const castAt = { x: 0, y: 0, rotation: 0 };
const castTo = { x: 0, y: 0 };
const castCircle: ShapeGeometry & { radius: number } = { type: "circle", radius: 0 };

/**
 * A motor or a brake on the turn of a wheel: the angular impulse that brings `spin` to `target`, its sum within
 * ±`max`. Returns the new sum.
 */
function turnWheel(
    spin: Float64Array | Float32Array | number[],
    k: number,
    inertia: number,
    target: number,
    sum: number,
    max: number,
): number {
    const wanted = sum - ((spin[k] as number) - target) * inertia;
    const next = Math.min(Math.max(wanted, -max), max);
    spin[k] = (spin[k] as number) + (next - sum) / inertia;
    return next;
}

/** Whether a body under a wheel moves (it wakes a sleeping vehicle). */
function groundMoves(world: World, wheels: readonly Entity[]): boolean {
    const w = world.fields(Wheel);
    const b = world.fields(Body);
    const v = world.fields(Velocity);

    for (const wheel of wheels) {
        const g = w.ground[wheel.index] as number;

        if (g < 0 || !world.isAlive(g) || !world.has(g, Body) || b.type[g] === BodyType.Static) {
            continue;
        }

        if (b.sleeping[g] === 0 && (v.x[g] !== 0 || v.y[g] !== 0 || v.angular[g] !== 0)) {
            return true;
        }
    }

    return false;
}

/** The state of the wheels and their pose under the chassis. */
function writeWheels(
    world: World,
    wheels: readonly Entity[],
    steps: readonly WheelStep[],
    own: BodyFrame,
    h: number,
): void {
    const w = world.fields(Wheel);

    for (let i = 0; i < wheels.length; i++) {
        const s = steps[i] as WheelStep;
        const k = (wheels[i] as Entity).index;
        const radius = w.radius[k] as number;
        const rest = w.rest[k] as number;
        const spin = w.spin[k] as number;
        w.grounded[k] = s.grounded ? 1 : 0;
        w.ground[k] = s.grounded ? s.ground.index : -1;
        w.compression[k] = s.grounded ? rest - s.length : 0;
        w.slip[k] = 0;

        if (s.grounded) {
            const rolling = rowVelocity(world, s.tire, own, s.ground);
            const sliding = Math.abs(rolling - spin * radius);
            const speed = Math.max(Math.abs(rolling), Math.abs(spin * radius), 1);
            w.slip[k] = Math.min(sliding / speed, 1);
        }

        // clockwise while it rolls forward
        w.angle[k] = (w.angle[k] as number) - spin * h;
        // the pose under the chassis, by the view of the entity (`/vehicle` does not load the hierarchy's code)
        const local = (wheels[i] as Entity).local;
        local.x = w.attachX[k] as number;
        local.y = (w.attachY[k] as number) - Math.min(Math.max(s.length, 0), rest);
        local.rotation = w.angle[k] as number;
    }
}

/** The weight that stands in for gravity in the default torques, when the engine has none. */
const DEFAULT_GRAVITY = 980;

/** A side-view wheel drawn by default: a dark tire and a spoke, to see it turn. */
function defaultLook(radius: number): WheelLook {
    const spoke = radius * 0.7;
    return {
        shape: { type: "circle", radius },
        fill: "#2b2d42",
        stroke: "#8d99ae",
        lineWidth: 2,
        onDraw(g: Graphics): void {
            g.stroke("#8d99ae").strokeWeight(3).line(-spoke, 0, spoke, 0);
        },
    };
}

/**
 * Makes a vehicle seen from the side: a chassis (a dynamic body) on wheels hung on suspensions, found by rays (or
 * circles) down the chassis, outside the solver, like the ray-cast vehicles of Bullet and Rapier: stable at any speed,
 * tuned in driver's terms (grip, torque, frequency of the suspension). Each wheel is an entity child of the chassis,
 * without body nor collider, posed by the vehicle. Drive it with `throttle` (-1 to 1) and `brake` (0 to 1). On a
 * loaded chassis (`createVehicle(world, chassis)`), it takes back its settings and its wheels.
 * ```
 * const truck = createVehicle(world, {
 *     y: 120,
 *     chassis: { shape: { type: "rect", width: 120, height: 28 }, fill: "#e76f51" },
 *     wheels: [
 *         { x: -42, y: -14, radius: 16, suspension: { rest: 18, hertz: 4 }, drive: true },
 *         { x: 42, y: -14, radius: 16, suspension: { rest: 18, hertz: 4 } },
 *     ],
 *     motor: { maxSpeed: 30 },
 * });
 * truck.throttle = 1;
 * ```
 */
export function createVehicle(world: World, options: VehicleOptions | Entity | number): VehicleController {
    const loaded = chassisOf(world, options);

    if (loaded) {
        const wheels = loadedWheels(world, loaded, VehicleMode.Side, NAME);
        return (
            existingController(world, loaded) ?? new VehicleController(world, loaded, wheels, sideModel(loaded, wheels))
        );
    }

    const settings = options as VehicleOptions;

    if (!settings.wheels || settings.wheels.length === 0) {
        throw new Error(`${NAME}: a vehicle needs wheels`);
    }

    const chassis = spawnChassis(world, settings);
    const b = world.fields(Body);
    const mass = b.mass[chassis.index] as number;
    const gravity = world.physics ? Math.hypot(world.physics.gravity.x, world.physics.gravity.y) : 0;
    const weight = mass * (gravity > 0 ? gravity : DEFAULT_GRAVITY);
    const driven = settings.wheels.filter((wheel: WheelOptions): boolean => wheel.drive === true);
    const reach = driven.length > 0 ? driven : settings.wheels;
    let radii = 0;

    for (const wheel of reach) {
        radii += wheel.radius;
    }

    const radius = radii / reach.length;
    // twice the weight of the chassis at the rim, shared by the driven wheels
    const torque = settings.motor?.torque ?? (2 * weight * radius) / Math.max(driven.length, 1);
    world.add(chassis.index, Vehicle, {
        mode: VehicleMode.Side,
        motorTorque: torque,
        maxSpeed: settings.motor?.maxSpeed ?? 40,
        brakeTorque: settings.brake?.torque ?? 2 * torque,
        airControl: settings.airControl ?? 6 * (b.inertia[chassis.index] as number),
    });
    const wheels = settings.wheels.map((wheel: WheelOptions): Entity => spawnWheel(world, chassis, wheel, mass));
    return new VehicleController(world, chassis, wheels, sideModel(chassis, wheels));
}

function spawnWheel(world: World, chassis: Entity, options: WheelOptions, chassisMass: number): Entity {
    const rest = Math.max(options.suspension?.rest ?? options.radius, 0);
    const drawn = options.shape !== undefined || options.sprite !== undefined || options.onDraw !== undefined;
    const look: WheelLook = drawn ? {} : defaultLook(options.radius);
    const spec: SpawnOptions = {
        layer: 1,
        ...look,
        ...pickLook(options),
        parent: chassis,
        x: options.x,
        y: options.y - rest,
    };
    const wheel = world.spawn(spec);
    world.add(wheel.index, Wheel, {
        attachX: options.x,
        attachY: options.y,
        radius: options.radius,
        rest,
        hertz: options.suspension?.hertz ?? 4,
        dampingRatio: options.suspension?.damping ?? 0.6,
        grip: options.grip ?? 1,
        drive: options.drive ? 1 : 0,
        cast: options.cast === "circle" ? 1 : 0,
        mass: options.mass ?? chassisMass / 10,
    });
    return wheel;
}

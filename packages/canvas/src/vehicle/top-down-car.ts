/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Body, type BodyOptions, type ColliderSpec, Transform, Velocity } from "../world/builtins";
import type { Entity } from "../world/entity";
import type { SpawnOptions, World } from "../world/world";
import { Vehicle, VehicleMode, Wheel } from "./components";
import {
    chassisOf,
    createRestPose,
    engineOf,
    existingController,
    loadedWheels,
    pickLook,
    spawnChassis,
    undisturbed,
    VehicleController,
    type WheelLook,
} from "./controller";
import {
    applyImpulse,
    type BodyFrame,
    createFrame,
    createPushed,
    createRow,
    type FrictionRow,
    hold,
    prepareRow,
    readFrame,
    release,
    rowVelocity,
    solveRow,
} from "./tire";

/** Settings of {@link createCar}: the chassis is drawn like a spawned entity (`shape`, `fill`, `sprite`…). */
export interface CarOptions
    extends Pick<
        SpawnOptions,
        "shape" | "fill" | "stroke" | "lineWidth" | "sprite" | "onDraw" | "layer" | "alpha" | "visible"
    > {
    x?: number;
    y?: number;
    /** Radians: the car drives toward its +x. */
    rotation?: number;
    /** An entity already there to make a car (its own shape and collider), instead of spawning one. */
    chassis?: Entity;
    /** Length along the +x and width of the car (default 56 × 28): its shape and collider when none is given. */
    length?: number;
    width?: number;
    body?: BodyOptions;
    collider?: ColliderSpec | boolean;
    /** Acceleration at full throttle, units/s² (default 600). */
    power?: number;
    /** Top speed, units/s (default 500): the drag grows with the square of the speed to stop there. */
    maxSpeed?: number;
    /** Friction coefficient of the tires (default 1): a wheel holds at most `grip` × its load. */
    grip?: number;
    /** Widest steering of the front wheels, radians (default 0.6). */
    maxSteer?: number;
    /** Speed (units/s) at which the steering is halved (default 400). */
    steerFalloff?: number;
    /** Driven wheels (default `"rear"`). */
    drive?: "rear" | "front" | "all";
    /** Deceleration of the brakes, units/s² (default 900). */
    braking?: number;
    /** Deceleration of rolling without throttle, units/s² (default 40). */
    rolling?: number;
    /** What stands in for gravity to weigh on the tires, units/s² (default 980). */
    traction?: number;
    /** Grip left to the rear wheels under the hand brake, 0 to 1 (default 0.3). */
    handbrakeGrip?: number;
    /** Distance between the axles (default 0.6 × length) and between the wheels of an axle (default the width). */
    wheelbase?: number;
    track?: number;
    /** Radius of the wheels (default 0.12 × length), for their turn. */
    wheelRadius?: number;
    /** How the four wheels are drawn (default dark blocks under the body). */
    wheels?: WheelLook;
}

const ITERATIONS = 8;
/** Under this forward speed (units/s), a throttle backward reverses instead of braking. */
const REVERSE_SPEED = 5;
/** Reverse drives at this share of the power. */
const REVERSE_POWER = 0.5;
const NAME = "createCar";

/** What a wheel holds during a step. */
interface WheelStep {
    readonly forward: FrictionRow;
    readonly side: FrictionRow;
    /** Its share of grip as an impulse over the step. */
    budget: number;
    /** What the motor pushed it along its forward direction. */
    drive: number;
    /** The most the brakes take along its forward direction. */
    brake: number;
    locked: boolean;
}

function wheelStep(): WheelStep {
    return { forward: createRow(), side: createRow(), budget: 0, drive: 0, brake: 0, locked: false };
}

/**
 * The model seen from above: four wheels (real points, steered on an Ackermann layout, which is the bicycle model at
 * low speed). Each tire holds the car against sliding sideways within its share of grip (the load is mass × traction
 * / wheels), less what the motor or the brakes already use (friction circle); the hand brake locks the rear wheels and
 * cuts their grip: they slide, the car drifts.
 */
function carModel(chassis: Entity, wheels: readonly Entity[]): (controller: VehicleController, dt: number) => void {
    const steps = wheels.map(wheelStep);
    const own = createFrame();
    const pose = createRestPose();
    const pushed = createPushed();
    const ground = createFrame();

    return (controller: VehicleController, h: number): void => {
        if (h <= 0) {
            return;
        }

        const world = controller.world;
        const physics = engineOf(world, NAME);
        const e = chassis.index;
        const vehicle = world.fields(Vehicle);
        const b = world.fields(Body);
        const v = world.fields(Velocity);
        const t = world.fields(Transform);
        const throttle = vehicle.throttle[e] as number;
        const angle = t.rotation[e] as number;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const forward = (v.x[e] as number) * cos + (v.y[e] as number) * sin;
        const steer = (vehicle.steer[e] as number) * (vehicle.maxSteer[e] as number);
        // to the right is clockwise: a negative angle in a Y-up world
        const delta = -steer / (1 + Math.abs(forward) / Math.max(vehicle.steerFalloff[e] as number, 1e-9));
        steerWheels(world, wheels, delta);

        if (b.sleeping[e] === 1) {
            if (throttle === 0 && undisturbed(world, e, pose)) {
                return;
            }

            physics.wake(e);
        }

        pose.known = false;

        readFrame(world, e, own);
        readFrame(world, -1, ground);
        hold(world, pushed, own);
        const mass = b.mass[e] as number;
        const count = wheels.length;
        const load = (mass * (vehicle.traction[e] as number)) / count;
        const w = world.fields(Wheel);
        const handbrake = vehicle.handbrake[e] === 1;
        const reversing = throttle < 0 && forward <= REVERSE_SPEED;
        const pedal = Math.max(vehicle.brake[e] as number, throttle < 0 && !reversing ? -throttle : 0);
        const power = (vehicle.power[e] as number) * (reversing ? REVERSE_POWER : 1);
        const push = throttle > 0 || reversing ? throttle * power * mass : 0;
        let driven = 0;

        for (const wheel of wheels) {
            driven += w.drive[wheel.index] as number;
        }

        resist(world, e, h);

        for (let i = 0; i < count; i++) {
            const s = steps[i] as WheelStep;
            const k = (wheels[i] as Entity).index;
            const turn = angle + (w.angle[k] as number);
            const fx = Math.cos(turn);
            const fy = Math.sin(turn);
            const localX = w.attachX[k] as number;
            const localY = w.attachY[k] as number;
            const x = (t.x[e] as number) + localX * cos - localY * sin;
            const y = (t.y[e] as number) + localX * sin + localY * cos;
            s.locked = handbrake && w.steer[k] === 0;
            const grip = (w.grip[k] as number) * (s.locked ? (vehicle.handbrakeGrip[e] as number) : 1);
            s.budget = grip * load * h;
            prepareRow(s.forward, own, ground, x, y, fx, fy, 0);
            prepareRow(s.side, own, ground, x, y, -fy, fx, 0);
            s.drive = 0;
            s.brake = s.locked
                ? s.budget
                : Math.min((pedal * mass * (vehicle.braking[e] as number) * h) / count, s.budget);

            if (push !== 0 && w.drive[k] === 1 && !s.locked) {
                const share = (push * h) / driven;
                s.drive = Math.min(Math.max(share, -s.budget), s.budget);
                applyImpulse(world, own, x, y, fx * s.drive, fy * s.drive);
            }
        }

        for (let iteration = 0; iteration < ITERATIONS; iteration++) {
            for (const s of steps) {
                if (s.brake > 0) {
                    const rolling = rowVelocity(world, s.forward, own, ground);
                    solveRow(world, s.forward, own, ground, rolling, s.brake);
                }

                // what the motor and the brakes use of the grip is not left to hold the car sideways
                const used = Math.abs(s.drive) + Math.abs(s.forward.impulse);
                const left = Math.sqrt(Math.max(s.budget * s.budget - used * used, 0));
                const sliding = rowVelocity(world, s.side, own, ground);
                solveRow(world, s.side, own, ground, sliding, left);
            }
        }

        writeState(world, wheels, steps, own, ground);
        // what the tires did becomes forces, spread over the step by the engine
        release(world, pushed, h);
    };
}

/** The steering of each steered wheel: its axis goes through the center of the turn (Ackermann). */
function steerWheels(world: World, wheels: readonly Entity[], delta: number): void {
    const w = world.fields(Wheel);
    let rear = 0;
    let rears = 0;
    let front = 0;
    let fronts = 0;

    for (const wheel of wheels) {
        const k = wheel.index;

        if (w.steer[k] === 1) {
            front += w.attachX[k] as number;
            fronts++;
        } else {
            rear += w.attachX[k] as number;
            rears++;
        }
    }

    const rearX = rears > 0 ? rear / rears : 0;
    const base = fronts > 0 ? front / fronts - rearX : 0;
    // the center of the turn, on the line of the rear axle; none when going straight
    const radius = Math.abs(delta) > 1e-6 ? base / Math.tan(delta) : Infinity;

    for (const wheel of wheels) {
        const k = wheel.index;
        let turn = 0;

        if (w.steer[k] === 1 && Number.isFinite(radius)) {
            const ahead = (w.attachX[k] as number) - rearX;
            const across = radius - (w.attachY[k] as number);
            turn = Math.atan(ahead / across);
        }

        w.angle[k] = turn;
        // the pose under the chassis, by the view of the entity (`/vehicle` does not load the hierarchy's code)
        const local = wheel.local;
        local.x = w.attachX[k] as number;
        local.y = w.attachY[k] as number;
        local.rotation = turn;
    }
}

/** Rolling resistance and the drag that stops the car at its top speed, at its center of mass. */
function resist(world: World, e: number, h: number): void {
    const vehicle = world.fields(Vehicle);
    const v = world.fields(Velocity);
    const vx = v.x[e] as number;
    const vy = v.y[e] as number;
    const speed = Math.hypot(vx, vy);

    if (speed === 0) {
        return;
    }

    const power = vehicle.power[e] as number;
    const rolling = vehicle.rolling[e] as number;
    const top = Math.max(vehicle.maxSpeed[e] as number, 1e-9);
    const ratio = speed / top;
    // at top speed, the drag and the rolling take all the power
    const drag = Math.max(power - rolling, 0) * ratio * ratio;
    const slow = Math.min((drag + rolling) * h, speed);
    v.x[e] = vx - (vx / speed) * slow;
    v.y[e] = vy - (vy / speed) * slow;
}

function writeState(
    world: World,
    wheels: readonly Entity[],
    steps: readonly WheelStep[],
    own: BodyFrame,
    ground: BodyFrame,
): void {
    const w = world.fields(Wheel);

    for (let i = 0; i < wheels.length; i++) {
        const s = steps[i] as WheelStep;
        const k = (wheels[i] as Entity).index;
        const along = rowVelocity(world, s.forward, own, ground);
        const across = rowVelocity(world, s.side, own, ground);
        const speed = Math.max(Math.hypot(along, across), 1);
        const sliding = s.locked ? Math.hypot(along, across) : Math.abs(across);
        w.slip[k] = Math.min(sliding / speed, 1);
        w.spin[k] = s.locked ? 0 : along / Math.max(w.radius[k] as number, 1e-9);
        w.grounded[k] = 1;
        w.ground[k] = -1;
        w.compression[k] = 0;
    }
}

/** A wheel seen from above drawn by default: a dark block under the body. */
function defaultLook(radius: number): WheelLook {
    return { shape: { type: "rect", width: radius * 2, height: radius * 0.9 }, fill: "#1d1f24" };
}

/**
 * Makes a car seen from above: a chassis (a dynamic body that does not fall: `gravityScale` 0) on four wheels, steered
 * in front, driven at the rear (or the front, or all), that grip the ground sideways up to `grip` × their load: it
 * turns on a circle at low speed, slides when it asks too much, drifts with the hand brake. Outside the solver; the
 * walls of the track are ordinary colliders. Drive it with `throttle` (-1 to 1: backward brakes, then reverses),
 * `steer` (-1 left to 1 right), `brake` and `handbrake`; read `wheels[i].slip` for tire marks. On a loaded chassis
 * (`createCar(world, chassis)`), it takes back its settings and its wheels.
 * ```
 * const car = createCar(world, { length: 56, width: 28, fill: "#e63946", power: 700, grip: 1, maxSteer: 0.6 });
 * car.throttle = 1;
 * car.steer = -0.5;
 * ```
 */
export function createCar(world: World, options: CarOptions | Entity | number = {}): VehicleController {
    const loaded = chassisOf(world, options);

    if (loaded) {
        const wheels = loadedWheels(world, loaded, VehicleMode.TopDown, NAME);
        return (
            existingController(world, loaded) ?? new VehicleController(world, loaded, wheels, carModel(loaded, wheels))
        );
    }

    const settings = options as CarOptions;
    const length = settings.length ?? 56;
    const width = settings.width ?? 28;
    const spec: SpawnOptions = {
        fill: "#e63946",
        ...pickLook(settings),
        body: { ...settings.body, gravityScale: 0 },
    };
    spec.shape ??= { type: "rect", width: length, height: width };

    if (settings.collider !== undefined) {
        spec.collider = settings.collider;
    }

    const placement = { x: settings.x, y: settings.y, rotation: settings.rotation, chassis: settings.chassis ?? spec };
    const chassis = spawnChassis(world, placement);
    world.fields(Body).gravityScale[chassis.index] = 0;
    world.add(chassis.index, Vehicle, {
        mode: VehicleMode.TopDown,
        power: settings.power ?? 600,
        maxSpeed: settings.maxSpeed ?? 500,
        braking: settings.braking ?? 900,
        rolling: settings.rolling ?? 40,
        maxSteer: settings.maxSteer ?? 0.6,
        steerFalloff: settings.steerFalloff ?? 400,
        traction: settings.traction ?? 980,
        handbrakeGrip: settings.handbrakeGrip ?? 0.3,
    });
    const base = (settings.wheelbase ?? length * 0.6) / 2;
    const track = (settings.track ?? width) / 2;
    const radius = settings.wheelRadius ?? length * 0.12;
    const drive = settings.drive ?? "rear";
    const look: WheelLook = { layer: -1, ...defaultLook(radius), ...pickLook(settings.wheels ?? {}) };
    // front left, front right, rear left, rear right (left is +y, the car drives toward +x)
    const places = [
        { x: base, y: track, front: true },
        { x: base, y: -track, front: true },
        { x: -base, y: track, front: false },
        { x: -base, y: -track, front: false },
    ];
    const wheels = places.map(({ x, y, front }: { x: number; y: number; front: boolean }): Entity => {
        const wheel = world.spawn({ ...look, parent: chassis, x, y });
        const driven = drive === "all" || (drive === "front") === front;
        world.add(wheel.index, Wheel, {
            attachX: x,
            attachY: y,
            radius,
            grip: settings.grip ?? 1,
            drive: driven ? 1 : 0,
            steer: front ? 1 : 0,
            grounded: 1,
        });
        return wheel;
    });
    return new VehicleController(world, chassis, wheels, carModel(chassis, wheels));
}

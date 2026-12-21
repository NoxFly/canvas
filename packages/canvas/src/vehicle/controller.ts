/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import { Body, Transform, Velocity } from "../world/builtins";
import type { Entity } from "../world/entity";
import type { PhysicsEngine } from "../world/physics-engine";
import type { SpawnOptions, World } from "../world/world";
import { Vehicle, VehicleMode, Wheel } from "./components";

/** How a wheel is drawn: an entity child of the chassis, turned by the vehicle. */
export type WheelLook = Pick<
    SpawnOptions,
    "shape" | "fill" | "stroke" | "lineWidth" | "sprite" | "onDraw" | "layer" | "alpha" | "visible"
>;

/** @internal What moves a vehicle at each step: the side view, or the car seen from above. */
export type VehicleStep = (controller: VehicleController, dt: number) => void;

/** The vehicles of a world, by the slot of their chassis. */
const registries = new WeakMap<World, Map<number, VehicleController>>();

/**
 * A wheel of a vehicle: an entity child of the chassis with a `Wheel` component, posed by the vehicle at each step.
 * Its state is read here (a reused object for `position`).
 */
export class VehicleWheel {
    /** The entity that draws the wheel. */
    public readonly entity: Entity;
    readonly #chassis: number;
    readonly #position: Vec2Like = { x: 0, y: 0 };

    /** @internal Made by the vehicle. */
    public constructor(entity: Entity, chassis: number) {
        this.entity = entity;
        this.#chassis = chassis;
    }

    #read(field: "spin" | "angle" | "compression" | "slip"): number {
        return this.entity.world.fields(Wheel)[field][this.entity.index] as number;
    }

    /** Rad/s, positive while it rolls forward. */
    public get spin(): number {
        return this.#read("spin");
    }

    /** The rotation drawn, relative to the chassis: its turn (side view) or its steering (from above). */
    public get angle(): number {
        return this.#read("angle");
    }

    /** How far its suspension is pushed in, units (side view). */
    public get compression(): number {
        return this.#read("compression");
    }

    /** 0 to 1: the share of its speed over the ground that slides (spinning, locked, drifting): tire marks, sound. */
    public get slip(): number {
        return this.#read("slip");
    }

    /** On the ground at the last step. */
    public get grounded(): boolean {
        return this.entity.world.fields(Wheel).grounded[this.entity.index] === 1;
    }

    /** The body under it (`null` in the air, or from above). */
    public get ground(): Entity | null {
        const world = this.entity.world;
        const slot = world.fields(Wheel).ground[this.entity.index] as number;

        if (slot < 0 || !world.isAlive(slot)) {
            return null;
        }

        return world.entity(slot);
    }

    /** Where its center is in the world now (a reused object). */
    public get position(): Vec2Like {
        const world = this.entity.world;
        const t = world.fields(Transform);
        const local = this.entity.local;
        const c = this.#chassis;
        const angle = t.rotation[c] as number;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const x = local.x;
        const y = local.y;
        this.#position.x = (t.x[c] as number) + x * cos - y * sin;
        this.#position.y = (t.y[c] as number) + x * sin + y * cos;
        return this.#position;
    }

    /** The x of its center in the world now. */
    public get x(): number {
        return this.position.x;
    }

    /** The y of its center in the world now. */
    public get y(): number {
        return this.position.y;
    }
}

/**
 * Drives a vehicle at each step, in a system of the `update` phase added at its creation: set `throttle`, `brake`,
 * `steer` and `handbrake` before it runs (a system added before, or `preUpdate`), or they count at the next step.
 * Made by `createVehicle` (side view, wheels on suspensions) or `createCar` (seen from above).
 */
export class VehicleController {
    public readonly world: World;
    /** The chassis: a dynamic body with the `Vehicle` component. */
    public readonly chassis: Entity;
    /** Its wheels, in the order they were given. */
    public readonly wheels: readonly VehicleWheel[];
    readonly #index: number;
    readonly #step: VehicleStep;
    #undo: (() => void) | null;

    /** @internal Use `createVehicle` or `createCar`. */
    public constructor(world: World, chassis: Entity, wheels: readonly Entity[], step: VehicleStep) {
        this.world = world;
        this.chassis = chassis;
        this.#index = chassis.index;
        this.wheels = wheels.map((wheel: Entity): VehicleWheel => new VehicleWheel(wheel, chassis.index));
        this.#step = step;

        const system = (dt: number): void => {
            if (!chassis.alive) {
                this.destroy();
                return;
            }

            this.#step(this, dt);
        };

        this.#undo = world.addSystem(system, { phase: "update" });
        registryOf(world).set(this.#index, this);
    }

    /** `"side"` (`createVehicle`) or `"top-down"` (`createCar`). */
    public get mode(): "side" | "top-down" {
        const mode = this.world.fields(Vehicle).mode[this.#index];
        return mode === VehicleMode.TopDown ? "top-down" : "side";
    }

    /** -1 to 1: forward drives toward the chassis' +x; backward reverses (from above: brakes first). */
    public get throttle(): number {
        return this.world.fields(Vehicle).throttle[this.#index] as number;
    }

    public set throttle(value: number) {
        this.world.fields(Vehicle).throttle[this.#index] = clamp(value, -1, 1);
    }

    /** 0 to 1. */
    public get brake(): number {
        return this.world.fields(Vehicle).brake[this.#index] as number;
    }

    public set brake(value: number) {
        this.world.fields(Vehicle).brake[this.#index] = clamp(value, 0, 1);
    }

    /** From above: -1 (left) to 1 (right). */
    public get steer(): number {
        return this.world.fields(Vehicle).steer[this.#index] as number;
    }

    public set steer(value: number) {
        this.world.fields(Vehicle).steer[this.#index] = clamp(value, -1, 1);
    }

    /** From above: the hand brake (the rear wheels lock and slide: a drift). */
    public get handbrake(): boolean {
        return this.world.fields(Vehicle).handbrake[this.#index] === 1;
    }

    public set handbrake(value: boolean) {
        this.world.fields(Vehicle).handbrake[this.#index] = value ? 1 : 0;
    }

    /** The speed of the chassis along its +x, units/s (negative backward). */
    public get speed(): number {
        const world = this.world;
        const e = this.#index;
        const v = world.fields(Velocity);
        const angle = world.fields(Transform).rotation[e] as number;
        const forward = (v.x[e] as number) * Math.cos(angle) + (v.y[e] as number) * Math.sin(angle);
        return forward;
    }

    /** At least one wheel on the ground (always from above). */
    public get grounded(): boolean {
        return this.wheels.some((wheel: VehicleWheel): boolean => wheel.grounded);
    }

    /** Stops driving it: its system leaves the world (the components stay, for a later `createVehicle`). */
    public destroy(): void {
        if (this.#undo) {
            this.#undo();
            this.#undo = null;
        }

        const registry = registries.get(this.world);

        if (registry?.get(this.#index) === this) {
            registry.delete(this.#index);
        }
    }
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
}

function registryOf(world: World): Map<number, VehicleController> {
    let registry = registries.get(world);

    if (!registry) {
        registry = new Map();
        registries.set(world, registry);
    }

    return registry;
}

/** @internal The controller already driving this chassis, if any. */
export function existingController(world: World, chassis: Entity): VehicleController | null {
    const controller = registries.get(world)?.get(chassis.index);

    if (controller && controller.chassis === chassis) {
        return controller;
    }

    return null;
}

/**
 * @internal The chassis given as an entity or a slot, or `null` for settings. An entity is known by being the facade
 * of its slot (no import of the class: `/vehicle` does not load the World's code).
 */
export function chassisOf(world: World, value: unknown): Entity | null {
    if (typeof value === "number") {
        return world.entity(value);
    }

    if (typeof value !== "object" || value === null || !("index" in value)) {
        return null;
    }

    const index = (value as { index: unknown }).index;

    if (typeof index === "number" && world.isAlive(index) && world.entity(index) === value) {
        return value as Entity;
    }

    return null;
}

/** @internal A loaded chassis: its `Vehicle` of the right mode, and its wheels (children with a `Wheel`). */
export function loadedWheels(world: World, chassis: Entity, mode: number, caller: string): Entity[] {
    if (!world.has(chassis.index, Vehicle)) {
        throw new Error(`${caller}: the entity has no Vehicle component (give the settings to make one)`);
    }

    if (world.fields(Vehicle).mode[chassis.index] !== mode) {
        const other = mode === VehicleMode.Side ? "createCar" : "createVehicle";
        throw new Error(`${caller}: this vehicle is of the other model, use ${other}`);
    }

    const wheels: Entity[] = [];

    for (const child of world.childrenOf(chassis.index)) {
        if (world.has(child, Wheel)) {
            wheels.push(world.entity(child));
        }
    }

    if (wheels.length === 0) {
        throw new Error(`${caller}: the chassis has no wheel (children with a Wheel component)`);
    }

    return wheels;
}

/** @internal The engine of the world, which must turn its bodies. */
export function engineOf(world: World, caller: string): PhysicsEngine {
    const physics = world.physics;

    if (!physics) {
        throw new Error(`${caller}: the world has no physics engine (createPhysics(world))`);
    }

    if (!physics.features.rotation) {
        throw new Error(`${caller}: the engine "${physics.kind}" does not turn its bodies (features.rotation)`);
    }

    return physics;
}

/** @internal Makes the chassis a dynamic body if it is not one. */
export function ensureDynamic(world: World, chassis: Entity): void {
    if (!world.has(chassis.index, Body)) {
        world.setBody(chassis.index, "dynamic");
    }
}

/** Where a chassis is spawned, or the entity that is one. */
export interface ChassisPlacement {
    x?: number | undefined;
    y?: number | undefined;
    /** Radians. */
    rotation?: number | undefined;
    /** Spawn settings (a dynamic body by default), or an entity already there. */
    chassis?: SpawnOptions | Entity | undefined;
}

/** @internal The chassis: an entity given, or spawned from its settings as a dynamic body. */
export function spawnChassis(world: World, settings: ChassisPlacement): Entity {
    const given = chassisOf(world, settings.chassis);
    let chassis: Entity;

    if (given) {
        chassis = given;
    } else {
        const spec: SpawnOptions = { ...(settings.chassis as SpawnOptions | undefined) };
        spec.x = settings.x ?? spec.x ?? 0;
        spec.y = settings.y ?? spec.y ?? 0;
        spec.rotation = settings.rotation ?? spec.rotation ?? 0;
        spec.body ??= "dynamic";
        chassis = world.spawn(spec);
    }

    ensureDynamic(world, chassis);
    return chassis;
}

/** @internal The drawing settings of a wheel given (the others are its physics). */
export function pickLook(options: WheelLook): WheelLook {
    const look: WheelLook = {};
    const keys = ["shape", "fill", "stroke", "lineWidth", "sprite", "onDraw", "layer", "alpha", "visible"] as const;

    for (const key of keys) {
        if (options[key] !== undefined) {
            (look as Record<string, unknown>)[key] = options[key];
        }
    }

    return look;
}

/** Where a chassis fell asleep, to see the game move it. */
export interface RestPose {
    known: boolean;
    x: number;
    y: number;
    rotation: number;
}

export function createRestPose(): RestPose {
    return { known: false, x: 0, y: 0, rotation: 0 };
}

/**
 * @internal Whether a sleeping chassis is left alone: no velocity nor force written by the game, not moved since it
 * fell asleep. The engine wakes such a body at its next step, after the vehicle's system: the vehicle wakes it first,
 * or it would skip its springs for that step and let the chassis fall.
 */
export function undisturbed(world: World, e: number, pose: RestPose): boolean {
    const v = world.fields(Velocity);
    const b = world.fields(Body);
    const t = world.fields(Transform);
    const x = t.x[e] as number;
    const y = t.y[e] as number;
    const rotation = t.rotation[e] as number;

    if (!pose.known) {
        pose.known = true;
        pose.x = x;
        pose.y = y;
        pose.rotation = rotation;
    }

    const still = v.x[e] === 0 && v.y[e] === 0 && v.angular[e] === 0;
    const free = b.forceX[e] === 0 && b.forceY[e] === 0 && b.torque[e] === 0;
    const there = pose.x === x && pose.y === y && pose.rotation === rotation;
    return still && free && there;
}

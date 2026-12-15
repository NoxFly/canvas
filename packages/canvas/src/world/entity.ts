/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Paint } from "../render/paint";
import {
    Behavior,
    Body,
    BodyType,
    Collider,
    type CollisionCallback,
    type EntityDraw,
    type EntityUpdate,
    Shape,
    ShapeKind,
    type ShapeSpec,
    Transform,
    Velocity,
} from "./builtins";
import type { Columns, ComponentType, Schema, Values } from "./component";
import type { World } from "./world";

type ViewClass = new (columns: Columns<Schema>, index: number) => object;

const COLUMNS = Symbol("columns");
const INDEX = Symbol("index");

interface ViewBase {
    [COLUMNS]: Record<string, unknown[]>;
    [INDEX]: number;
}

const viewClasses = new WeakMap<ComponentType, ViewClass>();

/** A class whose accessors read and write the columns of a component, for one entity. */
function viewClass(type: ComponentType): ViewClass {
    let View = viewClasses.get(type);

    if (!View) {
        View = class implements ViewBase {
            public [COLUMNS]: Record<string, unknown[]>;
            public [INDEX]: number;

            public constructor(columns: Columns<Schema>, index: number) {
                this[COLUMNS] = columns as unknown as Record<string, unknown[]>;
                this[INDEX] = index;
            }

            public toJSON(): Record<string, unknown> {
                const entries = type.fields.map(field => [field, this[COLUMNS][field]?.[this[INDEX]]]);
                return Object.fromEntries(entries);
            }
        };

        for (const field of type.fields) {
            Object.defineProperty(View.prototype, field, {
                get(this: ViewBase): unknown {
                    return this[COLUMNS][field]?.[this[INDEX]];
                },

                set(this: ViewBase, value: unknown): void {
                    (this[COLUMNS][field] as unknown[])[this[INDEX]] = value;
                },
                enumerable: true,
            });
        }

        viewClasses.set(type, View);
    }

    return View;
}

/**
 * Object facade of an entity: its accessors read and write the world's arrays. Created by
 * `world.spawn()` or `world.entity(index)`; there is one per living entity. Once destroyed, every
 * accessor throws (`alive` tells).
 */
export class Entity {
    public readonly world: World;
    /** Slot in the world's arrays. */
    public readonly index: number;
    /** Generation of the slot when the facade was made. */
    public readonly generation: number;
    #views: Map<ComponentType, object> | undefined;

    /** @internal Use `world.spawn()` or `world.entity(index)`. */
    public constructor(world: World, index: number, generation: number) {
        this.world = world;
        this.index = index;
        this.generation = generation;
    }

    /** False once destroyed (right away, even inside a system). */
    public get alive(): boolean {
        return this.world.isAlive(this.index) && this.world.generation(this.index) === this.generation;
    }

    // ── transform ────────────────────────────────────────────────────────

    public get x(): number {
        return this.#transform().x[this.index] as number;
    }

    public set x(value: number) {
        this.#transform().x[this.index] = value;
    }

    public get y(): number {
        return this.#transform().y[this.index] as number;
    }

    public set y(value: number) {
        this.#transform().y[this.index] = value;
    }

    /** Radians, anticlockwise in a Y-up world. */
    public get rotation(): number {
        return this.#transform().rotation[this.index] as number;
    }

    public set rotation(value: number) {
        this.#transform().rotation[this.index] = value;
    }

    /** Moves without interpolation from the old position (a jump, not a motion). */
    public teleport(x: number, y: number, rotation = this.rotation): this {
        const t = this.#transform();
        t.x[this.index] = t.prevX[this.index] = x;
        t.y[this.index] = t.prevY[this.index] = y;
        t.rotation[this.index] = t.prevRotation[this.index] = rotation;
        return this;
    }

    // ── velocity (added on first write) ──────────────────────────────────

    public get vx(): number {
        return this.#read(Velocity, "x", 0);
    }

    public set vx(value: number) {
        this.#velocity().x[this.index] = value;
    }

    public get vy(): number {
        return this.#read(Velocity, "y", 0);
    }

    public set vy(value: number) {
        this.#velocity().y[this.index] = value;
    }

    /** Radians per second. */
    public get angularVelocity(): number {
        return this.#read(Velocity, "angular", 0);
    }

    public set angularVelocity(value: number) {
        this.#velocity().angular[this.index] = value;
    }

    // ── appearance (Shape added on first write) ──────────────────────────

    public get shape(): ShapeSpec {
        if (!this.has(Shape)) {
            return { type: "none" };
        }

        const s = this.world.fields(Shape);
        const i = this.index;

        switch (s.kind[i]) {
            case ShapeKind.Circle:
                return { type: "circle", radius: s.radius[i] as number };
            case ShapeKind.Rect:
                return { type: "rect", width: s.width[i] as number, height: s.height[i] as number };
            case ShapeKind.Polygon: {
                const flat = s.points[i] ?? new Float64Array(0);
                const points = [];

                for (let k = 0; k < flat.length; k += 2) {
                    points.push({ x: flat[k] as number, y: flat[k + 1] as number });
                }

                return { type: "polygon", points };
            }
            default:
                return { type: "none" };
        }
    }

    public set shape(spec: ShapeSpec) {
        this.#check();
        this.world.setShape(this.index, spec);
    }

    public get fill(): Paint | undefined {
        return this.#read(Shape, "fill", undefined);
    }

    public set fill(value: Paint | null | undefined) {
        this.#shape().fill[this.index] = value ?? undefined;
    }

    public get stroke(): Paint | undefined {
        return this.#read(Shape, "stroke", undefined);
    }

    public set stroke(value: Paint | null | undefined) {
        this.#shape().stroke[this.index] = value ?? undefined;
    }

    public get lineWidth(): number {
        return this.#read(Shape, "lineWidth", 1);
    }

    public set lineWidth(value: number) {
        this.#shape().lineWidth[this.index] = value;
    }

    /** 0–1. */
    public get alpha(): number {
        return this.#read(Shape, "alpha", 1);
    }

    public set alpha(value: number) {
        this.#shape().alpha[this.index] = value;
    }

    /** Drawing order: higher layers on top. */
    public get layer(): number {
        return this.#read(Shape, "layer", 0);
    }

    public set layer(value: number) {
        this.#shape().layer[this.index] = value;
    }

    public get visible(): boolean {
        return this.#read(Shape, "visible", 1) === 1;
    }

    public set visible(value: boolean) {
        this.#shape().visible[this.index] = value ? 1 : 0;
    }

    // ── logic ────────────────────────────────────────────────────────────

    /** Runs `fn` at each step (`null` removes it). */
    public onUpdate(fn: EntityUpdate | null): this {
        this.#check();

        if (fn) {
            this.world.add(this.index, Behavior, { update: fn });
        } else {
            this.world.remove(this.index, Behavior);
        }

        return this;
    }

    /** Draws in the entity's space (origin on it, rotated with it), after its shape; `null` removes it. */
    public onDraw(fn: EntityDraw | null): this {
        this.#shape().draw[this.index] = fn ?? undefined;
        return this;
    }

    public destroy(): void {
        if (this.alive) {
            this.world.destroy(this.index);
        }
    }

    // ── physics (see createPhysics) ──────────────────────────────────────

    /** `null` without a `Body`. */
    public get bodyType(): "static" | "dynamic" | "kinematic" | null {
        if (!this.has(Body)) {
            return null;
        }

        const type = this.world.fields(Body).type[this.index];

        if (type === BodyType.Static) {
            return "static";
        }

        if (type === BodyType.Kinematic) {
            return "kinematic";
        }

        return "dynamic";
    }

    public set bodyType(type: "static" | "dynamic" | "kinematic") {
        const b = this.#body();
        const i = this.index;
        let bodyType: BodyType = BodyType.Dynamic;

        if (type === "static") {
            bodyType = BodyType.Static;
        } else if (type === "kinematic") {
            bodyType = BodyType.Kinematic;
        }

        b.type[i] = bodyType;
        b.invMass[i] = type === "dynamic" ? 1 / (b.mass[i] as number) : 0;

        if (type === "static") {
            this.vx = this.vy = 0;
        }
    }

    public get mass(): number {
        return this.#read(Body, "mass", 0);
    }

    public set mass(value: number) {
        const b = this.#body();
        const i = this.index;
        b.mass[i] = value;
        b.invMass[i] = b.type[i] === BodyType.Dynamic ? 1 / value : 0;
    }

    /** Bounciness, 0–1. */
    public get restitution(): number {
        return this.#read(Body, "restitution", 0);
    }

    public set restitution(value: number) {
        this.#body().restitution[this.index] = value;
    }

    public get friction(): number {
        return this.#read(Body, "friction", 0);
    }

    public set friction(value: number) {
        this.#body().friction[this.index] = value;
    }

    public get gravityScale(): number {
        return this.#read(Body, "gravityScale", 0);
    }

    public set gravityScale(value: number) {
        this.#body().gravityScale[this.index] = value;
    }

    /** Adds a force (mass × units per second²) for the next step. */
    public applyForce(x: number, y: number): this {
        const b = this.#body();
        b.forceX[this.index] = (b.forceX[this.index] as number) + x;
        b.forceY[this.index] = (b.forceY[this.index] as number) + y;
        return this;
    }

    /** Changes the velocity at once by impulse / mass (dynamic bodies only). */
    public applyImpulse(x: number, y: number): this {
        const inv = this.#body().invMass[this.index] as number;
        this.vx += x * inv;
        this.vy += y * inv;
        return this;
    }

    /** Called when its collider starts touching another one (`null` removes it). */
    public onCollisionStart(fn: CollisionCallback | null): this {
        this.#collider().onStart[this.index] = fn ?? undefined;
        return this;
    }

    /** Called when its collider stops touching another one (`null` removes it). */
    public onCollisionEnd(fn: CollisionCallback | null): this {
        this.#collider().onEnd[this.index] = fn ?? undefined;
        return this;
    }

    // ── components ───────────────────────────────────────────────────────

    public has(type: ComponentType): boolean {
        this.#check();
        return this.world.has(this.index, type);
    }

    /** Adds a component (or sets `values` if it has it). */
    public add<S extends Schema>(type: ComponentType<S>, values?: Partial<Values<S>>): this {
        this.#check();
        this.world.add(this.index, type, values);
        return this;
    }

    public set<S extends Schema>(type: ComponentType<S>, values: Partial<Values<S>>): this {
        this.#check();
        this.world.set(this.index, type, values);
        return this;
    }

    public remove(type: ComponentType): this {
        this.#check();
        this.world.remove(this.index, type);
        return this;
    }

    /**
     * Live accessors on a component of the entity: `e.get(Energy).value -= 1`. Keep it only while
     * the entity is alive: it does not check.
     */
    public get<S extends Schema>(type: ComponentType<S>): Values<S> {
        if (!this.has(type)) {
            throw new Error(`Entity ${this.index} has no ${type.name}`);
        }

        this.#views ??= new Map();
        let view = this.#views.get(type);

        if (!view) {
            const View = viewClass(type);
            const columns = this.world.fields(type) as unknown as Columns<Schema>;
            view = new View(columns, this.index);
            this.#views.set(type, view);
        }

        return view as Values<S>;
    }

    public toString(): string {
        const state = this.alive ? "" : ", destroyed";
        return `Entity(${this.index}${state})`;
    }

    // ── internals ────────────────────────────────────────────────────────

    #check(): void {
        if (!this.alive) {
            throw new Error(`Entity ${this.index}: used after destroy()`);
        }
    }

    #transform(): Columns<typeof Transform.schema> {
        this.#check();
        return this.world.fields(Transform);
    }

    #velocity(): Columns<typeof Velocity.schema> {
        this.#check();

        if (!this.world.has(this.index, Velocity)) {
            this.world.add(this.index, Velocity);
        }

        return this.world.fields(Velocity);
    }

    #body(): Columns<typeof Body.schema> {
        this.#check();

        if (!this.world.has(this.index, Body)) {
            throw new Error(`Entity ${this.index} has no Body`);
        }

        return this.world.fields(Body);
    }

    #collider(): Columns<typeof Collider.schema> {
        this.#check();

        if (!this.world.has(this.index, Collider)) {
            throw new Error(`Entity ${this.index} has no Collider`);
        }

        return this.world.fields(Collider);
    }

    #shape(): Columns<typeof Shape.schema> {
        this.#check();

        if (!this.world.has(this.index, Shape)) {
            this.world.add(this.index, Shape);
        }

        return this.world.fields(Shape);
    }

    #read<S extends Schema, F extends keyof S & string, D>(
        type: ComponentType<S>,
        field: F,
        fallback: D,
    ): Values<S>[F] | D {
        this.#check();

        if (!this.world.has(this.index, type)) {
            return fallback;
        }

        const column = (this.world.fields(type) as unknown as Record<string, unknown[]>)[field];
        return column?.[this.index] as Values<S>[F] | D;
    }
}

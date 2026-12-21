/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import type { BlendMode, FilterInput } from "../render/filter";
import type { Paint } from "../render/paint";
import {
    Behavior,
    Body,
    BodyType,
    CCD_NAMES,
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
import { Composite } from "./composite";
import { type InheritOptions, Local, Parent, Scale } from "./hierarchy";
import { bodyColliders } from "./mass";
import type { SetParentOptions, World } from "./world";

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

    /** In the world. Written on a child, it is converted to the child's `local` position. */
    public get x(): number {
        return this.#transform().x[this.index] as number;
    }

    public set x(value: number) {
        const t = this.#transform();

        if (this.world.has(this.index, Parent)) {
            this.world.moveInWorld(this.index, value, Number.NaN, Number.NaN, false);
        } else {
            t.x[this.index] = value;
            this.#moveChildren(false);
        }
    }

    public get y(): number {
        return this.#transform().y[this.index] as number;
    }

    public set y(value: number) {
        const t = this.#transform();

        if (this.world.has(this.index, Parent)) {
            this.world.moveInWorld(this.index, Number.NaN, value, Number.NaN, false);
        } else {
            t.y[this.index] = value;
            this.#moveChildren(false);
        }
    }

    /** Radians, anticlockwise in a Y-up world; in the world, like `x` and `y`. */
    public get rotation(): number {
        return this.#transform().rotation[this.index] as number;
    }

    public set rotation(value: number) {
        const t = this.#transform();

        if (this.world.has(this.index, Parent)) {
            const t2 = this.world.fields(Transform);
            this.world.moveInWorld(this.index, t2.x[this.index] as number, t2.y[this.index] as number, value, false);
        } else {
            t.rotation[this.index] = value;
            this.#moveChildren(false);
        }
    }

    /** Moves without interpolation from the old position (a jump, not a motion). Its children go with it. */
    public teleport(x: number, y: number, rotation = this.rotation): this {
        const t = this.#transform();

        if (this.world.has(this.index, Parent)) {
            this.world.moveInWorld(this.index, x, y, rotation, true);
            return this;
        }

        t.x[this.index] = t.prevX[this.index] = x;
        t.y[this.index] = t.prevY[this.index] = y;
        t.rotation[this.index] = t.prevRotation[this.index] = rotation;
        this.#moveChildren(true);
        return this;
    }

    // ── scale and hierarchy ──────────────────────────────────────────────

    /** Scale along X, in the world (1 without one). Written on a child, it becomes relative to its parent's. */
    public get scaleX(): number {
        return this.#read(Scale, "x", 1);
    }

    public set scaleX(value: number) {
        this.#setScale(value, Number.NaN);
    }

    public get scaleY(): number {
        return this.#read(Scale, "y", 1);
    }

    public set scaleY(value: number) {
        this.#setScale(Number.NaN, value);
    }

    /** Scale on both axes (reads `scaleX`). An entity whose scale is not 1 is drawn one by one: a little slower. */
    public get scale(): number {
        return this.scaleX;
    }

    public set scale(value: number) {
        this.#setScale(value, value);
    }

    /**
     * Of a child: the point of its content that sits on its position, and that it turns around (see
     * {@link SpawnOptions.pivot}). Ignored for a root.
     */
    public get pivot(): { x: number; y: number } {
        return { x: this.#read(Shape, "pivotX", 0), y: this.#read(Shape, "pivotY", 0) };
    }

    public set pivot(value: Vec2Like) {
        const s = this.#shape();
        s.pivotX[this.index] = value.x;
        s.pivotY[this.index] = value.y;
    }

    /** The parent, or `null` for a root. */
    public get parent(): Entity | null {
        this.#check();
        const parent = this.world.parentOf(this.index);
        return parent < 0 ? null : this.world.entity(parent);
    }

    /** The children, in the order they were added. */
    public get children(): Entity[] {
        this.#check();
        return this.world.childrenOf(this.index).map(child => this.world.entity(child));
    }

    /**
     * Makes this entity the child of `parent` (`null`: a root again). It stays where it is in the world unless
     * `keepWorld` is false (then its position is read as relative to the parent). Children are destroyed with
     * their parent.
     */
    public setParent(parent: Entity | null, options: SetParentOptions = {}): this {
        this.#check();
        this.world.setParent(this.index, parent ? parent.index : null, options);
        return this;
    }

    /**
     * What a child takes from its parent's rotation and scale (both by default; its position always follows it):
     * `e.inherit = { rotation: false }` keeps its own orientation in the world, as a label that stays upright.
     */
    public get inherit(): Required<InheritOptions> {
        this.#check();

        if (!this.world.has(this.index, Parent)) {
            return { rotation: true, scale: true };
        }

        const p = this.world.fields(Parent);
        return { rotation: p.inheritRotation[this.index] === 1, scale: p.inheritScale[this.index] === 1 };
    }

    public set inherit(value: InheritOptions) {
        this.#check();
        this.world.setInherit(this.index, value);
    }

    /**
     * Position, rotation and scale relative to the parent: `e.local.x += 10`. The world transform follows at
     * the end of the step. Only for a child.
     */
    public get local(): Values<typeof Local.schema> {
        if (!this.has(Parent)) {
            throw new Error(`Entity ${this.index} has no parent, so no local transform`);
        }

        return this.get(Local);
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

    // ── filters and blending (Composite) ─────────────────────────────────

    /**
     * Filters of `@noxfly/canvas/filters` of the entity and its children (a filter, or a list applied in order), or
     * `null`. Give the same object to entities drawn one after the other: they share a layer.
     */
    public get filter(): FilterInput | null {
        return this.#read(Composite, "filter", undefined) ?? null;
    }

    public set filter(value: FilterInput | null) {
        this.#composite().filter[this.index] = value ?? undefined;
    }

    /** How it is blended with what is under it (`"add"`, `"screen"`…), or `null`: the mode it is drawn in. */
    public get blend(): BlendMode | null {
        return this.#read(Composite, "blend", undefined) ?? null;
    }

    public set blend(value: BlendMode | null) {
        this.#composite().blend[this.index] = value ?? undefined;
    }

    /** Opacity of the entity with its children, as a whole (0–1). */
    public get opacity(): number {
        return this.#read(Composite, "opacity", 1);
    }

    public set opacity(value: number) {
        this.#composite().opacity[this.index] = Math.min(Math.max(value, 0), 1);
    }

    /** With children: they are put together first, then blended and filtered as one. */
    public get isolate(): boolean {
        return this.#read(Composite, "isolate", 0) === 1;
    }

    public set isolate(value: boolean) {
        this.#composite().isolate[this.index] = value ? 1 : 0;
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

    // ── physics (see createPhysics of @noxfly/canvas/physics) ────────────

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
        this.#updateInvInertia();

        if (type === "static") {
            this.vx = this.vy = 0;
        }
    }

    public get mass(): number {
        return this.#read(Body, "mass", 0);
    }

    /** Setting it scales the inertia and the density of the collider with it. */
    public set mass(value: number) {
        const b = this.#body();
        const i = this.index;
        const previous = b.mass[i] as number;
        const scale = previous > 0 ? value / previous : 1;
        const dynamic = b.type[i] === BodyType.Dynamic;
        b.mass[i] = value;
        b.invMass[i] = dynamic ? 1 / value : 0;
        b.inertia[i] = (b.inertia[i] as number) * scale;
        this.#updateInvInertia();

        const c = this.world.fields(Collider);

        // its own collider and those of its parts (a compound body)
        for (const e of bodyColliders(this.world, i)) {
            c.density[e] = (c.density[e] as number) * scale;
        }
    }

    /** Rotational inertia about the center of mass, computed by the world from the collider (0 without `Body`). */
    public get inertia(): number {
        return this.#read(Body, "inertia", 0);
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

    /** Never turns (characters that must stay upright): its inverse inertia is 0, its angular velocity is cleared. */
    public get lockRotation(): boolean {
        return this.#read(Body, "lockRotation", 0) === 1;
    }

    public set lockRotation(value: boolean) {
        this.#body().lockRotation[this.index] = value ? 1 : 0;
        this.#updateInvInertia();

        if (value) {
            this.angularVelocity = 0;
        }
    }

    /** Angular velocity lost per second, 0 for none. */
    public get angularDamping(): number {
        return this.#read(Body, "angularDamping", 0);
    }

    public set angularDamping(value: number) {
        this.#body().angularDamping[this.index] = value;
    }

    /**
     * Normal impulse of a contact in one step (mass × units/s) from which it calls `Collider.onImpulse` and the
     * `contactImpulse` listeners; the lower one of the two bodies counts. Infinity (default, and without `Body`): never.
     */
    public get impulseThreshold(): number {
        return this.#read(Body, "impulseThreshold", Number.POSITIVE_INFINITY);
    }

    public set impulseThreshold(value: number) {
        this.#body().impulseThreshold[this.index] = value;
    }

    /**
     * What this body is kept from going through when it moves fast (continuous collision detection, `Body.ccd`):
     * static bodies (`'static'`, default), every body (`'all'`: projectiles), or neither (`'off'`). `null` without `Body`.
     */
    public get ccd(): "off" | "static" | "all" | null {
        if (!this.has(Body)) {
            return null;
        }

        const value = this.world.fields(Body).ccd[this.index] as number;
        return CCD_NAMES[value] ?? "static";
    }

    public set ccd(value: "off" | "static" | "all") {
        this.#body().ccd[this.index] = Math.max(CCD_NAMES.indexOf(value), 0);
    }

    /**
     * Lets the body through the `OneWay` colliders for `seconds` (down from a platform: "down" pressed while standing
     * on it); 0 stops it. A thick platform needs longer. Seconds left: `Body.dropThrough`.
     */
    public dropThrough(seconds = 0.25): this {
        this.#body().dropThrough[this.index] = Math.max(seconds, 0);
        return this;
    }

    /** Asleep: at rest with its island, out of the solver until something wakes it (`Body.sleeping`). */
    public get sleeping(): boolean {
        return this.#read(Body, "sleeping", 0) === 1;
    }

    /** Wakes the body up, and its island with it at the next step. */
    public wake(): this {
        const physics = this.world.physics;

        if (physics) {
            physics.wake(this);
        } else {
            this.#body().sleeping[this.index] = 0;
        }

        return this;
    }

    /**
     * Adds a force (mass × units per second²) for the next step. At a `point` of the world away from the center of
     * mass, it also turns the body.
     */
    public applyForce(x: number, y: number, point?: Vec2Like): this {
        const b = this.#body();
        const i = this.index;
        b.forceX[i] = (b.forceX[i] as number) + x;
        b.forceY[i] = (b.forceY[i] as number) + y;

        if (point) {
            const torque = this.#moment(point, x, y);
            b.torque[i] = (b.torque[i] as number) + torque;
        }

        return this;
    }

    /**
     * Changes the velocity at once by impulse / mass (dynamic bodies only). At a `point` of the world away from the
     * center of mass, it also changes the angular velocity.
     */
    public applyImpulse(x: number, y: number, point?: Vec2Like): this {
        const b = this.#body();
        const inv = b.invMass[this.index] as number;
        this.vx += x * inv;
        this.vy += y * inv;

        if (point) {
            const angular = this.#moment(point, x, y) * (b.invInertia[this.index] as number);
            this.angularVelocity += angular;
        }

        return this;
    }

    /** Adds a torque (mass × units² per second², positive anticlockwise in a Y-up world) for the next step. */
    public applyTorque(torque: number): this {
        const b = this.#body();
        b.torque[this.index] = (b.torque[this.index] as number) + torque;
        return this;
    }

    /** Changes the angular velocity at once by impulse / inertia (dynamic bodies that turn only). */
    public applyAngularImpulse(impulse: number): this {
        const inv = this.#body().invInertia[this.index] as number;
        this.angularVelocity += impulse * inv;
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

    /** After this entity moved: its children follow at once (without interpolation when `snap`). */
    #moveChildren(snap: boolean): void {
        if (this.world.childrenOf(this.index).length > 0) {
            this.world.placeChildren(this.index, snap);
        }
    }

    #setScale(x: number, y: number): void {
        this.#check();
        const index = this.index;

        if (this.world.has(index, Parent)) {
            this.world.scaleInWorld(index, x, y);
            return;
        }

        this.world.add(index, Scale);
        const s = this.world.fields(Scale);

        if (!Number.isNaN(x)) {
            s.x[index] = x;
        }

        if (!Number.isNaN(y)) {
            s.y[index] = y;
        }

        this.#moveChildren(false);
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

    /** The moment of the vector (x, y) applied at a point of the world, about the center of mass. */
    #moment(point: Vec2Like, x: number, y: number): number {
        const b = this.world.fields(Body);
        const i = this.index;
        const angle = this.rotation;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const localX = b.centerX[i] as number;
        const localY = b.centerY[i] as number;
        const centerX = this.x + localX * cos - localY * sin;
        const centerY = this.y + localX * sin + localY * cos;
        const rx = point.x - centerX;
        const ry = point.y - centerY;
        return rx * y - ry * x;
    }

    /** Inverse inertia from the type, the inertia and `lockRotation`. */
    #updateInvInertia(): void {
        const b = this.world.fields(Body);
        const i = this.index;
        const inertia = b.inertia[i] as number;
        const turns = b.type[i] === BodyType.Dynamic && inertia > 0 && b.lockRotation[i] !== 1;
        b.invInertia[i] = turns ? 1 / inertia : 0;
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

    #composite(): Columns<typeof Composite.schema> {
        this.#check();

        if (!this.world.has(this.index, Composite)) {
            this.world.add(this.index, Composite);
        }

        return this.world.fields(Composite);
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

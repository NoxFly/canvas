/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import type { Graphics } from "../render/graphics";
import type { ImageSource } from "../render/image-source";
import type { Paint } from "../render/paint";
import { Shape, Transform } from "../world/builtins";
import type { Entity } from "../world/entity";
import { registerRef } from "../world/registry";
import type { World } from "../world/world";
import { hangingPoints } from "./hanging";
import { installSoft, Soft, type SoftAttachment, SoftKind } from "./soft";

/**
 * Where a rope or a chain ends: a point of the world, a body (held at its position), or a point of a body (`anchor`
 * in world coordinates, as the anchors of the joints: it moves with the body from there).
 */
export type SoftEnd = Vec2Like | Entity | { body: Entity | number; anchor: Vec2Like };

/** Which ends made on a point of the world are pinned there (an end on a body is always held by it). */
export type EndPin = "both" | "from" | "to" | "none";

/** Settings shared by {@link createRope} and {@link createCloth}. */
export interface SoftOptions {
    /** Total mass, spread over the points. Default: 0.001 per square unit of a rope, 0.0002 of a cloth. */
    mass?: number;
    /** Substeps per step (default 10): more, and long ropes and heavy loads stretch less. */
    iterations?: number;
    /** Of the links, units / force: 0 (default) does not stretch; 1e-4 gives a little. */
    compliance?: number;
    /**
     * Of the bending (and of the shearing of a cloth): 0 is stiff, larger gives way more.
     * Default 0.05 for a rope, 1 for a cloth.
     */
    bendCompliance?: number;
    /** Velocity lost per second. Default 0.1. */
    damping?: number;
    /** Against the colliders (geometric mean with the body's). Default 0.5. */
    friction?: number;
    /** Radius of each point against the colliders. Default half the thickness of a rope, a quarter of the spacing of a cloth. */
    radius?: number;
    /** Default 1. */
    gravityScale?: number;
    /** Velocity of the air, units/s. Default none. */
    wind?: Vec2Like;
    /** Per second: how fast the points take the velocity of the air. Default 0.5. */
    drag?: number;
    /** 0 to 1: how much the wind varies (gusts, waves). Default 0. */
    turbulence?: number;
    /** `false`: the points go through the colliders; or the collision categories, as a collider's. Default layer 1, all. */
    collide?: boolean | { layer?: number; mask?: number };
    /** Drawing order, as `spawn`. Default 0. */
    layer?: number;
    /** 0–1. */
    alpha?: number;
}

export interface RopeOptions extends SoftOptions {
    from: SoftEnd;
    to: SoftEnd;
    /** Number of links. Default: one per 12 units of length, 2 at least. */
    segments?: number;
    /** Length along the rope. Default the distance between its ends (taut); longer, it hangs on a catenary. */
    length?: number;
    /** Ends on points of the world pinned there. Default "both". */
    pin?: EndPin;
    /** Width of the line drawn, units. Default 3. */
    thickness?: number;
    /** The line drawn. Default white. */
    stroke?: Paint;
}

export interface ClothOptions extends SoftOptions {
    /** The middle of the cloth. */
    x?: number;
    y?: number;
    /** Points across and down (2 at least). Default 10 × 10. */
    columns?: number;
    rows?: number;
    /** Distance between two neighbouring points. Default 10. */
    spacing?: number;
    /**
     * Points pinned where they are: a side, the two top corners, the four corners, none, or their numbers (row by row
     * from the top left: `row × columns + column`). Default "top".
     */
    pin?: "top" | "bottom" | "left" | "right" | "top-corners" | "corners" | "none" | readonly number[];
    /** Points held by bodies (a cape on a character), at `anchor` (a point of the world; default where the point is). */
    attach?: readonly { point: number; body: Entity | number; anchor?: Vec2Like }[];
    /** The fill of its triangles. Default white, unless `image` is given. */
    fill?: Paint;
    /** The picture stretched over it, its top on the top row. */
    image?: ImageSource;
    /** Its outline. Default none. */
    stroke?: Paint;
    lineWidth?: number;
}

/** The key under which the drawing of the soft bodies is named: a save writes `Shape.draw` by this name. */
const DRAW_KEY = "physics/soft";

/** What the drawing of a soft body keeps from frame to frame. */
interface DrawCache {
    vertices: Float64Array;
    indices: Uint16Array | Uint32Array | null;
    uvs: Float32Array | null;
    border: Float64Array | null;
}

const caches = new WeakMap<Float64Array, DrawCache>();

function cacheOf(world: World, e: number, positions: Float64Array): DrawCache {
    let cache = caches.get(positions);

    if (cache && cache.vertices.length === positions.length) {
        return cache;
    }

    const s = world.fields(Soft);
    cache = { vertices: new Float64Array(positions.length), indices: null, uvs: null, border: null };

    if (s.kind[e] === SoftKind.Cloth) {
        const columns = s.columns[e] as number;
        const rows = s.rows[e] as number;
        const cells = (columns - 1) * (rows - 1);
        const indices = positions.length / 2 > 65535 ? new Uint32Array(cells * 6) : new Uint16Array(cells * 6);
        const uvs = new Float32Array(positions.length);
        let k = 0;

        for (let row = 0; row < rows; row++) {
            for (let column = 0; column < columns; column++) {
                const i = row * columns + column;
                uvs[i * 2] = column / (columns - 1);
                uvs[i * 2 + 1] = row / (rows - 1);

                if (row < rows - 1 && column < columns - 1) {
                    indices[k++] = i;
                    indices[k++] = i + 1;
                    indices[k++] = i + columns;
                    indices[k++] = i + 1;
                    indices[k++] = i + columns + 1;
                    indices[k++] = i + columns;
                }
            }
        }

        cache.indices = indices;
        cache.uvs = uvs;
        cache.border = new Float64Array((2 * (columns + rows) - 4) * 2);
    }

    caches.set(positions, cache);
    return cache;
}

/** The outline of a cloth, point after point around it (clockwise from the top left). */
function writeBorder(vertices: Float64Array, columns: number, rows: number, out: Float64Array): void {
    let k = 0;

    const add = (i: number): void => {
        out[k++] = vertices[i * 2] as number;
        out[k++] = vertices[i * 2 + 1] as number;
    };

    for (let column = 0; column < columns; column++) {
        add(column);
    }

    for (let row = 1; row < rows; row++) {
        add(row * columns + columns - 1);
    }

    for (let column = columns - 2; column >= 0; column--) {
        add((rows - 1) * columns + column);
    }

    for (let row = rows - 2; row > 0; row--) {
        add(row * columns);
    }
}

/**
 * The `Shape.draw` of a soft body: its points, between the last two steps, in the space of the world (the transform
 * the World drew the entity with undone). A rope: a line of the stroke; a cloth: a mesh of the fill or the picture.
 */
function drawSoft(g: Graphics, entity: Entity, alpha: number): void {
    const world = entity.world;
    const e = entity.index;

    if (!world.has(e, Soft)) {
        return;
    }

    const s = world.fields(Soft);
    const positions = s.positions[e];

    if (!positions) {
        return;
    }

    const previous = s.previous[e] ?? positions;
    const cache = cacheOf(world, e, positions);
    const vertices = cache.vertices;
    const smooth = previous.length === positions.length;

    for (let i = 0; i < positions.length; i++) {
        const now = positions[i] as number;
        const before = smooth ? (previous[i] as number) : now;
        vertices[i] = before + (now - before) * alpha;
    }

    const t = world.fields(Transform);
    const px = t.prevX[e] as number;
    const py = t.prevY[e] as number;
    const pr = t.prevRotation[e] as number;
    const x = px + ((t.x[e] as number) - px) * alpha;
    const y = py + ((t.y[e] as number) - py) * alpha;
    const angle = pr + ((t.rotation[e] as number) - pr) * alpha;
    g.rotate(-angle).translate(-x, -y);
    const shape = world.fields(Shape);
    const fill = shape.fill[e];
    const stroke = shape.stroke[e];
    const lineWidth = shape.lineWidth[e] as number;

    if (s.kind[e] === SoftKind.Rope) {
        if (stroke !== undefined) {
            g.noFill().stroke(stroke).strokeWeight(lineWidth).lineCap("round").lineJoin("round").polyline(vertices);
        }

        return;
    }

    const image = s.image[e];
    const indices = cache.indices as Uint16Array | Uint32Array;

    if (image !== undefined) {
        g.mesh({ vertices, indices, uvs: cache.uvs as Float32Array, image });
    } else if (fill !== undefined) {
        g.noStroke().fill(fill).mesh({ vertices, indices });
    }

    if (stroke !== undefined && cache.border) {
        writeBorder(vertices, s.columns[e] as number, s.rows[e] as number, cache.border);
        g.noFill().stroke(stroke).strokeWeight(lineWidth).lineJoin("round").polygon(cache.border);
    }
}

registerRef(DRAW_KEY, drawSoft);

/** Whether an end is an entity (its facade), without importing the class. */
function isEntity(end: unknown): end is Entity {
    return typeof end === "object" && end !== null && "index" in end && "generation" in end && "world" in end;
}

/** A rope or a cloth made by {@link createRope} or {@link createCloth}: its points and its settings. */
export class SoftBody {
    public readonly world: World;
    /** The entity that carries the `Soft` component and draws it. */
    public readonly entity: Entity;
    readonly #index: number;
    readonly #wind: Vec2Like = { x: 0, y: 0 };
    readonly #point: Vec2Like = { x: 0, y: 0 };

    /** Wraps an entity that has a `Soft` (after a load, say): its system is added to the World if it has none. */
    public constructor(world: World, entity: Entity | number) {
        const index = typeof entity === "number" ? entity : entity.index;

        if (!world.has(index, Soft)) {
            throw new Error(`SoftBody: entity ${index} has no Soft component`);
        }

        this.world = world;
        this.entity = world.entity(index);
        this.#index = index;
        installSoft(world);
    }

    /** "rope" or "cloth". */
    public get kind(): "rope" | "cloth" {
        return this.world.fields(Soft).kind[this.#index] === SoftKind.Cloth ? "cloth" : "rope";
    }

    /** Number of points. */
    public get count(): number {
        return (this.#positions().length / 2) | 0;
    }

    /** Points across (all of them for a rope). */
    public get columns(): number {
        return this.world.fields(Soft).columns[this.#index] as number;
    }

    /** Points down (1 for a rope). */
    public get rows(): number {
        return this.world.fields(Soft).rows[this.#index] as number;
    }

    /** Velocity of the air, units/s (a reused object: set `wind` to change it). */
    public get wind(): Vec2Like {
        const s = this.world.fields(Soft);
        this.#wind.x = s.windX[this.#index] as number;
        this.#wind.y = s.windY[this.#index] as number;
        return this.#wind;
    }

    public set wind(value: Vec2Like) {
        this.world.set(this.#index, Soft, { windX: value.x, windY: value.y });
    }

    /** Where point i is, in the world (a reused object unless `out` is given). */
    public point(i: number, out: Vec2Like = this.#point): Vec2Like {
        const positions = this.#positions();
        out.x = positions[i * 2] as number;
        out.y = positions[i * 2 + 1] as number;
        return out;
    }

    /** Pins point i where it is, or moves it to `at` and pins it there (move a pinned point to drag the cloth). */
    public pin(i: number, at?: Vec2Like): this {
        const s = this.world.fields(Soft);
        const positions = this.#positions();
        (s.invMass[this.#index] as Float64Array)[i] = 0;

        if (at) {
            positions[i * 2] = at.x;
            positions[i * 2 + 1] = at.y;
        }

        const velocities = s.velocities[this.#index] as Float64Array;
        velocities[i * 2] = 0;
        velocities[i * 2 + 1] = 0;
        return this;
    }

    /** Lets point i go: it falls with its mass. */
    public unpin(i: number): this {
        const s = this.world.fields(Soft);
        const mass = s.pointMass[this.#index] as number;
        (s.invMass[this.#index] as Float64Array)[i] = mass > 0 ? 1 / mass : 0;
        return this;
    }

    /** Whether point i is pinned. */
    public pinned(i: number): boolean {
        return (this.world.fields(Soft).invMass[this.#index] as Float64Array)[i] === 0;
    }

    /** Holds point i by a body, at `anchor` (a point of the world; default where the point is now). */
    public attach(i: number, body: Entity | number, anchor?: Vec2Like): this {
        const world = this.world;
        const holder = typeof body === "number" ? world.entity(body) : body;
        const at = anchor ?? this.point(i, { x: 0, y: 0 });
        const t = world.fields(Transform);
        const rotation = t.rotation[holder.index] as number;
        const dx = at.x - (t.x[holder.index] as number);
        const dy = at.y - (t.y[holder.index] as number);
        const cos = Math.cos(rotation);
        const sin = Math.sin(rotation);
        const attachment: SoftAttachment = { point: i, body: holder, x: dx * cos + dy * sin, y: dy * cos - dx * sin };
        const s = world.fields(Soft);
        const list = s.attachments[this.#index] ?? [];
        list.push(attachment);
        s.attachments[this.#index] = list;
        return this;
    }

    /** Lets point i go from the bodies that held it. */
    public detach(i: number): this {
        const list = this.world.fields(Soft).attachments[this.#index];

        if (list) {
            const kept = list.filter((attachment: SoftAttachment): boolean => attachment.point !== i);
            list.length = 0;
            list.push(...kept);
        }

        return this;
    }

    /** Moves every point (and the way they were going) by (dx, dy): a teleport. */
    public translate(dx: number, dy: number): this {
        const s = this.world.fields(Soft);
        const positions = this.#positions();
        const previous = s.previous[this.#index];

        for (let i = 0; i < positions.length; i += 2) {
            positions[i] = (positions[i] as number) + dx;
            positions[i + 1] = (positions[i + 1] as number) + dy;

            if (previous && previous.length === positions.length) {
                previous[i] = (previous[i] as number) + dx;
                previous[i + 1] = (previous[i + 1] as number) + dy;
            }
        }

        return this;
    }

    /** Destroys the entity. */
    public destroy(): void {
        if (this.entity.alive) {
            this.entity.destroy();
        }
    }

    #positions(): Float64Array {
        return this.world.fields(Soft).positions[this.#index] as Float64Array;
    }
}

/** An end of a rope or a chain: where it is, and the body that holds it (null on a point of the world). */
export interface ResolvedEnd {
    x: number;
    y: number;
    body: Entity | null;
}

/** @internal Where an end is, and what holds it. */
export function resolveEnd(world: World, end: SoftEnd): ResolvedEnd {
    if (isEntity(end)) {
        return { x: end.x, y: end.y, body: end };
    }

    if ("body" in end) {
        const body = typeof end.body === "number" ? world.entity(end.body) : end.body;
        return { x: end.anchor.x, y: end.anchor.y, body };
    }

    return { x: end.x, y: end.y, body: null };
}

/** The collision settings of the options: [layer, mask]. */
function collisionOf(collide: SoftOptions["collide"]): [number, number] {
    if (collide === false) {
        return [0, 0];
    }

    if (collide === true || collide === undefined) {
        return [1, 0xffffffff];
    }

    return [collide.layer ?? 1, collide.mask ?? 0xffffffff];
}

/** The entity of a soft body, with its component; its system added. */
function spawnSoft(
    world: World,
    options: SoftOptions,
    values: Partial<Record<string, unknown>>,
    paint: { fill?: Paint | undefined; stroke?: Paint | undefined; lineWidth: number },
    x: number,
    y: number,
): SoftBody {
    const [layer, mask] = collisionOf(options.collide);
    const entity = world.spawn({
        x,
        y,
        layer: options.layer ?? 0,
        alpha: options.alpha ?? 1,
        fill: paint.fill ?? null,
        stroke: paint.stroke ?? null,
        lineWidth: paint.lineWidth,
        onDraw: drawSoft,
    });
    const positions = values.positions as Float64Array;
    world.add(entity.index, Soft, {
        ...(values as object),
        previous: positions.slice(),
        velocities: new Float64Array(positions.length),
        iterations: Math.max(1, Math.min(255, Math.round(options.iterations ?? 10))),
        compliance: options.compliance ?? 0,
        damping: options.damping ?? 0.1,
        friction: options.friction ?? 0.5,
        gravityScale: options.gravityScale ?? 1,
        windX: options.wind?.x ?? 0,
        windY: options.wind?.y ?? 0,
        drag: options.drag ?? 0.5,
        turbulence: options.turbulence ?? 0,
        layer,
        mask,
    });
    return new SoftBody(world, entity);
}

/** 1 / mass of each of `count` points of `mass` in all. */
function inverseMasses(count: number, mass: number): Float64Array {
    const invMass = new Float64Array(count);
    invMass.fill(mass > 0 ? count / mass : 0);
    return invMass;
}

/**
 * A soft rope (XPBD), one entity: a line of points kept at their distance, bending a little, pushed by the colliders
 * and pulling the bodies it hangs from. Its ends go on points of the world (pinned, unless `pin` says otherwise) or on
 * bodies (held by them). It works under any engine (the `PhysicsEngine` interface and the collider geometry only).
 * ```js
 * const cable = createRope(world, { from: lamp, to: { x: 0, y: 220 }, length: 140, stroke: "#d6e6f5" });
 * ```
 */
export function createRope(world: World, options: RopeOptions): SoftBody {
    const from = resolveEnd(world, options.from);
    const to = resolveEnd(world, options.to);
    const chord = Math.hypot(to.x - from.x, to.y - from.y);
    const length = Math.max(options.length ?? chord, 1e-3);
    const segments = Math.max(1, Math.round(options.segments ?? Math.max(2, length / 12)));
    const count = segments + 1;
    const thickness = options.thickness ?? 3;
    const gravity = world.physics?.gravity ?? { x: 0, y: -1 };
    const positions = hangingPoints(from, to, length, segments, gravity, new Float64Array(count * 2));
    const mass = options.mass ?? 0.001 * length * thickness;
    const invMass = inverseMasses(count, mass);
    const pin = options.pin ?? "both";

    if (!from.body && (pin === "both" || pin === "from")) {
        invMass[0] = 0;
    }

    if (!to.body && (pin === "both" || pin === "to")) {
        invMass[segments] = 0;
    }

    // a link between neighbours, then a bending link over each point
    const linkCount = segments + Math.max(segments - 1, 0);
    const links = new Int32Array(linkCount * 2);
    const rest = new Float64Array(linkCount);
    const step = length / segments;

    for (let k = 0; k < segments; k++) {
        links[k * 2] = k;
        links[k * 2 + 1] = k + 1;
        rest[k] = step;
    }

    for (let k = 0; k < segments - 1; k++) {
        const at = segments + k;
        links[at * 2] = k;
        links[at * 2 + 1] = k + 2;
        rest[at] = 2 * step;
    }

    const soft = spawnSoft(
        world,
        options,
        {
            kind: SoftKind.Rope,
            columns: count,
            rows: 1,
            bendCompliance: options.bendCompliance ?? 0.05,
            radius: options.radius ?? thickness / 2,
            pointMass: mass / count,
            bendStart: segments,
            positions,
            invMass,
            links,
            rest,
        },
        { stroke: options.stroke ?? "#ffffff", lineWidth: thickness },
        (from.x + to.x) / 2,
        (from.y + to.y) / 2,
    );

    if (from.body) {
        soft.attach(0, from.body, from);
    }

    if (to.body) {
        soft.attach(segments, to.body, to);
    }

    return soft;
}

/** The numbers of the points pinned by the `pin` option of a cloth. */
function clothPins(pin: ClothOptions["pin"], columns: number, rows: number): number[] {
    if (Array.isArray(pin)) {
        return [...pin];
    }

    const last = columns * rows - 1;
    const pins: number[] = [];

    switch (pin) {
        case "none":
            return pins;
        case "bottom":
            for (let column = 0; column < columns; column++) {
                pins.push((rows - 1) * columns + column);
            }

            return pins;
        case "left":
        case "right":
            for (let row = 0; row < rows; row++) {
                pins.push(row * columns + (pin === "left" ? 0 : columns - 1));
            }

            return pins;
        case "top-corners":
            return [0, columns - 1];
        case "corners":
            return [0, columns - 1, last - columns + 1, last];
        default:
            for (let column = 0; column < columns; column++) {
                pins.push(column);
            }

            return pins;
    }
}

/**
 * A soft cloth (XPBD), one entity: a grid of `columns` × `rows` points, with stretching, shearing and bending links,
 * pushed by the colliders, blown by the wind. Pin a side (`pin: "top"`), or hold points by bodies (`attach`). Row 0
 * is the top (Y up). Drawn as a mesh of its fill, or of a picture (`image`).
 * ```js
 * const flag = createCloth(world, { x: 0, y: 120, columns: 20, rows: 12, spacing: 6, pin: "left", fill: "#e63946" });
 * flag.wind = { x: 300, y: 0 };
 * ```
 */
export function createCloth(world: World, options: ClothOptions = {}): SoftBody {
    const columns = Math.max(2, Math.round(options.columns ?? 10));
    const rows = Math.max(2, Math.round(options.rows ?? 10));
    const spacing = options.spacing ?? 10;
    const width = (columns - 1) * spacing;
    const height = (rows - 1) * spacing;
    const cx = options.x ?? 0;
    const cy = options.y ?? 0;
    const count = columns * rows;
    const positions = new Float64Array(count * 2);

    for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
            const i = row * columns + column;
            positions[i * 2] = cx - width / 2 + column * spacing;
            positions[i * 2 + 1] = cy + height / 2 - row * spacing;
        }
    }

    const mass = options.mass ?? 0.0002 * Math.max(width, spacing) * Math.max(height, spacing);
    const invMass = inverseMasses(count, mass);

    for (const i of clothPins(options.pin ?? "top", columns, rows)) {
        if (i >= 0 && i < count) {
            invMass[i] = 0;
        }
    }

    // stretching (across, down), then shearing (both diagonals) and bending (over a point, across and down): only the
    // first resist with `compliance`, a cloth gives way to the others (`bendCompliance`), else held by one side it
    // would stand out like a board
    const pairs: number[] = [];
    const lengths: number[] = [];
    const diagonal = spacing * Math.SQRT2;

    const link = (i: number, j: number, length: number): void => {
        pairs.push(i, j);
        lengths.push(length);
    };

    for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
            const i = row * columns + column;

            if (column < columns - 1) {
                link(i, i + 1, spacing);
            }

            if (row < rows - 1) {
                link(i, i + columns, spacing);
            }
        }
    }

    const bendStart = lengths.length;

    for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
            const i = row * columns + column;

            if (column < columns - 1 && row < rows - 1) {
                link(i, i + columns + 1, diagonal);
                link(i + 1, i + columns, diagonal);
            }

            if (column < columns - 2) {
                link(i, i + 2, 2 * spacing);
            }

            if (row < rows - 2) {
                link(i, i + 2 * columns, 2 * spacing);
            }
        }
    }

    const fill = options.fill ?? (options.image ? undefined : "#ffffff");
    const soft = spawnSoft(
        world,
        options,
        {
            kind: SoftKind.Cloth,
            columns,
            rows,
            bendCompliance: options.bendCompliance ?? 1,
            radius: options.radius ?? Math.max(spacing / 4, 1),
            pointMass: mass / count,
            bendStart,
            positions,
            invMass,
            links: Int32Array.from(pairs),
            rest: Float64Array.from(lengths),
            ...(options.image ? { image: options.image } : {}),
        },
        { fill, stroke: options.stroke, lineWidth: options.lineWidth ?? 1 },
        cx,
        cy,
    );

    for (const held of options.attach ?? []) {
        soft.attach(held.point, held.body, held.anchor);
    }

    return soft;
}

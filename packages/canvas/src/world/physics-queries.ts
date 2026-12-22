/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * @internal The queries of a physics engine (points, areas, shapes, rays, casts, closest points), by the collider
 * geometry: the candidates come from two dynamic AABB trees (`ColliderTree`: still and moving colliders, a leaf per
 * segment of a chain), then each one is tested exactly, in the order of the colliders: the results are those of a pass
 * over all of them, the same from run to run. A chain is tested segment by segment, and stops rays and casts from its
 * solid side only; a `OneWay` collider too, by the rule of the engines (option `oneWay`).
 */
import type { RectLike } from "../core/geometry/rect";
import { Rect } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import type { AabbTree } from "../core/spatial/aabb-tree";
import { Body, BodyType, Collider } from "./builtins";
import {
    type CastResult,
    type ConvexOutline,
    castShape,
    chainSegment,
    closestPointOnShape,
    colliderOutline,
    createOutline,
    type DistanceResult,
    outlineAabb,
    outlineContains,
    raycastShape,
    type ShapeProjection,
    type ShapeRayHit,
    shapeDistance,
    shapeOutline,
} from "./collider-geometry";
import { ColliderTree, itemEntity, itemPart } from "./collider-tree";
import type { Columns } from "./component";
import type { Entity } from "./entity";
import { type ColliderFrame, colliderBody } from "./mass";
import type {
    BodyTypeName,
    ClosestPointOptions,
    Placement,
    PointProjection,
    QueryFilter,
    RaycastHit,
    RaycastOptions,
    ShapeGeometry,
} from "./physics-engine";
import { oneWayAllows, oneWayOf } from "./physics-shared";
import type { Query } from "./query";
import type { World } from "./world";

const TYPES: Record<BodyTypeName, number> = {
    static: BodyType.Static,
    dynamic: BodyType.Dynamic,
    kinematic: BodyType.Kinematic,
};

/** A candidate's sort key: `position in the colliders × KEYS + part + 1`, so that a sort puts them in their order. */
const KEYS = 2 ** 20;

/** A raycast or cast hit found by a pass, by collider slot. */
interface Found {
    index: number;
    fraction: number;
    x: number;
    y: number;
    normalX: number;
    normalY: number;
}

/**
 * The queries over the colliders of `colliders` (its entities must have `Transform` and `Collider`; those that no
 * body carries are left out). They see the colliders where the last step left them (and those spawned, destroyed or
 * changed through the world since); an engine calls `touch()` after it moved them.
 */
export class ColliderQueries {
    readonly #world: World;
    readonly #colliders: Query;
    readonly #tree: ColliderTree;
    /** Whether the tree is this object's own (destroyed with it), or the engine's. */
    readonly #own: boolean;
    readonly #outline = createOutline();
    readonly #query = createOutline();
    readonly #box = new Rect();
    readonly #queryBox = new Rect();
    readonly #hit: ShapeRayHit = { fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 };
    readonly #cast: CastResult = { fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 };
    readonly #distance: DistanceResult = { distance: 0, ax: 0, ay: 0, bx: 0, by: 0, normalX: 0, normalY: 0 };
    readonly #projection: ShapeProjection = { x: 0, y: 0, distance: 0, inside: false };
    readonly #excluded = new Set<number>();
    /** The one entity excluded, when the filter gives a single one (-1: none). */
    #single = -1;
    readonly #c: Columns<typeof Collider.schema>;
    readonly #frame: ColliderFrame = { x: 0, y: 0, rotation: 0 };
    /** The nearest hit of the current raycast or cast, and the hit of a pass. */
    readonly #best: Found = { index: -1, fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 };
    readonly #found: Found = { index: 0, fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 };
    readonly #segment = createOutline();
    readonly #point = createOutline();
    readonly #oneWay = { normalX: 0, normalY: 1, margin: 0 };
    /** Whether `OneWay` colliders stop rays and casts from one side only (the engine has `features.oneWay`). */
    readonly #oneWayRule: boolean;
    /** The candidates of the current query, as sort keys, and the segments of the current chain. */
    #keys: Float64Array = new Float64Array(64);
    #count = 0;
    readonly #parts: number[] = [];
    /** The filter of the current query. */
    #mask = 0;
    #sensors = false;
    #types: number[] | null = null;
    #predicate: ((collider: Entity) => boolean) | undefined;
    readonly #collect = (proxy: number): void => this.#gather(proxy);
    #from: AabbTree<number> | null = null;
    /** The colliders in their order, read once per query (a read closes the gaps of the query). */
    #list: Uint32Array = new Uint32Array(0);

    public constructor(world: World, colliders: Query, oneWay = false, tree?: ColliderTree) {
        this.#world = world;
        this.#colliders = colliders;
        this.#oneWayRule = oneWay;
        this.#c = world.fields(Collider);
        this.#own = tree === undefined;
        this.#tree = tree ?? new ColliderTree(world, colliders);
    }

    /** The colliders moved (an engine step): their boxes are checked again before the next query. */
    public touch(): void {
        this.#tree.touch();
    }

    /** Stops following the colliders (its own tree only). */
    public destroy(): void {
        if (this.#own) {
            this.#tree.destroy();
        }
    }

    public entitiesAt(x: number, y: number, out: Entity[] = [], filter: QueryFilter = {}): Entity[] {
        const point = { x, y };
        this.#start(filter);
        this.#queryBox.set(x, y, 0, 0);

        this.#each(this.#queryBox, (e: number, outline: ConvexOutline) => {
            const box = outlineAabb(outline, this.#box);

            if (box.contains(point) && outlineContains(outline, x, y)) {
                out.push(this.#world.entity(e));
            }
        });

        return out;
    }

    public entitiesIn(area: RectLike, out: Entity[] = [], filter: QueryFilter = {}): Entity[] {
        const shape: ShapeGeometry = { type: "box", width: area.width, height: area.height };
        const at = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
        return this.overlap(shape, at, out, filter);
    }

    public overlap(shape: ShapeGeometry, at: Placement, out: Entity[] = [], filter: QueryFilter = {}): Entity[] {
        const query = shapeOutline(shape, at, this.#query);
        const queryBox = outlineAabb(query, this.#queryBox);
        this.#start(filter);

        this.#each(queryBox, (e: number, outline: ConvexOutline) => {
            if (!outlineAabb(outline, this.#box).intersects(queryBox)) {
                return;
            }

            if (this.#overlaps(query, outline)) {
                out.push(this.#world.entity(e));
            }
        });

        return out;
    }

    /** Whether a query outline overlaps a collider's: any candidate segment of a chain. */
    #overlaps(query: ConvexOutline, outline: ConvexOutline): boolean {
        if (!outline.chain) {
            return shapeDistance(query, outline, this.#distance) <= 0;
        }

        for (const i of this.#parts) {
            if (shapeDistance(query, chainSegment(outline, i, this.#segment), this.#distance) <= 0) {
                return true;
            }
        }

        return false;
    }

    /**
     * Whether a ray or a cast moving by (dx, dy) may stop on a `OneWay` collider (`platform`: its outline, or one
     * segment of it): met from its solid side, moving against its normal, and not started beyond its margin (the rule
     * of the engines, on `start`: the query shape where it starts). Always true for the other colliders.
     */
    #oneWayLets(
        e: number,
        platform: ConvexOutline,
        start: ConvexOutline,
        dx: number,
        dy: number,
        rule: boolean,
    ): boolean {
        const one = this.#oneWay;

        if (!rule || !oneWayOf(this.#world, e, one)) {
            return true;
        }

        if (dx * one.normalX + dy * one.normalY >= 0) {
            return false;
        }

        return oneWayAllows(platform, one.normalX, one.normalY, start, one.margin);
    }

    public raycast(from: Vec2Like, to: Vec2Like, options: RaycastOptions = {}, out?: RaycastHit): RaycastHit | null {
        const best = this.#best;
        best.index = -1;

        this.#ray(from, to, options, (found: Found) => {
            if (best.index < 0 || found.fraction < best.fraction) {
                Object.assign(best, found);
            }
        });

        if (best.index < 0) {
            return null;
        }

        return this.#result(best, from, to, out);
    }

    public raycastAll(
        from: Vec2Like,
        to: Vec2Like,
        options: RaycastOptions = {},
        out: RaycastHit[] = [],
    ): RaycastHit[] {
        const hits: Found[] = [];

        this.#ray(from, to, options, (found: Found) => {
            hits.push({ ...found });
        });

        hits.sort((a: Found, b: Found) => a.fraction - b.fraction);

        for (const hit of hits) {
            out.push(this.#result(hit, from, to));
        }

        return out;
    }

    public shapeCast(
        shape: ShapeGeometry,
        at: Placement,
        to: Vec2Like,
        options: RaycastOptions = {},
        out?: RaycastHit,
    ): RaycastHit | null {
        const query = shapeOutline(shape, at, this.#query);
        const dx = to.x - at.x;
        const dy = to.y - at.y;
        // the box swept by the shape
        const start = outlineAabb(query, this.#queryBox);
        const halfWidth = start.width / 2;
        const halfHeight = start.height / 2;
        const centerX = start.x + halfWidth;
        const centerY = start.y + halfHeight;
        const minX = Math.min(start.x, start.x + dx);
        const minY = Math.min(start.y, start.y + dy);
        const sweptWidth = start.width + Math.abs(dx);
        const sweptHeight = start.height + Math.abs(dy);
        const swept = start.set(minX, minY, sweptWidth, sweptHeight);
        const best = this.#best;
        best.index = -1;
        const rule = this.#oneWayRule && options.oneWay !== false;

        const keep = (e: number, platform: ConvexOutline): void => {
            const cast = this.#cast;

            if (!castShape(query, dx, dy, platform, cast) || !this.#oneWayLets(e, platform, query, dx, dy, rule)) {
                return;
            }

            if (best.index < 0 || cast.fraction < best.fraction) {
                best.index = e;
                best.fraction = cast.fraction;
                best.x = cast.x;
                best.y = cast.y;
                best.normalX = cast.normalX;
                best.normalY = cast.normalY;
            }
        };

        this.#start(options);
        const center = { x: centerX, y: centerY };
        const end = { x: centerX + dx, y: centerY + dy };

        this.#cross(center, end, halfWidth, halfHeight, (e: number, outline: ConvexOutline) => {
            if (!outlineAabb(outline, this.#box).intersects(swept)) {
                return;
            }

            if (!outline.chain) {
                keep(e, outline);
                return;
            }

            // a chain: its segments whose solid side faces the start of the shape, when it moves against them
            for (const i of this.#parts) {
                const segment = chainSegment(outline, i, this.#segment);
                const p = segment.points;
                const ex = (p[2] as number) - (p[0] as number);
                const ey = (p[3] as number) - (p[1] as number);
                // the left of a→b: (-ey, ex)
                const offset = ex * (at.y - (p[1] as number)) - ey * (at.x - (p[0] as number));
                const toward = ex * dy - ey * dx;

                if (offset > 0 && toward < 0) {
                    keep(e, segment);
                }
            }
        });

        if (best.index < 0) {
            return null;
        }

        return this.#result(best, at, to, out);
    }

    public closestPoint(
        x: number,
        y: number,
        options: ClosestPointOptions = {},
        out?: PointProjection,
    ): PointProjection | null {
        const limit = options.maxDistance ?? Infinity;
        const tree = this.#tree;
        // the best by distance, then by the order of the colliders and of the segments of a chain
        let bestDistance = Infinity;
        let bestKey = Infinity;
        let bestIndex = -1;
        let bestX = 0;
        let bestY = 0;
        let bestInside = false;
        // a chain meets the filter once, whatever the segments of it found
        const passed = new Map<number, boolean>();
        this.#start(options);
        tree.refresh();
        this.#list = this.#colliders.entities;

        const visit = (from: AabbTree<number>, proxy: number): number => {
            const item = from.item(proxy);
            const e = itemEntity(item);
            const part = itemPart(item);
            let passes = passed.get(e);

            if (passes === undefined) {
                passes = this.#passes(e);
                passed.set(e, passes);
            }

            if (!passes) {
                return Math.min(bestDistance, limit);
            }

            const outline = this.#outlineOf(e);
            const shape = part < 0 ? outline : chainSegment(outline, part, this.#segment);
            const projection = closestPointOnShape(shape, x, y, this.#projection);
            const key = this.#colliders.position(e) * KEYS + part + 1;
            const better =
                projection.distance < bestDistance || (projection.distance === bestDistance && key < bestKey);

            if (projection.distance <= limit && better) {
                bestDistance = projection.distance;
                bestKey = key;
                bestIndex = e;
                bestX = projection.x;
                bestY = projection.y;
                bestInside = projection.inside;
            }

            return Math.min(bestDistance, limit);
        };

        tree.still.nearest(x, y, (proxy: number): number => visit(tree.still, proxy), limit);
        tree.moving.nearest(x, y, (proxy: number): number => visit(tree.moving, proxy), Math.min(bestDistance, limit));

        if (bestIndex < 0) {
            return null;
        }

        const entity = this.#world.entity(bestIndex);
        const body = this.#bodyEntity(bestIndex);
        const result = out ?? { entity, body, x: 0, y: 0, distance: 0, inside: false };
        result.entity = entity;
        result.body = body;
        result.x = bestX;
        result.y = bestY;
        result.distance = bestDistance;
        result.inside = bestInside;
        return result;
    }

    /** Every ray hit, unsorted. */
    #ray(from: Vec2Like, to: Vec2Like, options: RaycastOptions, visit: (found: Found) => void): void {
        const solid = options.solid ?? true;
        const rule = this.#oneWayRule && options.oneWay !== false;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const start = reserveOne(this.#point, from.x, from.y);
        const minX = Math.min(from.x, to.x);
        const minY = Math.min(from.y, to.y);
        const width = Math.abs(to.x - from.x);
        const height = Math.abs(to.y - from.y);
        const segmentBox = this.#queryBox.set(minX, minY, width, height);
        const hit = this.#hit;
        const found = this.#found;
        this.#start(options);

        this.#cross(from, to, 0, 0, (e: number, outline: ConvexOutline) => {
            if (!outlineAabb(outline, this.#box).intersects(segmentBox)) {
                return;
            }

            const met = outline.chain
                ? this.#rayChain(outline, from, to, hit)
                : raycastShape(outline, from, to, hit, solid);

            if (met && this.#oneWayLets(e, outline, start, dx, dy, rule)) {
                found.index = e;
                found.fraction = hit.fraction;
                found.x = hit.x;
                found.y = hit.y;
                found.normalX = hit.normalX;
                found.normalY = hit.normalY;
                visit(found);
            }
        });
    }

    /**
     * The nearest of the candidate segments of a chain that a ray meets from their solid side (the left of the way they
     * run; the rest is crossed), as `raycastShape` does with all of them.
     */
    #rayChain(chain: ConvexOutline, from: Vec2Like, to: Vec2Like, out: ShapeRayHit): boolean {
        const side = this.#cast;
        let found = false;
        out.fraction = Infinity;

        for (const i of this.#parts) {
            const segment = chainSegment(chain, i, this.#segment);
            const p = segment.points;
            const ax = p[0] as number;
            const ay = p[1] as number;
            // the start must be on the solid side, the left of a→b (Box2D's one-sided segments)
            const offset = ((p[2] as number) - ax) * (from.y - ay) - ((p[3] as number) - ay) * (from.x - ax);

            if (offset <= 0 || !raycastShape(segment, from, to, side)) {
                continue;
            }

            if (side.fraction < out.fraction) {
                out.fraction = side.fraction;
                out.x = side.x;
                out.y = side.y;
                out.normalX = side.normalX;
                out.normalY = side.normalY;
                found = true;
            }
        }

        return found;
    }

    /** The body that carries a collider, as an entity: itself, or the ancestor of a compound part. */
    #bodyEntity(e: number): Entity {
        const body = colliderBody(this.#world, e, this.#frame);
        return this.#world.entity(body >= 0 ? body : e);
    }

    #result(found: Found, from: Vec2Like, to: Vec2Like, out?: RaycastHit): RaycastHit {
        const entity = this.#world.entity(found.index);
        const body = this.#bodyEntity(found.index);
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        const result = out ?? {
            entity,
            body,
            x: 0,
            y: 0,
            normalX: 0,
            normalY: 0,
            fraction: 0,
            distance: 0,
        };
        result.entity = entity;
        result.body = body;
        result.x = found.x;
        result.y = found.y;
        result.normalX = found.normalX;
        result.normalY = found.normalY;
        result.fraction = found.fraction;
        result.distance = found.fraction * length;
        return result;
    }

    /** Reads the filter of a query. */
    #start(filter: QueryFilter): void {
        this.#mask = filter.mask ?? 0xffffffff;
        this.#sensors = filter.sensors ?? false;
        this.#types = filter.bodies ? filter.bodies.map((name: BodyTypeName) => TYPES[name]) : null;
        this.#predicate = filter.predicate;
        const excluded = this.#excluded;
        const exclude = filter.exclude;
        this.#single = -1;

        if (excluded.size > 0) {
            excluded.clear();
        }

        if (exclude === undefined) {
            return;
        }

        // one entity (a character excluding itself): no set to fill
        if (!Array.isArray(exclude)) {
            this.#single = typeof exclude === "number" ? exclude : (exclude as Entity).index;
            return;
        }

        for (const item of exclude as readonly (Entity | number)[]) {
            excluded.add(typeof item === "number" ? item : item.index);
        }
    }

    /** Whether entity `e` is excluded by the filter of the query. */
    #excludes(e: number): boolean {
        return e === this.#single || this.#excluded.has(e);
    }

    /**
     * Whether collider `e` passes the filter; `predicate` last. A collider is seen when a body carries it (its own, or
     * an ancestor's for a compound part); excluding a body excludes all its colliders.
     */
    #passes(e: number): boolean {
        const world = this.#world;
        const c = world.fields(Collider);

        if (!world.isAlive(e) || this.#excludes(e) || ((c.layer[e] as number) & this.#mask) === 0) {
            return false;
        }

        if (!this.#sensors && c.sensor[e] === 1) {
            return false;
        }

        const body = colliderBody(world, e, this.#frame);

        if (body < 0 || this.#excludes(body)) {
            return false;
        }

        const types = this.#types;

        if (types && !types.includes(world.fields(Body).type[body] as number)) {
            return false;
        }

        return !this.#predicate || this.#predicate(world.entity(e));
    }

    /** The outline of a candidate: the one kept by the tree for a chain, placed now for any other collider. */
    #outlineOf(e: number): ConvexOutline {
        return this.#tree.outline(e) ?? colliderOutline(this.#world, e, this.#outline);
    }

    /** The candidates whose boxes overlap `box`, then `#visit` (`#start` first). */
    #each(box: RectLike, visit: (e: number, outline: ConvexOutline) => void): void {
        const tree = this.#tree;
        tree.refresh();
        this.#list = this.#colliders.entities;
        this.#count = 0;
        this.#from = tree.still;
        tree.still.query(box, this.#collect);
        this.#from = tree.moving;
        tree.moving.query(box, this.#collect);
        this.#visit(visit);
    }

    /** The candidates whose boxes, grown by the half sizes, the segment crosses, then `#visit` (`#start` first). */
    #cross(
        from: Vec2Like,
        to: Vec2Like,
        halfWidth: number,
        halfHeight: number,
        visit: (e: number, outline: ConvexOutline) => void,
    ): void {
        const tree = this.#tree;
        tree.refresh();
        this.#list = this.#colliders.entities;
        this.#count = 0;
        this.#from = tree.still;
        tree.still.raycast(from, to, this.#collect, halfWidth, halfHeight);
        this.#from = tree.moving;
        tree.moving.raycast(from, to, this.#collect, halfWidth, halfHeight);
        this.#visit(visit);
    }

    /** Keeps a leaf of the tree being searched, by its place in the order of the colliders. */
    #gather(proxy: number): void {
        const item = (this.#from as AabbTree<number>).item(proxy);
        const e = itemEntity(item);
        const position = this.#colliders.position(e);
        const c = this.#c;

        // the categories and the sensors, at once: a crowd on a layer of its own is many leaves for nothing
        if (position < 0 || ((c.layer[e] as number) & this.#mask) === 0 || (!this.#sensors && c.sensor[e] === 1)) {
            return;
        }

        if (this.#count === this.#keys.length) {
            const keys = new Float64Array(this.#keys.length * 2);
            keys.set(this.#keys);
            this.#keys = keys;
        }

        this.#keys[this.#count++] = position * KEYS + itemPart(item) + 1;
    }

    /**
     * The candidates in the order of the colliders (as a pass over all of them would meet them), each once with its
     * outline, if it passes the filter; the segments of a chain met are in `#parts`.
     */
    #visit(visit: (e: number, outline: ConvexOutline) => void): void {
        const count = this.#count;
        const keys = this.#keys.subarray(0, count).sort();
        const list = this.#list;
        const parts = this.#parts;
        let i = 0;

        while (i < count) {
            const position = Math.floor((keys[i] as number) / KEYS);
            const e = list[position] as number;
            parts.length = 0;

            // the leaves of the same collider: its segments, in order
            while (i < count && Math.floor((keys[i] as number) / KEYS) === position) {
                const part = (keys[i] as number) - position * KEYS - 1;

                if (part >= 0) {
                    parts.push(part);
                }

                i++;
            }

            if (this.#passes(e)) {
                visit(e, this.#outlineOf(e));
            }
        }
    }
}

/** `out` as an outline of one point (a ray's start). */
function reserveOne(out: ConvexOutline, x: number, y: number): ConvexOutline {
    out.points[0] = x;
    out.points[1] = y;
    out.count = 1;
    out.radius = 0;
    out.chain = 0;
    return out;
}

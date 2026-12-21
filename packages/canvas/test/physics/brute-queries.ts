/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The queries of the physics engines before the AABB trees (7h): a pass over every collider with a rejection by
 * bounding box, kept as the reference the tree queries must match result for result. The queries of a physics engine (points, areas, shapes, rays, casts, closest points), by the collider
 * geometry: a pass over the colliders with a rejection by bounding box, then the exact test. Any engine can use it;
 * the results come in the order of the colliders, the same from run to run. A chain is tested segment by segment, and
 * stops rays and casts from its solid side only; a `OneWay` collider too, by the rule of the engines (option `oneWay`).
 */
import type { RectLike } from "../../src/core/geometry/rect";
import { Rect } from "../../src/core/geometry/rect";
import type { Vec2Like } from "../../src/core/geometry/vec-like";
import { Body, BodyType, Collider } from "../../src/world/builtins";
import {
    type CastResult,
    type ConvexOutline,
    castShape,
    chainSegment,
    chainSegmentCount,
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
} from "../../src/world/collider-geometry";
import type { Entity } from "../../src/world/entity";
import { type ColliderFrame, colliderBody } from "../../src/world/mass";
import type {
    BodyTypeName,
    ClosestPointOptions,
    Placement,
    PointProjection,
    QueryFilter,
    RaycastHit,
    RaycastOptions,
    ShapeGeometry,
} from "../../src/world/physics-engine";
import { oneWayAllows, oneWayOf } from "../../src/world/physics-shared";
import type { Query } from "../../src/world/query";
import type { World } from "../../src/world/world";

const TYPES: Record<BodyTypeName, number> = {
    static: BodyType.Static,
    dynamic: BodyType.Dynamic,
    kinematic: BodyType.Kinematic,
};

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
 * body carries are left out).
 */
export class BruteQueries {
    readonly #world: World;
    readonly #colliders: Query;
    readonly #outline = createOutline();
    readonly #query = createOutline();
    readonly #box = new Rect();
    readonly #queryBox = new Rect();
    readonly #hit: ShapeRayHit = { fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 };
    readonly #cast: CastResult = { fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 };
    readonly #distance: DistanceResult = { distance: 0, ax: 0, ay: 0, bx: 0, by: 0, normalX: 0, normalY: 0 };
    readonly #projection: ShapeProjection = { x: 0, y: 0, distance: 0, inside: false };
    readonly #excluded = new Set<number>();
    readonly #frame: ColliderFrame = { x: 0, y: 0, rotation: 0 };
    /** The nearest hit of the current raycast or cast, and the hit of a pass. */
    readonly #best: Found = { index: -1, fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 };
    readonly #found: Found = { index: 0, fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 };
    readonly #segment = createOutline();
    readonly #point = createOutline();
    readonly #oneWay = { normalX: 0, normalY: 1, margin: 0 };
    /** Whether `OneWay` colliders stop rays and casts from one side only (the engine has `features.oneWay`). */
    readonly #oneWayRule: boolean;

    public constructor(world: World, colliders: Query, oneWay = false) {
        this.#world = world;
        this.#colliders = colliders;
        this.#oneWayRule = oneWay;
    }

    public entitiesAt(x: number, y: number, out: Entity[] = [], filter: QueryFilter = {}): Entity[] {
        const point = { x, y };

        this.#each(filter, e => {
            const outline = colliderOutline(this.#world, e, this.#outline);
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

        this.#each(filter, e => {
            const outline = colliderOutline(this.#world, e, this.#outline);

            if (!outlineAabb(outline, this.#box).intersects(queryBox)) {
                return;
            }

            if (this.#overlaps(query, outline)) {
                out.push(this.#world.entity(e));
            }
        });

        return out;
    }

    /** Whether a query outline overlaps a collider's: any segment of a chain. */
    #overlaps(query: ConvexOutline, outline: ConvexOutline): boolean {
        const segments = chainSegmentCount(outline);

        if (segments === 0) {
            return shapeDistance(query, outline, this.#distance) <= 0;
        }

        for (let i = 0; i < segments; i++) {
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

        hits.sort((a, b) => a.fraction - b.fraction);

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

        this.#each(options, (e: number) => {
            const outline = colliderOutline(this.#world, e, this.#outline);

            if (!outlineAabb(outline, this.#box).intersects(swept)) {
                return;
            }

            const segments = chainSegmentCount(outline);

            if (segments === 0) {
                keep(e, outline);
                return;
            }

            // a chain: its segments whose solid side faces the start of the shape, when it moves against them
            const centerX = at.x;
            const centerY = at.y;

            for (let i = 0; i < segments; i++) {
                const segment = chainSegment(outline, i, this.#segment);
                const p = segment.points;
                const ex = (p[2] as number) - (p[0] as number);
                const ey = (p[3] as number) - (p[1] as number);
                // the left of a→b: (-ey, ex)
                const offset = ex * (centerY - (p[1] as number)) - ey * (centerX - (p[0] as number));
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
        let bestDistance = options.maxDistance ?? Infinity;
        let bestIndex = -1;
        let bestX = 0;
        let bestY = 0;
        let bestInside = false;

        this.#each(options, e => {
            const outline = colliderOutline(this.#world, e, this.#outline);
            const box = outlineAabb(outline, this.#box);
            const gapX = Math.max(box.x - x, 0, x - (box.x + box.width));
            const gapY = Math.max(box.y - y, 0, y - (box.y + box.height));

            if (Math.hypot(gapX, gapY) > bestDistance) {
                return;
            }

            const projection = closestPointOnShape(outline, x, y, this.#projection);

            if (bestIndex < 0 ? projection.distance <= bestDistance : projection.distance < bestDistance) {
                bestDistance = projection.distance;
                bestIndex = e;
                bestX = projection.x;
                bestY = projection.y;
                bestInside = projection.inside;
            }
        });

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

        this.#each(options, e => {
            const outline = colliderOutline(this.#world, e, this.#outline);

            if (!outlineAabb(outline, this.#box).intersects(segmentBox)) {
                return;
            }

            if (raycastShape(outline, from, to, hit, solid) && this.#oneWayLets(e, outline, start, dx, dy, rule)) {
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

    /**
     * The colliders that pass the filter, in order; `predicate` last. A collider is seen when a body carries it (its
     * own, or an ancestor's for a compound part); excluding a body excludes all its colliders.
     */
    #each(filter: QueryFilter, visit: (e: number) => void): void {
        const world = this.#world;
        const c = world.fields(Collider);
        const mask = filter.mask ?? 0xffffffff;
        const sensors = filter.sensors ?? false;
        const types = filter.bodies ? filter.bodies.map(name => TYPES[name]) : null;
        const excluded = this.#excluded;
        excluded.clear();

        if (filter.exclude !== undefined) {
            const list = Array.isArray(filter.exclude) ? filter.exclude : [filter.exclude];

            for (const item of list as readonly (Entity | number)[]) {
                excluded.add(typeof item === "number" ? item : item.index);
            }
        }

        const bodyType = world.fields(Body).type;
        const list = this.#colliders.entities;
        const n = this.#colliders.count;

        for (let i = 0; i < n; i++) {
            const e = list[i] as number;

            if (!world.isAlive(e) || excluded.has(e) || ((c.layer[e] as number) & mask) === 0) {
                continue;
            }

            if (!sensors && c.sensor[e] === 1) {
                continue;
            }

            const body = colliderBody(world, e, this.#frame);

            if (body < 0 || excluded.has(body)) {
                continue;
            }

            if (types && !types.includes(bodyType[body] as number)) {
                continue;
            }

            if (filter.predicate && !filter.predicate(world.entity(e))) {
                continue;
            }

            visit(e);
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

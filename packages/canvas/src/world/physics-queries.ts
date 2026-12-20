/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * @internal The queries of a physics engine (points, areas, shapes, rays, casts, closest points), by the collider
 * geometry: a pass over the colliders with a rejection by bounding box, then the exact test. Any engine can use it;
 * the results come in the order of the colliders, the same from run to run.
 */
import type { RectLike } from "../core/geometry/rect";
import { Rect } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import { Body, BodyType, Collider } from "./builtins";
import {
    type CastResult,
    castShape,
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
import type { Query } from "./query";
import type { World } from "./world";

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
export class ColliderQueries {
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

    public constructor(world: World, colliders: Query) {
        this.#world = world;
        this.#colliders = colliders;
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

            if (shapeDistance(query, outline, this.#distance) <= 0) {
                out.push(this.#world.entity(e));
            }
        });

        return out;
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

        this.#each(options, (e: number) => {
            const outline = colliderOutline(this.#world, e, this.#outline);

            if (!outlineAabb(outline, this.#box).intersects(swept)) {
                return;
            }

            const cast = this.#cast;

            if (!castShape(query, dx, dy, outline, cast)) {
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

            if (raycastShape(outline, from, to, hit, solid)) {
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

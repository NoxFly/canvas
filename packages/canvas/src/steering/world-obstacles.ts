/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * @internal The colliders of a World as obstacles of `avoidObstacles`, by the shared geometry of `/world` only: the
 * outline of each one is read once per step, then every agent casts a ray against them grown by its radius (the
 * swept circle), and is pushed out of those it brushes. A chain is tried segment by segment, from both sides; an agent
 * on the side of its matter (its right) is pushed back out.
 */
import { Rect } from "../core/geometry/rect";
import { Body, BodyType, Collider, Transform } from "../world/builtins";
import {
    type ConvexOutline,
    chainSegment,
    chainSegmentCount,
    closestPointOnShape,
    colliderOutline,
    createOutline,
    outlineAabb,
    raycastShape,
    type ShapeProjection,
    type ShapeRayHit,
} from "../world/collider-geometry";
import { type ColliderFrame, colliderBody } from "../world/mass";
import type { Query } from "../world/query";
import type { World } from "../world/world";
import { magnitude } from "./magnitude";
import { brush, type Feeler, type ObstacleHit, type ObstacleSource, record, skinOf } from "./obstacles";

/** Which colliders the agents of `createSteering` avoid. */
export interface AvoidOptions {
    /** The types of the bodies that carry them. Default `["static", "kinematic"]` (agents avoid each other by `separation`). */
    bodies?: readonly ("static" | "dynamic" | "kinematic")[];
    /** Layer bits of the colliders avoided. Default all. */
    mask?: number;
}

const TYPES = { static: BodyType.Static, dynamic: BodyType.Dynamic, kinematic: BodyType.Kinematic } as const;

/** An agent of the World: the entity it is, for its own colliders to be left out. */
interface EntityAgent {
    readonly entity?: number;
}

const frame: ColliderFrame = { x: 0, y: 0, rotation: 0 };
const projection: ShapeProjection = { x: 0, y: 0, distance: 0, inside: false };
const ray: ShapeRayHit = { fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 };
const segment = createOutline();
const box = new Rect();
const from = { x: 0, y: 0 };
const to = { x: 0, y: 0 };

/** The colliders of a World an agent steers around, read once per step. */
export class WorldObstacles implements ObstacleSource {
    readonly #world: World;
    readonly #colliders: Query;
    readonly #types: readonly number[];
    readonly #mask: number;
    #count = 0;
    #fresh = false;
    readonly #outlines: ConvexOutline[] = [];
    readonly #bodies: number[] = [];
    readonly #entities: number[] = [];
    /** minX, minY, maxX, maxY of each collider. */
    #boxes = new Float64Array(64);

    public constructor(world: World, options: AvoidOptions = {}) {
        this.#world = world;
        this.#colliders = world.query([Transform, Collider]);
        this.#types = (options.bodies ?? ["static", "kinematic"]).map(
            (name: "static" | "dynamic" | "kinematic"): number => TYPES[name],
        );
        this.#mask = options.mask ?? 0xffffffff;
    }

    /** The outlines are read again at the first cast after this. */
    public invalidate(): void {
        this.#fresh = false;
    }

    public cast(feeler: Feeler, hit: ObstacleHit, agent: object): void {
        if (!this.#fresh) {
            this.#read();
        }

        const self = (agent as EntityAgent).entity ?? -1;
        const reach = feeler.radius;
        const skin = skinOf(reach);
        const endX = feeler.x + feeler.dx * feeler.length;
        const endY = feeler.y + feeler.dy * feeler.length;
        const around = reach + skin;
        const minX = Math.min(feeler.x, endX) - around;
        const minY = Math.min(feeler.y, endY) - around;
        const maxX = Math.max(feeler.x, endX) + around;
        const maxY = Math.max(feeler.y, endY) + around;
        const boxes = this.#boxes;
        from.x = feeler.x;
        from.y = feeler.y;
        to.x = endX;
        to.y = endY;

        for (let i = 0; i < this.#count; i++) {
            if (this.#entities[i] === self || this.#bodies[i] === self) {
                continue;
            }

            const at = i * 4;

            if (
                (boxes[at] as number) > maxX
                || (boxes[at + 1] as number) > maxY
                || (boxes[at + 2] as number) < minX
                || (boxes[at + 3] as number) < minY
            ) {
                continue;
            }

            const outline = this.#outlines[i] as ConvexOutline;

            if (outline.chain) {
                this.#castChain(outline, feeler, hit, reach, around);
                continue;
            }

            closestPointOnShape(outline, feeler.x, feeler.y, projection);

            if (projection.inside || projection.distance < around) {
                this.#brush(feeler, hit, reach);
                continue;
            }

            if (feeler.length <= 0) {
                continue;
            }

            // the circle of the agent swept along the feeler: a ray against the outline grown by its radius
            const radius = outline.radius;
            outline.radius = radius + reach;
            const met = raycastShape(outline, from, to, ray, true);
            outline.radius = radius;

            if (!met) {
                continue;
            }

            const distance = ray.fraction * feeler.length;

            if (distance >= hit.distance) {
                continue;
            }

            const awayX = ray.x - ray.normalX * reach;
            const awayY = ray.y - ray.normalY * reach;
            record(hit, distance, ray.normalX, ray.normalY, awayX, awayY);
        }
    }

    /**
     * A chain: the nearest of its segments brushed (inside when the agent is on its right, the side of the matter),
     * else the swept circle cast against each segment grown into a capsule.
     */
    #castChain(chain: ConvexOutline, feeler: Feeler, hit: ObstacleHit, reach: number, around: number): void {
        const segments = chainSegmentCount(chain);
        const points = chain.points;
        let nearest = Number.POSITIVE_INFINITY;
        let nearX = 0;
        let nearY = 0;
        let matter = false;

        for (let i = 0; i < segments; i++) {
            chainSegment(chain, i, segment);
            closestPointOnShape(segment, feeler.x, feeler.y, projection);

            if (projection.distance < nearest) {
                const j = i + 1 < chain.count ? i + 1 : 0;
                const ax = points[i * 2] as number;
                const ay = points[i * 2 + 1] as number;
                const bx = points[j * 2] as number;
                const by = points[j * 2 + 1] as number;
                nearest = projection.distance;
                nearX = projection.x;
                nearY = projection.y;
                matter = (bx - ax) * (feeler.y - ay) - (by - ay) * (feeler.x - ax) < 0;
            }
        }

        if (nearest < around) {
            projection.x = nearX;
            projection.y = nearY;
            projection.distance = nearest;
            projection.inside = matter;
            this.#brush(feeler, hit, reach);
            return;
        }

        if (feeler.length <= 0) {
            return;
        }

        for (let i = 0; i < segments; i++) {
            chainSegment(chain, i, segment);
            segment.radius = reach;

            if (!raycastShape(segment, from, to, ray, true)) {
                continue;
            }

            const distance = ray.fraction * feeler.length;

            if (distance < hit.distance) {
                const awayX = ray.x - ray.normalX * reach;
                const awayY = ray.y - ray.normalY * reach;
                record(hit, distance, ray.normalX, ray.normalY, awayX, awayY);
            }
        }
    }

    /** Pushes the feeler out of the collider whose closest point is in `projection`. */
    #brush(feeler: Feeler, hit: ObstacleHit, reach: number): void {
        const ox = feeler.x - projection.x;
        const oy = feeler.y - projection.y;
        const apart = magnitude(ox, oy);

        if (apart === 0) {
            brush(hit, feeler, -reach, -feeler.dx, -feeler.dy);
            return;
        }

        if (projection.inside) {
            // the center is in the collider: out by the nearest edge
            brush(hit, feeler, -reach - apart, -ox / apart, -oy / apart);
            return;
        }

        brush(hit, feeler, projection.distance - reach, ox / apart, oy / apart);
    }

    /** Reads the outline and the box of every collider avoided. */
    #read(): void {
        const world = this.#world;
        const c = world.fields(Collider);
        const types = world.fields(Body).type;
        let count = 0;

        this.#colliders.forEach((e: number): void => {
            if (c.sensor[e] === 1 || ((c.layer[e] as number) & this.#mask) === 0) {
                return;
            }

            const body = colliderBody(world, e, frame);
            const type = body >= 0 ? (types[body] as number) : BodyType.Static;

            if (!this.#types.includes(type)) {
                return;
            }

            let outline = this.#outlines[count];

            if (!outline) {
                outline = createOutline();
                this.#outlines[count] = outline;
            }

            colliderOutline(world, e, outline);
            outlineAabb(outline, box);

            if (this.#boxes.length < (count + 1) * 4) {
                const grown = new Float64Array(this.#boxes.length * 2);
                grown.set(this.#boxes);
                this.#boxes = grown;
            }

            const at = count * 4;
            this.#boxes[at] = box.x;
            this.#boxes[at + 1] = box.y;
            this.#boxes[at + 2] = box.x + box.width;
            this.#boxes[at + 3] = box.y + box.height;
            this.#entities[count] = e;
            this.#bodies[count] = body;
            count++;
        });

        this.#count = count;
        this.#fresh = true;
    }
}

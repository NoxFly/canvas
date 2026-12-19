/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { ShapeKind } from "../render/renderer";
import { Collider, ColliderKind, Shape, Sprite, Transform } from "../world/builtins";
import type { Entity } from "../world/entity";
import { Parent, Scale } from "../world/hierarchy";
import type { World } from "../world/world";
import { type HitShape, Interactive } from "./interactive";

/** Settings of {@link pick} and {@link pickAll}. */
export interface PickOptions {
    /** Only what answers to the pointer: the entities that have `Interactive`, and their parts. Default `false`: every shape. */
    interactive?: boolean;
}

/** A hit, with what orders it. */
interface Hit {
    entity: number;
    priority: number;
    /** Layer of the root of the actor (the entity itself without a parent): actors are drawn as blocks. */
    rootLayer: number;
    group: number;
    /** Layer inside the actor. */
    partLayer: number;
    depth: number;
}

/** Whether `a` is drawn over `b`: priority, then the layer of the actor, the actor, the layer of the part, the depth, the age. */
function over(a: Hit, b: Hit): boolean {
    return (
        (a.priority - b.priority
            || a.rootLayer - b.rootLayer
            || a.group - b.group
            || a.partLayer - b.partLayer
            || a.depth - b.depth
            || a.entity - b.entity) > 0
    );
}

/** Ray casting on a flat list of points. */
function inPolygon(points: ArrayLike<number>, x: number, y: number): boolean {
    let inside = false;
    const n = points.length / 2;

    for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = points[i * 2] as number;
        const yi = points[i * 2 + 1] as number;
        const xj = points[j * 2] as number;
        const yj = points[j * 2 + 1] as number;
        const crosses = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;

        if (crosses) {
            inside = !inside;
        }
    }

    return inside;
}

function inHit(hit: HitShape, x: number, y: number): boolean {
    const lx = x - (hit.x ?? 0);
    const ly = y - (hit.y ?? 0);

    if (hit.type === "circle") {
        return lx * lx + ly * ly <= hit.radius * hit.radius;
    }

    if (hit.type === "rect") {
        return Math.abs(lx) <= hit.width / 2 && Math.abs(ly) <= hit.height / 2;
    }

    const flat: number[] = [];

    for (const p of hit.points) {
        flat.push(p.x, p.y);
    }

    return inPolygon(flat, lx, ly);
}

/** The first interactive entity of the line of ancestors (the entity included), or `-1`. */
function interactiveAbove(world: World, entity: number): number {
    const parents = world.fields(Parent).parent;

    for (let e = entity; e >= 0; e = world.has(e, Parent) ? (parents[e] as number) : -1) {
        if (world.has(e, Interactive)) {
            return e;
        }
    }

    return -1;
}

/** Whether a point of the world is inside an entity, tested in its own space (so rotation, scale and parents count). */
function contains(world: World, e: number, px: number, py: number): boolean {
    const t = world.fields(Transform);
    const hasShape = world.has(e, Shape);
    const hasInteractive = world.has(e, Interactive);
    const hit = hasInteractive ? world.fields(Interactive).hit[e] : undefined;
    const s = world.fields(Shape);
    const kind = hasShape ? (s.kind[e] as number) : ShapeKind.None;
    const hasScale = world.has(e, Scale);
    const sx = hasScale ? (world.fields(Scale).x[e] as number) : 1;
    const sy = hasScale ? (world.fields(Scale).y[e] as number) : 1;
    const dx = px - (t.x[e] as number);
    const dy = py - (t.y[e] as number);

    // a box collider does not turn, and is tested without the transform
    if (!hit && kind === ShapeKind.None && world.has(e, Collider)) {
        const c = world.fields(Collider);
        const cx = dx - (c.offsetX[e] as number);
        const cy = dy - (c.offsetY[e] as number);

        if (c.kind[e] === ColliderKind.Circle) {
            return cx * cx + cy * cy <= (c.radius[e] as number) ** 2;
        }

        return Math.abs(cx) <= (c.width[e] as number) / 2 && Math.abs(cy) <= (c.height[e] as number) / 2;
    }

    if (!hit) {
        const pivot =
            Math.abs(hasShape ? (s.pivotX[e] as number) : 0) + Math.abs(hasShape ? (s.pivotY[e] as number) : 0);
        const reach = ((s.radius[e] as number) + pivot) * Math.max(Math.abs(sx), Math.abs(sy));

        if (kind === ShapeKind.None || dx * dx + dy * dy > reach * reach) {
            return false;
        }
    }

    if (sx === 0 || sy === 0) {
        return false;
    }

    const angle = t.rotation[e] as number;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // the content of a part is drawn shifted by its pivot
    const lx = (dx * cos + dy * sin) / sx + (hasShape ? (s.pivotX[e] as number) : 0);
    const ly = (-dx * sin + dy * cos) / sy + (hasShape ? (s.pivotY[e] as number) : 0);

    if (hit) {
        return inHit(hit, lx, ly);
    }

    if (kind === ShapeKind.Circle) {
        return lx * lx + ly * ly <= (s.radius[e] as number) ** 2;
    }

    if (kind === ShapeKind.Rect) {
        return Math.abs(lx) <= (s.width[e] as number) / 2 && Math.abs(ly) <= (s.height[e] as number) / 2;
    }

    if (kind === ShapeKind.Polygon) {
        const points = s.points[e];
        return points ? inPolygon(points, lx, ly) : false;
    }

    return inSprite(world, e, lx, ly);
}

/** The frame of the sprite as a rectangle held by its anchor (Y up: the anchor is measured from the top). */
function inSprite(world: World, e: number, lx: number, ly: number): boolean {
    if (!world.has(e, Sprite)) {
        return false;
    }

    const sprite = world.fields(Sprite);
    const sheet = sprite.sheet[e];

    if (!sheet) {
        return false;
    }

    const frame = sheet.frame(sprite.frame[e] ?? 0);
    const scale = sprite.scale[e] as number;
    const width = (sprite.width[e] as number) || (frame.sourceWidth ?? frame.width) * scale;
    const height = (sprite.height[e] as number) || (frame.sourceHeight ?? frame.height) * scale;
    const ax = sprite.anchorX[e] as number;
    const ay = sprite.anchorY[e] as number;
    return lx >= -width * ax && lx <= width * (1 - ax) && ly >= -height * (1 - ay) && ly <= height * ay;
}

/** Every entity under a world point, topmost first. */
function scan(world: World, x: number, y: number, interactive: boolean): Hit[] {
    const hits: Hit[] = [];
    const s = world.fields(Shape);
    const above = world.fields(Parent);
    const shapes = world.query([Transform, Shape]);
    const bare = world.query([Transform, Interactive], { none: [Shape] });
    const walls = world.query([Transform, Collider], { none: [Shape, Interactive] });

    const test = (e: number, shown: boolean): void => {
        if (!shown || !world.isAlive(e)) {
            return;
        }

        const owner = interactiveAbove(world, e);

        if (interactive && owner < 0) {
            return;
        }

        if (!contains(world, e, x, y)) {
            return;
        }

        const child = world.has(e, Parent);
        const root = child ? (above.root[e] as number) : e;
        hits.push({
            entity: e,
            priority: owner >= 0 ? (world.fields(Interactive).priority[owner] as number) : 0,
            rootLayer: world.has(root, Shape) ? (s.layer[root] as number) : 0,
            group: root,
            partLayer: child ? (above.layer[e] as number) : 0,
            depth: child ? (above.depth[e] as number) : 0,
        });
    };

    for (let i = 0; i < shapes.count; i++) {
        const e = shapes.entities[i] as number;
        test(e, s.visible[e] === 1);
    }

    for (const query of [bare, walls]) {
        for (let i = 0; i < query.count; i++) {
            test(query.entities[i] as number, true);
        }
    }

    return hits;
}

/**
 * The entity under a world point, or `null`: the topmost one as it is drawn (priority of `Interactive`, then the layer of
 * the actor, then the layer of the part, a part before its parent). The test runs in the space of each entity, with
 * its rotation, scale and parents: circles, rectangles, polygons, the frame of a sprite, a collider when there is no shape.
 * ```
 * const under = pick(world, input.pointer.world.x, input.pointer.world.y);
 * ```
 */
export function pick(world: World, x: number, y: number, options: PickOptions = {}): Entity | null {
    let best: Hit | null = null;

    for (const hit of scan(world, x, y, options.interactive === true)) {
        if (!best || over(hit, best)) {
            best = hit;
        }
    }

    return best ? world.entity(best.entity) : null;
}

/** Every entity under a world point, topmost first. */
export function pickAll(world: World, x: number, y: number, options: PickOptions = {}): Entity[] {
    const hits = scan(world, x, y, options.interactive === true);
    hits.sort((a, b) => (over(a, b) ? -1 : 1));
    return hits.map(hit => world.entity(hit.entity));
}

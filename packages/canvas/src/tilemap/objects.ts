/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Entity } from "../world/entity";
import type { World } from "../world/world";

/**
 * What an editor placed on a map: Tiled's objects and LDtk's entities, as **data**. It is made an entity by
 * {@link spawnObjects}, one factory per type. Positions are in world units (Y up, the map's top-left corner
 * on the origin).
 */
export interface MapObject {
    /** The editor's own id: a number in Tiled, a string (`iid`) in LDtk. */
    id: number | string;
    name: string;
    /** Tiled's class, LDtk's entity identifier: what picks the factory. */
    type: string;
    /**
     * Where it is. The **center** of a `"rect"`, `"ellipse"`, `"tile"` or `"text"`; the point itself for a `"point"`,
     * and the origin of the points of a `"polygon"` or a `"polyline"`.
     */
    x: number;
    y: number;
    /** 0 for a point, a polygon and a polyline. */
    width: number;
    height: number;
    /** In radians, anticlockwise (the world is Y up). The points of a polygon turn with it. */
    rotation: number;
    shape: "rect" | "ellipse" | "point" | "polygon" | "polyline" | "tile" | "text";
    /** The vertices of a `"polygon"` or a `"polyline"`, around `(x, y)`, Y up, before the rotation. */
    points?: { x: number; y: number }[];
    /** A `"tile"` object: the id of its tile in the map (the flips included). */
    tile?: number;
    visible: boolean;
    /** The name of the layer it is on. */
    layer: string;
    /** Custom properties (Tiled) or fields (LDtk), by name. A point of LDtk is `{ x, y }` in world units. */
    properties: Record<string, unknown>;
}

/** What makes an entity of an object. `undefined` means none was made. */
export type ObjectFactory = (object: MapObject, world: World) => Entity | undefined;

/**
 * Makes entities of the objects of a map, with the factory of their `type` (it returns the entity, or nothing); the factory `"*"` takes the types
 * that have none. An object without a factory is skipped. Returns the entities made, to destroy them when the
 * level ends. A factory is plain code: use `object.properties` to set the entity up.
 * ```
 * spawnObjects(world, level.objects, {
 *     coin: o => world.spawn({ x: o.x, y: o.y, shape: { type: "circle", radius: 5 }, fill: "gold" }),
 *     "*": o => console.warn("unknown object", o.type),
 * });
 * ```
 */
export function spawnObjects(
    world: World,
    objects: readonly MapObject[],
    factories: Readonly<Record<string, ObjectFactory>>,
): Entity[] {
    const made: Entity[] = [];

    for (const object of objects) {
        const factory = factories[object.type] ?? factories["*"];
        const entity = factory?.(object, world);

        if (entity) {
            made.push(entity);
        }
    }

    return made;
}

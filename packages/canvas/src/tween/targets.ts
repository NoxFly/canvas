/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { ComponentType, Schema, Values } from "../world/component";
import type { Entity } from "../world/entity";
import type { World } from "../world/world";

/** The component views made by `component()`: alive while their entity is. */
const views = new WeakMap<object, () => boolean>();

/**
 * The fields of a component of an entity, as a target of a tween: `tw.to(component(world, enemy, Health), { hp: 0 })`.
 * The view reads and writes the columns of the World; tweens on it stop when the entity is destroyed.
 */
export function component<S extends Schema>(world: World, entity: Entity | number, type: ComponentType<S>): Values<S> {
    const owner = typeof entity === "number" ? world.entity(entity) : entity;
    const view = owner.get(type);
    views.set(view, () => owner.alive);
    return view;
}

/** An entity facade of a World, without loading the World: its `world`, `generation` and `alive`. */
function isEntity(target: object): target is Entity {
    const entity = "world" in target && "generation" in target && "alive" in target;
    return entity;
}

/**
 * For the entities and component views of a World: whether they are still alive. Their values are interpolated by
 * the World between two steps, so the tweens do not smooth them.
 */
export function aliveCheck(target: object): (() => boolean) | null {
    if (isEntity(target)) {
        return (): boolean => target.alive;
    }

    const check = views.get(target) ?? null;
    return check;
}

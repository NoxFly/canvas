/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { defineComponent } from "../world/component";
import type { Entity } from "../world/entity";
import type { World } from "../world/world";

/**
 * A persistent identifier, for the entities that need one (the history of changes, an editor, files whose diffs stay
 * small): saved like any component, kept by a load. Loaded in `"add"` mode, a value already taken gets a new one
 * (reported). 0: none.
 */
export const EntityId = defineComponent("EntityId", { value: "u32" });

/** The slot of each persistent id, by World: checked at each read, made again when it misses. */
const indexes = new WeakMap<World, Map<number, number>>();

/** Reads the `EntityId` of every entity that has one. */
function indexOf(world: World): Map<number, number> {
    const index = new Map<number, number>();
    const query = world.query([EntityId]);
    const values = world.fields(EntityId).value;

    for (let i = 0; i < query.count; i++) {
        const slot = query.entities[i] as number;

        if (world.isAlive(slot)) {
            index.set(values[slot] as number, slot);
        }
    }

    indexes.set(world, index);
    return index;
}

/** @internal The persistent id of an entity: a new one when it has none (one more than the largest of its World). */
export function persistentId(entity: Entity): number {
    const { world } = entity;

    if (!entity.alive) {
        throw new Error(`${entity}: a destroyed entity cannot be held by a command`);
    }

    const values = world.fields(EntityId).value;

    if (world.has(entity.index, EntityId) && values[entity.index] !== 0) {
        return values[entity.index] as number;
    }

    const index = indexOf(world);
    let id = 1;

    for (const taken of index.keys()) {
        id = Math.max(id, taken + 1);
    }

    world.add(entity.index, EntityId, { value: id });
    index.set(id, entity.index);
    return id;
}

/** @internal The living entity that has a persistent id, or `null`. */
export function entityWithId(world: World, id: number): Entity | null {
    const has = (slot: number | undefined): slot is number =>
        slot !== undefined
        && world.isAlive(slot)
        && world.has(slot, EntityId)
        && world.fields(EntityId).value[slot] === id;
    let slot = indexes.get(world)?.get(id);

    if (!has(slot)) {
        slot = indexOf(world).get(id);
    }

    return has(slot) ? world.entity(slot) : null;
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Behavior, Shape, Transform, Transient } from "../world/builtins";
import type { ComponentType } from "../world/component";
import { Entity } from "../world/entity";
import { Local, Parent, Scale } from "../world/hierarchy";
import { encodeRef, RefEncoder } from "../world/ref-codec";
import { refNamed } from "../world/registry";
import { World } from "../world/world";
import { FORMAT_VERSION, SAVE_FORMAT, type SaveData, type SavedEntity, type WarningOptions, Warnings } from "./format";

/** Settings of {@link saveWorld}. */
export interface SaveWorldOptions extends WarningOptions {
    /** The result of `loadAssets`: an object loaded by it is written by its key (`{ "$asset": "hero" }`). */
    assets?: Readonly<Record<string, unknown>>;
    /** Saves only these entities and their descendants (copy, duplicate). Default: the whole World. */
    entities?: readonly (Entity | number)[];
    /** Leaves out the entities for which it returns false; the `Transient` ones are always left out. */
    filter?: (entity: Entity) => boolean;
    /** Free data written as it is. */
    meta?: Record<string, unknown>;
    /** Version of the application (an integer from 1), written in `appVersion`; `saveSlots` gives its own. */
    version?: number;
}

/** The shortest number that gives back the same 32-bit float: `0.1`, not `0.10000000149011612`. */
function shortF32(value: number): number {
    for (let digits = 1; digits < 10; digits++) {
        const short = Number(value.toPrecision(digits));

        if (Math.fround(short) === value) {
            return short;
        }
    }

    return value;
}

/** The slots to save, in the order of the file: drawn entities as they are drawn, then the others. */
function slotsToSave(world: World, options: SaveWorldOptions): number[] {
    let candidates: number[] = [];

    if (options.entities) {
        const add = (slot: number): void => {
            candidates.push(slot);

            for (const child of world.childrenOf(slot)) {
                add(child);
            }
        };

        for (const entity of options.entities) {
            add(entity instanceof Entity ? entity.index : entity);
        }
    } else {
        for (let slot = 0; slot < world.capacity; slot++) {
            candidates.push(slot);
        }
    }

    const kept = new Set<number>();

    for (const slot of candidates) {
        const keep =
            world.isAlive(slot)
            && !world.has(slot, Transient)
            && (!options.filter || options.filter(world.entity(slot)));

        if (keep) {
            kept.add(slot);
        }
    }

    // the order of drawing first: a load adds Shape in the order of the file
    const drawn = world.query([Transform, Shape]);
    const order: number[] = [];
    const list = drawn.entities;

    for (let i = 0; i < drawn.count; i++) {
        const slot = list[i] as number;

        if (kept.delete(slot)) {
            order.push(slot);
        }
    }

    candidates = [...kept].sort((a: number, b: number): number => a - b);
    return order.concat(candidates);
}

/** A numeric value as written: the shortest form for `f32`, a string for `NaN` and the infinities. */
function numberOf(value: number, kind: string): number | string {
    if (!Number.isFinite(value)) {
        return String(value);
    }

    return kind === "f32" ? shortF32(value) : value;
}

/** The values of one component of one entity. */
function encodeComponent(
    world: World,
    type: ComponentType,
    slot: number,
    ids: ReadonlyMap<number, number>,
    encoder: RefEncoder,
    id: number,
    skip: string | null,
): Record<string, unknown> {
    const columns = world.fields(type) as unknown as Record<string, ArrayLike<unknown>>;
    const transient = type.options.transient ?? [];
    const entities = type.options.entities ?? [];
    const values: Record<string, unknown> = {};

    for (const field of type.fields) {
        if (field === skip || transient.includes(field)) {
            continue;
        }

        const kind = type.schema[field] as string;
        const value = columns[field]?.[slot];
        encoder.path = `entity ${id} › ${type.name}.${field}`;

        if (kind === "ref") {
            const encoded = encodeRef(value, encoder);

            if (encoded !== undefined) {
                values[field] = encoded;
            }
        } else if (entities.includes(field)) {
            const target = value as number;
            const targetId = ids.get(target);

            if (target >= 0 && targetId === undefined) {
                encoder.warn(`entity ${target} is not saved`);
            }

            values[field] = targetId ?? -1;
        } else {
            values[field] = numberOf(value as number, kind);
        }
    }

    return values;
}

/** `Behavior` is written by the name of its behavior when it has one (`registerBehavior`). */
function encodeBehavior(
    world: World,
    slot: number,
    id: number,
    values: Record<string, unknown>,
    encoder: RefEncoder,
): void {
    const b = world.fields(Behavior);
    const name = b.name[slot] as string;
    encoder.path = `entity ${id} › Behavior.update`;

    if (refNamed(name) !== b.update[slot]) {
        encoder.warn(`an onUpdate composed with the behavior "${name}" is lost: only "${name}" is saved`);
    }

    values.update = { $ref: name };
}

/**
 * Writes a World as plain JSON data: its entities (the `Transient` ones aside), the values of their components and
 * their parents. `"ref"` fields hold entities, assets, named values or objects with a codec; what cannot be written
 * is left out and reported (`onWarning`, one grouped `console.warn` by default, `strict` to throw).
 * ```
 * const text = JSON.stringify(saveWorld(world, { assets }));
 * ```
 */
export function saveWorld(world: World, options: SaveWorldOptions = {}): SaveData {
    if (!(world instanceof World)) {
        throw new Error("saveWorld: the first argument must be a World (createWorld)");
    }

    if (options.version !== undefined && (!Number.isInteger(options.version) || options.version < 1)) {
        throw new Error("saveWorld: version must be an integer from 1");
    }

    const warnings = new Warnings("saveWorld", options);
    const slots = slotsToSave(world, options);
    const ids = new Map<number, number>();

    slots.forEach((slot: number, i: number): void => {
        ids.set(slot, i + 1);
    });

    const encoder = new RefEncoder({ world, assets: options.assets, onWarning: warnings.add, ids });
    const typesByName = new Map<string, ComponentType>();
    const entities: SavedEntity[] = [];

    for (const slot of slots) {
        const id = ids.get(slot) as number;
        const parentSlot = world.parentOf(slot);
        const parentId = ids.get(parentSlot);
        const entry: SavedEntity = { id, components: {} };

        if (parentId !== undefined) {
            entry.parent = parentId;
            const p = world.fields(Parent);
            const inherit: { rotation?: boolean; scale?: boolean } = {};

            if (p.inheritRotation[slot] === 0) {
                inherit.rotation = false;
            }

            if (p.inheritScale[slot] === 0) {
                inherit.scale = false;
            }

            if (inherit.rotation === false || inherit.scale === false) {
                entry.inherit = inherit;
            }
        }

        for (const type of world.componentsOf(slot)) {
            const isChild = parentId !== undefined;
            const derived = isChild && (type === Transform || type === Scale);
            const skipped = type === Parent || type === Transient || derived || (!isChild && type === Local);

            if (skipped) {
                continue;
            }

            const known = typesByName.get(type.name);

            if (known && known !== type) {
                throw new Error(`saveWorld: two different components are named "${type.name}": rename one of them`);
            }

            typesByName.set(type.name, type);
            const named = type === Behavior && typeof world.fields(Behavior).name[slot] === "string";
            const values = encodeComponent(world, type, slot, ids, encoder, id, named ? "update" : null);

            if (named) {
                encodeBehavior(world, slot, id, values, encoder);
            }

            entry.components[type.name] = values;
        }

        entities.push(entry);
    }

    const components: Record<string, number> = {};

    for (const [name, type] of typesByName) {
        components[name] = type.version;
    }

    const shared = encoder.shared();
    // the keys in the order they read best: what the file is, then what it holds
    const data: SaveData = {
        format: SAVE_FORMAT,
        version: FORMAT_VERSION,
        kind: "world",
        ...(options.version === undefined ? {} : { appVersion: options.version }),
        ...(options.meta ? { meta: options.meta } : {}),
        components,
        world: { time: world.time, stepCount: world.stepCount },
        ...(shared.length > 0 ? { shared } : {}),
        entities,
    };

    warnings.flush();
    return data;
}

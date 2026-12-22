/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Behavior, Shape, Transform, Transient } from "../world/builtins";
import type { ComponentType, NumericField } from "../world/component";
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

/** The arrays of the numeric fields: a default is written as its column keeps it (`0.1` of an `f32` as `0.1`). */
const ARRAYS: Readonly<Record<NumericField, new (length: number) => { [index: number]: number }>> = {
    f32: Float32Array,
    f64: Float64Array,
    i8: Int8Array,
    u8: Uint8Array,
    i16: Int16Array,
    u16: Uint16Array,
    i32: Int32Array,
    u32: Uint32Array,
};

/**
 * The default of each field of a component as the file writes it: a number, or a plain value of a `"ref"` field
 * (string, number, boolean, `null`). A field whose default is an object or `undefined` has none: always written
 * (`undefined` is never written anyway).
 */
function defaultsOf(type: ComponentType): Map<string, unknown> {
    const defaults = new Map<string, unknown>();
    const given = type.defaults as Readonly<Record<string, unknown>>;

    for (const field of type.fields) {
        const kind = type.schema[field] as string;
        const value = given[field];

        if (kind !== "ref") {
            const column = new ARRAYS[kind as NumericField](1);
            column[0] = (value as number | undefined) ?? 0;
            defaults.set(field, numberOf(column[0] as number, kind));
        } else if (
            value === null
            || (typeof value !== "object" && typeof value !== "function" && value !== undefined)
        ) {
            defaults.set(field, value);
        }
    }

    return defaults;
}

/** The values of one component of one entity, but the fields at their default (gathered in `omitted`). */
function encodeComponent(
    world: World,
    type: ComponentType,
    slot: number,
    ids: ReadonlyMap<number, number>,
    encoder: RefEncoder,
    id: number,
    skip: string | null,
    defaults: ReadonlyMap<string, unknown>,
    omitted: Record<string, unknown>,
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

        let encoded: unknown;

        if (kind === "ref") {
            encoded = encodeRef(value, encoder);
        } else if (entities.includes(field)) {
            const target = value as number;
            const targetId = ids.get(target);

            if (target >= 0 && targetId === undefined) {
                encoder.warn(`entity ${target} is not saved`);
            }

            // an id of the file is not a slot: only "none" (-1) can be the default
            encoded = targetId ?? -1;
        } else {
            encoded = numberOf(value as number, kind);
        }

        const atDefault = defaults.has(field) && defaults.get(field) === encoded;

        if (atDefault && (!entities.includes(field) || encoded === -1)) {
            omitted[field] = encoded;
        } else if (encoded !== undefined) {
            values[field] = encoded;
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
    const warnings = new Warnings("saveWorld", options);
    const data = writeWorld(world, options, warnings, "world");
    warnings.flush();
    return data;
}

/** @internal What a scene file adds to the file of its World, with the same ids and the same encoder. */
export interface WorldWriter {
    readonly ids: ReadonlyMap<number, number>;
    readonly encoder: RefEncoder;
    /** The entry of each saved slot. */
    readonly entries: ReadonlyMap<number, SavedEntity>;
}

/**
 * @internal {@link saveWorld} with the warnings of the caller; `extend` returns the keys to add to the file, written
 * before the shared objects are gathered (they share them).
 */
export function writeWorld(
    world: World,
    options: SaveWorldOptions,
    warnings: Warnings,
    kind: SaveData["kind"],
    extend?: (writer: WorldWriter) => Partial<SaveData>,
): SaveData {
    const label = kind === "world" ? "saveWorld" : "saveScene";

    if (!(world instanceof World)) {
        const expected = kind === "world" ? "World (createWorld)" : "Scene (createScene)";
        throw new Error(`${label}: the first argument must be a ${expected}`);
    }

    if (options.version !== undefined && (!Number.isInteger(options.version) || options.version < 1)) {
        throw new Error(`${label}: version must be an integer from 1`);
    }

    const slots = slotsToSave(world, options);
    const ids = new Map<number, number>();

    slots.forEach((slot: number, i: number): void => {
        ids.set(slot, i + 1);
    });

    const encoder = new RefEncoder({ world, assets: options.assets, onWarning: warnings.add, ids });
    const typesByName = new Map<string, ComponentType>();
    const defaultsByType = new Map<ComponentType, Map<string, unknown>>();
    // the defaults the file relies on, by component: a default changed later does not change the meaning of the file
    const omitted: Record<string, Record<string, unknown>> = {};
    const entities: SavedEntity[] = [];
    const entries = new Map<number, SavedEntity>();

    for (const slot of slots) {
        const id = ids.get(slot) as number;
        const parentSlot = world.parentOf(slot);
        const parentId = ids.get(parentSlot);
        // the keys in the order they read best: what the entity is, then what it holds
        const entry = { id } as SavedEntity;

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

        entry.components = {};

        for (const type of world.componentsOf(slot)) {
            const isChild = parentId !== undefined;
            const derived = isChild && (type === Transform || type === Scale);
            const skipped = type === Parent || type === Transient || derived || (!isChild && type === Local);

            if (skipped) {
                continue;
            }

            const known = typesByName.get(type.name);

            if (known && known !== type) {
                throw new Error(`${label}: two different components are named "${type.name}": rename one of them`);
            }

            typesByName.set(type.name, type);
            const named = type === Behavior && typeof world.fields(Behavior).name[slot] === "string";
            let defaults = defaultsByType.get(type);

            if (!defaults) {
                defaults = defaultsOf(type);
                defaultsByType.set(type, defaults);
            }

            omitted[type.name] ??= {};
            const left = omitted[type.name] as Record<string, unknown>;
            const skip = named ? "update" : null;
            const values = encodeComponent(world, type, slot, ids, encoder, id, skip, defaults, left);

            if (named) {
                encodeBehavior(world, slot, id, values, encoder);
            }

            entry.components[type.name] = values;
        }

        entities.push(entry);
        entries.set(slot, entry);
    }

    const components: Record<string, number> = {};
    const defaults: Record<string, Record<string, unknown>> = {};

    for (const [name, type] of typesByName) {
        components[name] = type.version;
        const fields = omitted[name] as Record<string, unknown>;

        // in the order of the schema, whatever entity left them out first
        if (Object.keys(fields).length > 0) {
            defaults[name] = Object.fromEntries(
                type.fields.filter(field => field in fields).map(field => [field, fields[field]]),
            );
        }
    }

    const extra = extend?.({ ids, encoder, entries }) ?? {};
    const shared = encoder.shared();
    // the keys in the order they read best: what the file is, then what it holds
    return {
        format: SAVE_FORMAT,
        version: FORMAT_VERSION,
        kind,
        ...(options.version === undefined ? {} : { appVersion: options.version }),
        ...(options.meta ? { meta: options.meta } : {}),
        components,
        ...(Object.keys(defaults).length > 0 ? { defaults } : {}),
        world: { time: world.time, stepCount: world.stepCount },
        ...extra,
        ...(shared.length > 0 ? { shared } : {}),
        entities,
    };
}

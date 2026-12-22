/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import { Transform, Transient } from "../world/builtins";
import type { ComponentType } from "../world/component";
import type { Entity } from "../world/entity";
import { Local, Parent, Scale } from "../world/hierarchy";
import { decodeRef, RefDecoder, type SaveWarning } from "../world/ref-codec";
import { componentNamed, runAfterLoad } from "../world/registry";
import { World } from "../world/world";
import { EntityId } from "./entity-id";
import type { Migrations, SaveData, SavedEntity, WarningOptions } from "./format";
import { fileAssets, Warnings } from "./format";
import { checkFormat, migrateWith } from "./migrate";

/** Settings of {@link loadWorld}. */
export interface LoadWorldOptions extends WarningOptions {
    /**
     * `"replace"` (default): destroys the entities of the World (the `Transient` ones aside), then loads the file and
     * its clock. `"add"`: adds the entities to the World (paste, a piece of a level).
     */
    mode?: "replace" | "add";
    /** `"add"` mode: moves the roots of the file. */
    offset?: Vec2Like;
    /** `"add"` mode: makes the roots of the file children of this entity (their positions relative to it). */
    parent?: Entity;
    /** The result of `loadAssets`, for the `{ "$asset": key }` of the file. */
    assets?: Readonly<Record<string, unknown>>;
    /**
     * Global migrations of the application, by the version they start from: `{ 1: v1ToV2, 2: v2ToV3 }`. They run on a
     * copy, from the version of the file (`appVersion`, 1 when absent) up to the largest key, before the migrations of
     * the components (see `migrateSave`).
     */
    migrations?: Migrations;
}

/** What {@link loadWorld} made. */
export interface LoadResult {
    /** The entities created, in the order of the file. */
    entities: Entity[];
    /** The entity of each `id` of the file. */
    byId: Map<number, Entity>;
    /** What could not be read (unknown components and fields, missing assets, unknown names). */
    warnings: SaveWarning[];
}

/** A number as written: a number, or `"NaN"`, `"Infinity"`, `"-Infinity"`. */
function readNumber(value: unknown, decoder: RefDecoder): number | undefined {
    const number = typeof value === "string" ? Number(value) : value;

    if (typeof number !== "number" || (Number.isNaN(number) && value !== "NaN")) {
        decoder.warn(`${JSON.stringify(value)} is not a number`);
        return undefined;
    }

    return number;
}

/** The values of a component of the file, read: numbers, renumbered slots, decoded refs. */
function readValues(
    type: ComponentType,
    saved: Record<string, unknown>,
    slots: ReadonlyMap<number, number>,
    decoder: RefDecoder,
    id: number,
): Record<string, unknown> {
    const transient = type.options.transient ?? [];
    const entities = type.options.entities ?? [];
    const values: Record<string, unknown> = {};

    for (const [field, value] of Object.entries(saved)) {
        decoder.path = `entity ${id} › ${type.name}.${field}`;
        const kind = type.schema[field];

        if (kind === undefined) {
            decoder.warn("unknown field: ignored");
            continue;
        }

        if (transient.includes(field)) {
            continue;
        }

        if (kind === "ref") {
            const decoded = decodeRef(value, decoder);

            if (decoded !== undefined) {
                values[field] = decoded;
            }

            continue;
        }

        const number = readNumber(value, decoder);

        if (number === undefined) {
            continue;
        }

        if (entities.includes(field)) {
            const slot = slots.get(number);

            if (number >= 0 && slot === undefined) {
                decoder.warn(`entity ${number} is not in the file`);
            }

            values[field] = slot ?? -1;
        } else {
            values[field] = number;
        }
    }

    return values;
}

/** The persistent ids already taken in the World, outside of the slots being loaded. */
function takenIds(world: World, loading: ReadonlySet<number>): Set<number> {
    const taken = new Set<number>();
    const ids = world.query([EntityId]);
    const list = ids.entities;
    const values = world.fields(EntityId).value;

    for (let i = 0; i < ids.count; i++) {
        const slot = list[i] as number;

        if (!loading.has(slot)) {
            taken.add(values[slot] as number);
        }
    }

    return taken;
}

/** Gives a new value to each loaded `EntityId` already taken in the World (`"add"` mode). */
function freeEntityIds(world: World, loaded: readonly number[], warnings: Warnings): void {
    const loading = new Set(loaded);
    const taken = takenIds(world, loading);
    const values = world.fields(EntityId).value;
    let next = Math.max(0, ...taken) + 1;

    for (const slot of loaded) {
        if (!world.has(slot, EntityId)) {
            continue;
        }

        const value = values[slot] as number;

        if (value !== 0 && taken.has(value)) {
            while (taken.has(next)) {
                next++;
            }

            warnings.add({ path: `EntityId ${value}`, message: `already taken: became ${next}` });
            values[slot] = next;
        }

        taken.add(values[slot] as number);
    }
}

/** Destroys what a `"replace"` load replaces: every entity but the `Transient` ones. */
function clearWorld(world: World): void {
    for (let slot = 0; slot < world.capacity; slot++) {
        if (world.isAlive(slot) && !world.has(slot, Transient)) {
            world.destroy(slot);
        }
    }
}

/** The transform of a root, as `Local` values: they become relative to the parent it is pasted into. */
function ownTransform(world: World, slot: number): Record<string, unknown> {
    const values: Record<string, unknown> = world.has(slot, Transform) ? { ...world.get(slot, Transform) } : {};

    if (world.has(slot, Scale)) {
        const scale = world.get(slot, Scale);
        values.scaleX = scale.x;
        values.scaleY = scale.y;
    }

    return values;
}

/** Makes a loaded child the child of its parent, its `Local` values given. */
function attach(
    world: World,
    slot: number,
    parent: number,
    local: Record<string, unknown> | undefined,
    entry: SavedEntity,
    warnings: Warnings,
): void {
    const values = local ?? {};
    const scaleX = (values.scaleX as number | undefined) ?? 1;
    const scaleY = (values.scaleY as number | undefined) ?? 1;
    world.add(slot, Transform, {
        x: (values.x as number | undefined) ?? 0,
        y: (values.y as number | undefined) ?? 0,
        rotation: (values.rotation as number | undefined) ?? 0,
    });
    world.add(slot, Scale, { x: scaleX, y: scaleY });

    try {
        world.setParent(slot, parent, { keepWorld: false, ...(entry.inherit ? { inherit: entry.inherit } : {}) });
    } catch (error) {
        warnings.add({ path: `entity ${entry.id}`, message: (error as Error).message });
    }
}

/**
 * Loads a file of {@link saveWorld} into a World: migrations first (format, application, components), then the
 * entities, their components and their parents. Then the physics engine forgets its state (`world.physics.reset()`)
 * and the hooks of `registerAfterLoad` run. Unknown components and fields, missing assets and names are reported, not
 * thrown (`strict` throws).
 * ```
 * const { entities, byId } = loadWorld(world, JSON.parse(text), { assets });
 * ```
 */
export function loadWorld(world: World, data: SaveData, options: LoadWorldOptions = {}): LoadResult {
    const reading: WorldReading = {
        before(file: SaveData, warnings: Warnings): void {
            if (file.kind === "scene") {
                warnings.add({ path: "", message: "a scene file: only its World is loaded (loadScene)" });
            }
        },
    };
    return readWorld(world, data, options, "loadWorld", reading);
}

/** @internal What `loadScene` does around the load of a World. */
export interface WorldReading {
    /** Once the file is migrated, before anything is destroyed or made. */
    before?(file: SaveData, warnings: Warnings): void;
    /** Once the entities are made and placed, before the physics reset and the hooks of `registerAfterLoad`. */
    after?(file: SaveData, slots: ReadonlyMap<number, number>, decoder: RefDecoder, warnings: Warnings): void;
}

/** @internal {@link loadWorld}, with what a scene adds around it. */
export function readWorld(
    world: World,
    data: SaveData,
    options: LoadWorldOptions,
    label: string,
    reading: WorldReading,
): LoadResult {
    if (!(world instanceof World)) {
        const expected = label === "loadWorld" ? "World (createWorld)" : "Scene (createScene)";
        throw new Error(`${label}: the first argument must be a ${expected}`);
    }

    checkFormat(data, label);
    const warnings = new Warnings(label, options);

    if (data.kind === "prefab") {
        throw new Error(`${label}: this file is a prefab (loadPrefab)`);
    }

    const loadedWith = fileAssets.get(data);
    const assets = loadedWith ? { ...loadedWith, ...options.assets } : options.assets;
    const file = migrateWith(data, options.migrations, warnings);
    const mode = options.mode ?? "replace";
    reading.before?.(file, warnings);

    if (mode === "replace") {
        clearWorld(world);

        if (file.world) {
            world.setTime(file.world.time, file.world.stepCount);
        }
    }

    // two passes: every entity exists before a value refers to it
    const slots = new Map<number, number>();
    const loaded: number[] = [];

    for (const entry of file.entities) {
        const slot = world.create();
        slots.set(entry.id, slot);
        loaded.push(slot);
    }

    const decoder = new RefDecoder({
        world,
        slots,
        assets,
        shared: file.shared,
        onWarning: warnings.add,
    });
    const unknown = new Set<string>();
    const locals = new Map<number, Record<string, unknown>>();

    for (const entry of file.entities) {
        const slot = slots.get(entry.id) as number;
        const isChild = entry.parent !== undefined;

        for (const [name, saved] of Object.entries(entry.components)) {
            const type = componentNamed(name);

            if (!type) {
                if (!unknown.has(name)) {
                    unknown.add(name);
                    warnings.add({ path: name, message: "unknown component: ignored (defineComponent)" });
                }

                continue;
            }

            if (type === Parent || type === Transient) {
                continue;
            }

            // the fields left out at their default get the default the file was written with
            const written = file.defaults?.[name];
            const full = written ? { ...written, ...saved } : saved;
            const values = readValues(type, full, slots, decoder, entry.id);

            if (isChild && type === Local) {
                locals.set(slot, values);
                continue;
            }

            world.add(slot, type, values);
        }
    }

    for (const entry of file.entities) {
        const slot = slots.get(entry.id) as number;
        const parent = entry.parent === undefined ? undefined : slots.get(entry.parent);

        if (entry.parent !== undefined && parent === undefined) {
            warnings.add({ path: `entity ${entry.id}`, message: `parent ${entry.parent} is not in the file` });
        }

        if (parent !== undefined) {
            attach(world, slot, parent, locals.get(slot), entry, warnings);
            continue;
        }

        if (mode !== "add") {
            continue;
        }

        if (options.offset && world.has(slot, Transform)) {
            const t = world.fields(Transform);
            t.x[slot] = (t.x[slot] as number) + options.offset.x;
            t.y[slot] = (t.y[slot] as number) + options.offset.y;
        }

        if (options.parent) {
            attach(world, slot, options.parent.index, ownTransform(world, slot), entry, warnings);
        }
    }

    if (mode === "add") {
        freeEntityIds(world, loaded, warnings);
    }

    world.updateTransforms();
    const t = world.fields(Transform);

    // a load is a jump, not a motion: nothing is interpolated from the values before
    for (const slot of loaded) {
        t.prevX[slot] = t.x[slot] as number;
        t.prevY[slot] = t.y[slot] as number;
        t.prevRotation[slot] = t.rotation[slot] as number;
    }

    reading.after?.(file, slots, decoder, warnings);
    const changed: number[] = [];

    if (mode === "replace") {
        for (let slot = 0; slot < world.capacity; slot++) {
            if (world.isAlive(slot)) {
                changed.push(slot);
            }
        }
    }

    runAfterLoad(world, { kind: mode, entities: mode === "replace" ? changed : loaded });
    warnings.flush();

    const entities = loaded.map((slot: number): Entity => world.entity(slot));
    const byId = new Map<number, Entity>();

    file.entities.forEach((entry: SavedEntity, i: number): void => {
        byId.set(entry.id, entities[i] as Entity);
    });

    return { entities, byId, warnings: warnings.list };
}

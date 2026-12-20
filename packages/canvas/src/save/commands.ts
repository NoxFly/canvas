/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import type { Scene } from "../scene/scene";
import { Transform } from "../world/builtins";
import type { ComponentType, Schema, Values } from "../world/component";
import { Entity } from "../world/entity";
import { Local, Scale } from "../world/hierarchy";
import type { SetParentOptions, World } from "../world/world";
import { EntityId, entityWithId, persistentId } from "./entity-id";
import type { SaveData, SavedEntity } from "./format";
import { type LoadResult, loadWorld } from "./load-world";
import { loadScene, saveScene } from "./save-scene";
import { saveWorld } from "./save-world";

/** What a command gets from the history that runs it. */
export interface CommandContext {
    readonly world: World;
    /** The scene of the history (`createHistory(scene)`), or `null`: entities are then saved and read with their actors. */
    readonly scene: Scene | null;
    /** The assets given to `createHistory`, for the entities that a command saves and loads back. */
    readonly assets: Readonly<Record<string, unknown>> | undefined;
}

/**
 * A change that can be undone: `do` makes it (again, for a redo), `undo` puts back what was there. `merge` lets it
 * take in the command that follows it in a gesture or under the same `mergeKey` (it keeps its "before", takes the
 * "after" of `next`) and returns true; without it, the commands stay side by side in one entry.
 */
export interface Command {
    /** The name of the entry in the history ("Recolor"), unless `run` gives one. */
    readonly label?: string;
    do(context: CommandContext): void;
    undo(context: CommandContext): void;
    merge?(next: Command): boolean;
}

/** What a command can change by its setters: an entity (kept by its `EntityId`), a camera, a light, an engine… */
export type CommandTarget = Entity | object;

/** A target as a command keeps it: an entity by its persistent id, which survives a deletion undone. */
interface Held {
    readonly world: World | null;
    readonly id: number;
    readonly object: object | null;
}

function hold(target: CommandTarget): Held {
    if (target instanceof Entity) {
        return { world: target.world, id: persistentId(target), object: null };
    }

    return { world: null, id: 0, object: target };
}

/** The target now: the entity of this id (a new facade after a deletion undone), or `null` when it is gone. */
function resolve(held: Held): object | null {
    return held.world ? entityWithId(held.world, held.id) : held.object;
}

function sameHeld(a: Held, b: Held): boolean {
    return a.world === b.world && a.id === b.id && a.object === b.object;
}

function plural(count: number, word: string): string {
    return count === 1 ? `1 ${word}` : `${count} ${word.replace(/y$/, "ie")}s`;
}

/** The values of a component of an entity, every field. */
function valuesOf(entity: Entity, type: ComponentType): Record<string, unknown> {
    return entity.world.get(entity.index, type) as Record<string, unknown>;
}

/** Writes values onto targets: by their setters, or into a component. The "before" is read at the first `do`. */
class Assign implements Command {
    public readonly label: string;
    readonly #targets: readonly Held[];
    readonly #type: ComponentType | null;
    #after: readonly Record<string, unknown>[];
    #before: Record<string, unknown>[] | null;

    public constructor(
        label: string,
        targets: readonly Held[],
        type: ComponentType | null,
        after: readonly Record<string, unknown>[],
        before: Record<string, unknown>[] | null = null,
    ) {
        this.label = label;
        this.#targets = targets;
        this.#type = type;
        this.#after = after;
        this.#before = before;
    }

    public do(): void {
        if (!this.#before) {
            this.#before = this.#targets.map((held: Held, i: number): Record<string, unknown> => {
                const values: Record<string, unknown> = {};
                const target = resolve(held);

                for (const key of Object.keys(this.#after[i] as object)) {
                    values[key] = target ? this.#read(target, key) : undefined;
                }

                return values;
            });
        }

        this.#apply(this.#after);
    }

    public undo(): void {
        if (this.#before) {
            this.#apply(this.#before);
        }
    }

    /** The same targets and the same keys: one change, from the first "before" to the last "after". */
    public merge(next: Command): boolean {
        if (!(next instanceof Assign) || next.#type !== this.#type || next.#targets.length !== this.#targets.length) {
            return false;
        }

        const same = this.#targets.every((held: Held, i: number): boolean => {
            const other = next.#targets[i] as Held;
            const keys = Object.keys(this.#after[i] as object).join();
            const nextKeys = Object.keys(next.#after[i] as object).join();
            return sameHeld(held, other) && keys === nextKeys;
        });

        if (same) {
            this.#after = next.#after;
        }

        return same;
    }

    #read(target: object, key: string): unknown {
        if (this.#type) {
            const entity = target as Entity;
            return entity.world.get(entity.index, this.#type)[key];
        }

        return (target as Record<string, unknown>)[key];
    }

    #apply(values: readonly Record<string, unknown>[]): void {
        this.#targets.forEach((held: Held, i: number): void => {
            const target = resolve(held);
            const change = values[i] as Record<string, unknown>;

            if (!target) {
                return;
            }

            if (this.#type) {
                (target as Entity).set(this.#type, change);
                return;
            }

            Object.assign(target, change);
        });
    }
}

/** Adds a component, or takes it away; the values are read back when it goes, for the way back. */
class Toggle implements Command {
    public readonly label: string;
    readonly #held: Held;
    readonly #type: ComponentType;
    readonly #adds: boolean;
    #values: Record<string, unknown> | undefined;

    public constructor(target: Entity, type: ComponentType, adds: boolean, values?: Record<string, unknown>) {
        this.label = `${adds ? "Add" : "Remove"} ${type.name}`;
        this.#held = hold(target);
        this.#type = type;
        this.#adds = adds;
        this.#values = values;
    }

    public do(): void {
        this.#toggle(this.#adds);
    }

    public undo(): void {
        this.#toggle(!this.#adds);
    }

    #toggle(add: boolean): void {
        const entity = resolve(this.#held) as Entity | null;

        if (!entity) {
            return;
        }

        const has = entity.has(this.#type);

        if (add && has) {
            throw new Error(`addComponent: entity ${entity.index} has a ${this.#type.name} already (setComponent)`);
        }

        if (add) {
            entity.add(this.#type, this.#values);
        } else if (has) {
            this.#values = valuesOf(entity, this.#type);
            entity.remove(this.#type);
        }
    }
}

/** Where a root that was taken out goes back: under its parent, as it inherited from it. */
interface Placement {
    readonly id: number;
    readonly parent: number;
    readonly inherit: { rotation: boolean; scale: boolean };
}

/** Entities taken out of the World, as a file: what puts them back, with the same `EntityId`. */
interface TakenOut {
    readonly data: SaveData;
    readonly placements: readonly Placement[];
}

/** Only the entities that no other one of the list holds (a child goes with its parent). */
function topmost(entities: readonly Entity[]): Entity[] {
    const set = new Set(entities.map((entity: Entity): number => entity.index));
    const world = entities[0]?.world;

    return entities.filter((entity: Entity): boolean => {
        for (let up = world?.parentOf(entity.index) ?? -1; up >= 0; up = world?.parentOf(up) ?? -1) {
            if (set.has(up)) {
                return false;
            }
        }

        return true;
    });
}

/** Loads entities in `"add"` mode, with their actors when the history has a scene. */
function load(context: CommandContext, data: SaveData, offset?: Vec2Like, parent?: Entity): LoadResult {
    const options = {
        mode: "add" as const,
        ...(context.assets ? { assets: context.assets } : {}),
        ...(offset ? { offset } : {}),
        ...(parent ? { parent } : {}),
    };

    if (context.scene) {
        return loadScene(context.scene, data, options);
    }

    return loadWorld(context.world, data, options);
}

/** Saves entities and their descendants, then destroys them. */
function takeOut(context: CommandContext, ids: readonly number[]): TakenOut | null {
    const entities: Entity[] = [];
    const placements: Placement[] = [];

    for (const id of ids) {
        const entity = entityWithId(context.world, id);

        if (entity) {
            const parent = entity.parent;
            entities.push(entity);
            placements.push({ id, parent: parent ? persistentId(parent) : 0, inherit: entity.inherit });
        }
    }

    if (entities.length === 0) {
        return null;
    }

    const options = { entities, ...(context.assets ? { assets: context.assets } : {}) };
    const saved = context.scene ? saveScene(context.scene, options) : saveWorld(context.world, options);
    // only the entities and their actors come back: not the cameras, physics settings and lights of a scene file
    const { scene: _scene, ...data } = saved;

    for (const entity of entities) {
        entity.destroy();
    }

    return { data, placements };
}

/** Loads back what {@link takeOut} saved, each root under its parent again. */
function putBack(context: CommandContext, taken: TakenOut | null): void {
    if (!taken) {
        return;
    }

    load(context, taken.data);

    for (const placement of taken.placements) {
        const entity = entityWithId(context.world, placement.id);
        const parent = placement.parent === 0 ? null : entityWithId(context.world, placement.parent);

        if (entity && parent) {
            entity.setParent(parent, { keepWorld: true, inherit: placement.inherit });
        }
    }
}

/** A name of actor that no living actor of the scene has, nor one given before: `hero-2`, `hero-3`… */
function freeName(scene: Scene, name: string, given: Set<string>): string {
    let free = name;
    let suffix = 1;

    while (given.has(free) || scene.find(free)) {
        free = `${name}-${++suffix}`;
    }

    given.add(free);
    return free;
}

/**
 * A copy of a file as new entities: without their persistent ids, its actors under free names (no warning for a
 * duplicate), and without the settings of a scene.
 */
function asNew(data: SaveData, scene: Scene | null): SaveData {
    const { scene: _scene, ...rest } = data;
    const idName = EntityId.name;
    const given = new Set<string>();
    const entities = data.entities.map((entry: SavedEntity): SavedEntity => {
        const { [idName]: _id, ...components } = entry.components;
        const copy: SavedEntity = { ...entry, components };

        if (entry.actor && scene) {
            copy.actor = { ...entry.actor, name: freeName(scene, entry.actor.name, given) };
        }

        return copy;
    });

    return { ...rest, entities };
}

/** Settings of {@link spawn}. */
export interface SpawnCommandOptions {
    /** Moves the roots of the file (a paste, a duplicate). */
    offset?: Vec2Like;
    /** Makes the roots of the file children of this entity. */
    parent?: Entity;
}

/** Makes entities: from a file the first time, from what the undo saved after. */
class Spawn implements Command {
    #label = "Add";
    readonly #source: SaveData | (() => Entity | readonly Entity[]);
    readonly #options: SpawnCommandOptions;
    #world: World | null = null;
    #ids: number[] = [];
    #taken: TakenOut | null = null;
    #made = false;

    public constructor(source: SaveData | (() => Entity | readonly Entity[]), options: SpawnCommandOptions) {
        this.#source = source;
        this.#options = options;
    }

    public get label(): string {
        return this.#label;
    }

    /** The entities made, their descendants aside (after the command ran; empty once undone). */
    public get entities(): Entity[] {
        const world = this.#world;

        if (!world) {
            return [];
        }

        const list: Entity[] = [];

        for (const id of this.#ids) {
            const entity = entityWithId(world, id);

            if (entity) {
                list.push(entity);
            }
        }

        return list;
    }

    public do(context: CommandContext): void {
        if (this.#made) {
            putBack(context, this.#taken);
            return;
        }

        this.#world = context.world;
        const roots = this.#make(context);
        this.#ids = roots.map((entity: Entity): number => persistentId(entity));
        this.#label = `Add ${plural(roots.length, "entity")}`;
        this.#made = true;
    }

    public undo(context: CommandContext): void {
        this.#taken = takeOut(context, this.#ids);
    }

    #make(context: CommandContext): Entity[] {
        if (typeof this.#source === "function") {
            const made = this.#source();
            const list = made instanceof Entity ? [made] : [...made];
            return topmost(list);
        }

        const { offset, parent } = this.#options;
        const result = load(context, asNew(this.#source, context.scene), offset, parent);
        const loaded = new Set(result.entities.map((entity: Entity): number => entity.index));
        const top = parent ? parent.index : -1;

        return result.entities.filter((entity: Entity): boolean => {
            const up = context.world.parentOf(entity.index);
            return up === top || !loaded.has(up);
        });
    }
}

/** Destroys entities with their descendants; the undo loads them back, with the same `EntityId`. */
class Destroy implements Command {
    public readonly label: string;
    readonly #ids: readonly number[];
    #taken: TakenOut | null = null;

    public constructor(entities: readonly Entity[]) {
        const roots = topmost(entities.filter((entity: Entity): boolean => entity.alive));
        this.label = `Delete ${plural(roots.length, "entity")}`;
        this.#ids = roots.map((entity: Entity): number => persistentId(entity));
    }

    public do(context: CommandContext): void {
        this.#taken = takeOut(context, this.#ids);
    }

    public undo(context: CommandContext): void {
        putBack(context, this.#taken);
    }
}

/** Where an entity was in its parent, to go back there. */
interface Placed {
    readonly parent: number;
    readonly inherit: { rotation: boolean; scale: boolean };
    /** Relative to its parent, or in the world for a root. */
    readonly x: number;
    readonly y: number;
    readonly rotation: number;
    readonly scaleX: number;
    readonly scaleY: number;
}

class Reparent implements Command {
    public readonly label = "Reparent";
    readonly #held: Held;
    readonly #parent: Held | null;
    readonly #options: SetParentOptions;
    #before: Placed | null = null;

    public constructor(entity: Entity, parent: Entity | null, options: SetParentOptions) {
        this.#held = hold(entity);
        this.#parent = parent ? hold(parent) : null;
        this.#options = options;
    }

    public do(): void {
        const entity = resolve(this.#held) as Entity | null;

        if (!entity) {
            return;
        }

        this.#before ??= this.#placed(entity);
        const parent = this.#parent ? (resolve(this.#parent) as Entity | null) : null;
        entity.setParent(parent, this.#options);
    }

    public undo(context: CommandContext): void {
        const entity = resolve(this.#held) as Entity | null;
        const before = this.#before;

        if (!entity || !before) {
            return;
        }

        const { world } = context;
        const slot = entity.index;
        const { x, y, rotation, scaleX, scaleY } = before;
        const parent = before.parent === 0 ? null : entityWithId(world, before.parent);

        if (parent && entity.parent === parent) {
            // the same parent: setParent would change nothing
            world.set(slot, Local, { x, y, rotation, scaleX, scaleY });
            entity.inherit = before.inherit;
        } else {
            // read as relative to the old parent by setParent, or as the world values of a root
            world.set(slot, Transform, { x, y, rotation });

            if (world.has(slot, Scale) || scaleX !== 1 || scaleY !== 1) {
                world.add(slot, Scale, { x: scaleX, y: scaleY });
            }

            entity.setParent(parent, { keepWorld: false, inherit: before.inherit });
        }

        world.updateTransforms();
    }

    #placed(entity: Entity): Placed {
        const parent = entity.parent;
        const inherit = entity.inherit;

        if (parent) {
            const local = entity.world.get(entity.index, Local);
            const { x, y, rotation, scaleX, scaleY } = local;
            return { parent: persistentId(parent), inherit, x, y, rotation, scaleX, scaleY };
        }

        const { x, y, rotation, scaleX, scaleY } = entity;
        return { parent: 0, inherit, x, y, rotation, scaleX, scaleY };
    }
}

/**
 * Sets properties by their setters, undone by setting back the values read before: an entity (`x`, `y`,
 * `rotation`, `scale`, `fill`, `layer`, `visible`…, kept by its `EntityId`), a camera, a light, the settings of a
 * physics engine. Several targets take the same values. Two `set` on the same targets and the same properties merge
 * in a gesture or under one `mergeKey`.
 * ```
 * history.run(set(box, { x: 120, fill: "tomato" }), "Recolor");
 * ```
 */
export function set(targets: CommandTarget | readonly CommandTarget[], props: Record<string, unknown>): Command {
    const list = Array.isArray(targets) ? (targets as readonly CommandTarget[]) : [targets as CommandTarget];
    const label = `Set ${Object.keys(props).join(", ")}`;
    return new Assign(
        label,
        list.map(hold),
        null,
        list.map((): Record<string, unknown> => props),
    );
}

/** @internal Moves entities from where they were (`before`) to where they are (`after`): a drag that already happened. */
export function moved(
    entities: readonly Entity[],
    before: Record<string, unknown>[],
    after: readonly Record<string, unknown>[],
): Command {
    return new Assign(`Move ${plural(entities.length, "entity")}`, entities.map(hold), null, after, before);
}

/** Sets raw fields of a component the entity has (a component of your own, in an inspector). */
export function setComponent<S extends Schema>(
    entity: Entity,
    type: ComponentType<S>,
    values: Partial<Values<S>>,
): Command {
    return new Assign(`Set ${type.name}`, [hold(entity)], type as ComponentType, [values as Record<string, unknown>]);
}

/** Adds a component (throws if the entity has it); the undo takes it away. */
export function addComponent<S extends Schema>(
    entity: Entity,
    type: ComponentType<S>,
    values?: Partial<Values<S>>,
): Command {
    return new Toggle(entity, type as ComponentType, true, values as Record<string, unknown> | undefined);
}

/** Takes a component away; the undo gives it back with its values. */
export function removeComponent(entity: Entity, type: ComponentType): Command {
    return new Toggle(entity, type, false);
}

/** What {@link spawn} returns: a command that tells the entities it made. */
export interface SpawnCommand extends Command {
    /** The entities made (their descendants aside), once the command ran; empty when it is undone. */
    readonly entities: Entity[];
}

/**
 * Makes entities: loads a file in `"add"` mode (a paste, a duplicate: `saveWorld(world, { entities })`; the copies
 * get new `EntityId`s), or calls a function that makes them (`() => scene.spawn(knight)`). The undo saves them and
 * destroys them; a redo loads them back, with the same `EntityId`. With `createHistory(scene)`, the actors come
 * back too; the cameras, physics settings and lights of a scene file are not loaded.
 * ```
 * const copy = spawn(saveScene(scene, { entities: sel.selected }), { offset: { x: 20, y: 0 } });
 * history.run(copy, "Duplicate");
 * sel.select(copy.entities);
 * ```
 */
export function spawn(
    source: SaveData | (() => Entity | readonly Entity[]),
    options: SpawnCommandOptions = {},
): SpawnCommand {
    return new Spawn(source, options);
}

/**
 * Destroys entities with their descendants. The undo loads them back from what was saved, with the same `EntityId`
 * (and their actors with `createHistory(scene)`): the commands that hold them work again.
 */
export function destroy(entities: Entity | readonly Entity[]): Command {
    const list = entities instanceof Entity ? [entities] : (entities as readonly Entity[]);
    return new Destroy(list);
}

/** Makes an entity the child of another (`null`: a root), see `setParent`; the undo puts back its parent and place. */
export function reparent(entity: Entity, parent: Entity | null, options: SetParentOptions = {}): Command {
    return new Reparent(entity, parent, options);
}

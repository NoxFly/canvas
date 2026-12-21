/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { BlendMode, FilterInput } from "../render/filter";
import type { Paint } from "../render/paint";
import type { EntityUpdate, ShapeSpec, SpriteSpec } from "../world/builtins";
import type { ComponentType } from "../world/component";
import {
    componentNamed as findComponent,
    registerComponent as nameComponent,
    registerPrefab as namePrefab,
    refNamed,
    registerRef,
} from "../world/registry";
import type { SpawnOptions } from "../world/world";

/** Values of the components an actor gets, by component name (see {@link registerComponent}). */
export type ComponentValues = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** What a skin changes on a part: only what it names. `null` clears a paint. */
export interface SkinPart {
    fill?: Paint | null;
    stroke?: Paint | null;
    lineWidth?: number;
    alpha?: number;
    visible?: boolean;
    shape?: ShapeSpec;
    sprite?: SpriteSpec;
    /** Filters of the part and its sub-parts (`@noxfly/canvas/filters`); `null` removes them. */
    filter?: FilterInput | null;
    /** Its blend mode; `null`: the one it is drawn in. */
    blend?: BlendMode | null;
    /** Opacity of the part with its sub-parts, as a whole. */
    opacity?: number;
}

/**
 * A named look: what changes on each part, by path (`"head"`, `"arm/hand"`; `"."` is the actor itself). A part the
 * skin does not name keeps its look.
 */
export type Skin = Readonly<Record<string, SkinPart>>;

/** What a part of an actor is: an entity of its own, with the settings of `world.spawn()` that make sense for a part. */
export interface PartSpec
    extends Omit<
        SpawnOptions,
        "parent" | "body" | "collider" | "onCollisionStart" | "onCollisionEnd" | "velocity" | "angularVelocity"
    > {
    /** Name of a behavior given to {@link registerBehavior}: runs at each step, as an `onUpdate`. */
    behavior?: string;
    /** Components to add, by name (see {@link registerComponent}) with their values. */
    components?: ComponentValues;
    /** Sub-parts, by name: children of this part. */
    parts?: Readonly<Record<string, PartSpec>>;
    /** Labels to find the actor by (`scene.findAll(tag)`). */
    tag?: string | readonly string[];
}

/** An actor: a root entity (with the physics of `world.spawn()`) and its parts. */
export interface ActorSpec extends Omit<SpawnOptions, "parent"> {
    behavior?: string;
    components?: ComponentValues;
    parts?: Readonly<Record<string, PartSpec>>;
    tag?: string | readonly string[];
    /** Named looks, switched by `actor.skin = "name"`. `default` is the look it is created with. */
    skins?: Readonly<Record<string, Skin>>;
    /** The skin to start with. Default `"default"`. */
    skin?: string;
}

/** A behavior: logic run at each step by the entities that name it. */
export type Behavior = EntityUpdate;

/**
 * Names a behavior, so that a prefab can ask for it with `behavior: "patrol"` and stay plain data (the editor and
 * the files only hold the name). It is a named value of the registry (`registerRef` of `@noxfly/canvas/save`).
 */
export function registerBehavior(name: string, behavior: Behavior): void {
    registerRef(name, behavior);
}

/**
 * Finds a component under another name in `components: { Life: { hp: 10 } }`. Not needed for its own name:
 * `defineComponent` registers it.
 */
export function registerComponent(type: ComponentType, alias: string = type.name): void {
    nameComponent(type, alias);
}

/**
 * Names a prefab: an actor made from it (`scene.spawn`) is then saved with this name (`"prefab": "knight"`), and a load
 * finds the prefab again (`actor.prefab`, its skins). Like the behaviors, give the same names on both sides of a file.
 */
export function registerPrefab(name: string, prefab: Prefab): void {
    namePrefab(name, prefab);
}

/** @internal */
export function behaviorNamed(name: string): Behavior {
    const behavior = refNamed(name);

    if (typeof behavior !== "function") {
        throw new Error(`Scene: unknown behavior "${name}" (registerBehavior)`);
    }

    return behavior as Behavior;
}

/** @internal */
export function componentNamed(name: string): ComponentType {
    const type = findComponent(name);

    if (!type) {
        throw new Error(`Scene: unknown component "${name}" (defineComponent)`);
    }

    return type;
}

type Dict<T> = Readonly<Record<string, T>>;

function mergeDicts<T>(
    base: Dict<T> | undefined,
    over: Dict<T> | undefined,
    merge: (a: T, b: T) => T,
): Dict<T> | undefined {
    if (!base || !over) {
        return over ?? base;
    }

    const out: Record<string, T> = { ...base };

    for (const [key, value] of Object.entries(over)) {
        const was = out[key];
        out[key] = was === undefined ? value : merge(was, value);
    }

    return out;
}

function mergePart<T extends PartSpec>(base: T, over: T): T {
    const merged: T = { ...base, ...over };
    const parts = mergeDicts(base.parts, over.parts, mergePart);
    const values = mergeDicts(base.components, over.components, (a, b) => ({ ...a, ...b }));

    if (parts) {
        merged.parts = parts;
    }

    if (values) {
        merged.components = values;
    }

    return merged;
}

/** Merges two actor specs: parts, skins and components merge by name, anything else is replaced. @internal */
export function mergeActor(base: ActorSpec, over: ActorSpec): ActorSpec {
    const merged: ActorSpec = { ...(mergePart(base as PartSpec, over as PartSpec) as ActorSpec) };
    const skins = mergeDicts(base.skins, over.skins, (a, b) => mergeDicts(a, b, (x, y) => ({ ...x, ...y })) as Skin);

    if (skins) {
        merged.skins = skins;
    }

    return merged;
}

/**
 * An actor described as data, to create as many as needed (`scene.spawn(prefab, overrides)`): its parts, skins, components
 * and behavior. Made by {@link definePrefab}.
 */
export class Prefab {
    public readonly spec: ActorSpec;

    /** @internal */
    public constructor(spec: ActorSpec) {
        this.spec = spec;
    }

    /** A variant: this prefab with `changes` merged over it (parts, skins and components by name). */
    public extend(changes: ActorSpec): Prefab {
        return new Prefab(mergeActor(this.spec, changes));
    }
}

/**
 * Describes an actor as data: parts, skins, components, behavior. It stays plain data (functions aside): the
 * behaviors are named, see {@link registerBehavior}.
 * ```
 * const knight = definePrefab({
 *     parts: { body: { shape: { type: "rect", width: 24, height: 26 }, fill: "steelblue" } },
 *     skins: { golden: { body: { fill: "gold" } } },
 *     behavior: "patrol",
 * });
 * const boss = definePrefab({ extends: knight, scale: 2 });
 * ```
 */
export function definePrefab(spec: ActorSpec & { extends?: Prefab }): Prefab {
    const { extends: base, ...own } = spec;
    return new Prefab(base ? mergeActor(base.spec, own) : own);
}

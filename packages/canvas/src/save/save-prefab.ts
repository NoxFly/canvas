/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Actor } from "../scene/actor";
import { type ActorSpec, type PartSpec, Prefab } from "../scene/prefab";
import { Behavior, Transform, Transient } from "../world/builtins";
import type { ComponentType } from "../world/component";
import { Local, Parent, Scale } from "../world/hierarchy";
import { decodeRef, encodeRef, RefDecoder, RefEncoder } from "../world/ref-codec";
import { componentNamed } from "../world/registry";
import { EntityId } from "./entity-id";
import { FORMAT_VERSION, SAVE_FORMAT, type SaveData, type WarningOptions, Warnings } from "./format";
import { checkFormat, migrateValues } from "./migrate";

/** A prefab as plain JSON data (`savePrefab`). */
export interface PrefabData {
    format: typeof SAVE_FORMAT;
    version: number;
    kind: "prefab";
    /** The version of each component named in `components` of the parts (migrations by component). */
    components: Record<string, number>;
    /** Objects used several times, written once (`{ "$shared": index }`). */
    shared?: unknown[];
    /** The spec of `definePrefab`, its paints and assets encoded. */
    spec: unknown;
}

/** Settings of {@link savePrefab} and {@link loadPrefab}. */
export interface PrefabFileOptions extends WarningOptions {
    /** The result of `loadAssets`: sprite sheets and pictures written (and read) by their key. */
    assets?: Readonly<Record<string, unknown>>;
}

/** Calls `visit` for the `components` of a spec and of each of its parts, with the path of the part. */
function eachComponents(
    spec: PartSpec,
    path: string,
    visit: (components: Record<string, Record<string, unknown>>, path: string) => void,
): void {
    if (spec.components) {
        visit(spec.components as Record<string, Record<string, unknown>>, path);
    }

    for (const [name, part] of Object.entries(spec.parts ?? {})) {
        const partPath = path === "." ? name : `${path}/${name}`;
        eachComponents(part, partPath, visit);
    }
}

/**
 * Writes a prefab as plain JSON data (`kind: "prefab"`): its spec, with its paints by codec, its sprite sheets by asset
 * key, its behaviors by name. An inline function (`onUpdate`, `onDraw`) cannot be written: it is left out, with a warning.
 * ```
 * const text = JSON.stringify(savePrefab(knight, { assets }));
 * ```
 */
export function savePrefab(prefab: Prefab, options: PrefabFileOptions = {}): PrefabData {
    if (!(prefab instanceof Prefab)) {
        throw new Error("savePrefab: the first argument must be a Prefab (definePrefab)");
    }

    const warnings = new Warnings("savePrefab", options);
    const encoder = new RefEncoder({ assets: options.assets, onWarning: warnings.add });
    encoder.path = "spec";
    const spec = encodeRef(prefab.spec, encoder);
    const shared = encoder.shared();
    const components: Record<string, number> = {};

    eachComponents(prefab.spec, ".", (values: Record<string, Record<string, unknown>>): void => {
        for (const name of Object.keys(values)) {
            const type = componentNamed(name);

            if (type) {
                components[type.name] = type.version;
            }
        }
    });

    warnings.flush();
    return {
        format: SAVE_FORMAT,
        version: FORMAT_VERSION,
        kind: "prefab",
        components,
        ...(shared.length > 0 ? { shared } : {}),
        spec,
    };
}

/**
 * Reads a file of {@link savePrefab} back as a prefab, its components migrated (aliases, `migrate`). Give it a name
 * with `registerPrefab` for the scene files that use it.
 * ```
 * registerPrefab("knight", loadPrefab(JSON.parse(text), { assets }));
 * ```
 */
export function loadPrefab(data: PrefabData, options: PrefabFileOptions = {}): Prefab {
    checkFormat(data as unknown as SaveData, "loadPrefab");

    if (data.kind !== "prefab") {
        throw new Error(`loadPrefab: this file is a ${data.kind} (loadScene, loadWorld)`);
    }

    const warnings = new Warnings("loadPrefab", options);
    const decoder = new RefDecoder({ assets: options.assets, shared: data.shared, onWarning: warnings.add });
    decoder.path = "spec";
    const spec = decodeRef(data.spec, decoder) as ActorSpec;

    eachComponents(spec, ".", (values: Record<string, Record<string, unknown>>, path: string): void => {
        for (const [name, saved] of Object.entries(values)) {
            const type = componentNamed(name);

            if (!type) {
                continue;
            }

            const from = data.components[name] ?? type.version;
            delete values[name];
            values[type.name] = migrateValues(type, from, saved, warnings, `${path} › ${type.name}`);
        }
    });

    warnings.flush();
    return new Prefab(spec);
}

/** Components that the settings of a part give, or that a prefab does not copy. */
function placedBy(type: ComponentType): boolean {
    const placement = type === Transform || type === Scale || type === Local || type === Parent;
    return placement || type === Transient || type === EntityId;
}

/** A copy of a value of a component: typed arrays copied, so that the prefab does not share them with the actor. */
function copyValue(value: unknown): unknown {
    if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
        return (value as Float64Array).slice();
    }

    return value;
}

/** The spec of a part as it is: its placement as settings, its components by name, its parts. */
function specOf(part: Actor, isRoot: boolean): PartSpec {
    const { world } = part;
    const slot = part.index;
    const spec: Record<string, unknown> = {};
    const placement = isRoot ? world.get(slot, Transform) : world.get(slot, Local);
    let scaleX = 1;
    let scaleY = 1;

    if (!isRoot) {
        const local = placement as unknown as { scaleX: number; scaleY: number };
        scaleX = local.scaleX;
        scaleY = local.scaleY;
    } else if (world.has(slot, Scale)) {
        const scale = world.get(slot, Scale);
        scaleX = scale.x;
        scaleY = scale.y;
    }

    // settings rather than components: spawn(prefab, { x, y }) still places it
    spec.x = placement.x;
    spec.y = placement.y;
    spec.rotation = placement.rotation;

    if (scaleX !== 1 || scaleY !== 1) {
        spec.scale = { x: scaleX, y: scaleY };
    }

    if (!isRoot) {
        const parent = world.fields(Parent);
        const inherit: { rotation?: boolean; scale?: boolean } = {};

        if (parent.inheritRotation[slot] === 0) {
            inherit.rotation = false;
        }

        if (parent.inheritScale[slot] === 0) {
            inherit.scale = false;
        }

        if (Object.keys(inherit).length > 0) {
            spec.inherit = inherit;
        }
    }

    const components: Record<string, Record<string, unknown>> = {};

    for (const type of world.componentsOf(slot)) {
        if (placedBy(type)) {
            continue;
        }

        const values = world.get(slot, type) as Record<string, unknown>;
        const name = values.name;

        if (type === Behavior && typeof name === "string") {
            spec.behavior = name;
            continue;
        }

        const copy: Record<string, unknown> = {};

        for (const field of type.fields) {
            if (!(type.options.transient ?? []).includes(field)) {
                copy[field] = copyValue(values[field]);
            }
        }

        components[type.name] = copy;
    }

    if (Object.keys(components).length > 0) {
        spec.components = components;
    }

    if (part.tags.length > 0) {
        spec.tag = [...part.tags];
    }

    if (part.parts.length > 0) {
        const parts: Record<string, PartSpec> = {};

        for (const child of part.parts) {
            parts[child.name] = specOf(child, false);
        }

        spec.parts = parts;
    }

    return spec as PartSpec;
}

/**
 * An actor as it is now, as a prefab: each part with its placement, its components by name (values as they are), its
 * behavior by name, and the skins of the actor. `scene.spawn(prefabOf(hero))` makes the same actor again; the
 * "create a prefab" of an editor.
 * ```
 * registerPrefab("boss", prefabOf(scene.find("hero")));
 * ```
 */
export function prefabOf(actor: Actor): Prefab {
    if (!actor || typeof actor !== "object" || !("parts" in actor) || !("skins" in actor)) {
        throw new Error("prefabOf: the argument must be an Actor (scene.actor, scene.spawn)");
    }

    const spec = specOf(actor, true) as ActorSpec & Record<string, unknown>;

    if (Object.keys(actor.skins).length > 0) {
        spec.skins = actor.skins;

        if (actor.skin !== "default") {
            spec.skin = actor.skin;
        }
    }

    return new Prefab(spec);
}

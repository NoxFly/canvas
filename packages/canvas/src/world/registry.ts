/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The registry by name of the library: components, named values (behaviors, shared paints, the factories of the
 * shader catalogue), codecs of the data classes held in `"ref"` fields, prefabs, and the hooks run after a load. The
 * saving (`@noxfly/canvas/save`), the scenes and the modules that store objects in components fill it without
 * importing `/save`. Only tables: the writing of a file stays in `/save`.
 *
 * One registry per thread: module state only, no DOM. A worker fills its own copy by importing the same modules.
 */
import type { ComponentType } from "./component";
import type { World } from "./world";

/** Encodes a class of data held in a `"ref"` field: written as plain data, read back as an object. */
export interface Codec<T = unknown, D = unknown> {
    /** Stable name written in the files: `"Color"`, `"Gradient"`, `"filters/filter"`, `"text/block"`. */
    readonly name: string;
    /** The class of its values: looked up first, by exact constructor. */
    readonly type?: abstract new (
        ...args: never[]
    ) => T;
    /** Or a test, tried after the constructors, in the order the codecs were registered. */
    readonly test?: (value: unknown) => value is T;
    /** JSON data, or typed arrays kept as they are in `"transfer"` mode; nested values go through `context.encode`. */
    encode(value: T, context: EncodeContext): D;
    decode(data: D, context: DecodeContext): T;
}

export interface EncodeContext {
    /** `"json"`: everything as JSON (typed arrays as arrays); `"transfer"`: structured clone, typed arrays kept. */
    readonly target: "json" | "transfer";
    /** Encodes a nested value by the same rules (entity, asset, name, codec). */
    encode(value: unknown): unknown;
    /** The key of an object in the assets given (`loadAssets`), or `null`. */
    assetKey(value: object): string | null;
    /** `"transfer"` mode: adds a buffer to the transfer list of `postMessage`. */
    transfer(buffer: ArrayBuffer): void;
    /** Reports a value that is lost, with the current path (`entity 12 › Shape.fill › stops[1]`). */
    warn(message: string): void;
}

export interface DecodeContext {
    readonly target: "json" | "transfer";
    decode(data: unknown): unknown;
    /** The asset of this key, or `undefined` (reported). */
    asset(key: string): unknown;
    warn(message: string): void;
}

/** What has just happened to a World. */
export interface AfterLoad {
    readonly kind: "replace" | "add" | "restore";
    /** The slots created or given back (the whole World for `"replace"` and `"restore"`). */
    readonly entities: readonly number[];
}

export type AfterLoadHook = (world: World, info: AfterLoad) => void;

type AnyCodec = Codec<unknown, unknown>;

const codecsByName = new Map<string, AnyCodec>();
const codecsByType = new Map<unknown, AnyCodec>();
const testedCodecs: AnyCodec[] = [];
const refs = new Map<string, unknown>();
const refNames = new Map<unknown, string>();
const components = new Map<string, ComponentType>();
const prefabs = new Map<string, object>();
const prefabNames = new Map<object, string>();
const afterLoad: AfterLoadHook[] = [];

// ── codecs ───────────────────────────────────────────────────────────────

/** Registers a codec; a name already taken replaces the old one (hot reload). */
export function registerCodec<T, D>(codec: Codec<T, D>): void {
    const old = codecsByName.get(codec.name);

    if (old) {
        codecsByType.delete(old.type);
        const at = testedCodecs.indexOf(old);

        if (at >= 0) {
            testedCodecs.splice(at, 1);
        }
    }

    const entry = codec as unknown as AnyCodec;
    codecsByName.set(codec.name, entry);

    if (codec.type) {
        codecsByType.set(codec.type, entry);
    }

    if (codec.test) {
        testedCodecs.push(entry);
    }
}

/** The codec of an object: by its exact constructor, then by the tests in the order of registration. */
export function codecOf(value: object): Codec | undefined {
    const byType = codecsByType.get(value.constructor);

    if (byType) {
        return byType;
    }

    return testedCodecs.find((codec: AnyCodec): boolean => codec.test?.(value) === true);
}

export function codecNamed(name: string): Codec | undefined {
    return codecsByName.get(name);
}

// ── named values ─────────────────────────────────────────────────────────

/**
 * Names a value (a function, a shared paint…): a `"ref"` field that holds it is written `{ "$ref": name }` and read
 * back as the same value. A name given again replaces the value.
 */
export function registerRef(name: string, value: unknown): void {
    const old = refs.get(name);

    if (old !== undefined && refNames.get(old) === name) {
        refNames.delete(old);
    }

    refs.set(name, value);
    refNames.set(value, name);
}

export function refNamed(name: string): unknown {
    return refs.get(name);
}

export function nameOfRef(value: unknown): string | undefined {
    return refNames.get(value);
}

// ── components ───────────────────────────────────────────────────────────

/**
 * Finds a component by name: `defineComponent` calls it with its name and its aliases. Another component of the same
 * name takes its place, with a warning. @internal
 */
export function registerComponent(type: ComponentType, name: string = type.name): void {
    const old = components.get(name);

    if (old && old !== type && name === type.name) {
        console.warn(
            `defineComponent: a second component is named "${name}": files will load into the last one (rename one of them)`,
        );
    }

    components.set(name, type);
}

/** The component of this name, or of this alias. */
export function componentNamed(name: string): ComponentType | undefined {
    return components.get(name);
}

// ── prefabs ──────────────────────────────────────────────────────────────

/** @internal The `Prefab` type stays in `/scene`. */
export function registerPrefab(name: string, prefab: object): void {
    prefabs.set(name, prefab);
    prefabNames.set(prefab, name);
}

/** @internal */
export function prefabNamed(name: string): object | undefined {
    return prefabs.get(name);
}

/** @internal */
export function nameOfPrefab(prefab: object): string | undefined {
    return prefabNames.get(prefab);
}

// ── after a load ─────────────────────────────────────────────────────────

/**
 * Runs `hook` after each load of a World (`loadWorld`, a scene file, a full restore), once the physics engine has
 * rebuilt its state: a module that derives something from the components (agents, spatial indexes, caches) builds it
 * again there. Returns a function that removes it.
 */
export function registerAfterLoad(hook: AfterLoadHook): () => void {
    afterLoad.push(hook);
    return (): void => {
        const at = afterLoad.indexOf(hook);

        if (at >= 0) {
            afterLoad.splice(at, 1);
        }
    };
}

/**
 * After a load: `world.physics.reset()` (except for `"restore"`, where the engine restores its own state), then the
 * hooks in the order they were registered. Called by `/save`, and by a worker that receives a state.
 */
export function runAfterLoad(world: World, info: AfterLoad): void {
    if (info.kind !== "restore") {
        world.physics?.reset();
    }

    for (const hook of afterLoad.slice()) {
        hook(world, info);
    }
}

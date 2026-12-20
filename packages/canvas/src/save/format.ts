/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { AssetEntry } from "../assets/types";
import type { PhysicsSettings } from "../world/physics-engine";
import type { SaveWarning } from "../world/ref-codec";

export type { SaveWarning } from "../world/ref-codec";

/** The `format` of every file written by `@noxfly/canvas/save`. */
export const SAVE_FORMAT = "@noxfly/canvas/save";

/** Version of the format written by this library; older files go through {@link FORMAT_MIGRATIONS}. */
export const FORMAT_VERSION = 1;

/** One entity of a file. */
export interface SavedEntity {
    /** Local to the file, from 1: renumbered at each save. */
    id: number;
    /** The `id` of its parent; its `Local` is then relative to it. */
    parent?: number;
    /** What it does not take from its parent (written only when it differs from the default: both). */
    inherit?: { rotation?: boolean; scale?: boolean };
    /** The values of its components, by component name; `"ref"` fields encoded (`$entity`, `$asset`, `$ref`, `$type`). */
    components: Record<string, Record<string, unknown>>;
    /** A scene file: the entity is an actor (its parts are the children that have a `part`). */
    actor?: SavedActor;
    /** A scene file: the entity is this part of the actor (or of the part) it is the child of. */
    part?: string;
    /** The tags of a part. */
    tags?: string[];
}

/** An actor of a scene file. */
export interface SavedActor {
    name: string;
    /** The name of its prefab (`registerPrefab`). */
    prefab?: string;
    /** The skin applied, when it is not `default`. */
    skin?: string;
    tags?: string[];
    /** Its skins, encoded; left out when they are the ones of the named prefab. */
    skins?: unknown;
}

/** The view of a camera, in a scene file. */
export interface SavedCamera {
    name: string;
    x: number;
    y: number;
    zoom: number;
    rotation: number;
    viewport: { x: number; y: number; width: number; height: number };
    /** Encoded paint, or `null`. */
    background: unknown;
    bounds: { x: number; y: number; width: number; height: number } | null;
}

/** The lights of a scene file: the fields of each `Light`, colors encoded. */
export interface SavedLights {
    ambient: unknown;
    lights: Record<string, unknown>[];
}

/** What a scene file holds besides its World. */
export interface SavedScene {
    /** The cameras of the sketch, by name. */
    cameras?: SavedCamera[];
    /** The settings of the physics engine (`physics.toJSON()`). */
    physics?: PhysicsSettings;
    lights?: SavedLights;
}

/** A saved World: plain JSON data (`JSON.stringify` it as it is). */
export interface SaveData {
    format: typeof SAVE_FORMAT;
    /** Version of the format (migrations of the library). */
    version: number;
    kind: "world" | "scene" | "prefab";
    /** Version of the application (`saveWorld({ version })`, `saveSlots({ version })`); absent: version 1. */
    appVersion?: number;
    /** Free data of the application, written as it is. */
    meta?: Record<string, unknown>;
    /** The entries of the assets the file uses (`saveScene({ manifest })`), loaded with it by `sceneLoader`. */
    assets?: Record<string, AssetEntry>;
    /** The version of each component written (migrations by component). */
    components: Record<string, number>;
    /**
     * The values of the fields left out of the entities because they were at their default, by component: read with
     * these values, whatever the defaults of the components are when the file is loaded. Absent: every field written.
     */
    defaults?: Record<string, Record<string, unknown>>;
    /** The clock of the World. */
    world?: { time: number; stepCount: number };
    /** A scene file: its cameras, physics and lights. */
    scene?: SavedScene;
    /** Objects used by several entities, written once and referenced by `{ "$shared": index }`. */
    shared?: unknown[];
    entities: SavedEntity[];
}

/** The assets loaded with a file by `sceneLoader`: `loadScene` and `loadWorld` read its `$asset` from them. @internal */
export const fileAssets = new WeakMap<object, Readonly<Record<string, unknown>>>();

/**
 * A global migration of the application: gets the whole file of version `n` (a copy: change it in place, or
 * return a new one) and makes it version `n + 1`.
 */
export type Migration = (data: SaveData) => SaveData | undefined;

/** Global migrations, by the version they start from: `{ 1: v1ToV2, 2: v2ToV3 }`. */
export type Migrations = Readonly<Record<number, Migration>>;

/** What every save and load takes about the warnings. */
export interface WarningOptions {
    /** Called for each value that could not be saved or read. Default: one grouped `console.warn` per call. */
    onWarning?: (warning: SaveWarning) => void;
    /** Throws at the first value that cannot be saved or read, instead of a warning. Default `false`. */
    strict?: boolean;
}

/** Migrations of the format itself, by the version they start from (none yet). @internal */
export const FORMAT_MIGRATIONS: Migrations = {};

/** Collects the warnings of a call: `onWarning`, or a throw in `strict` mode, or one grouped `console.warn` at the end. @internal */
export class Warnings {
    public readonly list: SaveWarning[] = [];
    readonly #label: string;
    readonly #options: WarningOptions;

    public constructor(label: string, options: WarningOptions) {
        this.#label = label;
        this.#options = options;
    }

    public readonly add = (warning: SaveWarning): void => {
        const where = warning.path ? `${warning.path}: ` : "";

        if (this.#options.strict) {
            throw new Error(`${this.#label}: ${where}${warning.message}`);
        }

        this.list.push(warning);
        this.#options.onWarning?.(warning);
    };

    /** The grouped `console.warn`, when nobody listens. */
    public flush(): void {
        if (this.list.length === 0 || this.#options.onWarning) {
            return;
        }

        const lines = this.list.map((warning: SaveWarning): string => {
            const where = warning.path ? `${warning.path}: ` : "";
            return `  ${where}${warning.message}`;
        });
        console.warn(`${this.#label}: ${this.list.length} value(s) not kept\n${lines.join("\n")}`);
    }
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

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
    /** The version of each component written (migrations by component). */
    components: Record<string, number>;
    /** The clock of the World. */
    world?: { time: number; stepCount: number };
    /** Objects used by several entities, written once and referenced by `{ "$shared": index }`. */
    shared?: unknown[];
    entities: SavedEntity[];
}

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

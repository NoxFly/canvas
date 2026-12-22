/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { registerComponent } from "./registry";

/** Storage of a numeric field: one typed array per field, indexed by entity. */
export interface NumericArrays {
    f32: Float32Array;
    f64: Float64Array;
    i8: Int8Array;
    u8: Uint8Array;
    i16: Int16Array;
    u16: Uint16Array;
    i32: Int32Array;
    u32: Uint32Array;
}

export type NumericField = keyof NumericArrays;

declare const refType: unique symbol;

/**
 * A field holding any JS value (a callback, an array, another entity…), stored in a plain array.
 * `'ref'` is enough in JS; in TS, `'ref' as Ref<Entity>` gives the field its type.
 */
export type Ref<T = unknown> = "ref" & { readonly [refType]?: T };

export type FieldType = NumericField | "ref";

/** Field names and types of a component: `{ x: 'f64', y: 'f64', target: 'ref' }`. */
export type Schema = Readonly<Record<string, FieldType>>;

/** The JS type of a field: `number`, or the type given to a `Ref`. */
export type FieldValue<F> = F extends "ref" ? (F extends Ref<infer T> ? T : unknown) : number;

/** The values of a component's fields. */
export type Values<S extends Schema> = { -readonly [K in keyof S]: FieldValue<S[K]> };

/** The storage of a field: a typed array, or a plain array for `'ref'` (`undefined` when unset). */
export type Column<F> = F extends "ref"
    ? (FieldValue<F> | undefined)[]
    : F extends NumericField
      ? NumericArrays[F]
      : never;

/**
 * The storage of a component: one array per field, indexed by entity. The object stays the same,
 * but the typed arrays are replaced when the world grows: read `columns.x[e]`, do not keep `columns.x`
 * across a `create()`.
 */
export type Columns<S extends Schema> = { readonly [K in keyof S]: Column<S[K]> };

/** Turns the values of one version of a component into those of the next one. */
export type ComponentMigration = (values: Record<string, unknown>) => Record<string, unknown>;

/** How a component is saved by `@noxfly/canvas/save`: every key is optional. */
export interface ComponentOptions<S extends Schema = Schema> {
    /** Version of the meaning of its fields, from 1 (default): raise it, and add a step to `migrate`, when it changes. */
    version?: number;
    /**
     * `migrate[n]` turns the values of version `n` into those of `n + 1`; the steps are chained from the version of the
     * file. A field added with a default needs no step.
     */
    migrate?: Readonly<Record<number, ComponentMigration>>;
    /** Former names of the component, read in the files. */
    aliases?: readonly string[];
    /** Fields never written (caches, derived values): they get their default when loaded. */
    transient?: readonly (keyof S & string)[];
    /** Numeric fields that hold the slot of an entity (-1: none): renumbered when a file is loaded. */
    entities?: readonly (keyof S & string)[];
}

let nextId = 0;

/** A kind of data an entity can have; see {@link defineComponent}. */
export class ComponentType<out S extends Schema = Schema> {
    /** Unique among the components of the page. */
    public readonly id = nextId++;
    public readonly name: string;
    public readonly schema: S;
    public readonly fields: readonly string[];
    /** Values given to a new instance (zero, or `undefined` for refs, otherwise). */
    public readonly defaults: Readonly<Partial<Values<S>>>;
    /** Version of the meaning of its fields (see {@link ComponentOptions}). */
    public readonly version: number;
    /** How it is saved. */
    public readonly options: Readonly<ComponentOptions>;

    public constructor(name: string, schema: S, defaults: Partial<Values<S>> = {}, options: ComponentOptions<S> = {}) {
        this.name = name;
        this.schema = schema;
        this.fields = Object.keys(schema);
        this.defaults = defaults;
        this.version = options.version ?? 1;
        this.options = options as ComponentOptions;

        for (const key of Object.keys(defaults)) {
            if (!(key in schema)) {
                throw new Error(`defineComponent: "${name}" has no field "${key}"`);
            }
        }

        if (!Number.isInteger(this.version) || this.version < 1) {
            throw new Error(`defineComponent: the version of "${name}" must be an integer from 1`);
        }

        for (const key of [...(options.transient ?? []), ...(options.entities ?? [])]) {
            if (!(key in schema)) {
                throw new Error(`defineComponent: "${name}" has no field "${key}"`);
            }
        }

        for (const key of options.entities ?? []) {
            if (schema[key] === "ref") {
                throw new Error(`defineComponent: "${name}.${key}" holds an entity slot: it must be numeric (i32)`);
            }
        }

        registerComponent(this as unknown as ComponentType);

        for (const alias of options.aliases ?? []) {
            registerComponent(this as unknown as ComponentType, alias);
        }
    }

    public toString(): string {
        return this.name;
    }
}

/**
 * Declares a component: its name (unique and stable: it is the name written in save files), its fields and their
 * storage type, optional default values and how it is saved. A schema without fields makes a tag.
 * ```
 * const Energy = defineComponent("Energy", { value: "f32", max: "f32" }, { max: 100 });
 * const Frozen = defineComponent("Frozen");
 * const Health = defineComponent("Health", { hp: "f32", target: "i32" }, { target: -1 }, {
 *     version: 2,
 *     migrate: { 1: old => ({ hp: old.life }) },
 *     entities: ["target"],
 * });
 * ```
 */
export function defineComponent<const S extends Schema = Record<never, never>>(
    name: string,
    schema: S = {} as S,
    defaults: Partial<Values<S>> = {},
    options: ComponentOptions<S> = {},
): ComponentType<S> {
    return new ComponentType(name, schema, defaults, options);
}

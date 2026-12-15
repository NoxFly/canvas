/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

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

    public constructor(name: string, schema: S, defaults: Partial<Values<S>> = {}) {
        this.name = name;
        this.schema = schema;
        this.fields = Object.keys(schema);
        this.defaults = defaults;

        for (const key of Object.keys(defaults)) {
            if (!(key in schema)) {
                throw new Error(`defineComponent: "${name}" has no field "${key}"`);
            }
        }
    }

    public toString(): string {
        return this.name;
    }
}

/**
 * Declares a component: its name (for debugging and saving), its fields and their storage type,
 * and optional default values. A schema without fields makes a tag.
 * ```
 * const Energy = defineComponent("Energy", { value: "f32", max: "f32" }, { max: 100 });
 * const Frozen = defineComponent("Frozen");
 * ```
 */
export function defineComponent<const S extends Schema = Record<never, never>>(
    name: string,
    schema: S = {} as S,
    defaults: Partial<Values<S>> = {},
): ComponentType<S> {
    return new ComponentType(name, schema, defaults);
}

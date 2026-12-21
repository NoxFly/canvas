/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Columns, ComponentType, NumericField, Schema, Values } from "./component";

type AnyArray =
    Float32Array | Float64Array | Int8Array | Uint8Array | Int16Array | Uint16Array | Int32Array | Uint32Array;

const ARRAYS: Record<NumericField, new (length: number) => AnyArray> = {
    f32: Float32Array,
    f64: Float64Array,
    i8: Int8Array,
    u8: Uint8Array,
    i16: Int16Array,
    u16: Uint16Array,
    i32: Int32Array,
    u32: Uint32Array,
};

/** The data of one component in one world: a column per field, plus who has it. @internal */
export class Store<S extends Schema = Schema> {
    public readonly type: ComponentType<S>;
    public readonly columns: Columns<S>;
    public has: Uint8Array;
    readonly #numeric: string[] = [];
    readonly #refs: string[] = [];

    public constructor(type: ComponentType<S>, capacity: number) {
        this.type = type;
        this.has = new Uint8Array(capacity);
        const entries: [string, unknown][] = [];

        for (const field of type.fields) {
            const kind = type.schema[field] as string;

            if (kind === "ref") {
                entries.push([field, []]);
                this.#refs.push(field);
            } else {
                const Ctor = ARRAYS[kind as NumericField];

                if (!Ctor) {
                    throw new Error(`defineComponent: "${type.name}.${field}" has an unknown type "${kind}"`);
                }

                entries.push([field, new Ctor(capacity)]);
                this.#numeric.push(field);
            }
        }

        // made at once: an object given its fields one by one by name (`columns[field] = …`) turns into a dictionary
        // past about twenty of them in V8, and every read of a column of a large component slows down
        this.columns = Object.fromEntries(entries) as Columns<S>;
    }

    public grow(capacity: number): void {
        const has = new Uint8Array(capacity);
        has.set(this.has);
        this.has = has;
        const columns = this.columns as unknown as Record<string, AnyArray>;

        for (const field of this.#numeric) {
            const old = columns[field] as AnyArray;
            const next = new (old.constructor as new (length: number) => AnyArray)(capacity);
            next.set(old);
            columns[field] = next;
        }
    }

    /** Sets every field of `index` to its default, then to `values`. */
    public init(index: number, values: Partial<Values<S>> | undefined): void {
        const columns = this.columns as unknown as Record<string, unknown[] | AnyArray>;
        const defaults = this.type.defaults as Record<string, unknown>;

        for (const field of this.#numeric) {
            (columns[field] as AnyArray)[index] = (defaults[field] as number) ?? 0;
        }

        for (const field of this.#refs) {
            (columns[field] as unknown[])[index] = defaults[field];
        }

        if (values) {
            this.assign(index, values);
        }
    }

    public assign(index: number, values: Partial<Values<S>>): void {
        const columns = this.columns as unknown as Record<string, unknown[] | AnyArray>;

        for (const field in values) {
            const column = columns[field];

            if (!column) {
                throw new Error(`World: "${this.type.name}" has no field "${field}"`);
            }

            (column as unknown[])[index] = (values as Record<string, unknown>)[field];
        }
    }

    /** Forgets the refs of `index`, so that they can be garbage collected. */
    public clear(index: number): void {
        this.has[index] = 0;
        const columns = this.columns as unknown as Record<string, unknown[]>;

        for (const field of this.#refs) {
            (columns[field] as unknown[])[index] = undefined;
        }
    }
}

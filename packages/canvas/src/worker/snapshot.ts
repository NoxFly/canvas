/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * What crosses at each step between a worker and the page, besides the journal: the numeric columns of the copied
 * components packed in one transferred buffer (a pool of them), the `"ref"` values that changed, and the whole state
 * (a `WorldSnapshot` of `/save`) at the start and after a resync. @internal
 */
import type { SnapshotQuery, SnapshotStore, WorldSnapshot } from "../save/snapshot";
import type { ComponentType, NumericField } from "../world/component";
import { decodeRef, encodeRef, type RefDecoder, type RefEncoder } from "../world/ref-codec";
import type { Store } from "../world/store";
import { JournalOp } from "../world/world";

type TypedArray =
    Float32Array | Float64Array | Int8Array | Uint8Array | Int16Array | Uint16Array | Int32Array | Uint32Array;

interface TypedArrayType {
    readonly BYTES_PER_ELEMENT: number;
    new (buffer: ArrayBuffer, offset: number, length: number): TypedArray;
}

const ARRAYS: Record<NumericField, TypedArrayType> = {
    f32: Float32Array,
    f64: Float64Array,
    i8: Int8Array,
    u8: Uint8Array,
    i16: Int16Array,
    u16: Uint16Array,
    i32: Int32Array,
    u32: Uint32Array,
};

/** The pool keeps this many buffers: one read by the page, two on their way (two steps in flight at most). */
const POOL_SIZE = 3;

/** The numeric fields and the `"ref"` fields of a component, in the order of its schema. */
interface Fields {
    readonly numeric: readonly string[];
    readonly refs: readonly string[];
}

const fieldsCache = new WeakMap<ComponentType, Fields>();

function fieldsOf(type: ComponentType): Fields {
    let fields = fieldsCache.get(type);

    if (!fields) {
        const numeric: string[] = [];
        const refs: string[] = [];

        for (const field of type.fields) {
            if (type.schema[field] === "ref") {
                refs.push(field);
            } else {
                numeric.push(field);
            }
        }

        fields = { numeric, refs };
        fieldsCache.set(type, fields);
    }

    return fields;
}

function columnsOf(store: Store): Record<string, unknown> {
    return store.columns as unknown as Record<string, unknown>;
}

/** Number of numeric columns of the copied components: the length of a layout. */
export function columnCount(mirror: readonly ComponentType[]): number {
    let count = 0;

    for (const type of mirror) {
        count += fieldsOf(type).numeric.length;
    }

    return count;
}

/**
 * Where each numeric column goes in the buffer of a step, `capacity` values each, aligned to 8 bytes (-1 for a
 * component the World has no store of yet); returns the bytes needed.
 */
export function layoutColumns(
    mirror: readonly ComponentType[],
    stores: readonly (Store | undefined)[],
    capacity: number,
    layout: Int32Array,
): number {
    let offset = 0;
    let k = 0;

    mirror.forEach((type: ComponentType, c: number): void => {
        const store = stores[c];

        for (const field of fieldsOf(type).numeric) {
            if (store) {
                offset = Math.ceil(offset / 8) * 8;
                layout[k] = offset;
                offset += capacity * ARRAYS[type.schema[field] as NumericField].BYTES_PER_ELEMENT;
            } else {
                layout[k] = -1;
            }

            k++;
        }
    });

    return offset;
}

/**
 * Copies the numeric columns, up to `count` slots, into `buffer` at the places of `layout` (in the worker); returns
 * the bytes copied.
 */
export function packColumns(
    mirror: readonly ComponentType[],
    stores: readonly (Store | undefined)[],
    layout: Int32Array,
    buffer: ArrayBuffer,
    capacity: number,
    count: number,
): number {
    let k = 0;
    let copied = 0;

    mirror.forEach((type: ComponentType, c: number): void => {
        const store = stores[c];
        const columns = store ? columnsOf(store) : null;

        for (const field of fieldsOf(type).numeric) {
            const offset = layout[k++] as number;

            if (columns && offset >= 0) {
                const Type = ARRAYS[type.schema[field] as NumericField];
                const column = columns[field] as TypedArray;
                const view = new Type(buffer, offset, capacity);
                view.set(column.subarray(0, count));
                copied += count * Type.BYTES_PER_ELEMENT;
            }
        }
    });

    return copied;
}

/**
 * Points the numeric columns of the page's stores at views of `buffer` (on the page): no copy. The arrays the World
 * had are replaced, as when it grows.
 */
export function adoptColumns(
    mirror: readonly ComponentType[],
    stores: readonly Store[],
    layout: Int32Array,
    buffer: ArrayBuffer,
    capacity: number,
): void {
    let k = 0;

    mirror.forEach((type: ComponentType, c: number): void => {
        const columns = columnsOf(stores[c] as Store);

        for (const field of fieldsOf(type).numeric) {
            const offset = layout[k++] as number;

            if (offset >= 0) {
                const Type = ARRAYS[type.schema[field] as NumericField];
                columns[field] = new Type(buffer, offset, capacity);
            }
        }
    });
}

/** Gives the stores their own arrays again (copies of the views): before their buffer leaves, or a restore. */
export function ownColumns(mirror: readonly ComponentType[], stores: readonly Store[]): void {
    mirror.forEach((type: ComponentType, c: number): void => {
        const columns = columnsOf(stores[c] as Store);

        for (const field of fieldsOf(type).numeric) {
            columns[field] = (columns[field] as TypedArray).slice();
        }
    });
}

/** The buffers of the steps, used again once the page gives them back. */
export class ColumnPool {
    readonly #free: ArrayBuffer[] = [];

    /** A buffer of `bytes` at least: a free one, or a new one with some room to grow. */
    public take(bytes: number): ArrayBuffer {
        const free = this.#free;
        const at = free.findIndex((buffer: ArrayBuffer): boolean => buffer.byteLength >= bytes);

        if (at >= 0) {
            return free.splice(at, 1)[0] as ArrayBuffer;
        }

        const size = Math.ceil((bytes * 1.25) / 8) * 8;
        return new ArrayBuffer(size);
    }

    public give(buffer: ArrayBuffer): void {
        if (this.#free.length < POOL_SIZE) {
            this.#free.push(buffer);
        }
    }
}

/** A value never stored in a `"ref"` field: forces the next one to be sent. */
const UNSENT = Symbol("unsent");

/**
 * The `"ref"` values sent to the page, per copied component, field and slot: only the ones that changed since (by
 * identity) are sent again, encoded by the codecs of `/world` as in a transferable snapshot.
 */
export class RefTracker {
    readonly #mirror: readonly ComponentType[];
    /** By component, then by `"ref"` field: the value sent for each slot. */
    readonly #sent: unknown[][][];

    public constructor(mirror: readonly ComponentType[]) {
        this.#mirror = mirror;
        this.#sent = mirror.map((type: ComponentType): unknown[][] => fieldsOf(type).refs.map((): unknown[] => []));
    }

    /** A slot whose values must all be sent again (created, freed); `component` for one component only (added). */
    public forget(index: number, component = -1): void {
        this.#sent.forEach((fields: unknown[][], c: number): void => {
            if (component < 0 || component === c) {
                // a slot not reached yet is unsent already
                for (const sent of fields) {
                    if (index < sent.length) {
                        sent[index] = UNSENT;
                    }
                }
            }
        });
    }

    /** After the whole state was sent: what the page holds now. */
    public prime(stores: readonly (Store | undefined)[], count: number): void {
        this.#mirror.forEach((type: ComponentType, c: number): void => {
            const store = stores[c];
            const columns = store ? columnsOf(store) : null;

            fieldsOf(type).refs.forEach((field: string, j: number): void => {
                const column = columns?.[field] as unknown[] | undefined;
                const sent = this.#sent[c]?.[j] as unknown[];
                sent.length = 0;

                for (let i = 0; i < count; i++) {
                    sent[i] = store?.has[i] === 1 ? column?.[i] : UNSENT;
                }
            });
        });
    }

    /** Appends `component, field, slot, value` for each value that changed, encoded; then remembers them. */
    public diff(stores: readonly (Store | undefined)[], count: number, encoder: RefEncoder, out: unknown[]): void {
        this.#mirror.forEach((type: ComponentType, c: number): void => {
            const store = stores[c];

            if (!store) {
                return;
            }

            const columns = columnsOf(store);
            const has = store.has;

            fieldsOf(type).refs.forEach((field: string, j: number): void => {
                const column = columns[field] as unknown[];
                const sent = this.#sent[c]?.[j] as unknown[];

                for (let i = sent.length; i < count; i++) {
                    sent[i] = UNSENT;
                }

                for (let i = 0; i < count; i++) {
                    if (has[i] !== 1) {
                        sent[i] = UNSENT;
                        continue;
                    }

                    const value = column[i];

                    if (value !== sent[i]) {
                        sent[i] = value;
                        encoder.path = `entity ${i} › ${type.name}.${field}`;
                        out.push(c, j, i, encodeRef(value, encoder));
                    }
                }
            });
        });
    }
}

/** Writes the `"ref"` values of a frame on the page, once its entities exist. */
export function applyRefs(
    mirror: readonly ComponentType[],
    stores: readonly Store[],
    refs: readonly unknown[],
    decoder: RefDecoder,
): void {
    for (let i = 0; i + 3 < refs.length; i += 4) {
        const c = refs[i] as number;
        const type = mirror[c] as ComponentType;
        const field = fieldsOf(type).refs[refs[i + 1] as number] as string;
        const slot = refs[i + 2] as number;
        const column = columnsOf(stores[c] as Store)[field] as unknown[];
        decoder.path = `entity ${slot} › ${type.name}.${field}`;
        column[slot] = decodeRef(refs[i + 3], decoder);
    }
}

/**
 * The journal of a step for the page: the components numbered as in the list copied (the others left out), and the
 * values of the slots touched forgotten by the tracker.
 */
export function translateJournal(
    ops: readonly number[],
    mirrorIndex: ReadonlyMap<number, number>,
    tracker: RefTracker,
): Int32Array {
    const out: number[] = [];
    let i = 0;

    while (i < ops.length) {
        const op = ops[i] as number;
        const index = ops[i + 1] as number;

        if (op === JournalOp.Create || op === JournalOp.Release) {
            const size = op === JournalOp.Create ? 3 : 2;
            out.push(...ops.slice(i, i + size));
            tracker.forget(index);
            i += size;
        } else if (op === JournalOp.Parent) {
            out.push(...ops.slice(i, i + 4));
            i += 4;
        } else {
            const c = mirrorIndex.get(ops[i + 2] as number);

            if (c !== undefined) {
                out.push(op, index, c);

                if (op === JournalOp.Add) {
                    tracker.forget(index, c);
                }
            }

            i += 3;
        }
    }

    return Int32Array.from(out);
}

/** The components of a query, from the key of a transferable snapshot (`"A,B|C"`). */
function queryNames(key: string): string[] {
    return key.split(/[,|]/).filter((name: string): boolean => name !== "");
}

/**
 * A full transferable snapshot cut down to the components copied to the page: their stores, the queries made of them
 * only, no state of the physics engine.
 */
export function mirrorSnapshot(snap: WorldSnapshot, names: ReadonlySet<string>): WorldSnapshot {
    const stores = snap.stores.filter((entry: SnapshotStore): boolean => names.has(entry.type as string));
    const full = snap.full;

    if (!full) {
        return { ...snap, stores };
    }

    const queries = full.queries.filter((entry: SnapshotQuery): boolean =>
        queryNames(entry.query as string).every((name: string): boolean => names.has(name)),
    );

    return { ...snap, stores, full: { ...full, queries, physics: null } };
}

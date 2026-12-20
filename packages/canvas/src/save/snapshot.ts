/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { ComponentType } from "../world/component";
import type { Entity } from "../world/entity";
import type { PhysicsSnapshot } from "../world/physics-engine";
import type { Query } from "../world/query";
import { decodeRef, encodeRef, RefDecoder, RefEncoder } from "../world/ref-codec";
import { componentNamed, runAfterLoad } from "../world/registry";
import type { Store } from "../world/store";
import { World, type WorldRaw } from "../world/world";
import { type WarningOptions, Warnings } from "./format";

/** An object whose state a snapshot keeps (`snapshot(world, { with: [object] })`): a timer, a state machine… */
export interface Snapshotable {
    /** Its state: kept by identity, or copied with `postMessage` for a transferable snapshot. */
    snapshot(): unknown;
    restore(state: unknown): void;
}

/** An object whose state is read and set through a `state` property, as `Random` (`random.state`). */
export interface StateHolder {
    state: unknown;
}

/** What `with` takes: objects whose state goes along with the World's. */
export type SnapshotPart = Snapshotable | StateHolder;

/** A World, or a scene (anything that has a `world`): a scene also keeps its tables of actors. */
export type SnapshotTarget = World | { readonly world: World };

/** Settings of {@link snapshot}. */
export interface SnapshotOptions extends WarningOptions {
    /**
     * A partial snapshot: the values of these components only, given back to the entities that are still the same
     * (same slot, same generation) and still have them. Much lighter: a frame of a rewind.
     */
    components?: readonly ComponentType[];
    /**
     * `"keep"` (default): the values of `"ref"` fields are kept as they are (same objects), to restore the same World.
     * `"encode"`: they go through the codecs, as in a file (entities by slot, assets by key, named values, codecs): the
     * snapshot can then be copied to a worker with `postMessage(snap, snap.transfer)`.
     */
    refs?: "keep" | "encode";
    /** With `refs: "encode"`: the result of `loadAssets`, whose objects are written by their key. */
    assets?: Readonly<Record<string, unknown>>;
    /** Other objects whose state goes along: `Random` generators, `Snapshotable` objects of the game. */
    with?: readonly SnapshotPart[];
}

/** Settings of {@link restore}. */
export interface RestoreOptions extends WarningOptions {
    /** For a snapshot of `refs: "encode"`: the assets that hold the objects written by their key. */
    assets?: Readonly<Record<string, unknown>>;
    /**
     * For a snapshot of `refs: "encode"`: the objects of its `with`, in the same order (their states are given back to
     * them). A snapshot that keeps its refs knows them already.
     */
    with?: readonly SnapshotPart[];
}

/** The values of one component, in a snapshot. @internal */
export interface SnapshotStore {
    /** The component (`refs: "keep"`), or its name (`refs: "encode"`). */
    readonly type: ComponentType | string;
    /** Which slots have it. */
    readonly has: Uint8Array;
    /** By field: a copy of its column, up to the last slot used. */
    readonly columns: Readonly<Record<string, ArrayLike<unknown>>>;
}

/** The order of a query (of drawing, for `[Transform, Shape]`), in a snapshot. @internal */
export interface SnapshotQuery {
    /** The query (`refs: "keep"`), or the names of its components (`refs: "encode"`). */
    readonly query: Query | string;
    readonly order: Uint32Array;
}

/** What a full snapshot keeps besides the values. @internal */
export interface FullSnapshot {
    readonly capacity: number;
    readonly count: number;
    readonly state: Uint8Array;
    readonly free: Uint32Array;
    /** The facades by slot (`refs: "keep"`): the same objects come back to life, actors included. */
    readonly facades: readonly (Entity | undefined)[] | null;
    readonly queries: readonly SnapshotQuery[];
    /** The lists of children, `parent, count, child…`. */
    readonly children: Int32Array;
    readonly physics: PhysicsSnapshot | null;
    /** The tables of actors of a scene (`refs: "keep"`). */
    readonly scene: unknown;
}

/**
 * The state of a World in memory, made by {@link snapshot} and given back by {@link restore}: exact (same slots,
 * same facades, same order of drawing) when it is full, values only when it is partial.
 */
export interface WorldSnapshot {
    readonly kind: "full" | "partial";
    readonly refs: "keep" | "encode";
    /** The clock of the World when it was taken. */
    readonly time: number;
    readonly stepCount: number;
    /** The buffers to move with it: `postMessage(snap, snap.transfer)` (`refs: "encode"`; empty otherwise). */
    readonly transfer: ArrayBuffer[];
    /** @internal Slots in use when it was taken. */
    readonly next: number;
    /** @internal */
    readonly generation: Uint32Array;
    /** @internal */
    readonly stores: readonly SnapshotStore[];
    /** @internal Null for a partial snapshot. */
    readonly full: FullSnapshot | null;
    /** @internal The states of `with`, with their objects when the refs are kept. */
    readonly parts: readonly { readonly object: SnapshotPart | null; readonly state: unknown }[];
}

type TypedArray =
    Float32Array | Float64Array | Int8Array | Uint8Array | Int16Array | Uint16Array | Int32Array | Uint32Array;

/** A scene: its world, and its tables of actors. */
interface StatefulTarget {
    readonly world: World;
    snapshotState?(): unknown;
    restoreState?(state: unknown): void;
}

const ALIVE = 1;

function worldOf(target: SnapshotTarget, action: string): World {
    const world = target instanceof World ? target : target?.world;

    if (!(world instanceof World)) {
        throw new Error(`${action}: the first argument must be a World (createWorld) or a scene`);
    }

    return world;
}

/** Names the components of a query, for a snapshot copied to another thread (component ids differ there). */
function queryKey(query: Query): string {
    const all = query.all.map((type: ComponentType): string => type.name).sort();
    const none = query.none.map((type: ComponentType): string => type.name).sort();
    return `${all}|${none}`;
}

/** Copies the start of a typed array; its buffer goes to the transfer list when there is one. */
function copyOf<T extends TypedArray>(array: T, end: number, transfer: ArrayBuffer[] | null): T {
    const copy = array.slice(0, end) as T;
    transfer?.push(copy.buffer as ArrayBuffer);
    return copy;
}

/** The values of one store, up to `end`. */
function storeState(
    store: Store,
    end: number,
    encoder: RefEncoder | null,
    transfer: ArrayBuffer[] | null,
): SnapshotStore {
    const type = store.type;
    const columns = store.columns as unknown as Record<string, unknown[] | TypedArray>;
    const saved: Record<string, ArrayLike<unknown>> = {};

    for (const field of type.fields) {
        const column = columns[field] as unknown[] | TypedArray;

        if (type.schema[field] !== "ref") {
            saved[field] = copyOf(column as TypedArray, end, transfer);
        } else if (encoder) {
            const encoded: unknown[] = new Array(end);

            for (let i = 0; i < end; i++) {
                if (store.has[i] === 1) {
                    encoder.path = `entity ${i} › ${type.name}.${field}`;
                    encoded[i] = encodeRef(column[i], encoder);
                }
            }

            saved[field] = encoded;
        } else {
            saved[field] = (column as unknown[]).slice(0, end);
        }
    }

    return { type: encoder ? type.name : type, has: copyOf(store.has, end, transfer), columns: saved };
}

function readPart(part: SnapshotPart): unknown {
    return "snapshot" in part ? part.snapshot() : part.state;
}

function writePart(part: SnapshotPart, state: unknown): void {
    if ("restore" in part) {
        part.restore(state);
    } else {
        part.state = state;
    }
}

/**
 * Takes the state of a World (or of a scene) in memory, to give it back later with {@link restore}.
 * - **Full** (default): slots, generations, free list, every component, the facades (actors included), the order of
 *   the queries (so of drawing), the parents, the clock, the state of the physics engine (`snapshot()` of
 *   `world.physics`) and, for a scene, its tables of actors. Throws inside a system.
 * - **Partial** (`components`): the values of these components only, for a frame of a rewind.
 * - **Transferable** (`refs: "encode"`): `"ref"` values through the codecs; `postMessage(snap, snap.transfer)`.
 * ```
 * const start = snapshot(world);
 * restore(world, start);
 * frames.push(snapshot(world, { components: [Transform, Velocity] }));
 * ```
 */
export function snapshot(target: SnapshotTarget, options: SnapshotOptions = {}): WorldSnapshot {
    const world = worldOf(target, "snapshot");
    const raw = world.raw();
    const partial = options.components !== undefined;

    if (raw.locked && !partial) {
        throw new Error("snapshot: not inside a system or a draw of the world (a partial snapshot can be taken there)");
    }

    const encode = options.refs === "encode";
    const warnings = new Warnings("snapshot", options);
    const transfer: ArrayBuffer[] | null = encode ? [] : null;
    const encoder = encode
        ? new RefEncoder({ target: "transfer", world, assets: options.assets, onWarning: warnings.add })
        : null;
    const next = raw.next;
    const stores: SnapshotStore[] = [];
    const types =
        options.components ?? raw.stores.map((store: Store | undefined): ComponentType | undefined => store?.type);

    for (const type of types) {
        const store = type ? raw.stores[type.id] : undefined;

        if (store) {
            stores.push(storeState(store, next, encoder, transfer));
        }
    }

    const full = partial ? null : fullState(target, world, raw, encode, transfer);
    const parts = (options.with ?? []).map((object: SnapshotPart): { object: SnapshotPart | null; state: unknown } => {
        const state = readPart(object);
        return { object: encode ? null : object, state };
    });
    const all = transfer ? transfer.concat(encoder?.transfers ?? []) : [];
    warnings.flush();

    return {
        kind: partial ? "partial" : "full",
        refs: encode ? "encode" : "keep",
        time: world.time,
        stepCount: world.stepCount,
        transfer: all,
        next,
        generation: copyOf(raw.generation, next, transfer),
        stores,
        full,
        parts,
    };
}

function fullState(
    target: SnapshotTarget,
    world: World,
    raw: WorldRaw,
    encode: boolean,
    transfer: ArrayBuffer[] | null,
): FullSnapshot {
    const next = raw.next;
    const free = Uint32Array.from(raw.free);
    const children = raw.hierarchy.lists();
    const queries = raw.queries.map((query: Query): SnapshotQuery => {
        const order = query.order();
        transfer?.push(order.buffer as ArrayBuffer);
        return { query: encode ? queryKey(query) : query, order };
    });
    const stateful = target as StatefulTarget;
    transfer?.push(free.buffer as ArrayBuffer, children.buffer as ArrayBuffer);

    return {
        capacity: raw.capacity,
        count: raw.count,
        state: copyOf(raw.state, next, transfer),
        free,
        facades: encode ? null : raw.facades.slice(0, next),
        queries,
        children,
        physics: world.physics?.snapshot?.() ?? null,
        scene: !encode && stateful.snapshotState ? stateful.snapshotState() : null,
    };
}

/** The component of a stored entry: itself, or found by its name. */
function typeOf(entry: SnapshotStore): ComponentType {
    if (typeof entry.type !== "string") {
        return entry.type;
    }

    const type = componentNamed(entry.type);

    if (!type) {
        throw new Error(`restore: no component named "${entry.type}" here (define it in this thread too)`);
    }

    return type;
}

/**
 * Gives a World (or a scene) the state of a {@link snapshot}. A full one makes it exactly as it was: the entities
 * destroyed since come back with the same facades (a kept `Actor` is alive again), those created since are gone, the
 * order of drawing and the parents are the same, the physics engine takes its own state back (`restore()` of
 * `world.physics`, or `reset()` without one), then the hooks of `registerAfterLoad` run. A partial one only writes its
 * values back. Throws inside a system for a full one.
 */
export function restore(target: SnapshotTarget, snap: WorldSnapshot, options: RestoreOptions = {}): void {
    const world = worldOf(target, "restore");
    const warnings = new Warnings("restore", options);
    const decoder =
        snap.refs === "encode"
            ? new RefDecoder({ target: "transfer", world, assets: options.assets, onWarning: warnings.add })
            : null;

    if (snap.full) {
        restoreFull(world, snap, snap.full, decoder);
    } else {
        restorePartial(world, snap, decoder);
    }

    world.setTime(snap.time, snap.stepCount);
    const stateful = target as StatefulTarget;

    if (snap.full?.scene && stateful.restoreState) {
        stateful.restoreState(snap.full.scene);
    }

    snap.parts.forEach((part: { object: SnapshotPart | null; state: unknown }, i: number): void => {
        const object = part.object ?? options.with?.[i];

        if (object) {
            writePart(object, part.state);
        } else {
            warnings.add({ path: `with[${i}]`, message: "no object to give this state to (the `with` option)" });
        }
    });

    if (snap.full) {
        const living: number[] = [];

        for (let i = 0; i < snap.next; i++) {
            if (snap.full.state[i] === ALIVE) {
                living.push(i);
            }
        }

        runAfterLoad(world, { kind: "restore", entities: living });
    }

    warnings.flush();
}

/** Writes a `"ref"` column back: as kept, or decoded (once the entities it may point to are alive again). */
function writeRefs(
    column: unknown[],
    saved: ArrayLike<unknown>,
    slots: Iterable<number>,
    decoder: RefDecoder | null,
    label: string,
): void {
    for (const slot of slots) {
        if (decoder) {
            decoder.path = `entity ${slot} › ${label}`;
            column[slot] = decodeRef(saved[slot], decoder);
        } else {
            column[slot] = saved[slot];
        }
    }
}

function restoreFull(world: World, snap: WorldSnapshot, full: FullSnapshot, decoder: RefDecoder | null): void {
    const raw = world.raw(full.capacity);

    if (raw.locked) {
        throw new Error(
            "restore: not inside a system or a draw of the world (a partial snapshot can be restored there)",
        );
    }

    const next = snap.next;
    // the slots used since the snapshot are cleared as well
    const end = Math.max(next, raw.next);
    const { state, generation, free, facades } = raw;
    state.set(full.state);
    state.fill(0, next, end);
    generation.set(snap.generation);

    for (let i = next; i < end; i++) {
        // a slot used only after the snapshot: a facade made for it must stay dead when the slot is taken again
        generation[i] = ((generation[i] as number) + 1) >>> 0;
    }

    free.length = 0;

    for (const slot of full.free) {
        free.push(slot);
    }

    for (let i = 0; i < end; i++) {
        const kept = full.facades?.[i];
        const current = facades[i];

        if (kept?.world === world) {
            facades[i] = kept;
        } else if (current && (state[i] !== ALIVE || current.generation !== generation[i])) {
            facades[i] = undefined;
        }
    }

    const written = new Set<Store>();
    const refs: [unknown[], ArrayLike<unknown>, SnapshotStore, string][] = [];

    for (const entry of snap.stores) {
        const type = typeOf(entry);
        // makes its store when the World has none yet
        world.fields(type);
        const store = raw.stores[type.id] as Store;
        const columns = store.columns as unknown as Record<string, unknown[] | TypedArray>;
        written.add(store);
        store.has.set(entry.has);
        store.has.fill(0, next, end);

        for (const field of type.fields) {
            const column = columns[field] as unknown[] | TypedArray;
            const saved = entry.columns[field];

            if (type.schema[field] === "ref") {
                // nothing above the slots in use; written after the structure: a decoded entity must be alive
                (column as unknown[]).length = Math.min((column as unknown[]).length, next);
                refs.push([column as unknown[], saved ?? [], entry, `${type.name}.${field}`]);
            } else if (saved) {
                (column as TypedArray).set(saved as TypedArray);
                (column as TypedArray).fill(0, next, end);
            }
        }
    }

    for (const store of raw.stores) {
        if (store && !written.has(store)) {
            for (let i = 0; i < end; i++) {
                if (store.has[i] === 1) {
                    store.clear(i);
                }
            }
        }
    }

    const orders = new Map<Query, ArrayLike<number>>();
    // a snapshot from another thread names the components of its queries: the ids differ there
    const byKey = decoder
        ? new Map(raw.queries.map((query: Query): [string, Query] => [queryKey(query), query]))
        : null;

    for (const entry of full.queries) {
        const query = typeof entry.query === "string" ? byKey?.get(entry.query) : entry.query;

        if (query) {
            orders.set(query, entry.order);
        }
    }

    world.resync(next, full.count, orders, full.children);

    for (const [column, saved, entry, label] of refs) {
        const slots: number[] = [];

        for (let i = 0; i < next; i++) {
            if (entry.has[i] === 1) {
                slots.push(i);
            } else {
                column[i] = undefined;
            }
        }

        writeRefs(column, saved, slots, decoder, label);
    }

    const physics = world.physics;

    if (physics?.restore && full.physics?.engine === physics.kind) {
        physics.restore(full.physics);
    } else {
        physics?.reset();
    }
}

function restorePartial(world: World, snap: WorldSnapshot, decoder: RefDecoder | null): void {
    const raw = world.raw();
    const end = Math.min(snap.next, raw.next);

    for (const entry of snap.stores) {
        const type = typeOf(entry);
        const store = raw.stores[type.id];

        if (!store) {
            continue;
        }

        // only the entities that are still the same, and still have the component
        const slots: number[] = [];

        for (let i = 0; i < end; i++) {
            const same = raw.state[i] === ALIVE && raw.generation[i] === snap.generation[i];

            if (same && entry.has[i] === 1 && store.has[i] === 1) {
                slots.push(i);
            }
        }

        const columns = store.columns as unknown as Record<string, unknown[] | TypedArray>;

        for (const field of type.fields) {
            const column = columns[field] as unknown[] | TypedArray;
            const saved = entry.columns[field];

            if (!saved) {
                continue;
            }

            if (type.schema[field] === "ref") {
                writeRefs(column as unknown[], saved, slots, decoder, `${type.name}.${field}`);
            } else {
                for (const slot of slots) {
                    (column as TypedArray)[slot] = saved[slot] as number;
                }
            }
        }
    }
}

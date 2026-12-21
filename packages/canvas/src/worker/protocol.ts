/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The messages between a page and the worker of its simulation. Types only. Every message names its source
 * (`shard`, 0 for now): a page may one day read several workers for one World, each its own range of slots.
 */
import type { WorldSnapshot } from "../save/snapshot";
import type { FieldType } from "../world/component";
import type { InputSnapshot } from "./input-state";

/** What a page and a worker talk through: a `Worker`, the scope of a worker, a `MessagePort`. */
export interface Port {
    postMessage(message: unknown, transfer: Transferable[]): void;
    addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
    removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
}

/** A component copied to the page: its name and its fields, checked against the worker's. */
export interface MirroredComponent {
    readonly name: string;
    readonly schema: Readonly<Record<string, FieldType>>;
}

/** Worker → page, once the module is evaluated: the page may open it. */
export interface HelloMessage {
    readonly t: "hello";
}

/** Page → worker: the settings of the World (its capacity, the components copied to the page). */
export interface OpenMessage {
    readonly t: "open";
    readonly shard: number;
    readonly capacity: number;
    readonly components: readonly MirroredComponent[];
}

/** Page → worker: one step. */
export interface StepMessage {
    readonly t: "step";
    readonly shard: number;
    readonly step: number;
    readonly dt: number;
    /** `null` when the input is not relayed. */
    readonly input: InputSnapshot | null;
    /** What `sketch.simulation.send` queued, applied before the step, in order. */
    readonly messages: readonly [string, unknown][];
    /** The buffers of the columns the page no longer reads: back to the pool. */
    readonly buffers: readonly ArrayBuffer[];
    /** The page lost track of the World: the next frame carries the whole state. */
    readonly resync: boolean;
}

/** Worker → page: the World after `setup`, as `snapshot(world, { refs: "encode" })` gives it. */
export interface ReadyMessage {
    readonly t: "ready";
    readonly shard: number;
    readonly snapshot: WorldSnapshot;
}

/** Worker → page: the result of one step. */
export interface FrameMessage {
    readonly t: "frame";
    readonly shard: number;
    readonly step: number;
    readonly time: number;
    readonly stepCount: number;
    readonly count: number;
    readonly capacity: number;
    /** Duration of the step in the worker, in ms. */
    readonly stepTime: number;
    /** The changes of structure (`JournalOp`), with the components numbered as in `open`. */
    readonly journal: Int32Array;
    /** Bytes of the columns copied into `buffer`: up to the last slot in use, not the whole buffer. */
    readonly bytes: number;
    /** The numeric columns of the copied components, `capacity` long each, filled up to the last slot in use. */
    readonly buffer: ArrayBuffer | null;
    /** Byte offset of each numeric column (copied components, then fields, in order); -1 when the store is missing. */
    readonly layout: Int32Array;
    /** Changed `"ref"` values: `component, field, slot, value`, encoded as the snapshots do. */
    readonly refs: readonly unknown[];
    /** What `sim.emit` sent during the step. */
    readonly events: readonly [string, unknown][];
    /** The whole state instead of the journal and the columns (after a restore in the worker, or when asked). */
    readonly resync: WorldSnapshot | null;
}

/** Worker → page: an error, with where it happened. */
export interface ErrorMessage {
    readonly t: "error";
    readonly message: string;
    readonly stack: string;
    readonly phase: "setup" | "update" | "message";
}

export type PageMessage = OpenMessage | StepMessage;

export type WorkerMessage = HelloMessage | ReadyMessage | FrameMessage | ErrorMessage;

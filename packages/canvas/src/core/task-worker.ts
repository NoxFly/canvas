/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Runs the heavy tasks of the library (GIF encoding, normal maps) in a worker, out of the user's sight. The
 * worker is made from the text of a pure function (a Blob URL), so it needs no bundler, works from a CDN and in
 * the IIFE build. Not part of the public API: `/capture` and `/webgl` import it. @internal
 */

import { warnOnce } from "../render/paint";

/**
 * A pure function: no import, no variable from outside, only its parameter and the globals of a worker. It
 * runs from its text (`kernel.toString()`) in a Blob worker, so a `function` or an arrow function, never a
 * method written `name() {}`. Its result is copied back, and the buffers it holds (an `ArrayBuffer`, a typed
 * array, or one of them in a property of an object or an array) are moved, not copied.
 */
export type TaskKernel<I, O> = (input: I) => O | Promise<O>;

/** How `runTask` runs a kernel. */
export interface TaskOptions {
    /** Buffers of the input moved to the worker instead of copied: they cannot be read after the call. */
    transfer?: Transferable[];
    /**
     * Whether the load is worth a worker. `false` runs the kernel on this thread; a number is the size in
     * bytes of `transfer` from which a worker runs it. Default `true`: always in a worker.
     */
    threshold?: boolean | number;
}

/** A task sent to a worker. */
interface TaskRequest {
    id: number;
    input: unknown;
}

/** The answer of a worker: `READY` once it runs, then the result or the error of each task. */
interface TaskReply {
    id: number;
    output?: unknown;
    error?: string;
}

/** The global scope of a dedicated worker, as `serve` uses it. */
interface TaskScope {
    onmessage: ((event: MessageEvent<TaskRequest>) => void) | null;
    postMessage(message: TaskReply, transfer?: Transferable[]): void;
}

/** A call waiting for its result. */
interface Task {
    input: unknown;
    transfer: Transferable[];
    resolve: (output: unknown) => void;
    reject: (reason: unknown) => void;
}

/** The worker of one kernel. */
interface Runner {
    worker: Worker;
    /** The tasks are held until the worker runs: if it never does, they still have their buffers. */
    ready: boolean;
    waiting: Task[];
    sent: Map<number, Task>;
}

type AnyKernel = TaskKernel<unknown, unknown>;

const READY = -1;

const runners = new Map<AnyKernel, Runner>();

let nextId = 0;

/** Set once a worker failed to start (a Content-Security-Policy without `worker-src blob:`): the page runs all. */
let blocked = false;

/** No worker can start on this page: from now on every task runs here. */
function block(): void {
    blocked = true;
    warnOnce("task-worker", "no worker can start (Content-Security-Policy without worker-src blob:?): tasks run here.");
}

/**
 * The worker side, sent as text with the kernel: runs each task in turn and answers with its result. Pure as
 * a kernel, for the same reason.
 */
function serve(scope: TaskScope, kernel: AnyKernel): void {
    const buffersOf = (value: unknown): ArrayBuffer[] => {
        const isContainer = typeof value === "object" && value !== null && !ArrayBuffer.isView(value);
        const values = isContainer && !(value instanceof ArrayBuffer) ? Object.values(value) : [value];
        const buffers = new Set<ArrayBuffer>();

        for (const item of values) {
            if (item instanceof ArrayBuffer) {
                buffers.add(item);
            } else if (ArrayBuffer.isView(item) && item.buffer instanceof ArrayBuffer) {
                buffers.add(item.buffer);
            }
        }

        return [...buffers];
    };

    scope.onmessage = async (event: MessageEvent<TaskRequest>): Promise<void> => {
        const { id, input } = event.data;

        try {
            const output = await kernel(input);
            scope.postMessage({ id, output }, buffersOf(output));
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            scope.postMessage({ id, error: message });
        }
    };

    // READY, written out: this function is sent alone, without the constants of the module
    scope.postMessage({ id: -1 });
}

/** Runs the kernel on this thread, still answering later, as a worker would. */
async function runHere(kernel: AnyKernel, input: unknown): Promise<unknown> {
    return kernel(input);
}

function settleHere(kernel: AnyKernel, task: Task): void {
    runHere(kernel, task.input).then(task.resolve, task.reject);
}

function send(runner: Runner, task: Task): void {
    const id = nextId++;
    const request: TaskRequest = { id, input: task.input };
    runner.sent.set(id, task);
    runner.worker.postMessage(request, task.transfer);
}

function byteSize(transfer: readonly Transferable[]): number {
    let bytes = 0;

    for (const item of transfer) {
        if (item instanceof ArrayBuffer) {
            bytes += item.byteLength;
        }
    }

    return bytes;
}

function startFailed(kernel: AnyKernel, runner: Runner, event: Event): void {
    const message = "message" in event && typeof event.message === "string" ? event.message : "";

    // a script error is a bug of the kernel, not a page that forbids workers: the tasks fail
    if (message) {
        const error = new Error(`task worker: ${message}`);

        for (const task of runner.waiting) {
            task.reject(error);
        }

        return;
    }

    block();

    for (const task of runner.waiting) {
        settleHere(kernel, task);
    }
}

/** The worker of a kernel, made at its first task and kept; `null` when no worker can run it. */
function runnerOf(kernel: AnyKernel): Runner | null {
    const known = runners.get(kernel);

    if (known || blocked || typeof Worker === "undefined") {
        return known ?? null;
    }

    const source = `(${String(serve)})(self, ${String(kernel)});`;
    const blob = new Blob([source], { type: "text/javascript" });
    const url = URL.createObjectURL(blob);
    let worker: Worker;

    try {
        worker = new Worker(url);
    } catch {
        URL.revokeObjectURL(url);
        block();
        return null;
    }

    const runner: Runner = { worker, ready: false, waiting: [], sent: new Map() };

    worker.onmessage = (event: MessageEvent<TaskReply>): void => {
        const { id, output, error } = event.data;

        if (id === READY) {
            runner.ready = true;
            URL.revokeObjectURL(url);

            for (const task of runner.waiting) {
                send(runner, task);
            }

            runner.waiting.length = 0;
            return;
        }

        const task = runner.sent.get(id);
        runner.sent.delete(id);

        if (error === undefined) {
            task?.resolve(output);
        } else {
            task?.reject(new Error(`task worker: ${error}`));
        }
    };

    worker.onerror = (event: Event): void => {
        event.preventDefault();
        worker.terminate();
        URL.revokeObjectURL(url);
        runners.delete(kernel);

        if (!runner.ready) {
            startFailed(kernel, runner, event);
            return;
        }

        // the inputs went to the worker with their buffers: the page cannot run them again
        const error = new Error("task worker: the worker stopped");

        for (const task of runner.sent.values()) {
            task.reject(error);
        }
    };

    runners.set(kernel, runner);
    return runner;
}

/**
 * Runs a pure kernel in a shared Blob worker (one per kernel, made at its first task), or on this thread
 * below `threshold` or when no worker starts. Either way the result comes later; one worker runs the tasks of
 * its kernel in the order of the calls.
 */
export function runTask<I, O>(kernel: TaskKernel<I, O>, input: I, options: TaskOptions = {}): Promise<O> {
    const anyKernel = kernel as AnyKernel;
    const transfer = options.transfer ?? [];
    const threshold = options.threshold ?? true;
    const worthIt = typeof threshold === "number" ? byteSize(transfer) >= threshold : threshold;
    const runner = worthIt ? runnerOf(anyKernel) : null;

    if (!runner) {
        return runHere(anyKernel, input) as Promise<O>;
    }

    return new Promise<O>((resolve, reject) => {
        const task: Task = { input, transfer, resolve: resolve as (output: unknown) => void, reject };

        if (runner.ready) {
            send(runner, task);
        } else {
            runner.waiting.push(task);
        }
    });
}

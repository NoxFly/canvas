/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kernelFromText } from "../helpers/task-kernel";

type TaskWorkerModule = typeof import("../../src/core/task-worker");

/** How the next fake workers behave. */
type WorkerMode = "ok" | "throw" | "blocked" | "broken" | "crash";

/** A message sent by one side, with the buffers it moved. */
interface Sent {
    data: unknown;
    transfer: Transferable[];
}

/** The input and output of the example kernel. */
interface Picture {
    width: number;
    pixels: Uint8ClampedArray;
}

/** Example kernel: inverts the colors of RGBA pixels, alpha kept. Pure: only its parameter and globals. */
function invert(input: Picture): Picture {
    const pixels = new Uint8ClampedArray(input.pixels.length);

    for (let i = 0; i < pixels.length; i += 4) {
        pixels[i] = 255 - (input.pixels[i] ?? 0);
        pixels[i + 1] = 255 - (input.pixels[i + 1] ?? 0);
        pixels[i + 2] = 255 - (input.pixels[i + 2] ?? 0);
        pixels[i + 3] = input.pixels[i + 3] ?? 0;
    }

    return { width: input.width, pixels };
}

const OFFSET = 10;

/** Impure on purpose: reads `OFFSET` from its module, which a Blob worker does not have. */
function impure(input: number): number {
    return input + OFFSET;
}

const blobs = new Map<string, Blob>();
const revoked: string[] = [];
const workers: FakeWorker[] = [];
let mode: WorkerMode = "ok";

/**
 * Stands for `Worker`, which happy-dom has not: it runs the text of its Blob, as a browser does, in this thread
 * but on its own scope. Messages are cloned with their buffers moved (`structuredClone`) and arrive in a later
 * task, both ways.
 */
class FakeWorker {
    public onmessage: ((event: MessageEvent) => void) | null = null;
    public onerror: ((event: Event) => void) | null = null;
    public readonly toWorker: Sent[] = [];
    public readonly toPage: Sent[] = [];
    public terminated = false;
    private readonly scope: { onmessage: ((event: { data: unknown }) => void) | null; postMessage: unknown };

    public constructor(url: string) {
        if (mode === "throw") {
            throw new DOMException("refused by the Content-Security-Policy", "SecurityError");
        }

        workers.push(this);
        this.scope = { onmessage: null, postMessage: this.fromWorker.bind(this) };
        void this.start(url, mode);
    }

    public postMessage(data: unknown, transfer: Transferable[] = []): void {
        this.toWorker.push({ data, transfer });
        const copy = structuredClone(data, { transfer });

        setTimeout(() => {
            if (!this.terminated) {
                this.scope.onmessage?.({ data: copy });
            }
        }, 0);
    }

    public terminate(): void {
        this.terminated = true;
    }

    /** Makes the worker fail now, as an uncaught error inside it does. */
    public crash(): void {
        const event = new ErrorEvent("error", { message: "Uncaught RangeError: out of memory" });
        this.onerror?.(event);
    }

    private async start(url: string, workerMode: WorkerMode): Promise<void> {
        const blob = blobs.get(url);
        const source = (await blob?.text()) ?? "";

        if (workerMode === "blocked") {
            this.onerror?.(new Event("error"));
            return;
        }

        try {
            const run = new Function("self", source) as (scope: unknown) => void;
            run(this.scope);
        } catch (error) {
            const message = error instanceof Error ? `Uncaught ${error.name}: ${error.message}` : "";
            this.onerror?.(new ErrorEvent("error", { message }));
        }
    }

    private fromWorker(data: unknown, transfer: Transferable[] = []): void {
        this.toPage.push({ data, transfer });
        const copy = structuredClone(data, { transfer });

        setTimeout(() => {
            if (!this.terminated) {
                this.onmessage?.({ data: copy } as MessageEvent);
            }
        }, 0);
    }
}

/** A fresh copy of the module (its workers and its blocked state forgotten), with fake workers when `worker`. */
async function freshModule(worker = true): Promise<TaskWorkerModule> {
    vi.resetModules();

    if (worker) {
        vi.stubGlobal("Worker", FakeWorker);
    }

    return import("../../src/core/task-worker");
}

function picture(size: number): Picture {
    const pixels = new Uint8ClampedArray(size * size * 4);

    for (let i = 0; i < pixels.length; i++) {
        pixels[i] = (i * 37) % 256;
    }

    return { width: size, pixels };
}

beforeEach(() => {
    mode = "ok";

    vi.spyOn(URL, "createObjectURL").mockImplementation((blob: Blob | MediaSource): string => {
        const url = `blob:fake/${blobs.size}`;
        blobs.set(url, blob as Blob);
        return url;
    });

    vi.spyOn(URL, "revokeObjectURL").mockImplementation((url: string): void => {
        revoked.push(url);
    });
});

afterEach(() => {
    blobs.clear();
    revoked.length = 0;
    workers.length = 0;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("task kernels", () => {
    it("gives from its text the same result as a direct call", () => {
        const input = picture(4);
        const fromText = kernelFromText(invert);
        expect(fromText(input)).toEqual(invert(input));
    });

    it("throws from its text when it reads its module", () => {
        expect(impure(1)).toBe(11);
        expect(() => kernelFromText(impure)(1)).toThrow(ReferenceError);
    });
});

describe("runTask in a worker", () => {
    it("runs the kernel from its text in a worker and gives its result", async () => {
        const { runTask } = await freshModule();
        const input = picture(4);
        const expected = invert(input);
        const output = await runTask(invert, input);
        expect(output).toEqual(expected);
        expect(workers).toHaveLength(1);
    });

    it("keeps one worker per kernel and answers in the order of the calls", async () => {
        const { runTask } = await freshModule();
        const double = (value: number): number => value * 2;
        const order: number[] = [];

        const record = (value: number): void => {
            order.push(value);
        };

        const calls = [runTask(double, 1), runTask(double, 2), runTask(double, 3)];

        for (const call of calls) {
            call.then(record);
        }

        await Promise.all(calls);
        expect(order).toEqual([2, 4, 6]);
        expect(workers).toHaveLength(1);
        await runTask(invert, picture(1));
        expect(workers).toHaveLength(2);
    });

    it("moves the buffers of the input and of the output instead of copying them", async () => {
        const { runTask } = await freshModule();
        const input = picture(8);
        const output = await runTask(invert, input, { transfer: [input.pixels.buffer] });
        expect(input.pixels.byteLength).toBe(0);
        expect(output.pixels).toHaveLength(8 * 8 * 4);
        const worker = workers[0];
        const answer = worker?.toPage.at(-1);
        expect(answer?.transfer).toHaveLength(1);
        expect(answer?.transfer[0]).toBeInstanceOf(ArrayBuffer);
    });

    it("holds the tasks until the worker runs, then frees its Blob URL", async () => {
        const { runTask } = await freshModule();
        const call = runTask(invert, picture(2));
        expect(workers[0]?.toWorker).toHaveLength(0);
        await call;
        expect(workers[0]?.toWorker).toHaveLength(1);
        expect(revoked).toEqual(["blob:fake/0"]);
    });

    it("runs an async kernel", async () => {
        const { runTask } = await freshModule();
        const later = async (value: number): Promise<number> => value + 1;
        await expect(runTask(later, 41)).resolves.toBe(42);
    });

    it("rejects with the error of the kernel, and the worker keeps serving", async () => {
        const { runTask } = await freshModule();

        const check = (value: number): number => {
            if (value < 0) {
                throw new Error("negative");
            }

            return value;
        };

        await expect(runTask(check, -1)).rejects.toThrow("task worker: negative");
        await expect(runTask(check, 3)).resolves.toBe(3);
        expect(workers).toHaveLength(1);
    });

    it("rejects the tasks of an impure kernel in the worker", async () => {
        const { runTask } = await freshModule();
        await expect(runTask(impure, 1)).rejects.toThrow("OFFSET");
    });

    it("rejects the tasks sent to a worker that stops, then makes a new one", async () => {
        const { runTask } = await freshModule();
        const slow = (value: number): number => value;
        await runTask(slow, 0);
        const call = runTask(slow, 1);
        workers[0]?.crash();
        await expect(call).rejects.toThrow("the worker stopped");
        expect(workers[0]?.terminated).toBe(true);
        await expect(runTask(slow, 2)).resolves.toBe(2);
        expect(workers).toHaveLength(2);
    });
});

describe("runTask on this thread", () => {
    it("runs here, later, without a Worker", async () => {
        const { runTask } = await freshModule(false);
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const input = picture(2);
        const call = runTask(invert, input, { transfer: [input.pixels.buffer] });
        expect(call).toBeInstanceOf(Promise);
        await expect(call).resolves.toEqual(invert(input));
        expect(input.pixels.byteLength).toBe(16);
        expect(warn).not.toHaveBeenCalled();
    });

    it("rejects with the error of the kernel", async () => {
        const { runTask } = await freshModule(false);

        const fail = (): number => {
            throw new Error("boom");
        };

        await expect(runTask(fail, 0)).rejects.toThrow("boom");
    });

    it("keeps the loads below the threshold here", async () => {
        const { runTask } = await freshModule();
        const small = picture(2);
        const large = picture(32);
        const threshold = 32 * 32 * 4;
        await runTask(invert, small, { threshold: false });
        await runTask(invert, small, { transfer: [small.pixels.buffer], threshold });
        expect(workers).toHaveLength(0);
        await runTask(invert, large, { transfer: [large.pixels.buffer], threshold });
        expect(workers).toHaveLength(1);
    });
});

describe("runTask when no worker starts", () => {
    it("runs here when the worker is refused at once, with one warning", async () => {
        mode = "throw";
        const { runTask } = await freshModule();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const input = picture(2);
        await expect(runTask(invert, input)).resolves.toEqual(invert(input));
        await expect(runTask((value: number): number => value, 5)).resolves.toBe(5);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(revoked).toEqual(["blob:fake/0"]);
    });

    it("runs the held tasks here, buffers intact, when the worker fails to start", async () => {
        mode = "blocked";
        const { runTask } = await freshModule();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const first = picture(2);
        const second = picture(3);
        const expected = [invert(first), invert(second)];
        const calls = [
            runTask(invert, first, { transfer: [first.pixels.buffer] }),
            runTask(invert, second, { transfer: [second.pixels.buffer] }),
        ];
        await expect(Promise.all(calls)).resolves.toEqual(expected);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0]?.[0]).toContain("worker-src blob:");
        expect(workers[0]?.terminated).toBe(true);

        mode = "ok";
        await expect(runTask((value: number): number => value, 7)).resolves.toBe(7);
        expect(workers).toHaveLength(1);
    });

    it("rejects the tasks of a kernel whose text does not run, without blocking the others", async () => {
        const { runTask } = await freshModule();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const method = {
            twice(value: number): number {
                return value * 2;
            },
        }.twice;
        await expect(runTask(method, 1)).rejects.toThrow("task worker: Uncaught SyntaxError");
        await expect(runTask((value: number): number => value, 1)).resolves.toBe(1);
        expect(warn).not.toHaveBeenCalled();
        expect(workers).toHaveLength(2);
    });
});

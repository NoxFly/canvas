/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { snapshot } from "../save/snapshot";
import type { ComponentType } from "../world/component";
import { RefEncoder, type SaveWarning } from "../world/ref-codec";
import { componentNamed } from "../world/registry";
import type { Store } from "../world/store";
import { createWorld, type World } from "../world/world";
import { InputState } from "./input-state";
import type {
    ErrorMessage,
    FrameMessage,
    MirroredComponent,
    OpenMessage,
    PageMessage,
    Port,
    ReadyMessage,
    StepMessage,
} from "./protocol";
import {
    ColumnPool,
    columnCount,
    layoutColumns,
    mirrorSnapshot,
    packColumns,
    RefTracker,
    translateJournal,
} from "./snapshot";

/** What `setup` and `update` of a simulation get besides the World: the input of the page, messages both ways. */
export interface SimulationContext {
    /** `"worker"`, or `"main"` when it runs on the page (the fallback). */
    readonly mode: "worker" | "main";
    /** The input of the page at this step, read as `sketch.input`. */
    readonly input: InputState;
    /** Sends a message to the page (`sketch.simulation.on(type, …)`), delivered with the result of the step. */
    emit(type: string, data?: unknown, transfer?: Transferable[]): void;
    /** Listens to `sketch.simulation.send(type, data)`, applied just before the step; returns the function that stops. */
    on(type: string, listener: (data: unknown) => void): () => void;
}

/** A simulation: the code that sets up and steps the World, in the worker (or on the page, the fallback). */
export interface SimulationDefinition {
    /** Once: spawns the entities, creates the physics, adds systems. The page waits for a returned promise. */
    setup?(world: World, sim: SimulationContext): void | Promise<void>;
    /** At each step, as a system of the `update` phase, after those of `setup`. */
    update?(dt: number, world: World, sim: SimulationContext): void;
}

type Listener = (data: unknown) => void;

/** The context of a simulation, and its queue of messages to the page. @internal */
export class SimulationRunner implements SimulationContext {
    public readonly mode: "worker" | "main";
    public readonly input = new InputState();
    public readonly world: World;
    /** Emitted during the step, and the buffers they move. */
    public events: [string, unknown][] = [];
    public transfers: Transferable[] = [];
    readonly #definition: SimulationDefinition;
    readonly #listeners = new Map<string, Set<Listener>>();

    public constructor(world: World, definition: SimulationDefinition, mode: "worker" | "main") {
        this.world = world;
        this.#definition = definition;
        this.mode = mode;
    }

    public emit(type: string, data?: unknown, transfer: Transferable[] = []): void {
        this.events.push([type, data]);
        this.transfers.push(...transfer);
    }

    public on(type: string, listener: Listener): () => void {
        let set = this.#listeners.get(type);

        if (!set) {
            set = new Set();
            this.#listeners.set(type, set);
        }

        set.add(listener);
        return (): void => {
            set.delete(listener);
        };
    }

    /** Runs `setup`, then adds `update` as a system. */
    public async setup(): Promise<void> {
        const { setup, update } = this.#definition;
        await setup?.(this.world, this);

        if (update) {
            this.world.addSystem((dt: number, world: World): void => update(dt, world, this));
        }
    }

    /** One step: the messages of the page in order, its input, then the World. */
    public step(dt: number, input: StepMessage["input"], messages: readonly (readonly [string, unknown])[]): void {
        for (const [type, data] of messages) {
            for (const listener of this.#listeners.get(type) ?? []) {
                listener(data);
            }
        }

        this.input.set(input);
        this.world.step(dt);
    }

    /** What was emitted since the last call. */
    public takeEvents(): { events: [string, unknown][]; transfers: Transferable[] } {
        const taken = { events: this.events, transfers: this.transfers };
        this.events = [];
        this.transfers = [];
        return taken;
    }
}

/** The text and the stack of an error. */
function describe(error: unknown): { message: string; stack: string } {
    if (error instanceof Error) {
        return { message: error.message, stack: error.stack ?? "" };
    }

    return { message: String(error), stack: "" };
}

/** The components copied to the page, found by name in this thread, with the same fields. */
function mirroredTypes(components: readonly MirroredComponent[]): ComponentType[] {
    return components.map((component: MirroredComponent): ComponentType => {
        const type = componentNamed(component.name);

        if (!type) {
            throw new Error(
                `simulation: the component "${component.name}" copied to the page is not defined in the worker (import the module that defines it in the simulation file)`,
            );
        }

        const fields = JSON.stringify(type.schema);
        const page = JSON.stringify(component.schema);

        if (fields !== page) {
            throw new Error(
                `simulation: the component "${component.name}" has other fields in the worker (${fields}) than on the page (${page})`,
            );
        }

        return type;
    });
}

/** Serves one simulation through a port: the World, its steps, what the page reads of it. @internal */
export class SimulationHost {
    readonly #port: Port;
    readonly #definition: SimulationDefinition;
    #runner: SimulationRunner | null = null;
    #mirror: ComponentType[] = [];
    #names = new Set<string>();
    readonly #mirrorIndex = new Map<number, number>();
    #tracker: RefTracker | null = null;
    readonly #pool = new ColumnPool();
    #layout = new Int32Array(0);
    readonly #warned = new Set<string>();

    public constructor(port: Port, definition: SimulationDefinition) {
        this.#port = port;
        this.#definition = definition;
        port.addEventListener("message", this.#onMessage);
        this.#post({ t: "hello" }, []);
    }

    /** Stops listening. */
    public close(): void {
        this.#port.removeEventListener("message", this.#onMessage);
    }

    readonly #onMessage = (event: MessageEvent): void => {
        const message = event.data as PageMessage;

        if (message?.t === "open") {
            void this.#open(message);
        } else if (message?.t === "step") {
            this.#step(message);
        }
    };

    #post(message: unknown, transfer: Transferable[]): void {
        this.#port.postMessage(message, transfer);
    }

    #fail(error: unknown, phase: ErrorMessage["phase"]): void {
        const { message, stack } = describe(error);
        const failure: ErrorMessage = { t: "error", message, stack, phase };
        this.#post(failure, []);
    }

    /** A value lost on the way (a function without a name…): one warning per message. */
    readonly #warn = (warning: SaveWarning): void => {
        if (!this.#warned.has(warning.message)) {
            this.#warned.add(warning.message);
            console.warn(`simulation: a value is not copied to the page (${warning.path}): ${warning.message}`);
        }
    };

    async #open(message: OpenMessage): Promise<void> {
        try {
            this.#mirror = mirroredTypes(message.components);
            this.#names = new Set(message.components.map((component: MirroredComponent): string => component.name));

            this.#mirror.forEach((type: ComponentType, c: number): void => {
                this.#mirrorIndex.set(type.id, c);
            });

            this.#tracker = new RefTracker(this.#mirror);
            this.#layout = new Int32Array(columnCount(this.#mirror));
            const world = createWorld({ capacity: message.capacity, render: false });
            const runner = new SimulationRunner(world, this.#definition, "worker");
            await runner.setup();
            this.#runner = runner;
            const whole = this.#whole(world);
            const ready: ReadyMessage = { t: "ready", shard: 0, snapshot: whole };
            this.#post(ready, whole.transfer);
        } catch (error) {
            this.#fail(error, "setup");
        }
    }

    /** The whole World as the page copies it; then the journal starts again from it. */
    #whole(world: World): ReadyMessage["snapshot"] {
        const whole = mirrorSnapshot(snapshot(world, { refs: "encode", onWarning: this.#warn }), this.#names);
        const raw = world.raw();
        this.#tracker?.prime(this.#stores(world), raw.next);
        world.record(true);
        return whole;
    }

    #stores(world: World): (Store | undefined)[] {
        const stores = world.raw().stores;
        return this.#mirror.map((type: ComponentType): Store | undefined => stores[type.id]);
    }

    #step(message: StepMessage): void {
        const runner = this.#runner;

        for (const buffer of message.buffers) {
            this.#pool.give(buffer);
        }

        if (!runner) {
            return;
        }

        const start = performance.now();

        try {
            runner.step(message.dt, message.input, message.messages);
        } catch (error) {
            // the policy of the page decides: the worker goes on unless the page stops sending steps
            this.#fail(error, "update");
        }

        const stepTime = performance.now() - start;
        const world = runner.world;
        const journal = world.takeJournal();
        const { events, transfers } = runner.takeEvents();
        const header = {
            t: "frame",
            shard: 0,
            step: message.step,
            time: world.time,
            stepCount: world.stepCount,
            count: world.count,
            capacity: world.capacity,
            stepTime,
            events,
        } as const;

        if (journal === null || message.resync) {
            const whole = this.#whole(world);
            const frame: FrameMessage = {
                ...header,
                journal: new Int32Array(0),
                bytes: 0,
                buffer: null,
                layout: new Int32Array(0),
                refs: [],
                resync: whole,
            };
            this.#post(frame, [...whole.transfer, ...transfers]);
            return;
        }

        const tracker = this.#tracker as RefTracker;
        const ops = translateJournal(journal, this.#mirrorIndex, tracker);
        const stores = this.#stores(world);
        const raw = world.raw();
        const layout = this.#layout.slice();
        const bytes = layoutColumns(this.#mirror, stores, world.capacity, layout);
        const buffer = this.#pool.take(bytes);
        const copied = packColumns(this.#mirror, stores, layout, buffer, world.capacity, raw.next);
        const encoder = new RefEncoder({ target: "transfer", world, onWarning: this.#warn });
        const refs: unknown[] = [];
        tracker.diff(stores, raw.next, encoder, refs);
        const frame: FrameMessage = { ...header, journal: ops, bytes: copied, buffer, layout, refs, resync: null };
        this.#post(frame, [
            buffer,
            ops.buffer as ArrayBuffer,
            layout.buffer as ArrayBuffer,
            ...encoder.transfers,
            ...transfers,
        ]);
    }
}

/** Whether this code runs in a worker (not on a page). */
function inWorker(): boolean {
    const scope = (globalThis as { WorkerGlobalScope?: abstract new () => unknown }).WorkerGlobalScope;
    return scope !== undefined && globalThis instanceof scope;
}

/**
 * Declares a simulation, in its own file: the default export of the file given to `createSketch({ simulation })`.
 * In a worker, it serves itself: it waits for the page, creates the World with the page's capacity, runs `setup`,
 * then a step each time the page asks. On the page (the fallback), it only returns its description.
 * ```
 * export default simulation({
 *     setup(world, sim) {
 *         createPhysics(world, { gravity: { x: 0, y: -900 } });
 *         sim.on("spawn", ({ x, y }) => world.spawn({ x, y, shape: { type: "circle", radius: 6 }, body: {} }));
 *     },
 *     update(dt, world, sim) {},
 * });
 * ```
 */
export function simulation(definition: SimulationDefinition): SimulationDefinition {
    if (inWorker()) {
        new SimulationHost(globalThis as unknown as Port, definition);
    }

    return definition;
}

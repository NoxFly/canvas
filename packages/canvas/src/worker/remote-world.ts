/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { restore, type WorldSnapshot } from "../save/snapshot";
import type { Plugin } from "../sketch/plugin";
import { Simulation, type SimulationOption, type SimulationSettings } from "../sketch/simulation";
import type { Sketch } from "../sketch/sketch";
import type { Ticker } from "../sketch/ticker";
import { Shape, Sprite, Transform } from "../world/builtins";
import type { ComponentType } from "../world/component";
import { Local, Parent, Scale } from "../world/hierarchy-components";
import { RefDecoder, type SaveWarning } from "../world/ref-codec";
import type { Store } from "../world/store";
import { World } from "../world/world";
import { readInput } from "./input-state";
import { loadError, openWorker } from "./open-worker";
import type { ErrorMessage, FrameMessage, OpenMessage, Port, StepMessage, WorkerMessage } from "./protocol";
import { SimulationRunner } from "./simulation";
import { adoptColumns, applyRefs, ownColumns } from "./snapshot";

/** Settings of {@link remoteWorld}: those of the `simulation` option, and a name. */
export interface RemoteWorldOptions extends SimulationSettings {
    /** Plugin name, unique within a sketch. Default `"simulation"`. */
    name?: string;
}

/** Steps sent and not answered yet, at most: beyond, the steps are dropped and the simulation slows down. */
const MAX_IN_FLIGHT = 2;

/** How long a worker may stay silent after it starts, in ms. */
const SILENCE = 20_000;

const EMPTY = new Set<string>();

/** What the page draws and picks without being told: the copied components besides those of `components`. */
const MIRRORED: readonly ComponentType[] = [Transform, Shape, Sprite, Parent, Local, Scale];

function settingsOf(option: SimulationOption | RemoteWorldOptions): RemoteWorldOptions {
    return typeof option === "object" ? option : { file: option };
}

/** An error of the worker, with its stack, as the page reports it. */
function workerError(message: ErrorMessage): Error {
    const error = new Error(`simulation: ${message.phase}() threw in the worker: ${message.message}`);

    if (message.stack) {
        error.stack = `${error.message}\n${message.stack}`;
    }

    return error;
}

/**
 * The page side of a simulation in a worker, as a sketch plugin: it starts the worker, sends it a step at each step of
 * the ticker (with the input and the messages of `simulation.send`), and makes its World a copy of the worker's (the
 * mirror), drawn one step behind. Added by `createSketch({ simulation })`; use it yourself for several Worlds.
 */
export class RemoteWorld implements Plugin {
    public readonly name: string;
    public readonly dependsOn: readonly string[];
    public readonly world: World;
    /** Its state, and messages both ways. */
    public readonly simulation: Simulation;
    readonly #settings: RemoteWorldOptions;
    readonly #mirror: readonly ComponentType[];
    #sketch: Sketch | null = null;
    #worker: Worker | null = null;
    #runner: SimulationRunner | null = null;
    /** Until `ready`: what settles the start. */
    #opening: { resolve(snapshot: WorldSnapshot): void; reject(error: unknown): void } | null = null;
    #hello = false;
    readonly #frames: FrameMessage[] = [];
    /** Emitted on the page (the fallback): delivered at the start of the next frame, as from a worker. */
    #events: [string, unknown][] = [];
    #error: Error | null = null;
    /** The buffer whose views the stores read, and those to give back with the next step. */
    #buffer: ArrayBuffer | null = null;
    readonly #returns: ArrayBuffer[] = [];
    #sent = 0;
    #arrived = 0;
    #applied = 0;
    #resync = false;
    #lastTicker: Ticker | null = null;
    #lastStep = -1;
    /** Edges of the steps that were dropped: sent with the next one. */
    readonly #pressed = new Set<string>();
    readonly #released = new Set<string>();
    #tickerAlpha = 1;
    #appliedAt = 0;
    #interval = 1000 / 60;
    readonly #warned = new Set<string>();

    public constructor(world: World, option: SimulationOption | RemoteWorldOptions, simulation = new Simulation()) {
        this.#settings = settingsOf(option);
        this.name = this.#settings.name ?? "simulation";
        this.dependsOn = [world.name];
        this.world = world;
        this.simulation = simulation;
        this.#mirror = [...MIRRORED, ...(this.#settings.components ?? [])];
    }

    // ── plugin ───────────────────────────────────────────────────────────

    /** @internal Starts the simulation (once, whatever the number of sketches). */
    public install(sketch: Sketch): undefined {
        if (this.#sketch) {
            return undefined;
        }

        this.#sketch = sketch;
        this.#interval = (sketch.ticker.fixedStep ?? 1 / 60) * 1000;
        // stepped by the simulation from now on: never on its own
        this.world.drive(this.#alpha);
        void this.#start();
        return undefined;
    }

    /** @internal The frames received, and the errors. */
    public beforeUpdate(): void {
        this.#flush();
    }

    /** @internal Sends the step that has just run on the page (once per step of the ticker). */
    public afterUpdate(dt: number, sketch: Sketch): void {
        const ticker = sketch.ticker;

        if (this.simulation.mode === null || this.simulation.paused) {
            return;
        }

        if (ticker === this.#lastTicker && ticker.stepCount === this.#lastStep) {
            return;
        }

        this.#lastTicker = ticker;
        this.#lastStep = ticker.stepCount;

        if (this.#runner) {
            this.#stepHere(dt, sketch);
        } else {
            this.#send(dt, sketch);
        }
    }

    /** @internal */
    public beforeFrame(alpha: number): void {
        this.#tickerAlpha = alpha;
        this.#flush();
    }

    /** @internal */
    public dispose(): void {
        this.#opening?.reject(new Error("simulation: stopped before it was ready"));
        this.#stopWorker();
        this.world.drive(null);
    }

    /** @internal */
    public debugInfo(): readonly string[] {
        const sim = this.simulation;
        return [
            `${this.name}: ${sim.mode ?? "starting"} · step ${sim.stepTime.toFixed(1)} ms · latency ${sim.latency} · dropped ${sim.dropped}`,
        ];
    }

    // ── start ────────────────────────────────────────────────────────────

    async #start(): Promise<void> {
        const settings = this.#settings;

        try {
            if (settings.force === "main") {
                await this.#startHere();
            } else {
                await this.#startWorker().catch(async (error: unknown): Promise<void> => {
                    if (!settings.fallback) {
                        throw error;
                    }

                    console.warn(`${String(error)}: the simulation runs on the page (fallback)`);
                    this.#stopWorker();
                    await this.#startHere();
                });
            }

            this.simulation.settle();
        } catch (error) {
            this.simulation.settle(error);
        }
    }

    async #startWorker(): Promise<void> {
        const file = this.#settings.file;
        const worker = openWorker(file);
        this.#worker = worker;
        worker.addEventListener("message", this.#onMessage);
        worker.addEventListener("error", this.#onError);
        let timer: ReturnType<typeof setTimeout> | undefined;

        const whole = await new Promise<WorldSnapshot>(
            (resolve: (snapshot: WorldSnapshot) => void, reject: (error: unknown) => void): void => {
                this.#opening = { resolve, reject };
                timer = setTimeout((): void => {
                    const silent = new Error(
                        `simulation: the worker sent nothing in ${SILENCE / 1000} s: does its file export simulation({ setup, update }) of @noxfly/canvas/worker?`,
                    );
                    const error = this.#hello ? silent : loadError(file, "no answer");
                    reject(error);
                }, SILENCE);
            },
        ).finally((): void => {
            clearTimeout(timer);
            this.#opening = null;
        });

        this.#restore(whole);
        this.simulation.mode = "worker";
    }

    /** The fallback: the same file, imported and run on the page's World. */
    async #startHere(): Promise<void> {
        const fallback = this.#settings.fallback;

        if (!fallback) {
            throw new Error('simulation: force: "main" needs a fallback (fallback: () => import("./sim.js"))');
        }

        const module = await fallback();
        const definition = module?.default;

        if (!definition) {
            throw new Error("simulation: the fallback module has no default export (export default simulation(...))");
        }

        const runner = new SimulationRunner(this.world, definition, "main");
        await runner.setup();
        this.#runner = runner;
        this.simulation.mode = "main";
    }

    #stopWorker(): void {
        const worker = this.#worker;

        if (worker) {
            worker.removeEventListener("message", this.#onMessage);
            worker.removeEventListener("error", this.#onError);
            worker.terminate?.();
            this.#worker = null;
        }
    }

    // ── messages ─────────────────────────────────────────────────────────

    #post(message: OpenMessage | StepMessage, transfer: Transferable[]): void {
        (this.#worker as unknown as Port).postMessage(message, transfer);
    }

    readonly #onMessage = (event: MessageEvent): void => {
        const message = event.data as WorkerMessage;

        if (message.t === "hello") {
            this.#hello = true;
            this.#open();
        } else if (message.t === "ready") {
            this.#opening?.resolve(message.snapshot);
        } else if (message.t === "frame") {
            this.#arrived = message.step;
            this.#frames.push(message);
        } else if (message.t === "error") {
            this.#report(workerError(message));
        }
    };

    readonly #onError = (event: Event): void => {
        const text = (event as ErrorEvent).message;

        if (this.#opening && !this.#hello) {
            this.#opening.reject(loadError(this.#settings.file, text || "the file could not be loaded"));
            return;
        }

        this.#report(new Error(`simulation: the worker failed: ${text || "unknown error"}`));
    };

    /** Before `ready`, the start fails; after, the next hook throws it (the `onError` policy of the sketch). */
    #report(error: Error): void {
        if (this.#opening) {
            this.#opening.reject(error);
        } else {
            this.#error ??= error;
        }
    }

    #open(): void {
        const message: OpenMessage = {
            t: "open",
            shard: 0,
            capacity: this.world.capacity,
            components: this.#mirror.map((type: ComponentType): { name: string; schema: ComponentType["schema"] } => ({
                name: type.name,
                schema: type.schema,
            })),
        };
        this.#post(message, []);
    }

    #send(dt: number, sketch: Sketch): void {
        const sim = this.simulation;
        const keys = sketch.input.keys;

        if (this.#sent - this.#arrived >= MAX_IN_FLIGHT) {
            // the worker is behind: this step is dropped, its edges and its messages go with the next one
            sim.dropped++;
            this.#remember(keys.pressed, this.#pressed);
            this.#remember(keys.released, this.#released);
            return;
        }

        const relay = this.#settings.relayInput ?? true;
        const input = relay ? readInput(sketch.input, this.#pressed, this.#released) : null;
        this.#pressed.clear();
        this.#released.clear();
        const outbox = sim.outbox.splice(0);
        const buffers = this.#returns.splice(0);
        const transfer: Transferable[] = [...buffers];

        for (const [, , moved] of outbox) {
            transfer.push(...moved);
        }

        this.#sent++;
        const message: StepMessage = {
            t: "step",
            shard: 0,
            step: this.#sent,
            dt,
            input,
            messages: outbox.map(([type, data]: [string, unknown, Transferable[]]): [string, unknown] => [type, data]),
            buffers,
            resync: this.#resync,
        };
        this.#resync = false;
        this.#post(message, transfer);
    }

    #remember(edges: ReadonlySet<string>, into: Set<string>): void {
        for (const code of edges) {
            into.add(code);
        }
    }

    /** The fallback: one step on the page, as the worker would run it. */
    #stepHere(dt: number, sketch: Sketch): void {
        const runner = this.#runner as SimulationRunner;
        const relay = this.#settings.relayInput ?? true;
        const input = relay ? readInput(sketch.input, EMPTY, EMPTY) : null;
        const outbox = this.simulation.outbox.splice(0);
        const start = performance.now();
        runner.step(
            dt,
            input,
            outbox.map(([type, data]: [string, unknown, Transferable[]]): [string, unknown] => [type, data]),
        );
        this.simulation.stepTime = performance.now() - start;
        this.simulation.latency = 0;
        this.#events.push(...runner.takeEvents().events);
    }

    // ── the mirror ───────────────────────────────────────────────────────

    /** The interpolation of the drawing: the ticker's when the worker keeps up, else by the time between frames. */
    readonly #alpha = (): number => {
        if (this.simulation.paused) {
            return 1;
        }

        if (this.#runner || this.#applied >= this.#sent - 1) {
            return this.#tickerAlpha;
        }

        const elapsed = performance.now() - this.#appliedAt;
        return Math.min(1, elapsed / this.#interval);
    };

    #flush(): void {
        const error = this.#error;

        if (error) {
            this.#error = null;
            throw error;
        }

        for (const frame of this.#frames.splice(0)) {
            this.#apply(frame);
        }

        const events = this.#events;

        if (events.length > 0) {
            this.#events = [];
            this.#deliver(events);
        }
    }

    readonly #warn = (warning: SaveWarning): void => {
        if (!this.#warned.has(warning.message)) {
            this.#warned.add(warning.message);
            console.warn(`simulation: a value is not copied to the page (${warning.path}): ${warning.message}`);
        }
    };

    /** The stores of the copied components on the page (made when missing). */
    #stores(): Store[] {
        const world = this.world;
        const stores = world.raw().stores;
        return this.#mirror.map((type: ComponentType): Store => {
            world.fields(type);
            return stores[type.id] as Store;
        });
    }

    /** The whole state of the worker: at the start, and after a resync. */
    #restore(whole: WorldSnapshot): void {
        // `restore` writes into the arrays of the stores: they must be the World's own, not views of a buffer
        ownColumns(this.#mirror, this.#stores());
        restore(this.world, whole, { onWarning: this.#warn });
        this.#giveBack(null);
    }

    #giveBack(buffer: ArrayBuffer | null): void {
        if (this.#buffer) {
            this.#returns.push(this.#buffer);
        }

        this.#buffer = buffer;
    }

    #apply(frame: FrameMessage): void {
        const world = this.world;
        const sim = this.simulation;

        if (frame.resync) {
            this.#restore(frame.resync);
        } else {
            world.applyJournal(frame.journal, this.#mirror, frame.capacity);
            const stores = this.#stores();

            if (frame.buffer) {
                adoptColumns(this.#mirror, stores, frame.layout, frame.buffer, frame.capacity);
                this.#giveBack(frame.buffer);
            }

            if (frame.refs.length > 0) {
                const decoder = new RefDecoder({ target: "transfer", world, onWarning: this.#warn });
                applyRefs(this.#mirror, stores, frame.refs, decoder);
            }
        }

        world.setTime(frame.time, frame.stepCount);

        if (world.count !== frame.count && !this.#resync) {
            // never expected: the whole state comes with the next frame
            console.warn(`simulation: the copy of the World has ${world.count} entities, not ${frame.count}: resync`);
            this.#resync = true;
        }

        const now = performance.now();

        if (this.#appliedAt > 0) {
            this.#interval = this.#interval * 0.8 + (now - this.#appliedAt) * 0.2;
        }

        this.#appliedAt = now;
        this.#applied = frame.step;
        sim.stepTime = frame.stepTime;
        sim.latency = this.#sent - frame.step;
        sim.bytes = frame.bytes;
        this.#deliver(frame.events);
    }

    #deliver(events: readonly [string, unknown][]): void {
        const listeners = this.simulation.listeners;

        for (const [type, data] of events) {
            for (const listener of listeners.get(type) ?? []) {
                listener(data);
            }
        }
    }
}

/**
 * Runs the simulation of `world` in a worker (see the `simulation` option of `createSketch`, which adds it): a sketch
 * plugin, listed after the World. For several Worlds, or a World drawn by several sketches.
 * ```
 * const remote = remoteWorld(world, { file: "./sim.js" });
 * createSketch({ plugins: [world, remote], async setup() { await remote.simulation.ready; } });
 * ```
 */
export function remoteWorld(world: World, options: SimulationOption | RemoteWorldOptions): RemoteWorld {
    return new RemoteWorld(world, options);
}

/** @internal The `simulation` option of `createSketch`: on the World of the plugins. */
export function startSimulation(sketch: Sketch, option: SimulationOption, simulation: Simulation): Promise<void> {
    if (sketch.destroyed) {
        return Promise.resolve();
    }

    const worlds = sketch.plugins.filter((plugin: Plugin): boolean => plugin instanceof World);

    if (worlds.length !== 1) {
        const error = new Error(
            `createSketch: the simulation option needs one World in plugins, not ${worlds.length} (for several, remoteWorld of @noxfly/canvas/worker)`,
        );
        simulation.settle(error);
        return simulation.ready;
    }

    sketch.use(new RemoteWorld(worlds[0] as World, option, simulation));
    return simulation.ready;
}

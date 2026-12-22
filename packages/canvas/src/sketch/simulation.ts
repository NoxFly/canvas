/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { SimulationDefinition } from "../worker/simulation";
import type { ComponentType } from "../world/component";

/**
 * The file of a simulation: its path, resolved against the URL of the page (`"./sim.js"`), or a factory of its worker
 * (`() => new Worker(new URL("./sim.js", import.meta.url), { type: "module" })`, the form every bundler follows).
 */
export type SimulationFile = string | (() => Worker);

/** The settings of a simulation in a worker (see `SketchOptions.simulation`). */
export interface SimulationSettings {
    /** The file (first key: the Vite plugin `noxflyWorkers()` rewrites a path written here). */
    file: SimulationFile;
    /**
     * Components copied to the page at each step, besides `Transform`, `Shape`, `Sprite`, `Parent`, `Local` and
     * `Scale`: defined on both sides, under the same names.
     */
    components?: readonly ComponentType[];
    /** The same file imported on the page (`() => import("./sim.js")`): run there when the worker does not start. */
    fallback?: () => Promise<{ default: SimulationDefinition }>;
    /** `"main"` (with `fallback`): on the page, to compare or debug. Default `"worker"`. */
    force?: "worker" | "main";
    /** Copies the keys, the pointer and the gamepads to `sim.input` at each step. Default `true`. */
    relayInput?: boolean;
}

export type SimulationOption = SimulationFile | SimulationSettings;

/** A message, its data and the buffers it moves. */
export type SimulationMessage = [type: string, data: unknown, transfer: Transferable[]];

type Listener = (data: unknown) => void;

/**
 * The simulation of a sketch run in a worker (`sketch.simulation`): its state, and messages both ways. The page draws
 * a copy of the worker's World (a mirror), one step behind.
 */
export class Simulation {
    /** Where it runs: `"worker"`, `"main"` (the fallback), or `null` until it has started. */
    public mode: "worker" | "main" | null = null;
    /** Resolves once the World of the worker is set up and copied to the page. */
    public readonly ready: Promise<void>;
    /** Stops sending steps: the simulation waits, the page keeps drawing. */
    public paused = false;
    /** Duration of the last step in the worker, in ms. */
    public stepTime = 0;
    /** Steps between the one sent last and the one drawn: 1 when the worker keeps up. */
    public latency = 0;
    /** Steps not sent because two were still running: the simulation slows down instead of piling up. */
    public dropped = 0;
    /** Bytes of the columns copied for the last step (0 on the page, where nothing is copied). */
    public bytes = 0;
    /** @internal What `send` queued, sent with the next step. */
    public readonly outbox: SimulationMessage[] = [];
    /** @internal */
    public readonly listeners = new Map<string, Set<Listener>>();
    /** @internal Resolves (no argument) or rejects `ready`. */
    public settle!: (error?: unknown) => void;

    public constructor() {
        this.ready = new Promise((resolve: () => void, reject: (error: unknown) => void): void => {
            this.settle = (error?: unknown): void => {
                if (error === undefined) {
                    resolve();
                } else {
                    reject(error);
                }
            };
        });

        // the sketch reports a failure (its setup fails): no unhandled rejection when nobody else waits
        this.ready.catch((): void => {});
    }

    /** Sends a message to the simulation (`sim.on(type, …)`), applied just before the next step, in order. */
    public send(type: string, data?: unknown, transfer: Transferable[] = []): void {
        this.outbox.push([type, data, transfer]);
    }

    /** Listens to what the simulation emits (`sim.emit(type, data)`); returns the function that stops. */
    public on(type: string, listener: (data: unknown) => void): () => void {
        let set = this.listeners.get(type);

        if (!set) {
            set = new Set();
            this.listeners.set(type, set);
        }

        set.add(listener);
        return (): void => {
            set.delete(listener);
        };
    }
}

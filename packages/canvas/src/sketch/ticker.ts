/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { applyErrorPolicy, type ErrorPolicy } from "./error-policy";
import { FrameLoop, type FrameLoopOptions, type FrameTick } from "./frame-loop";

/** What a ticker drives (a sketch): runtime contract. */
export interface TickerClient {
    /** Before the steps of a frame; `false` sits this frame out (paused, not ready…). */
    beginFrame(): boolean;
    /** One update step; `false` skips the rest of this frame for this client. */
    step(dt: number): boolean;
    render(alpha: number): void;
}

/** Settings of {@link createTicker}. */
export interface TickerOptions extends FrameLoopOptions {
    /**
     * Pauses while the page is hidden, then resumes without a time jump. Default `true`. The page is watched by the
     * platform of the sketches the ticker drives.
     */
    autoPause?: boolean;
    /** Starts the loop right away. Default `true`. */
    autoStart?: boolean;
    /** Default `'stop'`. */
    onError?: ErrorPolicy<"update">;
    /** Shared simulation step: once per step, before the `update` of each sketch. */
    update?(dt: number, ticker: Ticker): void;
}

/** Frames per second are measured over windows of this duration (ms). */
const FPS_WINDOW = 500;

/**
 * One loop for several sketches: the shared simulation (`update`) runs once per step, then each
 * sketch runs its own `update`, then all of them render with the same `alpha`. The sketches of a
 * shared world stay in lockstep: `createSketch({ ticker, draw… })`.
 *
 * A sketch created without a ticker gets its own.
 */
export class Ticker {
    readonly #loop: FrameLoop;
    readonly #clients: TickerClient[] = [];
    readonly #active: TickerClient[] = [];
    readonly #skipped = new Set<TickerClient>();
    readonly #logged = new Set<string>();
    readonly #update: ((dt: number, ticker: Ticker) => void) | undefined;
    readonly #onError: ErrorPolicy<"update">;
    readonly #autoPause: boolean;
    #running = false;
    #autoPaused = false;
    #destroyed = false;
    #raf = 0;

    #time = 0;
    #stepCount = 0;
    #frameCount = 0;
    #deltaTime = 0;
    #fps = 0;
    #fpsFrames = 0;
    #fpsStart = Number.NaN;

    public constructor({ autoPause = true, autoStart = true, onError = "stop", update, ...loop }: TickerOptions = {}) {
        this.#loop = new FrameLoop(loop);
        this.#update = update;
        this.#onError = onError;
        this.#autoPause = autoPause;

        if (autoStart) {
            this.resume();
        }
    }

    /** Simulated time in seconds: the sum of the steps. */
    public get time(): number {
        return this.#time;
    }

    public get stepCount(): number {
        return this.#stepCount;
    }

    /** Number of frames rendered by the ticker. */
    public get frameCount(): number {
        return this.#frameCount;
    }

    /** Real duration of the last frame, in seconds (capped at `maxFrameTime`). */
    public get deltaTime(): number {
        return this.#deltaTime;
    }

    /** Rendered frames per second, measured every half second. */
    public get fps(): number {
        return this.#fps;
    }

    /** Interpolation factor of the last frame. */
    public get alpha(): number {
        return this.#loop.alpha;
    }

    public get running(): boolean {
        return this.#running;
    }

    public get destroyed(): boolean {
        return this.#destroyed;
    }

    public get fixedStep(): number | null {
        return this.#loop.fixedStep;
    }

    public set fixedStep(step: number | null) {
        this.#loop.fixedStep = step;
    }

    public get frameRate(): number | null {
        return this.#loop.frameRate;
    }

    public set frameRate(rate: number | null) {
        this.#loop.frameRate = rate;
    }

    public get maxFrameTime(): number {
        return this.#loop.maxFrameTime;
    }

    public set maxFrameTime(seconds: number) {
        this.#loop.maxFrameTime = seconds;
    }

    public add(client: TickerClient): this {
        if (!this.#clients.includes(client)) {
            this.#clients.push(client);
        }

        return this;
    }

    public remove(client: TickerClient): this {
        const i = this.#clients.indexOf(client);

        if (i >= 0) {
            this.#clients.splice(i, 1);
        }

        return this;
    }

    public pause(): this {
        this.#autoPaused = false;
        this.#stop();
        return this;
    }

    /** Starts or restarts the loop, without a time jump. */
    public resume(): this {
        if (this.#running || this.#destroyed) {
            return this;
        }

        this.#running = true;
        this.#loop.reset();
        this.#fpsStart = Number.NaN;
        this.#raf = requestAnimationFrame(this.#frame);
        return this;
    }

    /**
     * Runs one frame of `seconds` of simulated time at once, whatever the real clock, running or paused: the steps it
     * holds, then a render of every sketch (at the `alpha` left over). For frames rendered offline: pause, then
     * `advance(1 / 30)` per frame. Every sketch of the ticker moves; a paused sketch sits it out.
     */
    public advance(seconds: number): this {
        if (!(seconds >= 0 && Number.isFinite(seconds))) {
            throw new RangeError(`Ticker.advance: seconds must be 0 or more, got ${seconds}`);
        }

        if (!this.#destroyed) {
            this.#run(this.#loop.advanceBy(seconds));
        }

        return this;
    }

    public destroy(): void {
        if (this.#destroyed) {
            return;
        }

        this.#stop();
        this.#destroyed = true;
        this.#clients.length = 0;
    }

    #stop(): void {
        this.#running = false;
        cancelAnimationFrame(this.#raf);
    }

    readonly #frame = (now: number): void => {
        this.#raf = requestAnimationFrame(this.#frame);
        const tick = this.#loop.advance(now);

        if (tick && this.#run(tick)) {
            this.#countFps(now);
        }
    };

    /** The steps and the render of a frame; false when an error stopped it. */
    #run(tick: FrameTick): boolean {
        this.#deltaTime = tick.frameTime;

        const active = this.#active;
        const skipped = this.#skipped;
        active.length = 0;
        skipped.clear();

        for (const client of this.#clients) {
            if (client.beginFrame()) {
                active.push(client);
            }
        }

        for (let i = 0; i < tick.steps; i++) {
            if (this.#update) {
                try {
                    this.#update(tick.dt, this);
                } catch (error) {
                    const outcome = applyErrorPolicy(this.#onError, error, "update", this.#logged);

                    if (outcome === "stop") {
                        this.#stop();
                    }

                    if (outcome !== "continue") {
                        return false;
                    }
                }
            }

            this.#time += tick.dt;
            this.#stepCount++;

            for (const client of active) {
                if (!skipped.has(client) && !client.step(tick.dt)) {
                    skipped.add(client);
                }
            }
        }

        for (const client of active) {
            if (!skipped.has(client)) {
                client.render(tick.alpha);
            }
        }

        this.#frameCount++;
        return true;
    }

    #countFps(now: number): void {
        if (Number.isNaN(this.#fpsStart)) {
            this.#fpsStart = now;
            this.#fpsFrames = 0;
            return;
        }

        this.#fpsFrames++;
        const elapsed = now - this.#fpsStart;

        if (elapsed >= FPS_WINDOW) {
            this.#fps = (this.#fpsFrames * 1000) / elapsed;
            this.#fpsStart = now;
            this.#fpsFrames = 0;
        }
    }

    /**
     * The page was hidden or shown again: with `autoPause`, the loop stops, then resumes without a time jump. Called
     * by the sketches of the ticker, from their platform. @internal
     */
    public setHidden(hidden: boolean): void {
        if (!this.#autoPause) {
            return;
        }

        if (hidden) {
            if (this.#running) {
                this.#stop();
                this.#autoPaused = true;
            }
        } else if (this.#autoPaused) {
            this.#autoPaused = false;
            this.resume();
        }
    }
}

/**
 * Creates a loop shared by several sketches:
 * ```
 * const ticker = createTicker({ update(dt) { world.step(dt); } });
 * createSketch({ ticker, container: "#left", draw(g) { drawWorld(g); } });
 * createSketch({ ticker, container: "#right", draw(g) { drawWorld(g); } });
 * ```
 */
export function createTicker(options: TickerOptions = {}): Ticker {
    return new Ticker(options);
}

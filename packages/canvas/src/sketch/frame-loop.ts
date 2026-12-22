/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** Settings of a {@link FrameLoop}. */
export interface FrameLoopOptions {
    /** Simulation step, in seconds; `null` runs one variable step per frame. Default 1/60. */
    fixedStep?: number | null;
    /** Longest frame time taken into account, in seconds: avoids the spiral of death after a stall. Default 0.25. */
    maxFrameTime?: number;
    /** Render cap, in frames per second; `null` renders on every animation frame. Default `null`. */
    frameRate?: number | null;
}

/** What a frame has to do: `steps` updates of `dt` seconds, then a render at `alpha`. */
export interface FrameTick {
    /** Number of update steps to run before rendering. */
    steps: number;
    /** Duration of each step, in seconds. */
    dt: number;
    /** Position between the last two steps, in [0, 1]: 1 in variable-step mode. */
    alpha: number;
    /** Real time since the previous frame, in seconds, capped at `maxFrameTime`. */
    frameTime: number;
}

/**
 * Part of a step that still counts as a full step: rAF timestamps jitter around the display
 * period, and 16.66 ms must not run 0 steps then 2 steps at 60 Hz.
 */
const STEP_TOLERANCE = 0.02;
/** Early arrival tolerated by the frame-rate cap, in milliseconds. */
const CAP_TOLERANCE = 1;

function checkStep(step: number | null): number | null {
    if (step !== null && !(step > 0 && Number.isFinite(step))) {
        throw new RangeError(`FrameLoop: fixedStep must be a positive number or null, got ${step}`);
    }

    return step;
}

function checkRate(rate: number | null): number | null {
    if (rate !== null && !(rate > 0)) {
        throw new RangeError(`FrameLoop: frameRate must be a positive number or null, got ${rate}`);
    }

    return rate;
}

/**
 * Fixed-timestep accumulator, independent of the DOM: feed it the timestamps of
 * `requestAnimationFrame` and it tells how many updates to run and how far to interpolate.
 *
 * ```
 * const tick = loop.advance(now);
 * if (tick) {
 *     for (let i = 0; i < tick.steps; i++) update(tick.dt);
 *     render(tick.alpha);
 * }
 * ```
 * Motion integrated with `dt` follows the real clock whatever the display rate or the cap.
 */
export class FrameLoop {
    #fixedStep: number | null;
    #maxFrameTime: number;
    #frameRate: number | null;
    /** Timestamp of the previous frame (ms), NaN before the first one. */
    #last = Number.NaN;
    /** Earliest timestamp of the next frame under the cap (ms). */
    #next = Number.NaN;
    /** Simulation time not yet consumed by a step (s). */
    #accumulator = 0;
    readonly #tick: FrameTick = { steps: 0, dt: 0, alpha: 0, frameTime: 0 };

    public constructor({ fixedStep = 1 / 60, maxFrameTime = 0.25, frameRate = null }: FrameLoopOptions = {}) {
        this.#fixedStep = checkStep(fixedStep);
        this.#maxFrameTime = maxFrameTime;
        this.#frameRate = checkRate(frameRate);
    }

    public get fixedStep(): number | null {
        return this.#fixedStep;
    }

    public set fixedStep(step: number | null) {
        this.#fixedStep = checkStep(step);
        this.#accumulator = 0;
    }

    public get frameRate(): number | null {
        return this.#frameRate;
    }

    public set frameRate(rate: number | null) {
        this.#frameRate = checkRate(rate);
        this.#next = Number.NaN;
    }

    public get maxFrameTime(): number {
        return this.#maxFrameTime;
    }

    public set maxFrameTime(seconds: number) {
        this.#maxFrameTime = seconds;
    }

    /** Interpolation factor of the last frame. */
    public get alpha(): number {
        return this.#tick.alpha;
    }

    /** Forgets the previous frame: the next `advance` starts afresh, without a time jump (after a pause). */
    public reset(): void {
        this.#last = Number.NaN;
        this.#next = Number.NaN;
        this.#accumulator = 0;
    }

    /**
     * Advances to the timestamp `now` (ms, as `requestAnimationFrame` gives it).
     * Returns `null` when the frame-rate cap skips this frame. The returned object is reused.
     */
    public advance(now: number): FrameTick | null {
        const tick = this.#tick;
        const step = this.#fixedStep;

        if (this.#frameRate !== null) {
            const interval = 1000 / this.#frameRate;

            if (now < this.#next - CAP_TOLERANCE) {
                return null;
            }

            // keep the phase so the average rate matches the cap, unless far behind
            const restartsPhase = Number.isNaN(this.#next) || this.#next + interval < now;
            this.#next = restartsPhase ? now + interval : this.#next + interval;
        }

        if (Number.isNaN(this.#last)) {
            this.#last = now;
            tick.steps = 0;
            tick.dt = step ?? 0;
            tick.alpha = step === null ? 1 : 0;
            tick.frameTime = 0;
            return tick;
        }

        const elapsed = (now - this.#last) / 1000;
        const frameTime = Math.min(Math.max(elapsed, 0), this.#maxFrameTime);
        this.#last = now;
        return this.advanceBy(frameTime);
    }

    /**
     * Advances by `frameTime` seconds of simulated time, without a timestamp, a cap or `maxFrameTime`: a frame
     * rendered offline (`ticker.advance`). The next `advance(now)` goes on from its own previous timestamp.
     * The returned object is reused.
     */
    public advanceBy(frameTime: number): FrameTick {
        const tick = this.#tick;
        const step = this.#fixedStep;
        tick.frameTime = frameTime;

        if (step === null) {
            tick.steps = frameTime > 0 ? 1 : 0;
            tick.dt = frameTime;
            tick.alpha = 1;
            return tick;
        }

        let acc = this.#accumulator + frameTime;
        let steps = 0;
        const threshold = step * (1 - STEP_TOLERANCE);

        while (acc >= threshold) {
            acc -= step;
            steps++;
        }

        this.#accumulator = acc;
        tick.steps = steps;
        tick.dt = step;
        tick.alpha = Math.min(Math.max(acc / step, 0), 1);
        return tick;
    }
}

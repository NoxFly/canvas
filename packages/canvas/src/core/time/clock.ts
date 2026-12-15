/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** Monotonic stopwatch on `performance.now()`: unaffected by changes of the system clock. */
export class Clock {
    #start: number;
    #pausedAt: number | null = null;

    /** Starts running at once, unless `autoStart` is false (then it waits for `resume()`). */
    public constructor(autoStart = true) {
        this.#start = performance.now();

        if (!autoStart) {
            this.#pausedAt = this.#start;
        }
    }

    /** Milliseconds counted, pauses excluded. */
    public get elapsed(): number {
        const now = this.#pausedAt ?? performance.now();
        return now - this.#start;
    }

    public get elapsedSeconds(): number {
        return this.elapsed / 1000;
    }

    public get running(): boolean {
        return this.#pausedAt === null;
    }

    /** Returns the milliseconds counted, then starts again from 0 (a paused clock stays paused). */
    public restart(): number {
        const now = performance.now();
        const elapsed = (this.#pausedAt ?? now) - this.#start;
        this.#start = now;

        if (this.#pausedAt !== null) {
            this.#pausedAt = now;
        }

        return elapsed;
    }

    /** Stops counting; `elapsed` is frozen until `resume()`. */
    public pause(): this {
        if (this.#pausedAt === null) {
            this.#pausedAt = performance.now();
        }

        return this;
    }

    public resume(): this {
        if (this.#pausedAt !== null) {
            this.#start += performance.now() - this.#pausedAt;
            this.#pausedAt = null;
        }

        return this;
    }
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Track } from "./values";

/** A render with the callbacks: the animation plays. */
export const LIVE = 0;
/** A render without callbacks: `seek()`, `progress`, the jump back of a repeat. */
export const SEEK = 1;
/** A preview between two steps (smoothing): nothing is recorded, only the smoothed values are written. */
export const PEEK = 2;
export type RenderMode = typeof LIVE | typeof SEEK | typeof PEEK;

/** What a manager does for its animations. */
export interface AnimationOwner {
    /** Adds an animation that has no parent back to the animations it moves. */
    attach(animation: Animation): void;
    /** Stops moving it (finished, stopped, or put in a timeline). */
    detach(animation: Animation): void;
    /** A tween starts: the other tweens let go of the properties it animates (`overwrite`). */
    overwrite(tracks: readonly Track[], by: Animation): void;
    /** Saves a value before it is smoothed. */
    stash(track: Track): void;
    /** An animation shows a smoothed state: the manager forgets it when it puts the values back. */
    peeked(animation: Animation): void;
    /** Puts back the values written by the smoothing. */
    restore(): void;
}

/** Settings shared by tweens and timelines. */
export interface AnimationOptions {
    /** Seconds before it starts. Default 0. */
    delay?: number;
    /** Times it plays again after the first; `Infinity` for ever. Default 0. */
    repeat?: number;
    /** Seconds between two repeats. Default 0. */
    repeatDelay?: number;
    /** Every other repeat plays backwards. Default false. */
    yoyo?: boolean;
    /** Speed of its own time. Default 1. */
    timeScale?: number;
    /** Created paused: `play()` starts it. Default false. */
    paused?: boolean;
    /**
     * Written again at the exact time of each frame, between two steps of the fixed step: smooth on any screen.
     * The entities and components of a World are never smoothed (the World interpolates them). Default true.
     */
    smooth?: boolean;
    /** When it starts playing (after `delay`), and again after each `restart()`. */
    onStart?(): void;
    /** At each step while it plays, with its `progress`. */
    onUpdate?(progress: number): void;
    /** At the start of each repeat, with its number (1 for the first repeat). */
    onRepeat?(iteration: number): void;
    /** When it reaches its end, in the direction it plays. */
    onComplete?(): void;
}

/** What `Tween` and `Timeline` share: a playhead, repeats, pause, seek, reverse, and a promise of the end. */
export abstract class Animation {
    public delay: number;
    public repeat: number;
    public repeatDelay: number;
    public yoyo: boolean;
    /** Speed of its own time: 2 plays twice as fast. */
    public timeScale: number;
    /** Frozen where it is; `resume()` goes on. */
    public paused: boolean;
    /** Plays backwards (see `reverse()`). */
    public reversed = false;
    public readonly smooth: boolean;
    /** @internal Moved by its manager (not in a timeline, not finished, not stopped). */
    public attached = false;
    /** @internal The timeline it is in. */
    public parent: Animation | null = null;
    /** @internal The playhead before the last step: the manager smooths from it. */
    public previous = 0;
    #owner: AnimationOwner | null;
    readonly #events: AnimationOptions;
    #playhead = 0;
    /** Time in the animation (repeats included) last rendered; -1 before the start. */
    #position = -1;
    /** Time in the current repeat last rendered; -1 before the start. */
    #local = -1;
    #iteration = 0;
    #peekPosition: number | null = null;
    #peekLocal: number | null = null;
    #stopped = false;
    #settled = false;
    #finished: Promise<void> | null = null;
    #resolve: (() => void) | null = null;

    protected constructor(options: AnimationOptions, owner: AnimationOwner | null) {
        this.delay = options.delay ?? 0;
        this.repeat = options.repeat ?? 0;
        this.repeatDelay = options.repeatDelay ?? 0;
        this.yoyo = options.yoyo ?? false;
        this.timeScale = options.timeScale ?? 1;
        this.paused = options.paused ?? false;
        this.smooth = options.smooth ?? true;
        this.#events = options;
        this.#owner = owner;
    }

    /** Seconds of one play, repeats and delay aside. */
    public abstract get duration(): number;

    /** Seconds of every repeat together (`Infinity` with `repeat: Infinity`), delay aside. */
    public get totalDuration(): number {
        const repeat = this.repeat;

        if (repeat === Number.POSITIVE_INFINITY) {
            return repeat;
        }

        const total = this.duration * (repeat + 1) + this.repeatDelay * repeat;
        return total;
    }

    /** Seconds played, repeats included, delay aside (0 to `totalDuration`). */
    public get time(): number {
        const time = Math.min(Math.max(this.#playhead - this.delay, 0), this.totalDuration);
        return time;
    }

    /** The repeat playing: 0 for the first play. */
    public get iteration(): number {
        return this.#iteration;
    }

    /** 0 to 1 over the whole animation (over the current repeat with `repeat: Infinity`). Setting it seeks. */
    public get progress(): number {
        const total = this.totalDuration;

        if (total === Number.POSITIVE_INFINITY) {
            const local = Math.max(this.#local, 0);
            const ratio = this.duration > 0 ? local / this.duration : 1;
            return ratio;
        }

        if (total === 0) {
            return this.#position < 0 ? 0 : 1;
        }

        return this.time / total;
    }

    public set progress(progress: number) {
        const total = this.totalDuration;

        if (total === Number.POSITIVE_INFINITY) {
            const cycle = this.duration + this.repeatDelay;
            const time = this.#iteration * cycle + progress * this.duration;
            this.seek(time);
        } else {
            this.seek(progress * total);
        }
    }

    /** True once it has reached its end in the direction it plays. */
    public get done(): boolean {
        if (this.reversed) {
            return this.#playhead <= this.delay;
        }

        return this.#position === this.totalDuration;
    }

    /** Resolved when it reaches its end, or is stopped. A new one after `play()`, `restart()` or `reverse()`. */
    public get finished(): Promise<void> {
        if (!this.#finished) {
            this.#finished = this.#settled
                ? Promise.resolve()
                : new Promise<void>(resolve => {
                      this.#resolve = resolve;
                  });
        }

        return this.#finished;
    }

    /** @internal The manager that moves it, or the one of its timeline. */
    public get owner(): AnimationOwner | null {
        if (this.parent) {
            return this.parent.owner;
        }

        return this.#owner;
    }

    /** @internal Seconds since it was created, delay included. */
    public get playhead(): number {
        return this.#playhead;
    }

    /** @internal Stopped by `stop()`: a timeline skips it. */
    public get stopped(): boolean {
        return this.#stopped;
    }

    /** Plays forwards from where it is. */
    public play(): this {
        this.reversed = false;
        return this.resume();
    }

    public pause(): this {
        this.paused = true;
        return this;
    }

    /** Goes on in the direction it plays. */
    public resume(): this {
        this.paused = false;
        this.#stopped = false;
        this.#rearm();
        this.#owner?.attach(this);
        return this;
    }

    /** Turns the direction of play around, and plays. */
    public reverse(): this {
        this.reversed = !this.reversed;
        this.paused = false;
        this.#stopped = false;
        this.#rearm();
        this.#owner?.attach(this);
        return this;
    }

    /** From the very start (delay included), forwards. */
    public restart(): this {
        this.owner?.restore();
        this.render(0, SEEK);
        this.previous = 0;
        return this.play();
    }

    /** Jumps to `time` seconds (delay aside, repeats included), without the callbacks. */
    public seek(time: number): this {
        this.owner?.restore();
        this.render(this.delay + time, SEEK);
        this.previous = this.#playhead;

        if (!this.done) {
            this.#rearm();
            this.#owner?.attach(this);
        }

        return this;
    }

    /** Stops where it is, for good unless played again: the values stay, `finished` resolves. */
    public stop(): this {
        this.#stopped = true;
        this.#owner?.detach(this);
        this.#settle();
        return this;
    }

    /** @internal One step of `dt` seconds (the manager's time); true once it has reached its end. */
    public advance(dt: number): boolean {
        this.previous = this.#playhead;

        if (this.paused || this.#stopped) {
            return this.#stopped;
        }

        const step = dt * this.timeScale;

        if (this.reversed) {
            this.render(this.#playhead - step, LIVE);
        } else {
            this.render(this.#playhead + step, LIVE);
        }

        const done = this.done;

        // forwards, render() has run onComplete when it got there (a seek to the end runs none)
        if (done && this.reversed) {
            this.#end();
        } else if (done) {
            this.#settle();
        }

        return done;
    }

    /** @internal Moves the playhead to `playhead` (seconds, delay included) and writes the values there. */
    public render(playhead: number, mode: RenderMode): void {
        const total = this.totalDuration;
        const active = playhead - this.delay;
        const position = active < 0 ? -1 : Math.min(active, total);

        if (mode === PEEK) {
            this.#peek(position);
            return;
        }

        const before = this.#position;
        this.#playhead = Math.min(Math.max(playhead, 0), this.delay + total);

        if (position === before) {
            return;
        }

        this.#position = position;

        if (position < 0) {
            this.#draw(-1, mode);
            return;
        }

        const live = mode === LIVE;
        const iteration = this.#iterationAt(position);

        if (live && before < 0) {
            this.#events.onStart?.();
        }

        if (before >= 0 && iteration !== this.#iteration) {
            // finish the repeat it leaves, then jump to the edge of the one it enters, as if it had played through
            const forward = iteration > this.#iteration;
            this.#draw(this.#edge(this.#iteration, forward), mode);
            const enter = forward ? this.#entry(iteration) : this.#edge(iteration, true);
            this.#draw(enter, SEEK);

            if (live && forward) {
                this.#events.onRepeat?.(iteration);
            }
        }

        this.#iteration = iteration;
        const local = this.#localAt(position, iteration);
        this.#draw(local, mode);

        if (live) {
            this.#events.onUpdate?.(this.progress);

            if (position === total && before < total && !this.reversed) {
                this.#end();
            }
        }
    }

    /** @internal Forgets the smoothed state: the manager has put the values back. */
    public unpeek(): void {
        this.#peekPosition = null;
        this.#peekLocal = null;
    }

    /** @internal Lets go of the properties of `target` (all, or `keys`). */
    public abstract kill(target: object, keys: ReadonlySet<string> | null): void;

    /** @internal Whether it animates `target`. */
    public abstract animates(target: object): boolean;

    /** Writes the values at `local` seconds into the current repeat (-1: before the start). */
    protected abstract renderLocal(local: number, backward: boolean, mode: RenderMode): void;

    #draw(local: number, mode: RenderMode): void {
        this.renderLocal(local, local < this.#local, mode);
        this.#local = local;
    }

    #peek(position: number): void {
        const shown = this.#peekPosition ?? this.#position;

        if (position === shown) {
            return;
        }

        if (this.#peekPosition === null) {
            this.owner?.peeked(this);
        }

        this.#peekPosition = position;
        let local = -1;

        if (position >= 0) {
            local = this.#localAt(position, this.#iterationAt(position));
        }

        const last = this.#peekLocal ?? this.#local;
        this.renderLocal(local, local < last, PEEK);
        this.#peekLocal = local;
    }

    #iterationAt(position: number): number {
        const cycle = this.duration + this.repeatDelay;

        if (cycle <= 0) {
            return 0;
        }

        const iteration = Math.min(Math.floor(position / cycle), this.repeat);
        return iteration;
    }

    #localAt(position: number, iteration: number): number {
        const duration = this.duration;
        const cycle = duration + this.repeatDelay;
        const local = Math.min(position - iteration * cycle, duration);

        if (this.yoyo && iteration % 2 === 1) {
            return duration - local;
        }

        return local;
    }

    /** Where a repeat starts (`end` false) or ends, in local time. */
    #edge(iteration: number, end: boolean): number {
        const backwards = this.yoyo && iteration % 2 === 1;
        const atEnd = end !== backwards;
        return atEnd ? this.duration : 0;
    }

    /** Where a repeat entered forwards starts: before the start (callbacks at 0 run again), or its end with yoyo. */
    #entry(iteration: number): number {
        const backwards = this.yoyo && iteration % 2 === 1;
        return backwards ? this.duration : -1;
    }

    /** Ready for another end: a new `finished` once the last one has resolved. */
    #rearm(): void {
        if (this.#settled && !this.done) {
            this.#settled = false;
            this.#finished = null;
            this.#resolve = null;
        }
    }

    #end(): void {
        this.#events.onComplete?.();
        this.#settle();
    }

    #settle(): void {
        if (this.#settled) {
            return;
        }

        this.#settled = true;
        this.#resolve?.();
    }
}

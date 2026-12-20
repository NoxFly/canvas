/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Plugin } from "../sketch/plugin";
import type { Sketch } from "../sketch/sketch";
import type { Ticker } from "../sketch/ticker";
import { type Animation, type AnimationOwner, PEEK } from "./animation";
import { Timeline, type TimelineOptions } from "./timeline";
import { Tween, type TweenOptions, type TweenProps } from "./tween";
import type { Track } from "./values";

/** Settings of {@link tweens}. */
export interface TweensOptions {
    /** Plugin name, unique in a sketch: give one to each manager when a sketch has two. Default `"tweens"`. */
    name?: string;
    /** Speed of every animation. Default 1. */
    timeScale?: number;
    /** Default false. */
    paused?: boolean;
}

function optionsOf(options: TweenOptions | number | undefined): TweenOptions {
    if (typeof options === "number") {
        return { duration: options };
    }

    return options ?? {};
}

/**
 * Moves tweens and timelines, as a plugin: at each step after `update` (so the World interpolates the entities it
 * moves), and again at the exact time of each frame for the other targets (smoothing, see `beforeFrame`). Also driven
 * by hand: `update(dt)`, then `smooth(alpha)` before drawing.
 */
export class TweenManager implements Plugin, AnimationOwner {
    public readonly name: string;
    /** Freezes every animation; they are drawn at their exact values. */
    public paused: boolean;
    /** Speed of every animation: 0.5 plays at half speed. */
    public timeScale: number;
    readonly #animations: Animation[] = [];
    /** Moved by the last step: smoothed until the next one. */
    readonly #moved: Animation[] = [];
    /** The tracks written by the smoothing, with their value before it. */
    readonly #stash: Track[] = [];
    readonly #peeked: Animation[] = [];
    /** The last step it made: several sketches on one ticker move the animations once. */
    #ticker: Ticker | null = null;
    #step = -1;
    /** Inside `update`: the list is compacted once, at the end. */
    #updating = false;

    public constructor(options: TweensOptions = {}) {
        this.name = options.name ?? "tweens";
        this.timeScale = options.timeScale ?? 1;
        this.paused = options.paused ?? false;
    }

    /** The tweens and timelines it moves (not the ones inside a timeline). */
    public get animations(): readonly Animation[] {
        return this.#animations;
    }

    public get count(): number {
        return this.#animations.length;
    }

    /**
     * Animates `props` of `targets` (one object or an array) from their current values. `options` is a number (the
     * duration) or the settings.
     * ```
     * tw.to(ball, { x: 200, color: "#ff7043" }, { duration: 0.8, easing: "outBack" });
     * ```
     */
    public to<T extends object>(
        targets: T | readonly T[],
        props: TweenProps<T>,
        options?: TweenOptions | number,
    ): Tween {
        const tween = new Tween(targets, props, null, "to", optionsOf(options), this);
        this.attach(tween);
        return tween;
    }

    /** Animates from `props` to the current values; `props` show at once, even during `delay`. */
    public from<T extends object>(
        targets: T | readonly T[],
        props: TweenProps<T>,
        options?: TweenOptions | number,
    ): Tween {
        const tween = new Tween(targets, props, null, "from", optionsOf(options), this);
        this.attach(tween);
        return tween;
    }

    /** Animates from `from` to `to`; `from` shows at once. */
    public fromTo<T extends object>(
        targets: T | readonly T[],
        from: TweenProps<T>,
        to: TweenProps<T>,
        options?: TweenOptions | number,
    ): Tween {
        const tween = new Tween(targets, to, from, "fromTo", optionsOf(options), this);
        this.attach(tween);
        return tween;
    }

    /** Sets `props` now (or after `delay`), letting go of the other tweens on them (`overwrite`). */
    public set<T extends object>(
        targets: T | readonly T[],
        props: TweenProps<T>,
        options: Pick<TweenOptions, "delay" | "stagger" | "overwrite" | "onComplete"> = {},
    ): Tween {
        const tween = new Tween(targets, props, null, "to", { ...options, duration: 0 }, this);
        this.attach(tween);

        if (tween.advance(0)) {
            this.detach(tween);
        }

        return tween;
    }

    /** A timeline, played from the next step (`paused: true` to wait for `play()`). Build it at once. */
    public timeline(options: TimelineOptions = {}): Timeline {
        const timeline = new Timeline(options, this);
        this.attach(timeline);
        return timeline;
    }

    /** Stops the tweens of `target` (on every property, or on `keys`), timelines included. */
    public killTweensOf(target: object, keys?: string | readonly string[]): void {
        let only: Set<string> | null = null;

        if (keys !== undefined) {
            only = new Set(typeof keys === "string" ? [keys] : keys);
        }

        for (const animation of [...this.#animations]) {
            animation.kill(target, only);
        }
    }

    /** Whether a tween animates `target` (started or waiting for its delay). */
    public isTweening(target: object): boolean {
        const found = this.#animations.some((animation: Animation): boolean => animation.animates(target));
        return found;
    }

    /** Stops every animation where it is. */
    public clear(): void {
        for (const animation of [...this.#animations]) {
            animation.stop();
        }
    }

    /** One step: what the plugin does after `update`. */
    public update(dt: number): void {
        this.restore();
        this.#moved.length = 0;

        if (this.paused) {
            return;
        }

        const step = dt * this.timeScale;
        const animations = this.#animations;
        // the animations made by the callbacks of this step start at the next one
        const count = animations.length;
        this.#updating = true;

        try {
            for (let i = 0; i < count; i++) {
                const animation = animations[i];

                if (!animation?.attached) {
                    continue;
                }

                if (animation.advance(step)) {
                    animation.attached = false;
                }

                if (animation.smooth && animation.previous !== animation.playhead) {
                    this.#moved.push(animation);
                }
            }
        } finally {
            this.#updating = false;
            this.#compact();
        }
    }

    /**
     * Writes the values at the exact time of the frame, `alpha` of the way from the previous step to the last one: what
     * the plugin does before the cameras move. The next `update` (or `seek`) puts the exact values back first.
     */
    public smooth(alpha: number): void {
        if (this.paused) {
            return;
        }

        for (const animation of this.#moved) {
            if (animation.stopped) {
                continue;
            }

            const at = animation.previous + (animation.playhead - animation.previous) * alpha;
            animation.render(at, PEEK);
        }
    }

    // ── owner ────────────────────────────────────────────────────────────

    /** @internal */
    public attach(animation: Animation): void {
        if (animation.attached || animation.parent) {
            return;
        }

        animation.attached = true;

        if (!this.#animations.includes(animation)) {
            this.#animations.push(animation);
        }
    }

    /** @internal */
    public detach(animation: Animation): void {
        animation.attached = false;

        if (!this.#updating) {
            this.#compact();
        }
    }

    /** @internal */
    public overwrite(tracks: readonly Track[], by: Animation): void {
        const keys = new Map<object, Set<string>>();

        for (const track of tracks) {
            let set = keys.get(track.target);

            if (!set) {
                set = new Set();
                keys.set(track.target, set);
            }

            set.add(track.key);
        }

        for (const animation of [...this.#animations]) {
            if (animation === by || !(animation instanceof Tween) || !animation.begun || animation.stopped) {
                continue;
            }

            for (const [target, set] of keys) {
                animation.kill(target, set);
            }
        }
    }

    /** @internal */
    public stash(track: Track): void {
        if (!track.stashed) {
            track.save();
            track.stashed = true;
            this.#stash.push(track);
        }
    }

    /** @internal */
    public peeked(animation: Animation): void {
        this.#peeked.push(animation);
    }

    /** @internal Puts back the values the smoothing wrote. */
    public restore(): void {
        const stash = this.#stash;

        // the first saved holds the value from before the frame: put back last
        for (let i = stash.length - 1; i >= 0; i--) {
            const track = stash[i] as Track;
            track.restore();
            track.stashed = false;
        }

        stash.length = 0;

        for (const animation of this.#peeked) {
            animation.unpeek();
        }

        this.#peeked.length = 0;
    }

    // ── plugin ───────────────────────────────────────────────────────────

    /** @internal Exact values for the `update` of the sketch. */
    public beforeUpdate(): void {
        this.restore();
    }

    /** @internal */
    public afterUpdate(dt: number, sketch: Sketch): void {
        const ticker = sketch.ticker;

        if (ticker === this.#ticker && ticker.stepCount === this.#step) {
            return;
        }

        this.#ticker = ticker;
        this.#step = ticker.stepCount;
        this.update(dt);
    }

    /** @internal */
    public beforeFrame(alpha: number): void {
        this.smooth(alpha);
    }

    public debugInfo(): readonly string[] {
        return [`${this.name}: ${this.#animations.length} animations`];
    }

    #compact(): void {
        const animations = this.#animations;
        let kept = 0;

        for (const animation of animations) {
            if (animation.attached) {
                animations[kept++] = animation;
            }
        }

        animations.length = kept;
    }
}

/**
 * The tweens of a sketch, as a plugin: `plugins: [tw]`, then `tw.to(target, props, options)` or `tw.timeline()`.
 * ```
 * const tw = tweens();
 * tw.to(ball, { x: 200 }, { duration: 0.8, easing: "outBack" });
 * createSketch({ plugins: [tw], draw(g) { g.circle(ball.x, ball.y, 20); } });
 * ```
 */
export function tweens(options: TweensOptions = {}): TweenManager {
    return new TweenManager(options);
}

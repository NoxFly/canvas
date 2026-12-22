/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { FrameRef, SpriteAnimation } from "./sprite";

/** The key of the events of a frame: a number and a name that look alike are not the same frame. */
function frameKey(state: string, frame: FrameRef): string {
    return `${state}\n${typeof frame}${frame}`;
}

/** What the world needs of an animator: any {@link SpriteAnimator}, whatever its params. */
export interface Animatable {
    update(dt: number): unknown;
    readonly frame: FrameRef;
}

/** The parameters the game sets, and the transitions read. */
export type AnimatorParams = Record<string, number | boolean | string>;

/** A way from a state to another: see {@link SpriteAnimatorOptions.transitions}. */
export interface AnimatorTransition<P extends object = AnimatorParams> {
    /** The state it leaves, or `"*"` for any state. */
    from: string;
    to: string;
    /** Taken when this is true (always, when missing: with `exitTime`, once the animation is over). */
    when?: (params: P) => boolean;
    /** Waits for the end of the animation of the state it leaves (one whole play, for a looping one too). */
    exitTime?: boolean;
}

export interface SpriteAnimatorOptions<P extends object = AnimatorParams> {
    /** The animation of each state. */
    states: Readonly<Record<string, SpriteAnimation>>;
    /** The state it starts in. */
    start: string;
    /** Tested in order at each `update`: the first one that applies wins, one at most per update. */
    transitions?: readonly AnimatorTransition<P>[];
    /** The first values of {@link SpriteAnimator.params}. */
    params?: P;
}

/**
 * A state machine over animations: the game sets `params`, `update(dt)` takes the first transition that applies
 * and advances the animation of the state it is in.
 * ```
 * const animator = new SpriteAnimator({
 *     start: "idle",
 *     states: { idle: sheet.animations.idle, run: sheet.animations.run },
 *     params: { speed: 0 },
 *     transitions: [
 *         { from: "idle", to: "run", when: p => p.speed > 10 },
 *         { from: "run", to: "idle", when: p => p.speed <= 10 },
 *     ],
 * });
 * animator.params.speed = hero.vx;
 * animator.update(dt);
 * g.sprite(sheet, animator.frame, x, y);
 * ```
 */
export class SpriteAnimator<P extends object = AnimatorParams> {
    /** Set by the game, read by the transitions. */
    public readonly params: P;
    /** Seconds since the current state began. */
    public time = 0;
    readonly #states: Readonly<Record<string, SpriteAnimation>>;
    readonly #transitions: readonly AnimatorTransition<P>[];
    readonly #frameEvents = new Map<string, (() => void)[]>();
    readonly #endEvents = new Map<string, (() => void)[]>();
    #state: string;
    #shown: FrameRef | undefined;

    public constructor(options: SpriteAnimatorOptions<P>) {
        if (!options.states[options.start]) {
            throw new RangeError(`SpriteAnimator: the start state "${options.start}" has no animation`);
        }

        this.#states = options.states;
        this.#transitions = options.transitions ?? [];
        this.#state = options.start;
        this.params = options.params ?? ({} as P);

        for (const { from, to } of this.#transitions) {
            if (!options.states[to] || (from !== "*" && !options.states[from])) {
                throw new RangeError(
                    `SpriteAnimator: the transition "${from}" to "${to}" names a state without animation`,
                );
            }
        }
    }

    /** The current state. */
    public get state(): string {
        return this.#state;
    }

    /** The animation of the current state. */
    public get animation(): SpriteAnimation {
        return this.#states[this.#state] as SpriteAnimation;
    }

    /** The frame to draw. */
    public get frame(): FrameRef {
        return this.animation.frameAt(this.time);
    }

    /** Whether a play of the animation of the state is over (a whole play, for a looping one too). */
    public get ended(): boolean {
        return this.time >= this.animation.duration;
    }

    /** Goes to `state` now, from its first frame (nothing happens when it is the current one, unless `restart`). */
    public set(state: string, restart = false): this {
        if (!this.#states[state]) {
            throw new RangeError(`SpriteAnimator: no animation for the state "${state}"`);
        }

        if (state !== this.#state || restart) {
            this.#state = state;
            this.time = 0;
            this.#shown = undefined;
        }

        return this;
    }

    /** Calls `callback` when `frame` (as the animation names it) of `state` starts to show. Returns what cancels it. */
    public onFrame(state: string, frame: FrameRef, callback: () => void): () => void {
        return this.#listen(this.#frameEvents, frameKey(state, frame), callback);
    }

    /** Calls `callback` at the end of each play of the animation of `state`. Returns what cancels it. */
    public onEnd(state: string, callback: () => void): () => void {
        return this.#listen(this.#endEvents, state, callback);
    }

    /**
     * Takes the first transition that applies (one at most, never to the state it is in), then advances the
     * animation by `dt` seconds and fires the events. An event is fired for the frame that shows after the step: a
     * step longer than a frame skips the frames in between.
     */
    public update(dt: number): this {
        const next = this.#transitions.find(
            ({ from, to, when, exitTime }) =>
                to !== this.#state
                && (from === "*" || from === this.#state)
                && (!exitTime || this.ended)
                && (when ? when(this.params) : exitTime === true),
        );

        if (next) {
            this.set(next.to);
        }

        const before = this.time;
        this.time += dt;
        const animation = this.animation;
        const frame = animation.frameAt(this.time);

        if (frame !== this.#shown) {
            this.#shown = frame;
            this.#emit(this.#frameEvents, frameKey(this.#state, frame));
        }

        const total = animation.duration;
        const over = animation.loop
            ? Math.floor(this.time / total) > Math.floor(before / total)
            : before < total && this.time >= total;

        if (over) {
            this.#emit(this.#endEvents, this.#state);
        }

        return this;
    }

    #emit(map: Map<string, (() => void)[]>, key: string): void {
        for (const callback of [...(map.get(key) ?? [])]) {
            callback();
        }
    }

    #listen(map: Map<string, (() => void)[]>, key: string, callback: () => void): () => void {
        const list = map.get(key) ?? [];
        list.push(callback);
        map.set(key, list);
        return (): void => {
            const at = list.indexOf(callback);

            if (at >= 0) {
                list.splice(at, 1);
            }
        };
    }
}

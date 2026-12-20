/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { type EaseFunction, type EasingName, easings } from "../index";
import { Animation, type AnimationOptions, type AnimationOwner, PEEK, type RenderMode } from "./animation";
import { aliveCheck } from "./targets";
import { Track, type TweenMode } from "./values";

/** An easing function, or its name in `easings` (`"outBack"`). */
export type Easing = EaseFunction | EasingName;

/** A number relative to the value at the start of the tween. */
export type RelativeValue = `+=${number}` | `-=${number}`;

/** What a property accepts: a number (or `"+=20"`) for a number, else a value of its type or a CSS color. */
export type TweenValue<V> = V extends number ? number | RelativeValue : V | string;

/** The properties of a target and their values at one end of a tween. */
export type TweenProps<T> = { readonly [K in keyof T]?: TweenValue<T[K]> };

/** How the targets of an array are spread in time. */
export interface StaggerOptions {
    /** Seconds between two neighbours. */
    each?: number;
    /** Seconds between the first and the last to start, instead of `each`. */
    amount?: number;
    /** Which one starts first: `"start"` (default), `"end"`, `"center"`, `"edges"`, or an index. */
    from?: "start" | "end" | "center" | "edges" | number;
}

/** Settings of a tween. */
export interface TweenOptions extends AnimationOptions {
    /** Seconds. Default 0.5. */
    duration?: number;
    /** Default `"inOutQuad"`, as the moves of the camera. */
    easing?: Easing;
    /** With an array of targets: seconds between the starts of two neighbours, or how to spread them. Default 0. */
    stagger?: number | StaggerOptions;
    /**
     * When it starts, the other tweens of the manager let go of the properties it animates on the same targets.
     * Default true.
     */
    overwrite?: boolean;
}

/** The easing of `name`, or the function given. */
export function easingOf(easing: Easing | undefined): EaseFunction {
    if (typeof easing === "function") {
        return easing;
    }

    const name = easing ?? "inOutQuad";
    const found = easings[name];

    if (!found) {
        throw new Error(`tween: unknown easing "${name}"`);
    }

    return found;
}

/** How far from the first to start each of `count` targets is, in steps. */
function distanceOf(index: number, count: number, from: StaggerOptions["from"]): number {
    const middle = (count - 1) / 2;

    if (typeof from === "number") {
        return Math.abs(index - from);
    }

    if (from === "end") {
        return count - 1 - index;
    }

    if (from === "center") {
        return Math.abs(index - middle);
    }

    if (from === "edges") {
        return middle - Math.abs(index - middle);
    }

    return index;
}

/** Seconds after the start of the tween for each target. */
function offsetsOf(count: number, stagger: number | StaggerOptions | undefined): number[] {
    const options = typeof stagger === "number" ? { each: stagger } : (stagger ?? {});
    const distances: number[] = [];

    for (let i = 0; i < count; i++) {
        distances.push(distanceOf(i, count, options.from));
    }

    const far = Math.max(0, ...distances);
    let each = options.each ?? 0;

    if (options.amount !== undefined) {
        each = far > 0 ? options.amount / far : 0;
    }

    return distances.map((distance: number): number => distance * each);
}

/**
 * Animates properties of one target or of an array of targets, made by `TweenManager` (`to`, `from`, `fromTo`,
 * `set`) or a `Timeline`. The values at the start are read when it starts (after `delay`); `from` and `fromTo` write
 * their first values at once.
 */
export class Tween extends Animation {
    public readonly targets: readonly object[];
    readonly #tracks: Track[] = [];
    readonly #to: Readonly<Record<string, unknown>>;
    readonly #from: Readonly<Record<string, unknown>> | null;
    readonly #mode: TweenMode;
    readonly #length: number;
    readonly #span: number;
    readonly #ease: EaseFunction;
    readonly #overwrite: boolean;
    #begun = false;

    /** @internal Made by `TweenManager` and `Timeline`. */
    public constructor(
        targets: object | readonly object[],
        to: object,
        from: object | null,
        mode: TweenMode,
        options: TweenOptions,
        owner: AnimationOwner | null,
        parent: Animation | null = null,
    ) {
        super(options, owner);
        this.parent = parent;
        const list = Array.isArray(targets) ? [...targets] : [targets];
        this.targets = list;
        this.#to = to as Readonly<Record<string, unknown>>;
        this.#from = from as Readonly<Record<string, unknown>> | null;
        this.#mode = mode;
        this.#length = Math.max(options.duration ?? 0.5, 0);
        this.#ease = easingOf(options.easing);
        this.#overwrite = options.overwrite ?? true;
        const offsets = offsetsOf(list.length, options.stagger);
        this.#span = this.#length + Math.max(0, ...offsets);

        list.forEach((target: object, i: number): void => {
            if (typeof target !== "object" || target === null) {
                throw new TypeError(`tween: a target must be an object, got ${target}`);
            }

            const alive = aliveCheck(target);
            const smooth = this.smooth && alive === null;

            for (const key of Object.keys(to)) {
                this.#tracks.push(new Track(target, key, offsets[i] ?? 0, smooth, alive));
            }
        });

        // a `from` shows its first values at once, not only once its delay is over
        if (mode !== "to") {
            this.#begin();
            this.#write(-1, false);
        }
    }

    /** Seconds of one play: its `duration`, plus the spread of `stagger`. */
    public get duration(): number {
        return this.#span;
    }

    /** @internal */
    public get begun(): boolean {
        return this.#begun;
    }

    /** @internal */
    public get tracks(): readonly Track[] {
        return this.#tracks;
    }

    /** @internal */
    public kill(target: object, keys: ReadonlySet<string> | null): void {
        let left = 0;

        for (const track of this.#tracks) {
            if (track.target === target && (!keys || keys.has(track.key))) {
                track.killed = true;
            }

            if (!track.killed) {
                left++;
            }
        }

        if (left === 0) {
            this.stop();
        }
    }

    /** @internal */
    public animates(target: object): boolean {
        const found = this.#tracks.some((track: Track): boolean => !track.killed && track.target === target);
        return found;
    }

    protected renderLocal(local: number, _backward: boolean, mode: RenderMode): void {
        if (!this.#begun) {
            if (local < 0 || mode === PEEK) {
                return;
            }

            this.#begin();
        }

        this.#write(local, mode === PEEK);
    }

    #begin(): void {
        this.#begun = true;

        for (const track of this.#tracks) {
            track.begin(this.#mode, this.#to[track.key], this.#from?.[track.key]);
        }

        if (this.#overwrite) {
            this.owner?.overwrite(this.#tracks, this);
        }
    }

    /** Writes every track at `local` seconds (-1: before the start); `peek`: the smoothed tracks only, saved first. */
    #write(local: number, peek: boolean): void {
        const owner = this.owner;
        const length = this.#length;
        let left = 0;

        for (const track of this.#tracks) {
            if (track.killed) {
                continue;
            }

            if (track.alive && !track.alive()) {
                track.killed = true;
                continue;
            }

            left++;

            if (peek && (!track.smooth || !owner)) {
                continue;
            }

            let raw = local - track.offset >= 0 ? 1 : 0;

            if (local < 0) {
                raw = 0;
            } else if (length > 0) {
                raw = Math.min(Math.max((local - track.offset) / length, 0), 1);
            }

            let eased = raw;

            if (raw > 0 && raw < 1) {
                eased = this.#ease(raw);
            }

            if (peek) {
                owner?.stash(track);
            }

            track.write(eased, raw);
        }

        // every entity it moved is gone
        if (left === 0 && this.#tracks.length > 0 && !peek) {
            this.stop();
        }
    }
}

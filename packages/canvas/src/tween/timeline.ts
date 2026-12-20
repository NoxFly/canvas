/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Animation, type AnimationOptions, type AnimationOwner, LIVE, type RenderMode } from "./animation";
import { Tween, type TweenOptions, type TweenProps } from "./tween";

/**
 * Where a child goes in a timeline, in seconds from its start, or:
 * - `"<"`: with the start of the previous child, `">"`: at its end;
 * - a label;
 * - `"+=0.2"` / `"-=0.1"`: after (before) the end of the timeline, or after any of the above (`"<+=0.2"`, `"intro-=1"`).
 *
 * By default, at the end of the timeline (in a `parallel` group: at its start).
 */
export type TimelinePosition = number | string;

/** Settings of a timeline. */
export type TimelineOptions = AnimationOptions;

/** Settings of a tween in a timeline: `at`, where it goes. Its `delay` moves it later. */
export interface TimelineTweenOptions extends TweenOptions {
    at?: TimelinePosition;
}

interface Child {
    readonly animation: Animation;
    readonly start: number;
}

const OFFSET = /[+-]=/;

/** A function run when the playhead passes it going forwards (`Timeline.call`). */
class Callback extends Animation {
    readonly #fn: () => void;

    public constructor(fn: () => void) {
        super({}, null);
        this.#fn = fn;
    }

    public get duration(): number {
        return 0;
    }

    public kill(): void {
        // nothing to let go of
    }

    public animates(): boolean {
        return false;
    }

    protected renderLocal(local: number, backward: boolean, mode: RenderMode): void {
        if (local >= 0 && !backward && mode === LIVE) {
            this.#fn();
        }
    }
}

function settingsOf(options: TimelineTweenOptions | number | undefined): TimelineTweenOptions {
    if (typeof options === "number") {
        return { duration: options };
    }

    return options ?? {};
}

/**
 * Tweens, calls and other timelines placed in time: in sequence by default, or at a position (`at`, labels,
 * `parallel`). Its length is known as it is built: it seeks backwards and forwards (`seek`, `progress`), plays
 * backwards (`reverse()`), repeats and yoyos as a whole. Made by `TweenManager.timeline()`.
 */
export class Timeline extends Animation {
    readonly #children: Child[] = [];
    readonly #labels = new Map<string, number>();
    readonly #parallel: boolean;
    #duration = 0;
    #lastStart = 0;
    #lastEnd = 0;

    /** @internal Made by `TweenManager.timeline()` and `parallel()`. */
    public constructor(options: TimelineOptions, owner: AnimationOwner | null, parallel = false) {
        super(options, owner);
        this.#parallel = parallel;
    }

    /** Seconds from its start to the end of its last child (or of its last `wait`). */
    public get duration(): number {
        return this.#duration;
    }

    /** Its labels and their times, in seconds. */
    public get labels(): ReadonlyMap<string, number> {
        return this.#labels;
    }

    /** Its children, in the order they start. */
    public get children(): readonly Animation[] {
        const list = this.#children.map((child: Child): Animation => child.animation);
        return list;
    }

    /** A tween towards `props`; a number as `options` is its duration. */
    public to<T extends object>(
        targets: T | readonly T[],
        props: TweenProps<T>,
        options?: TimelineTweenOptions | number,
    ): this {
        const settings = settingsOf(options);
        const tween = new Tween(targets, props, null, "to", { ...settings, delay: 0 }, null, this);
        return this.#place(tween, settings.at, settings.delay ?? 0);
    }

    /** A tween from `props` to the current values, which shows `props` at once. */
    public from<T extends object>(
        targets: T | readonly T[],
        props: TweenProps<T>,
        options?: TimelineTweenOptions | number,
    ): this {
        const settings = settingsOf(options);
        const tween = new Tween(targets, props, null, "from", { ...settings, delay: 0 }, null, this);
        return this.#place(tween, settings.at, settings.delay ?? 0);
    }

    /** A tween from `from` to `to`, which shows `from` at once. */
    public fromTo<T extends object>(
        targets: T | readonly T[],
        from: TweenProps<T>,
        to: TweenProps<T>,
        options?: TimelineTweenOptions | number,
    ): this {
        const settings = settingsOf(options);
        const tween = new Tween(targets, to, from, "fromTo", { ...settings, delay: 0 }, null, this);
        return this.#place(tween, settings.at, settings.delay ?? 0);
    }

    /** Sets `props` when the playhead gets there, and puts the old values back when it goes back before. */
    public set<T extends object>(targets: T | readonly T[], props: TweenProps<T>, at?: TimelinePosition): this {
        const tween = new Tween(targets, props, null, "to", { duration: 0 }, null, this);
        return this.#place(tween, at, 0);
    }

    /** Another tween or timeline (made by the same manager), now played by this one. Add a timeline once built. */
    public add(animation: Animation, at?: TimelinePosition): this {
        return this.#place(animation, at, 0);
    }

    /** Runs `fn` when the playhead passes this point going forwards (not on `seek`). */
    public call(fn: () => void, at?: TimelinePosition): this {
        return this.#place(new Callback(fn), at, 0);
    }

    /** A gap of `seconds` before what is added next; at the end, a hold before the timeline ends or repeats. */
    public wait(seconds: number): this {
        this.#lastStart = this.#duration;
        this.#duration += seconds;
        this.#lastEnd = this.#duration;
        return this;
    }

    /** Names a time (by default the end of the timeline so far), for `at` and `seek`. */
    public label(name: string, at?: TimelinePosition): this {
        if (OFFSET.test(name) || name === "<" || name === ">" || name === "") {
            throw new Error(`timeline: "${name}" cannot be a label`);
        }

        this.#labels.set(name, this.#at(at));
        return this;
    }

    /** A group whose children all start together (each at its own `at` inside the group), placed as one. */
    public parallel(build: (group: Timeline) => void, at?: TimelinePosition): this {
        const group = new Timeline({}, null, true);
        group.parent = this;
        build(group);
        return this.#place(group, at, 0);
    }

    /** Jumps to `time` seconds or to a label, without the callbacks. */
    public override seek(time: number | string): this {
        const seconds = typeof time === "string" ? this.#label(time) : time;
        return super.seek(seconds);
    }

    /** @internal */
    public kill(target: object, keys: ReadonlySet<string> | null): void {
        for (const child of this.#children) {
            child.animation.kill(target, keys);
        }
    }

    /** @internal */
    public animates(target: object): boolean {
        const found = this.#children.some(
            (child: Child): boolean => !child.animation.stopped && child.animation.animates(target),
        );
        return found;
    }

    protected renderLocal(local: number, backward: boolean, mode: RenderMode): void {
        const children = this.#children;
        const count = children.length;

        // backwards, the children that start last are undone first: the earlier ones then write over them
        for (let k = 0; k < count; k++) {
            const child = children[backward ? count - 1 - k : k];

            if (!child || child.animation.stopped) {
                continue;
            }

            const time = local < 0 ? -1 : local - child.start;
            child.animation.render(time, mode);
        }
    }

    #place(animation: Animation, at: TimelinePosition | undefined, delay: number): this {
        const start = Math.max(this.#at(at) + delay, 0);

        if (animation.attached) {
            animation.owner?.detach(animation);
        }

        animation.parent = this;
        const children = this.#children;
        let index = children.length;

        while (index > 0 && (children[index - 1]?.start ?? 0) > start) {
            index--;
        }

        children.splice(index, 0, { animation, start });
        const end = start + animation.delay + animation.totalDuration;
        this.#lastStart = start;
        this.#lastEnd = end;
        this.#duration = Math.max(this.#duration, end);
        return this;
    }

    /** Seconds from the start of the timeline for a position. */
    #at(at: TimelinePosition | undefined): number {
        if (typeof at === "number") {
            return at;
        }

        if (at === undefined) {
            return this.#parallel ? 0 : this.#duration;
        }

        const split = at.search(OFFSET);
        const base = split < 0 ? at : at.slice(0, split);
        let offset = 0;

        if (split >= 0) {
            offset = Number(at.slice(split + 2));

            if (Number.isNaN(offset)) {
                throw new Error(`timeline: cannot read the position "${at}"`);
            }

            if (at[split] === "-") {
                offset = -offset;
            }
        }

        let time = this.#duration;

        if (base === "<") {
            time = this.#lastStart;
        } else if (base === ">") {
            time = this.#lastEnd;
        } else if (base !== "") {
            time = this.#label(base);
        }

        return time + offset;
    }

    #label(name: string): number {
        const time = this.#labels.get(name);

        if (time === undefined) {
            throw new Error(`timeline: no label "${name}"`);
        }

        return time;
    }
}

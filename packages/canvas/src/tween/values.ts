/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../index";

/** How a tween reads its two ends: towards the values given, from them, or between two given sets. */
export type TweenMode = "to" | "from" | "fromTo";

/** An object interpolated in place: `Vec2`, `Vec3`, `Vec4`, `Color`, or any object of yours with these methods. */
interface Lerpable {
    copy(other: unknown): unknown;
    lerp(other: unknown, t: number): unknown;
    clone?(): unknown;
}

const NUMBER = 0;
const COLOR = 1;
const LERP = 2;
const DISCRETE = 3;

const RELATIVE = /^([+-])=\s*(.+)$/;

function isLerpable(value: unknown): value is Lerpable {
    const candidate = value as Partial<Lerpable> | null;
    const lerpable = typeof candidate?.copy === "function" && typeof candidate.lerp === "function";
    return lerpable;
}

/** A copy of an object interpolated in place: by its `clone()`, or a new one of its class. */
function cloneOf(value: Lerpable): Lerpable {
    if (value.clone) {
        return value.clone() as Lerpable;
    }

    const Type = value.constructor as new () => Lerpable;
    const copy = new Type();
    copy.copy(value);
    return copy;
}

/** `"+=20"` and `"-=20"` against the current number, anything else as it is. */
function resolve(value: unknown, current: unknown, key: string): unknown {
    const match = typeof value === "string" ? RELATIVE.exec(value) : null;

    if (!match) {
        return value;
    }

    const amount = Number(match[2]);

    if (typeof current !== "number" || Number.isNaN(amount)) {
        throw new TypeError(`tween: "${value}" needs a number in "${key}"`);
    }

    const sign = match[1] === "-" ? -1 : 1;
    return current + sign * amount;
}

/** A color from a CSS string or a `Color`, or null. */
function colorOf(value: unknown): Color | null {
    if (value instanceof Color) {
        return value.clone();
    }

    const color = typeof value === "string" ? Color.tryParse(value) : null;
    return color;
}

/**
 * One property of one target, animated by a tween: its two ends are read when the tween starts. Numbers are
 * interpolated, CSS colors channel by channel (written back as strings), objects with `copy` and `lerp` in place;
 * anything else switches at the end.
 */
export class Track {
    /** Taken away by another tween (`overwrite`), `killTweensOf`, or the death of its entity. */
    public killed = false;
    /** Its value before the smoothing of the frame was saved (see `TweenManager`). */
    public stashed = false;
    public readonly target: Record<string, unknown>;
    public readonly key: string;
    /** Seconds after the start of the tween (`stagger`). */
    public readonly offset: number;
    /** Written between two steps too: not for the entities and the components of a World, which interpolate. */
    public readonly smooth: boolean;
    /** For the entities and components of a World: false once destroyed. */
    public readonly alive: (() => boolean) | null;
    #kind = NUMBER;
    #from = 0;
    #to = 0;
    #start: unknown = null;
    #end: unknown = null;
    #object: Lerpable | null = null;
    #scratch: Color | null = null;
    #saved: unknown = null;

    public constructor(target: object, key: string, offset: number, smooth: boolean, alive: (() => boolean) | null) {
        this.target = target as Record<string, unknown>;
        this.key = key;
        this.offset = offset;
        this.smooth = smooth;
        this.alive = alive;
    }

    /** Reads the current value and settles both ends. */
    public begin(mode: TweenMode, to: unknown, from: unknown): void {
        const key = this.key;
        const current = this.target[key];
        let start: unknown = current;
        let end: unknown = current;

        if (mode === "from") {
            start = resolve(to, current, key);
        } else {
            end = resolve(to, current, key);

            if (mode === "fromTo" && from !== undefined) {
                start = resolve(from, current, key);
            }
        }

        if (typeof end === "number" || typeof start === "number") {
            this.#numbers(start, end);
        } else if (isLerpable(current)) {
            this.#inPlace(current, start, end);
        } else {
            this.#colorsOrValues(start, end);
        }
    }

    /** Writes the value at `eased` (the eased progress), or `raw` for values that switch. */
    public write(eased: number, raw: number): void {
        const target = this.target;
        const kind = this.#kind;

        if (kind === NUMBER) {
            target[this.key] = this.#from + (this.#to - this.#from) * eased;
        } else if (kind === LERP) {
            this.#object?.copy(this.#start);
            this.#object?.lerp(this.#end, eased);
        } else if (kind === COLOR) {
            const color = this.#scratch as Color;
            color.copy(this.#start as Color).lerp(this.#end as Color, eased);
            target[this.key] = color.toCss();
        } else {
            target[this.key] = raw >= 1 ? this.#end : this.#start;
        }
    }

    /** Keeps the value shown now, to put it back with `restore()`. */
    public save(): void {
        const object = this.#object;

        if (this.#kind === LERP && object) {
            this.#saved ??= cloneOf(object);
            (this.#saved as Lerpable).copy(object);
        } else {
            this.#saved = this.target[this.key];
        }
    }

    public restore(): void {
        if (this.#kind === LERP) {
            this.#object?.copy(this.#saved);
        } else {
            this.target[this.key] = this.#saved;
        }
    }

    #numbers(start: unknown, end: unknown): void {
        if (typeof start !== "number" || typeof end !== "number") {
            const found = typeof start === "number" ? end : start;
            throw new TypeError(`tween: "${this.key}" is ${typeof found}, not a number`);
        }

        this.#kind = NUMBER;
        this.#from = start;
        this.#to = end;
    }

    #inPlace(current: Lerpable, start: unknown, end: unknown): void {
        const color = current instanceof Color;

        const read = (value: unknown): unknown => {
            if (value === current) {
                return cloneOf(current);
            }

            if (color && typeof value === "string") {
                return Color.parse(value);
            }

            return value;
        };

        this.#kind = LERP;
        this.#object = current;
        this.#start = read(start);
        this.#end = read(end);
    }

    #colorsOrValues(start: unknown, end: unknown): void {
        const isColor = typeof start === "string" || typeof end === "string";
        const a = isColor ? colorOf(start) : null;
        const b = isColor ? colorOf(end) : null;

        if (a && b) {
            this.#kind = COLOR;
            this.#start = a;
            this.#end = b;
            this.#scratch = new Color();
        } else {
            this.#kind = DISCRETE;
            this.#start = start;
            this.#end = end;
        }
    }
}

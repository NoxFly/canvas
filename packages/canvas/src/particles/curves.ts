/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { parseCssColor } from "../core/color/parse.helper";
import { type EaseFunction, easeLinear, easings } from "../core/math/easing.helper";
import type { ColorCurve, Curve, CurveFromTo, CurveKeys, Range } from "./config";

/**
 * Curves and gradients baked into tables of {@link SAMPLES} values over the life of a particle: the CPU reads them
 * by index, a GPU would read them as a texture.
 */
export const SAMPLES = 64;
const LAST: number = SAMPLES - 1;

/** A curve baked: `low` with the lowest values of its intervals, `high` with the highest; a particle is in between. */
export interface Table {
    readonly low: Float32Array;
    readonly high: Float32Array;
    /** Whether `high` differs from `low`: the value depends on the particle. */
    readonly varies: boolean;
    /** Whether it is the same over the whole life. */
    readonly flat: boolean;
    /** The highest value. */
    readonly max: number;
}

/** A gradient baked: the color (`r | g << 8 | b << 16`) and its alpha, from 0 to 1, at each sample. */
export interface ColorTable {
    readonly rgb: Uint32Array;
    readonly alpha: Float32Array;
    readonly flat: boolean;
}

/** The lowest value of a range, and how far it goes above it. */
export function lowOf(range: Range): number {
    return typeof range === "number" ? range : range[0];
}

export function spanOf(range: Range): number {
    return typeof range === "number" ? 0 : range[1] - range[0];
}

/** The value of a range for a particle drawn at `r`, from 0 to 1. */
export function pick(range: Range, r: number): number {
    return lowOf(range) + spanOf(range) * r;
}

/** Checks that a range holds finite numbers; `name` says which member it is. */
export function checkRange(range: unknown, name: string): Range {
    const pair = Array.isArray(range) && range.length === 2;
    const values = pair ? (range as unknown[]) : [range];

    if (!values.every(value => typeof value === "number" && Number.isFinite(value))) {
        throw new Error(`particles: "${name}" must be a number or [min, max], not ${JSON.stringify(range)}`);
    }

    return range as Range;
}

function easing(name: string | undefined): EaseFunction {
    if (name === undefined) {
        return easeLinear;
    }

    const found = (easings as Readonly<Record<string, EaseFunction>>)[name];

    if (!found) {
        throw new Error(`particles: unknown easing "${name}"`);
    }

    return found;
}

/**
 * The value at `t` of keys sorted by time, linear (or eased) between two of them; the first one before, the last
 * one after.
 */
function between<T>(
    keys: readonly (readonly [number, T])[],
    t: number,
    ease: EaseFunction,
    mix: (a: T, b: T, k: number) => T,
): T {
    let k = 0;

    while (k + 1 < keys.length && (keys[k + 1] as readonly [number, T])[0] <= t) {
        k++;
    }

    const [t0, a] = keys[k] as readonly [number, T];
    const next = keys[k + 1];

    if (!next || next[0] <= t0 || t <= t0) {
        return a;
    }

    const local = Math.min((t - t0) / (next[0] - t0), 1);
    return mix(a, next[1], ease(local));
}

function lerp(a: number, b: number, k: number): number {
    return a + (b - a) * k;
}

/** Bakes a curve; `name` is the member it comes from, for the errors. */
export function bakeCurve(curve: Curve, name: string): Table {
    const low = new Float32Array(SAMPLES);
    const high = new Float32Array(SAMPLES);

    if (typeof curve === "number" || Array.isArray(curve)) {
        const range = checkRange(curve, name);
        low.fill(lowOf(range));
        high.fill(lowOf(range) + spanOf(range));
    } else if ("keys" in (curve as CurveKeys)) {
        const { keys: given, easing: named } = curve as CurveKeys;
        const keys = [...given].sort((a, b) => a[0] - b[0]);
        const ease = easing(named);

        if (keys.length === 0) {
            throw new Error(`particles: "${name}.keys" is empty`);
        }

        keys.forEach(([, value]) => {
            checkRange(value, name);
        });

        for (let i = 0; i < SAMPLES; i++) {
            low[i] = between(keys, i / LAST, ease, lerp);
        }

        high.set(low);
    } else if ("from" in (curve as CurveFromTo)) {
        const { from: start, to: end, easing: named } = curve as CurveFromTo;
        const from = checkRange(start, `${name}.from`);
        const to = checkRange(end, `${name}.to`);
        const ease = easing(named);

        for (let i = 0; i < SAMPLES; i++) {
            const k = ease(i / LAST);
            low[i] = lerp(lowOf(from), lowOf(to), k);
            high[i] = lerp(lowOf(from) + spanOf(from), lowOf(to) + spanOf(to), k);
        }
    } else {
        throw new Error(`particles: "${name}" must be a number, [min, max], { from, to } or { keys }`);
    }

    let max = -Infinity;
    let varies = false;
    let flat = true;

    for (let i = 0; i < SAMPLES; i++) {
        max = Math.max(max, low[i] as number, high[i] as number);
        varies ||= low[i] !== high[i];
        flat &&= low[i] === low[0] && high[i] === high[0];
    }

    return { low, high, varies, flat, max };
}

/** The value of a baked curve at `t` (0 to 1) for a particle drawn at `r` (0 to 1), linear between two samples. */
export function sample(table: Table, t: number, r: number): number {
    const low = table.low;

    if (table.flat) {
        const base = low[0] as number;
        return table.varies ? base + ((table.high[0] as number) - base) * r : base;
    }

    const at = Math.min(Math.max(t, 0), 1) * LAST;
    const i = at | 0;
    const j = i < LAST ? i + 1 : i;
    const f = at - i;
    const l0 = low[i] as number;
    const l = l0 + ((low[j] as number) - l0) * f;

    if (!table.varies) {
        return l;
    }

    const h0 = table.high[i] as number;
    const h = h0 + ((table.high[j] as number) - h0) * f;
    return l + (h - l) * r;
}

type Rgba = readonly [number, number, number, number];

function parseColor(css: string): Rgba {
    const rgba = typeof css === "string" ? parseCssColor(css) : null;

    if (!rgba) {
        throw new Error(`particles: unrecognized color ${JSON.stringify(css)}`);
    }

    return rgba;
}

function mixColor(a: Rgba, b: Rgba, k: number): Rgba {
    return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k), lerp(a[3], b[3], k)];
}

/** Bakes a color or a gradient, interpolated channel by channel (alpha not multiplied), as `Color.lerp` does. */
export function bakeColors(curve: ColorCurve): ColorTable {
    let keys: (readonly [number, Rgba])[];

    if (typeof curve === "string") {
        keys = [[0, parseColor(curve)]];
    } else if (Array.isArray(curve)) {
        const list = curve as readonly string[];
        const last = Math.max(list.length - 1, 1);
        keys = list.map((css, i): readonly [number, Rgba] => [i / last, parseColor(css)]);
    } else {
        keys = [...(curve as { keys: readonly (readonly [number, string])[] }).keys]
            .sort((a, b) => a[0] - b[0])
            .map(([t, css]): readonly [number, Rgba] => [t, parseColor(css)]);
    }

    if (keys.length === 0) {
        throw new Error('particles: "color" has no color');
    }

    const rgb = new Uint32Array(SAMPLES);
    const alpha = new Float32Array(SAMPLES);

    for (let i = 0; i < SAMPLES; i++) {
        const [r, g, b, a] = between(keys, i / LAST, easeLinear, mixColor);
        const packed = Math.round(r * 255) | (Math.round(g * 255) << 8) | (Math.round(b * 255) << 16);
        rgb[i] = packed;
        alpha[i] = a;
    }

    const flat = rgb.every(value => value === rgb[0]) && alpha.every(value => value === alpha[0]);
    return { rgb, alpha, flat };
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Descriptive statistics over an array (or any array-like) of numbers, in O(n) except `median`
 * (O(n log n)). Inputs are never modified. An empty input gives NaN, except `sum` which gives 0.
 */

export interface VarianceOptions {
    /** Sample variance (divides by n - 1) instead of population variance (divides by n). */
    sample?: boolean;
}

export function sum(values: ArrayLike<number>): number {
    let s = 0;

    for (let i = 0; i < values.length; i++) {
        s += values[i] as number;
    }

    return s;
}

export function mean(values: ArrayLike<number>): number {
    if (values.length === 0) {
        return NaN;
    }

    return sum(values) / values.length;
}

export function median(values: ArrayLike<number>): number {
    const n = values.length;

    if (n === 0) {
        return NaN;
    }

    const sorted = Float64Array.from(values).sort();
    const half = n >> 1;

    if (n % 2 === 1) {
        return sorted[half] as number;
    }

    const lower = sorted[half - 1] as number;
    const upper = sorted[half] as number;
    return (lower + upper) / 2;
}

/** Most frequent value; on a tie, the one seen first. */
export function mode(values: ArrayLike<number>): number {
    // a Map iterates in insertion order: the first value seen comes first
    const counts = new Map<number, number>();

    for (let i = 0; i < values.length; i++) {
        const v = values[i] as number;
        counts.set(v, (counts.get(v) ?? 0) + 1);
    }

    let best = NaN;
    let bestCount = 0;

    for (const [v, c] of counts) {
        if (c > bestCount) {
            best = v;
            bestCount = c;
        }
    }

    return best;
}

/** Population variance by default; `{ sample: true }` for the sample variance (NaN below 2 values). */
export function variance(values: ArrayLike<number>, options: VarianceOptions = {}): number {
    const n = values.length;
    const divisor = options.sample ? n - 1 : n;

    if (divisor <= 0) {
        return NaN;
    }

    const m = sum(values) / n;
    let s = 0;

    for (let i = 0; i < n; i++) {
        const d = (values[i] as number) - m;
        s += d * d;
    }

    return s / divisor;
}

/** Standard deviation: square root of `variance`. */
export function std(values: ArrayLike<number>, options: VarianceOptions = {}): number {
    return Math.sqrt(variance(values, options));
}

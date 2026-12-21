/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";

/**
 * @internal Where the points of a rope or a chain go when it is made: on the catenary (the curve of a hanging cable)
 * of `length` between `from` and `to`, at equal distances along it, sagging toward `down`. A rope no longer than the
 * distance between its ends, or one that hangs straight down, lies on the straight line.
 */

/** Under this, the ends are one above the other (or the rope is taut): a straight line. */
const EPSILON = 1e-6;

/** ξ > 0 such that sinh(ξ) / ξ = ratio (ratio > 1): Newton's method from a bracket, bisection when it strays. */
function solveSinhRatio(ratio: number): number {
    let low = 0;
    let high = 1;

    while (Math.sinh(high) / high < ratio) {
        high *= 2;
    }

    let xi = Math.min(Math.sqrt(6 * (ratio - 1)), high);

    for (let i = 0; i < 60; i++) {
        const f = Math.sinh(xi) / xi - ratio;

        if (Math.abs(f) < 1e-12) {
            break;
        }

        if (f > 0) {
            high = xi;
        } else {
            low = xi;
        }

        const slope = (xi * Math.cosh(xi) - Math.sinh(xi)) / (xi * xi);
        const next = xi - f / slope;
        xi = next > low && next < high ? next : (low + high) / 2;
    }

    return xi;
}

/**
 * Writes `count + 1` points (`x, y` pairs) from `from` to `to` into `out`, `length / count` apart along the curve.
 * `down` is the way things fall (the gravity), any length; (0, 0): down is −y.
 */
export function hangingPoints(
    from: Vec2Like,
    to: Vec2Like,
    length: number,
    count: number,
    down: Vec2Like,
    out: Float64Array,
): Float64Array {
    const downLength = Math.hypot(down.x, down.y);
    // up (v) against the gravity, across (u) toward the end
    const upX = downLength > 0 ? -down.x / downLength : 0;
    const upY = downLength > 0 ? -down.y / downLength : 1;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const rise = dx * upX + dy * upY;
    let acrossX = upY;
    let acrossY = -upX;
    let span = dx * acrossX + dy * acrossY;

    if (span < 0) {
        acrossX = -acrossX;
        acrossY = -acrossY;
        span = -span;
    }

    const chord = Math.hypot(dx, dy);

    if (length <= chord + EPSILON || span < EPSILON) {
        for (let k = 0; k <= count; k++) {
            const t = k / count;
            out[k * 2] = from.x + dx * t;
            out[k * 2 + 1] = from.y + dy * t;
        }

        return out;
    }

    // y(x) = a (cosh((x − x0) / a) − cosh(x0 / a)), through (0, 0) and (span, rise), of arc length `length`
    const ratio = Math.sqrt(length * length - rise * rise) / span;
    const xi = solveSinhRatio(ratio);
    const a = span / (2 * xi);
    const x0 = (span - a * Math.log((length + rise) / (length - rise))) / 2;
    const startSinh = Math.sinh(x0 / a);
    const startCosh = Math.cosh(x0 / a);

    for (let k = 0; k <= count; k++) {
        const arc = (length * k) / count;
        const x = x0 + a * Math.asinh(arc / a - startSinh);
        const y = a * (Math.cosh((x - x0) / a) - startCosh);
        out[k * 2] = from.x + acrossX * x + upX * y;
        out[k * 2 + 1] = from.y + acrossY * x + upY * y;
    }

    // the last point exactly on the end (rounding)
    out[count * 2] = to.x;
    out[count * 2 + 1] = to.y;
    return out;
}

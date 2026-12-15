/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Normalized easings: `t` in [0, 1] → progress, 0 at t = 0 and 1 at t = 1 (back and elastic
 * overshoot in between). To animate a value: `lerp(from, to, easeOutQuad(elapsed / duration))`.
 */

/** Easing signature: normalized time in [0, 1] → normalized progress. */
export type EaseFunction = (t: number) => number;

const BACK: number = 1.70158;
const BACK_IN_OUT: number = BACK * 1.525;
const ELASTIC: number = (2 * Math.PI) / 3;
const ELASTIC_IN_OUT: number = (2 * Math.PI) / 4.5;

export function easeLinear(t: number): number {
    return t;
}

export function easeInQuad(t: number): number {
    return t * t;
}

export function easeOutQuad(t: number): number {
    return 1 - (1 - t) * (1 - t);
}

export function easeInOutQuad(t: number): number {
    if (t < 0.5) {
        return 2 * t * t;
    }

    return 1 - (-2 * t + 2) ** 2 / 2;
}

export function easeInSine(t: number): number {
    return 1 - Math.cos((t * Math.PI) / 2);
}

export function easeOutSine(t: number): number {
    return Math.sin((t * Math.PI) / 2);
}

export function easeInOutSine(t: number): number {
    return (1 - Math.cos(Math.PI * t)) / 2;
}

export function easeInExpo(t: number): number {
    if (t === 0) {
        return 0;
    }

    return 2 ** (10 * t - 10);
}

export function easeOutExpo(t: number): number {
    if (t === 1) {
        return 1;
    }

    return 1 - 2 ** (-10 * t);
}

export function easeInOutExpo(t: number): number {
    if (t === 0 || t === 1) {
        return t;
    }

    if (t < 0.5) {
        return 2 ** (20 * t - 10) / 2;
    }

    return (2 - 2 ** (-20 * t + 10)) / 2;
}

export function easeInCirc(t: number): number {
    return 1 - Math.sqrt(1 - t * t);
}

export function easeOutCirc(t: number): number {
    return Math.sqrt(1 - (t - 1) ** 2);
}

export function easeInOutCirc(t: number): number {
    if (t < 0.5) {
        const arc = Math.sqrt(1 - (2 * t) ** 2);
        return (1 - arc) / 2;
    }

    const mirroredArc = Math.sqrt(1 - (-2 * t + 2) ** 2);
    return (mirroredArc + 1) / 2;
}

export function easeInCubic(t: number): number {
    return t ** 3;
}

export function easeOutCubic(t: number): number {
    return 1 - (1 - t) ** 3;
}

export function easeInOutCubic(t: number): number {
    if (t < 0.5) {
        return 4 * t ** 3;
    }

    return 1 - (-2 * t + 2) ** 3 / 2;
}

export function easeInQuart(t: number): number {
    return t ** 4;
}

export function easeOutQuart(t: number): number {
    return 1 - (1 - t) ** 4;
}

export function easeInOutQuart(t: number): number {
    if (t < 0.5) {
        return 8 * t ** 4;
    }

    return 1 - (-2 * t + 2) ** 4 / 2;
}

export function easeInQuint(t: number): number {
    return t ** 5;
}

export function easeOutQuint(t: number): number {
    return 1 - (1 - t) ** 5;
}

export function easeInOutQuint(t: number): number {
    if (t < 0.5) {
        return 16 * t ** 5;
    }

    return 1 - (-2 * t + 2) ** 5 / 2;
}

// back easings end exactly on 0 and 1: their polynomials alone are off by one ulp there
export function easeInBack(t: number): number {
    if (t === 0 || t === 1) {
        return t;
    }

    return (BACK + 1) * t ** 3 - BACK * t * t;
}

export function easeOutBack(t: number): number {
    if (t === 0 || t === 1) {
        return t;
    }

    const u = t - 1;
    return 1 + (BACK + 1) * u ** 3 + BACK * u ** 2;
}

export function easeInOutBack(t: number): number {
    if (t === 0 || t === 1) {
        return t;
    }

    if (t < 0.5) {
        const inCurve = (BACK_IN_OUT + 1) * 2 * t - BACK_IN_OUT;
        return ((2 * t) ** 2 * inCurve) / 2;
    }

    const outCurve = (BACK_IN_OUT + 1) * (t * 2 - 2) + BACK_IN_OUT;
    return ((2 * t - 2) ** 2 * outCurve + 2) / 2;
}

export function easeInElastic(t: number): number {
    if (t === 0 || t === 1) {
        return t;
    }

    const amplitude = 2 ** (10 * t - 10);
    const wave = Math.sin((t * 10 - 10.75) * ELASTIC);
    return -amplitude * wave;
}

export function easeOutElastic(t: number): number {
    if (t === 0 || t === 1) {
        return t;
    }

    const amplitude = 2 ** (-10 * t);
    const wave = Math.sin((t * 10 - 0.75) * ELASTIC);
    return amplitude * wave + 1;
}

export function easeInOutElastic(t: number): number {
    if (t === 0 || t === 1) {
        return t;
    }

    const s = Math.sin((20 * t - 11.125) * ELASTIC_IN_OUT);

    if (t < 0.5) {
        return -(2 ** (20 * t - 10) * s) / 2;
    }

    return (2 ** (-20 * t + 10) * s) / 2 + 1;
}

/** Every easing by short name, e.g. `easings.inOutQuad`. */
export const easings = {
    linear: easeLinear,
    inQuad: easeInQuad,
    outQuad: easeOutQuad,
    inOutQuad: easeInOutQuad,
    inSine: easeInSine,
    outSine: easeOutSine,
    inOutSine: easeInOutSine,
    inExpo: easeInExpo,
    outExpo: easeOutExpo,
    inOutExpo: easeInOutExpo,
    inCirc: easeInCirc,
    outCirc: easeOutCirc,
    inOutCirc: easeInOutCirc,
    inCubic: easeInCubic,
    outCubic: easeOutCubic,
    inOutCubic: easeInOutCubic,
    inQuart: easeInQuart,
    outQuart: easeOutQuart,
    inOutQuart: easeInOutQuart,
    inQuint: easeInQuint,
    outQuint: easeOutQuint,
    inOutQuint: easeInOutQuint,
    inBack: easeInBack,
    outBack: easeOutBack,
    inOutBack: easeInOutBack,
    inElastic: easeInElastic,
    outElastic: easeOutElastic,
    inOutElastic: easeInOutElastic,
} as const;

export type EasingName = keyof typeof easings;

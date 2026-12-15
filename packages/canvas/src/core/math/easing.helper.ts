/**
 * Normalized easings: `t` in [0, 1] → progress, 0 at t = 0 and 1 at t = 1 (back and elastic
 * overshoot in between). To animate a value: `lerp(from, to, easeOutQuad(elapsed / duration))`.
 */

/** Easing signature: normalized time in [0, 1] → normalized progress. */
export type EaseFunction = (t: number) => number;

const BACK = 1.70158;
const BACK_IN_OUT = BACK * 1.525;
const ELASTIC = (2 * Math.PI) / 3;
const ELASTIC_IN_OUT = (2 * Math.PI) / 4.5;

export const easeLinear: EaseFunction = t => t;

export const easeInQuad: EaseFunction = t => t * t;
export const easeOutQuad: EaseFunction = t => 1 - (1 - t) * (1 - t);
export const easeInOutQuad: EaseFunction = t => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export const easeInSine: EaseFunction = t => 1 - Math.cos((t * Math.PI) / 2);
export const easeOutSine: EaseFunction = t => Math.sin((t * Math.PI) / 2);
export const easeInOutSine: EaseFunction = t => (1 - Math.cos(Math.PI * t)) / 2;

export const easeInExpo: EaseFunction = t => (t === 0 ? 0 : 2 ** (10 * t - 10));
export const easeOutExpo: EaseFunction = t => (t === 1 ? 1 : 1 - 2 ** (-10 * t));

export const easeInOutExpo: EaseFunction = t => {
    if (t === 0 || t === 1) {
        return t;
    }

    return t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2;
};

export const easeInCirc: EaseFunction = t => 1 - Math.sqrt(1 - t * t);
export const easeOutCirc: EaseFunction = t => Math.sqrt(1 - (t - 1) ** 2);
export const easeInOutCirc: EaseFunction = t =>
    t < 0.5 ? (1 - Math.sqrt(1 - (2 * t) ** 2)) / 2 : (Math.sqrt(1 - (-2 * t + 2) ** 2) + 1) / 2;

export const easeInCubic: EaseFunction = t => t ** 3;
export const easeOutCubic: EaseFunction = t => 1 - (1 - t) ** 3;
export const easeInOutCubic: EaseFunction = t => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

export const easeInQuart: EaseFunction = t => t ** 4;
export const easeOutQuart: EaseFunction = t => 1 - (1 - t) ** 4;
export const easeInOutQuart: EaseFunction = t => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2);

export const easeInQuint: EaseFunction = t => t ** 5;
export const easeOutQuint: EaseFunction = t => 1 - (1 - t) ** 5;
export const easeInOutQuint: EaseFunction = t => (t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2);

// back easings end exactly on 0 and 1: their polynomials alone are off by one ulp there
export const easeInBack: EaseFunction = t => (t === 0 || t === 1 ? t : (BACK + 1) * t ** 3 - BACK * t * t);
export const easeOutBack: EaseFunction = t =>
    t === 0 || t === 1 ? t : 1 + (BACK + 1) * (t - 1) ** 3 + BACK * (t - 1) ** 2;

export const easeInOutBack: EaseFunction = t => {
    if (t === 0 || t === 1) {
        return t;
    }

    return t < 0.5
        ? ((2 * t) ** 2 * ((BACK_IN_OUT + 1) * 2 * t - BACK_IN_OUT)) / 2
        : ((2 * t - 2) ** 2 * ((BACK_IN_OUT + 1) * (t * 2 - 2) + BACK_IN_OUT) + 2) / 2;
};

export const easeInElastic: EaseFunction = t => {
    if (t === 0 || t === 1) {
        return t;
    }

    return -(2 ** (10 * t - 10)) * Math.sin((t * 10 - 10.75) * ELASTIC);
};

export const easeOutElastic: EaseFunction = t => {
    if (t === 0 || t === 1) {
        return t;
    }

    return 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * ELASTIC) + 1;
};

export const easeInOutElastic: EaseFunction = t => {
    if (t === 0 || t === 1) {
        return t;
    }

    const s = Math.sin((20 * t - 11.125) * ELASTIC_IN_OUT);
    return t < 0.5 ? -(2 ** (20 * t - 10) * s) / 2 : (2 ** (-20 * t + 10) * s) / 2 + 1;
};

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
} as const satisfies Record<string, EaseFunction>;

export type EasingName = keyof typeof easings;

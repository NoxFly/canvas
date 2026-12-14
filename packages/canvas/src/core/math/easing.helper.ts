//////////////////////////
// EASING FUNCTIONS
// https://spicyyoghurt.com/tools/easing-functions

import { PI } from './angle.helper';
import { pow, sqrt } from './scalar.helper';
import { cos, sin } from './trigonometry.helper';

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeLinear = (t: number, b: number, c: number, d: number): number => (c * t) / d + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInQuad = (t: number, b: number, c: number, d: number): number => c * (t /= d) * t + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutQuad = (t: number, b: number, c: number, d: number): number => -c * (t /= d) * (t - 2) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutQuad = (t: number, b: number, c: number, d: number): number =>
	(t /= d / 2) < 1 ? (c / 2) * t * t + b : (-c / 2) * (--t * (t - 2) - 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInSine = (t: number, b: number, c: number, d: number): number => -c * cos((t / d) * (PI / 2)) + c + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutSine = (t: number, b: number, c: number, d: number): number => c * sin((t / d) * (PI / 2)) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutSine = (t: number, b: number, c: number, d: number): number =>
	(-c / 2) * (cos((PI * t) / d) - 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInExpo = (t: number, b: number, c: number, d: number): number =>
	t === 0 ? b : c * pow(2, 10 * (t / d - 1)) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutExpo = (t: number, b: number, c: number, d: number): number =>
	t === d ? b + c : c * (-pow(2, (-10 * t) / d) + 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutExpo = (t: number, b: number, c: number, d: number): number =>
	t === 0
		? b
		: t === d
			? b + c
			: (t /= d / 2) < 1
				? (c / 2) * pow(2, 10 * (t - 1)) + b
				: (c / 2) * (-pow(2, -10 * --t) + 2) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInCirc = (t: number, b: number, c: number, d: number): number => -c * (sqrt(1 - (t /= d) * t) - 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutCirc = (t: number, b: number, c: number, d: number): number =>
	c * sqrt(1 - (t = t / d - 1) * t) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutCirc = (t: number, b: number, c: number, d: number): number =>
	(t /= d / 2) < 1 ? (-c / 2) * (sqrt(1 - t * t) - 1) + b : (c / 2) * (sqrt(1 - (t -= 2) * t) + 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInCubic = (t: number, b: number, c: number, d: number): number => c * (t /= d) * t * t + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutCubic = (t: number, b: number, c: number, d: number): number =>
	c * ((t = t / d - 1) * t * t + 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutCubic = (t: number, b: number, c: number, d: number): number =>
	(t /= d / 2) < 1 ? (c / 2) * t * t * t + b : (c / 2) * ((t -= 2) * t * t + 2) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInQuart = (t: number, b: number, c: number, d: number): number => c * (t /= d) * t * t * t + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutQuart = (t: number, b: number, c: number, d: number): number =>
	-c * ((t = t / d - 1) * t * t * t - 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutQuart = (t: number, b: number, c: number, d: number): number =>
	(t /= d / 2) < 1 ? (c / 2) * t * t * t * t + b : (-c / 2) * ((t -= 2) * t * t * t - 2) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInQuint = (t: number, b: number, c: number, d: number): number => c * (t /= d) * t * t * t * t + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutQuint = (t: number, b: number, c: number, d: number): number =>
	c * ((t = t / d - 1) * t * t * t * t + 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutQuint = (t: number, b: number, c: number, d: number): number =>
	(t /= d / 2) < 1 ? (c / 2) * t * t * t * t * t + b : (c / 2) * ((t -= 2) * t * t * t * t + 2) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInBack = (t: number, b: number, c: number, d: number): number =>
	c * (t /= d) * t * (2.7 * t - 1.7) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutBack = (t: number, b: number, c: number, d: number): number =>
	c * ((t = t / d - 1) * t * (2.7 * t + 1.7) + 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutBack = (t: number, b: number, c: number, d: number): number =>
	(t /= d / 2) < 1
		? (c / 2) * (t * t * (3.5925 * t - 1.7)) + b
		: (c / 2) * ((t -= 2) * t * (3.5925 * t + 1.7) + 2) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInElastic = (t: number, b: number, c: number, d: number): number => easeElastic('in', t, b, c, d);

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutElastic = (t: number, b: number, c: number, d: number): number => easeElastic('out', t, b, c, d);

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutElastic = (t: number, b: number, c: number, d: number): number =>
	easeElastic('inout', t, b, c, d);

/** Easing function signature: (time, begin, change, duration) => value */
export type EaseFunction = (t: number, b: number, c: number, d: number) => number;

/** Elastic easing, shared by the 3 elastic variants. */
export const easeElastic = (type: string, t: number, b: number, c: number, d: number) => {
	if (t === 0) return b;
	if ((t /= d) === 1) return b + c;
	const p = d * 0.45;
	const s = p / (c < 0 ? 4 : 2 * PI * 1.57);
	const x = sin(((t * d - s) * (2 * PI)) / p);
	return (
		// in
		type === 'in'
			? -(c * pow(2, 10 * --t) * x) + b
			: // out
				type === 'out'
				? c * pow(2, -10 * t) * x + c + b
				: // in-out
					t < 1
					? c * pow(2, 10 * --t) * x * -0.5 + b
					: c * pow(2, -10 * --t) * x * 0.5 + c + b
	);
};

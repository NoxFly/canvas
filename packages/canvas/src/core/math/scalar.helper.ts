import { Vector } from '../geometry/vector';

/**
 * range mapping of a value
 * @param {number[]|number} val value - can be either an array or a number
 * @param {number} start1 start of the current interval
 * @param {number} end1 end of the current interval
 * @param {number} start2 start of the new interval
 * @param {number} end2 end of the new interval
 * @example
 * // converts 0 from interval [-1, 1] to interval [0, 255]
 * console.info(map(0, -1, 1, 0, 255)); // 127.5
 *
 * // can be used for an entire array
 * console.info(map([-0.7, -0.35, 0, 0.1, 0.2, 0.5, 1], -1, 1, 0, 255));
 * // Array(7) [ 38.25000000000001, 82.875, 127.5, 140.25, 153, 191.25, 255 ]
 */
export const map = (arrayOrValue: number | number[], start1: number, end1: number, start2: number, end2: number) => {
	const m = (val: number): number => ((val - start1) * (end2 - start2)) / (end1 - start1) + start2;

	if (typeof arrayOrValue === 'number') {
		return m(arrayOrValue);
	}

	return arrayOrValue.map((val) => m(val));
};

/**
 * Returns the power of the value (default power: 2)
 * @param {number} n value
 * @param {number} p power
 * @example
 * const powerOfTwo = pow(2); // 4
 * const powerOf3By3 = pow(3, 3); // 27
 */
export const pow = (n: number, p: number = 2) => n ** p;

/**
 * Returns the absolute value of the given one
 * @param {number} n value
 * @example
 * abs(-1); // 1
 * abs(1); // 1
 */
export const abs = (n: number) => (n >= 0 ? n : -n);

/**
 * Returns the sqrt of the given value
 * @param {number} n value
 * @example
 * sqrt(16); // 4
 */
export const sqrt = (n: number) => Math.sqrt(n);

/**
 * Returns the minimum of given values
 * @param  {...number} values value(s)
 * @example
 * min(0, 1, 2, 3, -1); // -1
 */
export const min = (...values: number[]) => Math.min(...values);

/**
 * Returns the maximum of given values
 * @param  {...number} values value(s)
 * @example
 * max(0, 1, 2, 3, -1); // 3
 */
export const max = (...values: number[]) => Math.max(...values);

/**
 * Clamps the value b between a and c and returns it.
 * @param {number} a The bottom value of the interval
 * @param {number} b The value to clamp between a and c
 * @param {number} c The top value of the interval
 * @returns {number} The clamped value
 * @example
 * clamp(0, -1, 1); // 0
 * clamp(0, 2, 1); // 1
 * clamp(0, 50, 100); // 50
 */
export const clamp = (a: number, b: number, c: number): number => max(a, min(b, c));

/**
 * Returns the rounded value of the given one
 * @param {number} n value
 * @example
 * round(3.1); // 3
 * round(3.5); // 4
 */
export const round = (n: number) => Math.round(n);

/**
 * Returns the floored value of the given one
 * @param {number} n value
 * @example
 * floor(3.1); // 3
 * floor(3.9); // 3
 * floor(-3.1); // -4
 */
export const floor = (n: number) => Math.floor(n);

/**
 * Returns the ceiled value of the given one
 * @param {number} n value
 * @example
 * ceil(3.1); // 4
 * ceil(3.9); // 4
 * ceil(-3.1); // 3
 */
export const ceil = (n: number) => Math.ceil(n);

/**
 * Returns the trunced value of the given one
 * @param {number} n value
 * @example
 * trunc(3.1); // 3
 * trunc(3.9); // 3
 * trunc(-3.1); // 3
 */
export const trunc = (n: number) => Math.trunc(n);

/**
 * Returns a random integer in a given interval. If 1 argument given, minimum is set to 0.<br>
 * If no argument is given, then just returns a floating value between 0 and 1.
 * @param {number} min minimal value
 * @param {number} max maximal value
 * @example
 * random(100); // a random int between 0 and 100
 * random(20, 25); // a random int between 20 and 25
 * random(-25); // a random between -25 and 0
 * random(); // a random float between 0 and 1
 */
export const random = (iMin: number | null = null, iMax = 0): number =>
	iMin === null ? Math.random() : floor(random() * (max(iMin, iMax) - min(iMin, iMax) + 1)) + min(iMin, iMax);

/**
 * Returns the exponential of e^x, where x is the argument, and e is Euler's number
 * @param {number} x A number
 * @example
 * exp(0); // 1
 * exp(1); // 2.71828
 */
export const exp = (x: number) => Math.exp(x);

/**
 * Returns the logarithm of a number
 * @param {number} x A number
 * @example
 * log(0); // -Infinity
 * log(1); // 0
 * log(2); // 0.69314
 */
export const log = (x: number) => Math.log(x);

/**
 * Returns the base 10 logarithm of a number
 * @param {number} x x value to return its log10
 * @example
 * log10(0); // -Infinity
 * log10(1); // 0
 * log10(2); // 0.3010
 */
export const log10 = (x: number) => Math.log10(x);

/**
 *
 * @param {number|Vector} v The source value to move to the given target. It can be a number or a Vector.
 * @param {number|Vector} t The target coordinate. If v is a number, the target is a number, otherwise it's a Vector.
 * @param {number} p The percentage of offset to move the value forword
 * @example
 * let x = 0;
 * let target = 100;
 *
 * function update() {
 *     x = lerp(x, target, 0.2);
 * }
 *
 * // or
 *
 * let position = new Vector(0, 0);
 * let target = new Vector(100, 200);
 *
 * function update() {
 *     // even if it returns the vector
 *     // it modifies it by reference.
 *     lerp(position, target, 0.2);
 * }
 */
export const lerp = (v: number | Vector, t: number | Vector, p: number) => {
	if (v instanceof Vector && t instanceof Vector) {
		v.x = lerp(v.x, t.x, p) as number;
		v.y = lerp(v.y, t.y, p) as number;
		return v;
	} else if (typeof v === 'number' && typeof t === 'number') {
		return v + (t - v) * p;
	}

	return 0;
};

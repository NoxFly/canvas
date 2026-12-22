/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Short aliases of `Math`, for sketches written in the global mode. Library code calls `Math`
 * directly. Angles are in radians.
 */

export const sin: (x: number) => number = Math.sin;
export const cos: (x: number) => number = Math.cos;
export const tan: (x: number) => number = Math.tan;
export const asin: (x: number) => number = Math.asin;
export const acos: (x: number) => number = Math.acos;
export const atan: (x: number) => number = Math.atan;
/** Angle of the point (x, y), in (-π, π]: same argument order as `Math.atan2`. */
export const atan2: (y: number, x: number) => number = Math.atan2;
export const sinh: (x: number) => number = Math.sinh;
export const cosh: (x: number) => number = Math.cosh;

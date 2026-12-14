// PI
export const PI = Math.PI;

/** MATHEMATICAL FUNCTIONS SECTION */

/**
 * Convert from degrees to radians
 * @param {number} deg degree value
 * @example
 * radian(45)
 */
export const radian = (deg: number) => deg * (PI / 180);

/**
 * Convert from radians to degrees
 * @param {number} rad radian value
 * @example
 * degree(0.3)
 */
export const degree = (rad: number) => rad * (180 / PI);

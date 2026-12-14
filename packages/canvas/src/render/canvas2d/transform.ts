import { ctx } from '../../bindings';
import { toRadians } from '../../core/math/angle.helper';

/**
 * Adds a translation transformation to the current matrix.
 * @param {number} x Distance to move in the horizontal direction. Positive values are to the right, and negative to the left.
 * @param {number} y Distance to move in the vertical direction. Positive values are down, and negative are up.
 * @example
 * translate(100, 200)
 */
export const translate = (x: number, y: number) => ctx.translate(x, y);

/**
 * Adds a rotation to the transformation matrix.
 * @param {number} degree The rotation angle, clockwise in degree. You can use toDegrees(rad) to convert a radian from a degree.
 * @example
 * rotate(45) // rotates 45 degrees
 */
export const rotate = (degree: number) => ctx.rotate(toRadians(-degree));

/**
 * Adds a scaling transformation to the canvas units horizontally and/or vertically.
 * @param {number} x Scaling factor in the horizontal direction. A negative value flips pixels across the vertical axis. A value of 1 results in no horizontal scaling.
 * @param {number} y Scaling factor in the vertical direction. A negative value flips pixels across the horizontal axis. A value of 1 results in no vertical scaling.
 */
export const scale = (x: number, y: number = x) => ctx.scale(x, y);

/**
 * Retrieves the current transformation matrix being applied to the context.
 * @return {DOMMatrix} A DOMMatrix object.
 * @example
 * const transformMatrix = getTransform()
 */
export const getTransform = (): DOMMatrix => ctx.getTransform();

/**
 * Resets the current transform to the identity matrix.
 * @example
 * resetTransform()
 */
export const resetTransform = () => ctx.resetTransform();

/**
 * Sets the transformation matrix that will be used when rendering the pattern during a fill or stroke painting operation.
 * @param {DOMMatrix2DInit} transform transform matrix, or 6 numbers parameters
 * @example
 * setTransform(1, .2, .8, 1, 0, 0)
 */
export const setTransform = (...transform: [DOMMatrix2DInit?] | [number, number, number, number, number, number]) =>
	ctx.setTransform(...(transform as [number, number, number, number, number, number]));

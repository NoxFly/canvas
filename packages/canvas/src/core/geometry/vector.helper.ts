import { toDegrees, toRadians } from '../math/angle.helper';
import { clamp, sqrt } from '../math/scalar.helper';
import { acos, cos, sin } from '../math/trigonometry.helper';
import { Vector } from './vector';

/**
 * Convert an angle to a vector (class instance) (2d vector)
 * @param {number} angle angle in degree
 * @example
 * const v = angleToVector(45); // Vector{x: 0.52, y: 0.85}
 */
export const angleToVector = (angle: number) => {
	const r = toRadians(angle);
	return new Vector(cos(r), sin(r));
};

/**
 * Returns the angle in degree of a given vector from the default vector (1,0)
 * @param {Vector} vec vector to calculate its angle
 * @example
 * const angle = vectorToAngle(1, 1)
 */
export const vectorToAngle = (vec: Vector) => {
	// horizontal vector - we don't care about its mag, but its orientation
	const baseVector = new Vector(1, 0);
	let angle = angleBetweenVectors(baseVector, vec);

	if (vec.y > 0) angle *= -1;

	return toDegrees(angle);
};

/**
 * Returns the angle in radian between two given vectors
 * @param {Vector} a first vector
 * @param {Vector} b second vector
 * @example
 * const v1 = new Vector(1, 0);
 * const v2 = new Vector(0, 2);
 * const angle = angleBetweenVectors(v1, v2);
 */
export const angleBetweenVectors = (a: Vector, b: Vector) => {
	const ab = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;

	const magProduct = a.mag * b.mag;

	if (magProduct === 0) {
		return 0;
	}

	const cosO = clamp(ab / magProduct, -1, 1);
	const O = acos(cosO);

	return O;
};

/**
 * Calculate the 2D / 3D distance between 2 points
 * @param {Vector} a first point
 * @param {Vector} b second point
 * @example
 * const p1 = {x: 0, y: 0};
 * const p2 = {x: 10, y: 0};
 * const distanceBetweenp1Andp2 = dist(p1, p2);
 */
export const dist = (a: Vector, b: Vector) => {
	const x = b.x - a.x;
	const y = b.y - a.y;
	const z = b.z - a.z;
	return sqrt(x * x + y * y + z * z);
};

/**
 * Returns a new vector, the magnitude of the two given.
 * @param {Vector} a first point
 * @param {Vector} b second point
 * @returns {Vector} The resulting magnitude vector
 */
export const mag = (a: Vector, b: Vector): Vector => new Vector(b.x - a.x, b.y - a.y);

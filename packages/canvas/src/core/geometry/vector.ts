import type { Paint } from '../../render/canvas2d/paint';
import { line } from '../../render/canvas2d/shapes';
import { linecap, stroke, strokeWeight } from '../../render/canvas2d/style';
import { rotate, translate } from '../../render/canvas2d/transform';
import { pop, push } from '../../render/render-state';
import { min } from '../math/scalar.helper';
import { cos, sin } from '../math/trigonometry.helper';
import { vectorToAngle } from './vector.helper';

export class Vector {
	constants: Readonly<{ dimension: number }>;
	coords: Record<string, number> & { x: number; y: number; z: number; w: number };
	/**
	 * Creates a vector of dimension 1, 2, 3, or 4
	 * @param {number} x x vector's coordinate
	 * @param {number} y y vector's coordinate
	 * @param {number} z z vector's coordinate
	 * @param {number} w w vector's coordinate
	 */
	constructor(x: number | Vector, y: number | null = null, z: number | null = null, w: number | null = null) {
		let dimension = 1;

		this.coords = {
			x: 0,
			y: 0,
			z: 0,
			w: 0,
		};

		const tmp: { x: number; y: number | null; z: number | null; w: number | null } = { x: 0, y: 0, z: 0, w: 0 };

		// import from another vector
		if (x instanceof Vector) {
			// same dimension
			dimension = x.dimension;
			tmp.x = x.x;
			tmp.y = x.y;
			tmp.z = x.z;
			tmp.w = x.w;
		}

		// create new vector
		else {
			dimension = Array.from(arguments).filter((a) => typeof a === 'number').length;
			tmp.x = x;
			tmp.y = y;
			tmp.z = z;
			tmp.w = w;
		}

		// cannot modify the initial vector's dimension
		this.constants = Object.freeze({ dimension });
		this.set(tmp.x, tmp.y, tmp.z, tmp.w);
	}

	/**
	 * Returns the dimension of the vector
	 * @return {number} vector's dimension
	 * @example
	 * const v = new Vector(10, 10);
	 * console.info(v.dimension); // 2
	 */
	get dimension(): number {
		return this.constants.dimension;
	}

	/**
	 * Returns the vector's magnitude (length)
	 * @returns {number} magnitude
	 * @example
	 * const v = new Vector(1, 0);
	 * console.inf(v.mag); // 1
	 */
	get mag(): number {
		// for 1/2D vectors, y = z = 0, so it will not change anything
		return Math.hypot(this.x, this.y, this.z, this.w);
	}

	/**
	 * Returns the x value of the vector
	 * @return {number} x value
	 * @example
	 * const v = new Vector(10, 20);
	 * console.info(v.x); // 10
	 */
	get x(): number {
		return this.coords.x;
	}

	/**
	 * Returns the y value of the vector.
	 * By default, for a 1D vector, Y equals 0.
	 * @return {number} y value
	 * @example
	 * const v = new Vector(10, 20);
	 * console.info(v.y); // 20
	 */
	get y(): number {
		return this.coords.y;
	}

	/**
	 * Returns the z value of the vector.
	 * By default, for a 1D or 2D vector, Z equals 0
	 * @return {number} z value
	 * @example
	 * const v = new Vector(10, 20, 30);
	 * console.info(v.z); // 30
	 */
	get z(): number {
		return this.coords.z;
	}

	/**
	 * Returns the w value of the vector.
	 * By default, for a 1D, 2D or 3D vector, W equals 0
	 * @return {number} w value
	 * @example
	 * const v = new Vector(10, 20, 30, 40);
	 * console.info(v.w); // 40
	 */
	get w(): number {
		return this.coords.w;
	}

	/**
	 * Sets the x value of the vector
	 * @param {number} x A number
	 * @example
	 * const v = new Vector(10, 20);
	 * v.x = 0;
	 */
	set x(x: number) {
		this.coords.x = x;
	}

	/**
	 * Sets the y value of the vector.
	 * Does an error if trying to modify 1D vector.
	 * @param {number} y A number
	 * @example
	 * const v = new Vector(10, 20);
	 * v.y = 10;
	 */
	set y(y: number) {
		if (this.dimension > 1) {
			this.coords.y = y;
		} else {
			throw new Error('Cannot modify the Y of a 1D vector');
		}
	}

	/**
	 * Sets the z value of the vector.
	 * Throws an error if trying to modify 2D vector.
	 * @param {number} z A number
	 * @example
	 * const v = new Vector(10, 20, 30);
	 * v.z = 10;
	 */
	set z(z: number) {
		if (this.dimension > 2) {
			this.coords.z = z;
		} else {
			throw new Error(`Cannot modify the Z of a ${this.dimension}D vector`);
		}
	}

	/**
	 * Sets the w value of the vector.
	 * Throws an error if trying to modify 3D vector.
	 * @param {number} z A number
	 * @example
	 * const v = new Vector(10, 20, 30, 40);
	 * v.w = 10;
	 */
	set w(w) {
		if (this.dimension > 3) {
			this.coords.w = w;
		} else {
			throw new Error(`Cannot modify the W of a ${this.dimension}D vector`);
		}
	}

	/**
	 * Returns a deep copy of the vector.
	 * @returns {Vector} - A deep copy of the vector
	 */
	copy(): Vector {
		return new Vector(this);
	}

	/**
	 * Adapts the vector on a scale of 1
	 * @param {boolean} apply either it should apply the changes to the vector or just return it
	 * @return {Vector} the vector (modified or not following 'apply' argument (by default false)).
	 * @example
	 * const v = new Vector(10);
	 * v.normalize(true); // now v.x = 1;
	 *
	 * v.set(20);
	 * const v2 = v.normalize(); // v.x = 20, v2.x = 1
	 */
	normalize(apply: boolean = false): Vector {
		// does not care about vector dimension
		const norm = Math.hypot(this.x, this.y, this.z, this.w);

		if (!apply) {
			return new Vector(this).normalize(true);
		}

		if (norm !== 0) {
			this.x /= norm;

			if (this.dimension > 1) {
				this.y /= norm;

				if (this.dimension > 2) {
					this.z /= norm;
				}

				if (this.dimension > 3) {
					this.w /= norm;
				}
			}
		}

		return this;
	}

	/**
	 * Checks either a given vector is equals to another, or a given set of values.
	 * If the two vectors are not of the same dimension, it returns false.
	 * @param {number|Vector} x
	 * @param {number|null} y
	 * @param {number|null} z
	 * @param {number|null} w
	 */
	equals(x: number | Vector, y: number | null = null, z: number | null = null, w: number | null = null) {
		let vector;

		if (x instanceof Vector) {
			vector = x;
		} else {
			vector = new Vector(x, y, z, w);
		}

		if (this.dimension !== vector.dimension) {
			return false;
		}

		for (const coord in this.coords) {
			if (this.coords[coord] !== vector.coords[coord]) {
				return false;
			}
		}

		return true;
	}

	/**
	 * Changes the vector's values.
	 * If vector's dimension is lower than number of argument passed, it does not change the value for it.
	 * @param {number|Vector} x new X
	 * @param {number} y new y
	 * @param {number} z new z
	 * @param {number} w new w
	 * @example
	 * const v = new Vector(10, 20, 30, 40);
	 * v.set(30, 20, 10, 0);
	 */
	set(x: number | Vector, y: number | null = null, z: number | null = null, w: number | null = null) {
		if (x instanceof Vector) {
			this.x = x.x;
			if (this.dimension > 1) this.y = x.y;
			if (this.dimension > 2) this.z = x.z;
			if (this.dimension > 3) this.w = x.w;
		} else if (typeof x !== 'number') {
			throw new Error('[Error] Vector::set : x parameter must be a number or a Vector');
		} else {
			if (this.dimension > 1) {
				if (y !== null && typeof y !== 'number') {
					throw new Error('[Error] Vector::set : y parameter must be a number');
				}

				if (z !== null && this.dimension > 2 && typeof z !== 'number') {
					throw new Error('[Error] Vector::set : z parameter must be a number');
				}

				if (w !== null && this.dimension > 3 && typeof w !== 'number') {
					throw new Error('[Error] Vector::set : w parameter must be a number');
				}
			}

			this.x = x;

			if (this.dimension > 1) {
				if (y !== null) {
					this.y = y;
				}

				if (this.dimension > 2 && z != null) {
					this.z = z;

					if (this.dimension > 3 && w != null) {
						this.w = w;
					}
				}
			}
		}

		return this;
	}

	/**
	 * Adds values to the vector and returns it.
	 * @param {Vector|number} x
	 * @param {number} y
	 * @param {number} z
	 * @param {number} w
	 * @return {Vector} modified vector
	 * @example
	 * const v = new Vector(10, 10);
	 * const v2 = new Vector(20, 20);
	 * const v3 = v.add(1, 2); // now v{x: 11, y: 12} and v3 is same
	 * v2.add(v); // now v2{x: 31, y: 32}
	 */
	add(x: Vector | number, y: number | null = null, z: number | null = null, w: number | null = null): Vector {
		if (x instanceof Vector) {
			return this.set(this.x + x.x, this.y + x.y, this.z + x.z, this.w + x.w);
		}

		if (y === null) {
			y = x;
		}

		if (z === null) {
			z = x;
		}

		if (w === null) {
			w = x;
		}

		return this.set(this.x + x, this.y + y, this.z + z, this.w + w);
	}

	/**
	 * Substracts values to the vector and returns it.
	 * @param {Vector|number} x
	 * @param {number} y
	 * @param {number} z
	 * @param {number} w
	 * @return {Vector} modified vector
	 * @example
	 * const v = new Vector(10, 10);
	 * const v2 = new Vector(20, 20);
	 * const v3 = v.sub(1, 2); // now v{x: 9, y: 8} and v3 is same
	 * v2.sub(v); // now v2{x: 11, y: 12}
	 */
	sub(x: Vector | number, y: number | null = null, z: number | null = null, w: number | null = null): Vector {
		if (x instanceof Vector) {
			return this.set(this.x - x.x, this.y - x.y, this.z - x.z, this.w - x.w);
		}

		if (y === null) {
			y = x;
		}

		if (z === null) {
			z = x;
		}

		if (w === null) {
			w = x;
		}

		return this.set(this.x - x, this.y - y, this.z - z, this.w - w);
	}

	/**
	 * mutliplys the vector by another vector / or x,y and returns it.
	 * You can multiply 2 vectors from 2 different dimension.
	 * @param {Vector|number} x
	 * @param {number} y
	 * @param {number} z
	 * @param {number} w
	 * @return {Vector} modified vector
	 * @example
	 * const v = new Vector(10, 10);
	 * const v2 = new Vector(20, 20);
	 * v.mult(2); // now v{x: 20, 20}
	 * const v3 = v.mult(1, 2); // now v{x: 20, y: 40} and v3 is same
	 * v2.mult(v); // now v2{x: 400, y: 800}
	 */
	mult(x: Vector | number, y: number | null = null, z: number | null = null, w: number | null = null): Vector {
		if (x instanceof Vector) {
			return this.set(this.x * x.x, this.y * x.y, this.z * x.z, this.w * x.w);
		}

		if (y === null) {
			y = x;
		}

		if (z === null) {
			z = x;
		}

		if (w === null) {
			w = x;
		}

		return this.set(this.x * x, this.y * y, this.z * z, this.w * w);
	}

	/**
	 * Divides the vector by another vector / or x,y and returns it.
	 * @param {Vector|number} x
	 * @param {number} y
	 * @param {number} z
	 * @param {number} w
	 * @return {Vector} modified vector
	 * @example
	 * const v = new Vector(10, 10);
	 * const v2 = new Vector(20, 20);
	 * const v3 = v.div(2); // now v{x: 5, 5} and v3 is same
	 * v2.div(v); // now v2{x: 4, y: 4}
	 */
	div(x: Vector | number, y: number | null = null, z: number | null = null, w: number | null = null): Vector {
		if (x instanceof Vector) {
			return this.set(this.x / x.x, this.y / x.y, this.z / x.z, this.w / x.w);
		}

		if (y === null) {
			y = x;
		}

		if (z === null) {
			z = x;
		}

		if (w === null) {
			w = x;
		}

		return this.set(this.x / x, this.y / y, this.z / z, this.w / w);
	}

	/**
	 * invert vector's x,y,z. Does nothing for 1D vectors. Returns it.
	 * @param {boolean} antiClockwise either clockwise or anti-clockwise (only for 3D)
	 * @return {Vector} modified vector
	 * @example
	 * const v = new Vector(1, 2);
	 * v.invert(); // now v{x: 2, y: 1}
	 *
	 * const v2 = new Vector(1, 2, 3);
	 * v2.invert(); // now v2{x: 3, y: 1, z: 2}
	 * v2.invert(true); // now v2{x: 1, y:2, z: 3}
	 */
	invert(antiClockwise: boolean = false): Vector {
		// not 1D, else we just have to do x = x
		if (this.dimension > 1) {
			// 2D
			if (this.dimension === 2) {
				[this.x, this.y] = [this.y, this.x];
			}

			// 3D
			else if (this.dimension === 3) {
				if (antiClockwise) {
					[this.x, this.y, this.z] = [this.y, this.z, this.x];
				} else {
					[this.x, this.y, this.z] = [this.z, this.x, this.y];
				}
			} else if (this.dimension === 4) {
				[this.x, this.y, this.z, this.w] = [this.w, this.x, this.y, this.z];
			}
		}

		return this;
	}

	/**
	 * Changes vector's magnitude
	 * @param {number} newMag new magnitude
	 * @return {Vector} modified vector
	 * @example
	 * const v = new Vector(1, 1);
	 * v.setMag(2); // does not change the sens of the vector, but changes its length
	 */
	setMag(newMag: number): Vector {
		const mag = this.mag;

		if (mag === 0) {
			return this;
		}

		const factor = newMag / mag;

		this.x *= factor;
		if (this.dimension > 1) this.y *= factor;
		if (this.dimension > 2) this.z *= factor;
		if (this.dimension > 3) this.w *= factor;

		return this;
	}

	/**
	 * Calculates the dot product of this vector and another vector
	 * @param {Vector} other The other vector
	 * @return {number} The dot product
	 */
	dot(other: Vector): number {
		return Object.keys(this.coords).reduce((acc, key) => acc + this.coords[key]! * other.coords[key]!, 0);
	}

	/**
	 * @returns {number} The angle between this vector and the x axis (in degrees)
	 */
	heading(): number {
		return vectorToAngle(this);
	}

	/**
	 * Rotates this vector by a given angle (in degrees) around the origin
	 * @param {number} angle The angle to rotate by (in degrees)
	 * @return {Vector} The rotated vector
	 */
	rotate(angle: number): Vector {
		const radians = (angle * Math.PI) / 180;
		const cosius = cos(radians);
		const sinus = sin(radians);

		// rotation in the XY plane : z and w are unchanged
		const x = this.x;
		const y = this.y;

		this.x = x * cosius - y * sinus;

		if (this.dimension > 1) {
			this.y = x * sinus + y * cosius;
		}

		return this;
	}

	/**
	 * Returns the vector's object as a string
	 * @returns {string}
	 * @example
	 * const v = new Vector(1, 2);
	 * console.info(v); // {x: 1, y: 2}
	 * console.info(v.toString()); // is equivalent
	 */
	toString(): string {
		let str = '{';

		if (this.dimension > 0) str += ` x: ${this.x}`;
		if (this.dimension > 1) str += `, y: ${this.y}`;
		if (this.dimension > 2) str += `, z: ${this.z}`;
		if (this.dimension > 3) str += `, w: ${this.w}`;

		return str + ' }';
	}

	/**
	 * Returns an array [x, y, z, w]
	 * @returns {number[]}
	 * @example
	 * const v = new Vector(1, 2);
	 * console.info(v.array()); // [1, 2]
	 */
	array(): number[] {
		const arr = [this.x];
		if (this.dimension > 1) arr.push(this.y);
		if (this.dimension > 2) arr.push(this.z);
		if (this.dimension > 3) arr.push(this.w);

		return arr;
	}

	/**
	 * Returns the vector's properties as a basic object { x, y, z, w }
	 *
	 * { x } for dimension 1
	 *
	 * { x, y } for dimension 2
	 *
	 * { x, y, z } for dimension 3
	 *
	 * { x, y, z, w } for dimension 4
	 *
	 * @return {object}
	 */
	object(): object {
		const o: { x: number; y?: number; z?: number; w?: number } = { x: this.x };

		if (this.dimension > 1) {
			o.y = this.y;

			if (this.dimension > 2) {
				o.z = this.z;
			}

			if (this.dimension > 3) {
				o.w = this.w;
			}
		}

		return o;
	}

	/**
	 * Draw the vector on the canvas (1 & 2 dimensions only for now)
	 * @param {number} x vector's position on the canvas
	 * @param {number} y vector's position on the canvas
	 * @param {Object (strokeWeight: number, stroke: any)} style bow's fill & stroke style
	 */
	bow(x: number, y: number, style: { strokeWeight?: number; stroke?: Paint } = {}) {
		// not implemented for the 3rd and 4th dimension
		if (this.dimension > 2) return;

		// arrow's style
		if (style.strokeWeight) strokeWeight(style.strokeWeight);
		else strokeWeight(1);

		if (style.stroke) stroke(style.stroke);
		else stroke('#fff');

		// calculate the vector's rotation from the horizontal
		const rotation = vectorToAngle(this); // already in degrees

		push();
		// trunk
		translate(x, y);
		line(0, 0, this.x, this.y);
		linecap('round');

		// spike
		push();
		translate(this.x, this.y);

		push();
		// left
		rotate(rotation + 25);
		line(0, 0, -min(this.mag / 2.5, 10), 0);

		// right
		rotate(-50);
		line(0, 0, -min(this.mag / 2.5, 10), 0);
		pop();
		pop();
		pop();
	}
}

// CLASSES

import { max, min, round } from '../math/scalar.helper';
import { HEX } from './hex';
import { HSL } from './hsl';

/** COLOR MANAGMENT SECTION */

/* HSL convertions :
	https://gist.github.com/mjackson/5311256
*/

export class RGB {
	color: { r: number; g: number; b: number; a: number };
	/**
	 * Creates a RGB[A] color
	 * @param {number} r red value [0 - 255]
	 * @param {number} g green value [0 - 255]
	 * @param {number} b blue value [0 - 255]
	 * @param {number} a alpha (opacity) value [0 - 255]
	 */
	constructor(r: number, g: number | null = null, b: number | null = null, a: number = 255) {
		// alpha is set below through the setter
		this.color = { r: 0, g: 0, b: 0 } as RGB['color'];

		if (r === undefined) {
			r = 0;
		}

		if (g !== null && b === null) {
			a = g;
			g = b = r;
		}

		// only one argument given: 3 are same (do grey)
		if (g === null) {
			g = r;
			b = r;
		}

		this.r = r;
		this.g = g;
		this.b = b!;
		this.a = a;
	}

	/**
	 * Checks if value is in interval. If it is, then return it, else map it in interval [0;255]
	 * @param {number} val A number
	 */
	valueInInterval(val: number) {
		if (val < 0 || val > 255) {
			throw new Error(`Color interval [0 - 255] no repespected (${val} given)`);
		}

		return val;
	}

	// getters (red, green, blue, alpha)
	/**
	 * Returns the red value of the color
	 * @return {number} red value
	 */
	get r(): number {
		return this.color.r;
	}

	/**
	 * Returns the green value of the color
	 * @return {number} green value
	 */
	get g(): number {
		return this.color.g;
	}

	/**
	 * Returns the blue value of the color
	 * @return {number} blue value
	 */
	get b(): number {
		return this.color.b;
	}

	/**
	 * Returns the alpha value of the color
	 * @return {number} alpha value
	 */
	get a(): number {
		return this.color.a;
	}

	// setters

	/**
	 * Sets the red value of the color
	 * @param {number} val A number between 0 and 255
	 * @example
	 * color = new RGB(0, 0, 0);
	 * color.r = 255;
	 */
	set r(val: number) {
		this.color.r = this.valueInInterval(val);
	}

	/**
	 * Sets the green value of the color
	 * @param {number} val A number between 0 and 255
	 * @example
	 * color = new RGB(0, 0, 0);
	 * color.g = 255;
	 */
	set g(val: number) {
		this.color.g = this.valueInInterval(val);
	}

	/**
	 * Sets the blue value of the color
	 * @param {number} val A number between 0 and 255
	 * @example
	 * color = new RGB(0, 0, 0);
	 * color.b = 255;
	 */
	set b(val: number) {
		this.color.b = this.valueInInterval(val);
	}

	/**
	 * Sets the alpha value of the color
	 * @param {number} val A number between 0 and 255
	 * @example
	 * color = new RGB(0, 0, 0);
	 * color.a = 255;
	 */
	set a(val: number) {
		this.color.a = this.valueInInterval(val);
	}

	/**
	 * set new RGB color. If not alpha given, keep the existing one
	 * @param {number} r red value
	 * @param {number} g green value
	 * @param {number} b blue value
	 * @param {number} a alpha value (opacity)
	 * @returns {RGB} - Returns itself
	 * @example
	 * const color = new Color(0, 0, 0);
	 * color.set(10, 20, 30); // now color.r = 10, color.g = 20 and color.b = 30
	 */
	set(r: number, g: number, b: number, a: number | null = null): RGB {
		this.r = r;
		this.g = g;
		this.b = b;
		if (a !== null) this.a = a;
		return this;
	}

	/**
	 * Returns the color value as a string
	 * @return {string}
	 * @example
	 * const color = new RGB(10, 20, 30);
	 * console.info(color); // rgb(10, 20, 30)
	 * console.info(color.toString()); // is equivalent
	 *
	 * color.a = 100;
	 * console.info(color); // rgba(10, 20, 30, 0.3)
	 */
	toString(): string {
		return `rgb${this.a != 255 ? 'a' : ''}(${this.r}, ${this.g}, ${this.b}${this.a != 255 ? `, ${round((this.a / 255) * 10) / 10}` : ''})`;
	}

	/**
	 * Returns the values of the color as an Array
	 * @example
	 * const color = new RGB(10, 20, 30);
	 * console.info(color.intVal()); // [10, 20, 30]
	 * @return {number[]} array of values
	 */
	intVal(): number[] {
		return [this.r, this.g, this.b, this.a];
	}

	/**
	 * Returns a class instance of HEX, converting its color
	 * @return {HEX} converted hex color
	 * @example
	 * const color new RGB(255, 0, 0);
	 * console.info(color.toHEX()); // '#F00'
	 */
	toHEX(): HEX {
		const r = Math.round(this.r).toString(16).padStart(2, '0');
		const g = Math.round(this.g).toString(16).padStart(2, '0');
		const b = Math.round(this.b).toString(16).padStart(2, '0');
		const rgb = '#' + r + g + b;

		return new HEX(rgb);
	}

	/**
	 * Returns a class instance of HSL, converting its color
	 * @return {HSL} converted HSL color
	 * @example
	 * const color = new RGB(255, 0, 0);
	 * console.info(color.toHSL()); // 'hsl(0, 50%, 50%)'
	 */
	toHSL(): HSL {
		const r = this.r / 255,
			g = this.g / 255,
			b = this.b / 255;

		const imax = max(r, g, b),
			imin = min(r, g, b);

		let h!: number,
			s: number,
			l = (imax + imin) / 2;

		if (imax === imin) {
			h = s = 0;
		} else {
			const d = imax - imin;
			s = l > 0.5 ? d / (2 - imax - imin) : d / (imax + imin);

			switch (imax) {
				case r:
					h = (g - b) / d + (g < b ? 6 : 0);
					break;
				case g:
					h = (b - r) / d + 2;
					break;
				case b:
					h = (r - g) / d + 4;
					break;
			}

			h *= 60;
		}

		return new HSL(h, s, l);
	}
}

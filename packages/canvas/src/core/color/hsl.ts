import { abs, max, min, round } from '../math/scalar.helper';
import type { HEX } from './hex';
import { RGB } from './rgb';

export class HSL {
	color: { h: number; s: number; l: number };
	/**
	 * Creates HSL color
	 * @param {number} hue hue value [0 - 359] (360 = 0)
	 * @param {number} saturation saturation value [0 - 1]
	 * @param {number} light brightness value [0 - 1]
	 */
	constructor(hue: number, saturation: number = 0.5, light: number = 0.5) {
		this.color = { h: 0, s: 0, l: 0 };

		if (typeof hue !== 'number') {
			throw new Error(`Hue given parameter isn't a recognized number value: ${hue}`);
		}

		this.h = hue;
		this.s = saturation;
		this.l = light;
	}

	/**
	 * Returns the hue value of the color
	 * @return {number} hue
	 */
	get h(): number {
		return this.color.h;
	}

	/**
	 * Returns the saturation value of the color
	 * @return {number} saturation
	 */
	get s(): number {
		return this.color.s;
	}

	/**
	 * Returns the brightness value of the color
	 * @return {number} brightness (luminosity)
	 */
	get l(): number {
		return this.color.l;
	}

	/**
	 * Sets the hue value of the color
	 * @param {number} hue value between 0 and 360. In all cases, it's bounded in the interval.
	 * @example
	 * const color = new HSL(0);
	 * color.h(50);
	 */
	set h(hue: number) {
		this.color.h = hue >= 0 ? hue % 360 : 360 - (abs(hue) % 360);
	}

	/**
	 * Sets the saturation value of the color
	 * @param {number} saturation value between 0 and 1. In all cases, it's bounded in the interval.
	 * @example
	 * const color = new HSL(0);
	 * color.s(0.7);
	 */
	set s(saturation: number) {
		this.color.s = min(max(saturation, 0), 1);
	}

	/**
	 * Sets the luminosty value of the color
	 * @param {number} luminosity value between 0 and 1. In all cases, it's bounded in the interval.
	 * @example
	 * const color = new HSL(0);
	 * color.l(0.7);
	 */
	set l(luminosity: number) {
		this.color.l = min(max(luminosity, 0), 1);
	}

	/**
	 * Add hue value to the current value (loop 360->0)
	 * @param {number} hueToAdd Hue to add to the current one
	 * @returns {HSL} - Returns itself
	 * @example
	 * const color = new HSL(10);
	 * color.add(10); // color.h is now 20
	 */
	add(hueToAdd: number): HSL {
		this.h = this.h + hueToAdd;
		return this;
	}

	/**
	 * Substract hue from the current value (loop -1->359)
	 * @param {number} hueToSub Hue to substract from the current one
	 * @returns {HSL} - Returns itself
	 * @example
	 * const color = new HSL(10);
	 * color.sub(10); // color.h is now 0
	 */
	sub(hueToSub: number): HSL {
		this.h = this.h - hueToSub;
		return this;
	}

	/**
	 * Add light to the current one
	 * @param {number} lightToAdd light to add to the current one
	 * @returns {HSL} - Returns itself
	 * @example
	 * const color = new HSL(0);
	 * color.lighten(0.1); // color.l is now 0.6
	 */
	lighten(lightToAdd: number): HSL {
		this.l = this.l + lightToAdd;
		return this;
	}

	/**
	 * Substract light from the current one
	 * @param {number} lightToSub light to substract from the current one
	 * @returns {HSL} - Returns itself
	 * @example
	 * const color = new HSL(0);
	 * color.obscure(0.1); // color.h is now 0.4
	 */
	obscure(lightToSub: number): HSL {
		this.l = this.l - lightToSub;
		return this;
	}

	/**
	 * Add saturation to the current one
	 * @param {number} saturationToAdd saturation to add to the current one
	 * @returns {HSL} - Returns itself
	 * @example
	 * const color = new HSL(0);
	 * color.addSat(0.1); // color.h is now 0.6
	 */
	addSat(saturationToAdd: number): HSL {
		this.s = this.s + saturationToAdd;
		return this;
	}

	/**
	 * Substract saturation from the current one
	 * @param {number} saturationToSub saturation to substract from the current one
	 * @returns {HSL} - Returns itself
	 * @example
	 * const color = new HSL(0);
	 * color.subSat(0.1); // color.h is now 0.4
	 */
	subSat(saturationToSub: number): HSL {
		this.s = this.s - saturationToSub;
		return this;
	}

	/**
	 * Returns the color's value as string
	 * @return {string} value
	 * @example
	 * const color = new HSL(0);
	 * console.info(color); // 'hsl(0, 50%, 50%)'
	 * console.info(color.toString()); // is equivalent
	 */
	toString(): string {
		return `hsl(${this.h}, ${this.s * 100}%, ${this.l * 100}%)`;
	}

	/**
	 * Returns the int value of the color.
	 * It converts it to HEX color and returns the HEX's int value
	 * @return {number} int value
	 * @example
	 * const color = new HSL(0);
	 * console.info(color.intVal()); // 3840
	 */
	intVal(): number {
		return this.toHEX().intVal();
	}

	/**
	 * Returns a class instance of HEX, converting its color
	 * @return {HEX} converted color to HEX
	 * @example
	 * const color = new HSL(0);
	 * console.info(color.toHEX()); // '#f00'
	 */
	toHEX(): HEX {
		return this.toRGB().toHEX();
	}

	/**
	 * Returns a class instance of RGB, converting its color
	 * @return {RGB} converted color to RGB
	 * @example
	 * const color = new HSL(0);
	 * console.info(color.toRGB()); // 'rgb(255, 0, 0)'
	 */
	toRGB(): RGB {
		const C = (1 - abs(2 * this.l - 1)) * this.s;
		const hh = this.h / 60;
		const X = C * (1 - abs((hh % 2) - 1));
		let r, g, b;

		r = g = b = 0;

		if (hh >= 0 && hh < 1) [r, g] = [C, X];
		else if (hh >= 1 && hh < 2) [r, g] = [X, C];
		else if (hh >= 2 && hh < 3) [g, b] = [C, X];
		else if (hh >= 3 && hh < 4) [g, b] = [X, C];
		else if (hh >= 4 && hh < 5) [r, b] = [X, C];
		else [r, b] = [C, X];

		const m = this.l - C / 2;

		r = round((r + m) * 255);
		g = round((g + m) * 255);
		b = round((b + m) * 255);

		return new RGB(r, g, b);
	}
}

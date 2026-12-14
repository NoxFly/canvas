import type { HSL } from './hsl';
import { RGB } from './rgb';

export class HEX {
	color: { int: number; str: string };
	/**
	 * Creates Hexadecimal color
	 * @param {string|number} HexaColor Hexadecimal number or string (3 or 6 chars accepted only)
	 */
	constructor(hexaColor: string | number) {
		this.color = {
			int: 0x000000,
			str: '#000000',
		};

		this.set(hexaColor);
	}

	/**
	 * Returns the color as string
	 * @return {string} color value as string
	 * @example
	 * const color = new HEX('#fff');
	 * console.info(color); // '#FFF'
	 * console.info(color.toString()); // is equivalent
	 */
	toString(): string {
		return this.color.str;
	}

	/**
	 * Returns the int value of the color
	 * @return {number} color value as int
	 */
	intVal(): number {
		return this.color.int;
	}

	/**
	 * Sets the new value of the color
	 * @param {string|number} hexaColor A string or a number as hexadecimal form
	 * @return {HEX} Returns itself
	 * @example
	 * const color = new HEX('#fff'); // white
	 * color.set('#f00'); // red
	 */
	set(hexaColor: string | number): HEX {
		if (typeof hexaColor === 'number') {
			this.color.int = hexaColor;
			this.color.str = '#' + hexaColor.toString(16).padStart(6, '0');
		} else if (typeof hexaColor === 'string' && /^#?([0-9a-f]{3}){1,2}$/i.test(hexaColor)) {
			hexaColor = hexaColor.replace('#', '');
			if (hexaColor.length === 3)
				hexaColor = hexaColor[0]!.repeat(2) + hexaColor[1]!.repeat(2) + hexaColor[2]!.repeat(2);
			this.color.str = '#' + hexaColor;
			this.color.int = parseInt(hexaColor, 16);
		} else {
			throw new Error(`Given parameter isn't a recognized hexadecimal number: ${hexaColor}`);
		}

		return this;
	}

	/**
	 * Returns a class instance of RGB, converting its color
	 * @return {RGB} converted color to RGB
	 * @example
	 * const color = new HEX('#fff');
	 * console.info(color.toRGB()); // 'rgb(255, 255, 255)'
	 */
	toRGB(): RGB {
		const r = (this.intVal() & 0xff0000) >>> 16;
		const g = (this.intVal() & 0xff00) >>> 8;
		const b = this.intVal() & 0xff;

		return new RGB(r, g, b);
	}

	/**
	 * Returns a class instance of HSL, converting its color
	 * @return {HSL} converted color to HSL
	 * @example
	 * const color = new HEX('#f00');
	 * console.info(color.toHSL()); // 'hsl(0, 50%, 50%)'
	 */
	toHSL(): HSL {
		return this.toRGB().toHSL();
	}
}

import { HEX } from './hex';
import { HSL } from './hsl';
import { RGB } from './rgb';

/** Any value accepted as a color by the library (see NOX_PV.colorTreatment). */
export type Color = string | number | RGB | HEX | HSL | CanvasGradient | CanvasPattern;

/** Treats color entries: returns a value usable as a canvas style. */
export const colorTreatment = (...oColor: any[]): string | CanvasGradient | CanvasPattern => {
	const n = oColor.length;
	const color0 = oColor[0];

	if (color0 instanceof CanvasGradient || color0 instanceof CanvasPattern) return color0;
	// color class instance
	else if (color0 instanceof HEX || color0 instanceof RGB || color0 instanceof HSL) return color0.toString();
	// rgb[a]
	else if (n > 0 && n < 5 && oColor.every((c) => typeof c === 'number')) {
		let p = 'rgb';
		let g = 0,
			b = 0,
			a = 0;

		if (n === 3 || n === 4) {
			g = 1;
			b = 2;
		}
		if (n === 2 || n === 4) {
			p += 'a';
			a = n - 1;
		}

		let color = `${p}(${color0}, ${oColor[g]}, ${oColor[b]}`;

		if (a > 0) color += `, ${oColor[a]}`;

		color += ')';

		return color;
	}

	// hex, hsl[a], rgb[a], color name
	else if (n === 1 && typeof color0 === 'string') {
		const sColor = color0.replace(/\s/gi, '');

		const reg: Record<string, RegExp> = {
			hex: /^#([0-9a-z]{3}){1,2}$/i,
			rgb: /^rgba?\((\d{1,3},){2}\d{1,3}(,(0|1|(0?\.\d+)))?\)$/,
			hsl: /^hsl\(\d{1,3},\d{1,3}%,\d{1,3}%\)$/,
			hsla: /^hsla\(\d{1,3},\d{1,3}%,\d{1,3}%,(0|1|(0?.\d+))\)$/,
			name: /^\w{3,30}$/,
		};

		for (const regex in reg) {
			if (reg[regex]!.test(sColor)) return sColor;
		}
	}

	// default returned color if bad entry
	return '#000';
};

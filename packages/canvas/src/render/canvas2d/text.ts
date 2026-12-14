import { ctx } from '../../bindings';
import { NOX_PV } from '../../state';

/**
 * Adds a text to the current sub-path
 * @param {string} txt text to be displayed
 * @param {number} x text's X position
 * @param {number} y text's Y position
 * @example
 * text('Hello world', 20, 20)
 */
export const text = (txt: string, x: number = 0, y: number = 0) => {
	// multiple lines
	if (/\n/.test(txt)) {
		const size = parseInt(NOX_PV.fontSize.replace(/(\d+)(\w+)?/, '$1'));
		const lines = txt.split('\n');

		for (let i = 0; i < lines.length; i++) {
			ctx.fillText(lines[i]!, x, y + i * size);
		}
	}

	// one line
	else {
		ctx.fillText(txt, x, y);
	}
};

/**
 * Text settings - sets the size and the font-family
 * @param {number} size font size
 * @param {string} font font name
 * @example
 * setFont(15, 'Monospace')
 */
export const setFont = (size: number, font: string) => {
	ctx.font = `${size}px ${font}`;
	NOX_PV.fontSize = `${size}px`;
	NOX_PV.fontFamily = font;
};

/**
 * Sets the font size of the text
 * @param {number} size font size
 * @example
 * fontSize(20)
 */
export const fontSize = (size: number) => {
	ctx.font = `${size}px ${NOX_PV.fontFamily}`;
	NOX_PV.fontSize = `${size}px`;
};

/**
 * Sets the font-family of the text
 * @param {string} font font-family
 * @example
 * fontFamily('Monospace')
 */
export const fontFamily = (font: string) => {
	ctx.font = `${NOX_PV.fontSize} ${font}`;
	NOX_PV.fontFamily = font;
};

/**
 * Change the text's alignement
 * @param {CanvasTextAlign} alignment text's alignment
 * @example
 * alignText('center')
 */
export const alignText = (alignment: CanvasTextAlign) => {
	ctx.textAlign = ['left', 'right', 'center', 'start', 'end'].indexOf(alignment) > -1 ? alignment : 'left';
};

/**
 * Returns a TextMetrics object that contains information about the measured text.
 * @param {string} text text string to measure
 * @return {TextMetrics} A TextMetrics object.
 * @example
 * const textLength = measureText('Hello world')
 */
export const measureText = (text: string): TextMetrics => ctx.measureText(text);

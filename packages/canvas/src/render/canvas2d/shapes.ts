import { ctx } from '../../bindings';
import { PI } from '../../core/math/angle.helper';
import { max, min } from '../../core/math/scalar.helper';
import { NOX_PV } from '../../state';
import { arcTo, beginPath, closePath, lineTo, moveTo } from './path';

/**
 * Adds a line from p1(x1, y1) to p2(x2, y2) to the current sub-path.
 * @param {number} x1 The x-axis coordinate of the first point.
 * @param {number} y1 The y-axis coordinate of the first point.
 * @param {number} x2 The x-axis coordinate of the second point.
 * @param {number} y2 The y-axis coordinate of the second point.
 * @example
 * line(10, 40, 100, 150)
 */
export const line = (x1: number, y1: number, x2: number, y2: number) => {
	beginPath();
	moveTo(x1 - NOX_PV.offsetLineBlur, y1 - NOX_PV.offsetLineBlur);
	lineTo(x2 - NOX_PV.offsetLineBlur, y2 - NOX_PV.offsetLineBlur);
	closePath();

	if (NOX_PV.bStroke) ctx.stroke();
};

/**
 * Adds a polyline with given arguments to the current sub-path.
 * It goes by pairs (x, y), so an even number of arguments.
 * @argument {number[]} values Array of point's positions. Need to be even number
 * @example
 * polyline(0, 0, 10, 10, 100, 50)
 */
export const polyline = (...values: number[]) => {
	// got an odd number of argument
	if (values.length % 2 !== 0) {
		throw new Error('The function polyline must take an even number of values');
	}

	beginPath();

	if (values.length > 0) {
		moveTo(values[0]!, values[1]!);
	}

	for (let i = 2; i < values.length; i += 2) {
		const x = values[i]!,
			y = values[i + 1]!;

		lineTo(x, y);
	}

	if (NOX_PV.bStroke) ctx.stroke();

	if (NOX_PV.bFill) ctx.fill();
};

/**
 * Adds a circular arc to the current sub-path.
 * @param {number} x The horizontal coordinate of the arc's center.
 * @param {number} y The vertical coordinate of the arc's center.
 * @param {number} r The arc's radius. Must be positive.
 * @param {number} start The angle at which the arc starts in radians, measured from the positive x-axis.
 * @param {number} end The angle at which the arc ends in radians, measured from the positive x-axis.
 * @param {boolean} antiClockwise An optional boolean. If true, draws the arc counter-clockwise between the start and end angles. The default is false (clockwise).
 * @example
 * arc(100, 70, 20)
 */
export const arc = (x: number, y: number, r: number, start: number, end: number, antiClockwise: boolean = false) => {
	beginPath();
	ctx.arc(x, y, r, start, end, antiClockwise);
	closePath();

	if (NOX_PV.bStroke) ctx.stroke();

	if (NOX_PV.bFill) ctx.fill();
};

/**
 * Adds a circle to the current sub-path
 * @param {number} x circle's X
 * @param {number} y circle's y
 * @param {number} r circle's radius. Must be positive.
 * @example
 * circle(70, 70, 15)
 */
export const circle = (x: number, y: number, r: number) => {
	arc(x, y, r, 0, 2 * PI);
};

/**
 * Draws a rectangle that is filled according to the current fillStyle.
 * This method draws directly to the canvas without modifying the current path, so any subsequent fill() or stroke() calls will have no effect on it.
 * @param {number} x rectangle's X (top-left corner)
 * @param {number} y rectangle's Y (top-left corner)
 * @param {number} w rectangle's width. Negative values will draw rectangle to the left.
 * @param {number} h rectangle's height. Negative values will draw rectangle to the up.
 * @example
 * fillRect(0, 0, 100, 150)
 */
export const fillRect = (x: number, y: number, w: number, h: number) => {
	ctx.fillRect(x, y, w, h);
};

/**
 * Draws a rectangle that is stroked (outlined) according to the current strokeStyle and other context settings.
 * This method draws directly to the canvas without modifying the current path, so any subsequent fill() or stroke() calls will have no effect on it.
 * @param {number} x rectangle's X (top-left corner)
 * @param {number} y rectangle's Y (top-left corner)
 * @param {number} w rectangle's width. Negative values will draw rectangle to the left.
 * @param {number} h rectangle's height. Negative values will draw rectangle to the up.
 * @example
 * strokeRect(0, 0, 100, 150)
 */
export const strokeRect = (x: number, y: number, w: number, h: number) => {
	ctx.strokeRect(x, y, w, h);
};

/**
 * Adds a rectangle to the current path.
 * @param {number} x rectangle's X (top-left corner)
 * @param {number} y rectangle's Y (top-left corner)
 * @param {number} w rectangle's Width
 * @param {number} h rectangle's height
 * @example
 * rect(0, 0, 100, 150)
 */
export const rect = (x: number, y: number, w: number, h: number) => {
	beginPath();
	ctx.rect(x, y, w, h);

	if (NOX_PV.bFill) ctx.fill();

	if (NOX_PV.bStroke) ctx.stroke();
};

/**
 * Draws a rounded rectangle
 * @param {number} x The X-Axis rounded rectangle's position
 * @param {number} y The Y-Axis rounded rectangle's position
 * @param {number} w The width of the rounded rectangle
 * @param {number} h The height of the rounded rectangle
 * @param  {number} radius top-left corner's radius or 4 corners radius if this is the only one passed
 * @param  {number} radiusTR top-right corner's radius
 * @param  {number} radiusBR bottom-right corner's radius
 * @param  {number} radiusBL bottom-left corner's radius
 */
export const roundRect = (
	x: number = 0,
	y: number = 0,
	w: number = 0,
	h: number = 0,
	radius: number = 0,
	radiusTR: number,
	radiusBR: number,
	radiusBL: number,
) => {
	if (radiusTR === undefined) radiusTR = radius;
	if (radiusBR === undefined) radiusBR = radius;
	if (radiusBL === undefined) radiusBL = radius;

	radius = min(max(0, radius), 50);
	radiusTR = min(max(0, radiusTR), 50);
	radiusBR = min(max(0, radiusBR), 50);
	radiusBL = min(max(0, radiusBL), 50);

	const x1 = x + radius,
		y1 = y;

	const x2 = x + w - radiusTR,
		y2 = y;

	const x3 = x + w,
		y3 = y + h - radiusBR;

	const x4 = x + radiusBL,
		y4 = y + h;

	const x5 = x,
		y5 = y + radius;

	beginPath();
	moveTo(x1, y1);
	lineTo(x2, y2);
	arcTo(x2 + radiusTR, y2, x2 + radiusTR, y2 + radiusTR, radiusTR);
	lineTo(x3, y3);
	arcTo(x3, y3 + radiusBR, x3 - radiusBR, y3 + radiusBR, radiusBR);
	lineTo(x4, y4);
	arcTo(x4 - radiusBL, y4, x, y4 - radiusBL, radiusBL);
	lineTo(x5, y5);
	arcTo(x5, y5 - radius, x1, y1, radius);
	closePath();

	if (NOX_PV.bStroke) ctx.stroke();

	if (NOX_PV.bFill) ctx.fill();
};

/**
 * Clears the canvas from x,y to x+w;y+h
 * Erases the pixels in a rectangular area.
 * @param {number} x The x-axis coordinate of the rectangle's starting point.
 * @param {number} y The y-axis coordinate of the rectangle's starting point.
 * @param {number} w The rectangle's width. Positive values are to the right, and negative to the left.
 * @param {number} h The rectangle's height. Positive values are down, and negative are up.
 * @example
 * clearRect(0, 0, width, height)
 */
export const clearRect = (x: number, y: number, w: number, h: number) => ctx.clearRect(x, y, w, h);

import { ctx } from '../../bindings';
import { arcToCenter, type PathCommand, parseSvgPath } from '../../core/geometry/svg-path';
import { NOX_PV } from '../../state';

/**
 * Begins a new sub-path at the point specified by the given (x, y) coordinates.
 * @param {number} x The x-axis (horizontal) coordinate of the point.
 * @param {number} y The y-axis (vertical) coordinate of the point.
 * @example
 * moveTo(0, 0)
 */
export const moveTo = (x: number, y: number) => ctx.moveTo(x, y);

/**
 * Adds a straight line to the current sub-path by connecting the sub-path's last point to the specified (x, y) coordinates.
 * @param {number} x The x-axis coordinate of the line's end point.
 * @param {number} y The y-axis coordinate of the line's end point.
 * @example
 * lineTo(10, 50)
 */
export const lineTo = (x: number, y: number) => ctx.lineTo(x, y);

/**
 * Adds a circular arc to the current sub-path, using the given control points and radius.
 * The arc is automatically connected to the path's latest point with a straight line, if necessary for the specified parameters.
 * @param {number} x1 The x-axis coordinate of the first control point.
 * @param {number} y1 The y-axis coordinate of the first control point.
 * @param {number} x2 The x-axis coordinate of the second control point.
 * @param {number} y2 The y-axis coordinate of the second control point.
 * @param {number} r The arc's radius. Must be non-negative.
 * @example
 * arcTo(200, 130, 50, 20, 40)
 */
export const arcTo = (x1: number, y1: number, x2: number, y2: number, r: number) => ctx.arcTo(x1, y1, x2, y2, r);
/** Builds a native `Path2D` from normalized path commands. */
export const commandsToPath2D = (commands: readonly PathCommand[]): Path2D => {
	const p = new Path2D();
	let x = 0;
	let y = 0;
	let startX = 0;
	let startY = 0;

	for (const c of commands) {
		switch (c.type) {
			case 'M':
				p.moveTo(c.x, c.y);
				startX = c.x;
				startY = c.y;
				break;
			case 'L':
				p.lineTo(c.x, c.y);
				break;
			case 'C':
				p.bezierCurveTo(c.x1, c.y1, c.x2, c.y2, c.x, c.y);
				break;
			case 'Q':
				p.quadraticCurveTo(c.x1, c.y1, c.x, c.y);
				break;
			case 'A': {
				const a = arcToCenter(x, y, c);
				p.ellipse(a.cx, a.cy, a.rx, a.ry, a.phi, a.startAngle, a.startAngle + a.deltaAngle, a.deltaAngle < 0);
				break;
			}
			case 'Z':
				p.closePath();
				x = startX;
				y = startY;
				continue;
		}
		x = c.x;
		y = c.y;
	}
	return p;
};

const PATH_CACHE_LIMIT = 256;
const pathCache = new Map<string, Path2D>();

/** The `Path2D` of an SVG `d` string, parsed once then cached (the least recently used go first). */
export const svgPath2D = (d: string): Path2D => {
	let p = pathCache.get(d);
	if (p) {
		pathCache.delete(d); // refresh its rank
	} else {
		p = commandsToPath2D(parseSvgPath(d));
		if (pathCache.size >= PATH_CACHE_LIMIT) pathCache.delete(pathCache.keys().next().value as string);
	}
	pathCache.set(d, p);
	return p;
};

/**
 * Fills then strokes a path, following the current fill and stroke state.
 * Takes an SVG `d` string (the full syntax, see `parseSvgPath`) or a `Path2D`.
 * @throws SyntaxError when the string is not a valid path.
 * @example
 * path('M0 0 L100 0 A50 50 0 0 1 100 100 Z')
 */
export const path = (d: string | Path2D): void => {
	const p = typeof d === 'string' ? svgPath2D(d) : d;
	if (NOX_PV.bFill) ctx.fill(p);
	if (NOX_PV.bStroke) ctx.stroke(p);
};

/**
 * Adds a cubic Bézier curve to the current sub-path.
 * It requires three points: the first two are control points and the third one is the end point.
 * The starting point is the latest point in the current path, which can be changed using moveTo() before creating the Bézier curve.
 * @param {number} cp1x The x-axis coordinate of the first control point.
 * @param {number} cp1y The y-axis coordinate of the first control point.
 * @param {number} cp2x The x-axis coordinate of the second control point.
 * @param {number} cp2y The y-axis coordinate of the second control point.
 * @param {number} x The x-axis coordinate of the end point.
 * @param {number} y The y-axis coordinate of the end point.
 * @example
 * moveTo(50, 20)
 * bezierCurveTo(230, 30, 150, 80, 250, 100)
 */
export const bezierCurveTo = (cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number) => {
	ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
};

/**
 * Adds a quadratic Bézier curve to the current sub-path.
 * It requires two points: the first one is a control point and the second one is the end point.
 * The starting point is the latest point in the current path, which can be changed using moveTo() before creating the quadratic Bézier curve.
 * @param {number} cpx The x-axis coordinate of the control point.
 * @param {number} cpy The y-axis coordinate of the control point.
 * @param {number} x The x-axis coordinate of the end point.
 * @param {number} y The y-axis coordinate of the end point.
 * @example
 * moveTo(50, 20)
 * quadraticCurveTo(230, 30, 50, 100)
 */
export const quadraticCurveTo = (cpx: number, cpy: number, x: number, y: number) => {
	ctx.quadraticCurveTo(cpx, cpy, x, y);
};

/**
 * turns the current or given path into the current clipping region.
 * The previous clipping region, if any, is intersected with the current or given path to create the new clipping region.
 * @param  {Path2D} path A Path2D path to use as the clipping region.
 * @param {string} fillRule The algorithm by which to determine if a point is inside or outside the clipping region. Possible values:
 * - 'nonzero': The non-zero winding rule. Default rule.
 * - 'evenodd': The even-odd winding rule.
 * @example
 * // Create circular clipping region
 * beginPath();
 * arc(100, 75, 50, 0, PI * 2);
 * clip();

 * // Draw stuff that gets clipped
 * fill('blue');
 * fillRect(0, 0, width, height);
 * fill('orange');
 * fillRect(0, 0, 100, 100);
 */
export const clip = (...args: any[]) => ctx.clip(...args);

/**
 * starts a new path by emptying the list of sub-paths.
 * Call this method when you want to create a new path.
 * @example
 * beginPath()
 */
export const beginPath = () => ctx.beginPath();

/**
 * attempts to add a straight line from the current point to the start of the current sub-path.
 * If the shape has already been closed or has only one point, this function does nothing.
 * @example
 * closePath()
 */
export const closePath = () => ctx.closePath();

/**
 * Draws a focus ring around the current or given path, if the specified element is focused.
 * @param {Element|Path2D} elementOrPath2D A Path2D path to use.
 * @param {Element} element The element to check whether it is focused or not.
 * @example
 * drawFocusIfNeeded(button1)
 */
export const drawFocusIfNeeded = (elementOrPath2D: Element | Path2D, element: Element | null = null) => {
	if (element === null && !(elementOrPath2D instanceof Path2D)) {
		ctx.drawFocusIfNeeded(elementOrPath2D as Element);
	} else {
		ctx.drawFocusIfNeeded(elementOrPath2D as Path2D, element as Element);
	}
};

/**
 * Reports whether or not the specified point is contained in the current path.
 * @param {number|Path2D} x either x point coordinate or path2D. unaffected by the current transformation of the context. If path is unspecified, current path is used.
 * @param {number} y either x or y point coordinate, following the 1st argument's type. unaffected by the current transformation of the context.
 * @param {CanvasFillRule} fillRule The algorithm by which to determine if a point is inside or outside the path. 'nonzero' (default) or 'evenodd'
 * @return {boolean} A boolean, which is true if the specified point is contained in the current or specified path, otherwise false.
 * @example
 * if(isPointInPath(30, 20)) {
 * 	// ... do stuff
 * }
 */
export const isPointInPath = function (x: number | Path2D, y: number, fillRule: CanvasFillRule = 'nonzero'): boolean {
	return ctx.isPointInPath(...(arguments as unknown as [number, number, CanvasFillRule]));
};

/**
 * Reports whether or not the specified point is inside the area contained by the stroking of a path.
 * @param {number|Path2D} x The x-axis coordinate of the point to check. (or Path2D)
 * @param {number} y The y-axis coordinate of the point to check.
 * @return {boolean} A boolean, which is true if the point is inside the area contained by the stroking of a path, otherwise false.
 * @example
 * if(isPointInStroke(30, 40)) {
 * 	// ... do stuff
 * }
 */
export const isPointInStroke = function (x: number | Path2D, y: number): boolean {
	return ctx.isPointInStroke(...(arguments as unknown as [number, number]));
};

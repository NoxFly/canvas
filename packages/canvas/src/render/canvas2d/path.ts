import { ctx } from '../../bindings';
import { toRadians } from '../../core/math/angle.helper';
import { cos, sin } from '../../core/math/trigonometry.helper';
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

/**
 * Create a custom path with assembly of shapes.
 * It's the same use as the <path> tag for SVG.
 * It adds the path to the current one.
 * Instructions : M, L, H, V, A, Z
 * @param {string} p path string that will be converted to d path code
 * @example
 * p('M0 0 L 10 10 A 20 20 H 50 V 50 l 20 20 Z')
 */
// TODO(v2-types): dynamically typed parser, typed loosely during the port
export const path = (pathString: string): void => {
	let p: any = pathString;
	// instruction: letter (MLHVAZ)
	// argument: numbers

	// remove spaces at the start and the end of the string
	p = p.trim();

	// a path must start with a moveTo instruction
	if (!p.startsWith('M')) {
		return;
	}

	// split each instructions / arguments
	p = p.split(' ');

	// default starting mode is moveTo to positionate the cursor
	// remove a loop in the for loop
	let mode = 'M';

	// availible modes with number of arguments that is needed
	const modes: Record<string, { n: number; f: (...args: any[]) => void }> = {
		M: {
			n: 2,
			f: (x: number, y: number) => moveTo(x, y),
		},

		L: {
			n: 2,
			f: (x: number, y: number) => lineTo(x, y),
		},

		H: {
			n: 1,
			f: (x: number, y: number) => lineTo(x, y),
		},

		V: {
			n: 1,
			f: (y: number, x: number) => lineTo(x, y),
		},

		A: {
			n: 6,
			f: (x: number, y: number, r: number, start: any, end: any, antiClockwise: number) =>
				ctx.arc(x, y, r, toRadians(start), toRadians(end), antiClockwise === 1),
		},

		Z: {
			n: 0,
			f: () => lineTo(parseFloat(p[1]), parseFloat(p[2])),
		},
	};

	// regex to verify if each point is okay
	const reg = new RegExp(`^[${Object.keys(modes).join('')}]|(\\-?\\d+(\\.\\d+)?)$`, 'i');

	// if a point isn't well written, then stop
	if (p.filter((point: string) => reg.test(point)).length === 0) {
		return;
	}

	// doesn't need to try to draw something: need at least an instruction M first and 2 parameters x,y
	if (p.length < 3) {
		return;
	}

	// code translated path
	const d: any[] = [];
	// number of points - 1: last index of the array of points
	const lastIdx = p.length - 1;

	// read arguments - normally starts with x,y of the M instruction
	for (let i = 0; i < p.length; i++) {
		const point = p[i];

		// is a letter - new instruction
		if (/[a-z]/i.test(point)) {
			// lowercase - relative
			// uppercase - absolute
			// push pile of instructions (only 2 saved)
			mode = point;

			// if the instruction is Z
			if (mode === 'Z') {
				// and if it's the last mode
				if (i === lastIdx) {
					// then close the path
					d.push('Z');
				} else {
					// cannot use the Z somewhere else than the last point
					return;
				}
			}

			// lowercase Z isn't recognized
			if (['z'].includes(mode)) {
				return;
			}

			const nArg = modes[mode.toUpperCase()]!.n;

			// depending on the current instruction, there need to have to right number of argument following this instruction
			if (lastIdx - nArg < i) {
				return;
			}

			//
			const lastPos: Record<string, number> & { x: number; y: number } = { x: 0, y: 0 };

			// get the last cursor position
			if (d.length > 0) {
				const prev = d[d.length - 1];

				const hv = ['H', 'V'].indexOf(prev[0]);

				if (hv !== -1) {
					lastPos.x = prev[1 + hv]; // x of the last point
					lastPos.y = prev[2 - hv]; // y of the last point
				} else {
					const k = 1;

					lastPos.x = prev[k]; // x of the last point
					lastPos.y = prev[k + 1]; // y of the last point
				}
			}

			// array that is refresh every instruction + argument given
			const arr: any[] = [mode.toUpperCase()];

			// if it's H or V instruction, keep the last X or Y
			const hv = ['H', 'V'].indexOf(arr[0]);

			// add each argument that are following the instruction
			for (let j = 0; j < nArg; j++) {
				i++;

				const n = parseFloat(p[i]);

				// it must be a number
				if (isNaN(n)) {
					return;
				}

				// push the treated argument
				arr.push(n);
			}

			// only for H or V
			if (hv !== -1) {
				arr.push(lastPos[Object.keys(lastPos)[1 - hv]!]);
			}

			if (arr[0] === 'A') {
				arr[1] -= arr[3];
			}

			// lowercase: relative to last point - only for MLHVA
			if (/[mlhva]/.test(mode)) {
				if (mode === 'v') {
					arr[1] += lastPos.y;
				} else if (mode === 'h') {
					arr[1] += lastPos.x;
				} else {
					arr[1] += lastPos.x;
					arr[2] += lastPos.y;
				}
			}

			// add the instruction and its arguments to the translated path
			d.push(arr);

			// draw the arc isn't enough, we have to move the cursor to the end of the arc too
			if (arr[0] === 'A') {
				// arr = ['A', x, y, r, start, end, acw]
				const angle = toRadians(arr[5]);

				const x = arr[1] + cos(angle) * arr[3];
				const y = arr[2] + sin(angle) * arr[3];

				d.push(['M', x, y]);
			}
		}
	}

	// start draw depending on what's written
	beginPath();

	d.forEach((step) => {
		// surely Z()
		if (typeof step === 'string') {
			modes[step]!.f();
		}

		// else it's MLHVA with position arguments
		else {
			modes[step[0]]!.f(...step.slice(1));
		}
	});

	if (NOX_PV.bFill) ctx.fill();

	if (NOX_PV.bStroke) ctx.stroke();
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

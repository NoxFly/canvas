/**
 * @copyright   Copyright (C) 2019 - 2026 Dorian Thivolle All rights reserved.
 * @license     GNU Affero General Public License version 3 or later; see LICENSE.txt
 * @author		Dorian Thivolle
 * @name		canvas
 * @package		NoxFly/canvas
 * @see			https://github.com/NoxFly/canvas
 * @since		30 Dec 2019
 */



/**
 * @vars CANVAS PUBLIC VARS
 * read-only, do not modify it
 */
/** @type {CanvasRenderingContext2D} */
export let ctx: CanvasRenderingContext2D = null!;
/** @type {HTMLCanvasElement} */
export let canvas: HTMLCanvasElement = null!;

export let width = 0,
	height = 0,
	mouseX = 0,
	mouseY = 0,
	fps = 60;

/** @type {{ x: number, y: number }} */
export let dragPoint: { x: number; y: number; } | null = null;

/** @type {Uint8ClampedArray} */
export var pixels: Uint8ClampedArray | undefined = undefined;

/**
 * Returns the current document's width in pixel
 * @return {number} document's width
 */
export const documentWidth = (): number => document.documentElement.clientWidth;

/**
 * Returns the current document's height in pixel
 * @return {number} document's height
 */
export const documentHeight = (): number => document.documentElement.clientHeight;

// the minimum between document width & document height
export let MIN_DOC_SIZE: number;

// PI
export const PI = Math.PI;

// object of boolean
// either it's a mobile or not, in ios or android
export const isDevice = Object.freeze({
	mobile: /iPhone|iPad|iPod|Android/i.test(navigator.userAgent),
	ios: /iPad|iPhone|iPod/.test(navigator.userAgent),
	android: /Android/.test(navigator.userAgent)
});


// mouse direction - can't be a vector class instance, just a basic object {x, y}
export const mouseDirection = { x: 0, y: 0 };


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
export const arcTo = (x1: number, y1: number, x2: number, y2: number, r: number) => ctx.arcTo(x1 , y1, x2, y2, r);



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

	if(NOX_PV.bStroke)
		ctx.stroke();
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
	if(values.length % 2 !== 0) {
		throw new Error('The function polyline must take an even number of values');
	}

	beginPath();

	if(values.length > 0) {
		moveTo(values[0]!, values[1]!);
	}

	for(let i=2; i < values.length; i += 2) {
		const x = values[i]!,
			y = values[i+1]!;

		lineTo(x, y);
	}

	if(NOX_PV.bStroke)
		ctx.stroke();

	if(NOX_PV.bFill)
		ctx.fill();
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
export const arc = (x: number, y: number, r: number, start: number, end: number, antiClockwise: boolean=false) => {
	beginPath();
	ctx.arc(x, y, r, start, end, antiClockwise);
	closePath();

	if(NOX_PV.bStroke)
		ctx.stroke();

	if(NOX_PV.bFill)
		ctx.fill();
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

	if(NOX_PV.bFill)
		ctx.fill();

	if(NOX_PV.bStroke)
		ctx.stroke();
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
export const roundRect = (x: number=0, y: number=0, w: number=0, h: number=0, radius: number=0, radiusTR: number, radiusBR: number, radiusBL: number) => {
	if(radiusTR === undefined) radiusTR = radius;
	if(radiusBR === undefined) radiusBR = radius;
	if(radiusBL === undefined) radiusBL = radius;

	radius 		= min(max(0, radius), 50);
	radiusTR 	= min(max(0, radiusTR), 50);
	radiusBR 	= min(max(0, radiusBR), 50);
	radiusBL 	= min(max(0, radiusBL), 50);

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

	if(NOX_PV.bStroke)
		ctx.stroke();

	if(NOX_PV.bFill)
		ctx.fill();
};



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
	if(!p.startsWith('M')) {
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
			f: (x: number, y: number) => moveTo(x, y)
		},

		L: {
			n: 2,
			f: (x: number, y: number) => lineTo(x, y)
		},

		H: {
			n: 1,
			f: (x: number, y: number) => lineTo(x, y)
		},

		V: {
			n: 1,
			f: (y: number, x: number) => lineTo(x, y)
		},

		A: {
			n: 6,
			f: (x: number, y: number, r: number, start: any, end: any, antiClockwise: number) => ctx.arc(x, y, r, radian(start), radian(end), antiClockwise === 1)
		},

		Z: {
			n: 0,
			f: () => lineTo(parseFloat(p[1]), parseFloat(p[2]))
		}
	};


	// regex to verify if each point is okay
	const reg = new RegExp(`^[${Object.keys(modes).join('')}]|(\\-?\\d+(\\.\\d+)?)$`, 'i');

	// if a point isn't well written, then stop
	if(p.filter((point: string) => reg.test(point)).length === 0) {
		return;
	}

	// doesn't need to try to draw something: need at least an instruction M first and 2 parameters x,y
	if(p.length < 3) {
		return;
	}

	// code translated path
	const d: any[] = [];
	// number of points - 1: last index of the array of points
	const lastIdx = p.length - 1;


	// read arguments - normally starts with x,y of the M instruction
	for(let i=0; i < p.length; i++) {
		const point = p[i];

		// is a letter - new instruction
		if(/[a-z]/i.test(point)) {
			// lowercase - relative
			// uppercase - absolute
			// push pile of instructions (only 2 saved)
			mode = point;

			// if the instruction is Z
			if(mode === 'Z') {
				// and if it's the last mode
				if(i === lastIdx) {
					// then close the path
					d.push('Z');
				} else {
					// cannot use the Z somewhere else than the last point
					return;
				}
			}

			// lowercase Z isn't recognized
			if(['z'].includes(mode)) {
				return;
			}

			const nArg = modes[mode.toUpperCase()]!.n;

			// depending on the current instruction, there need to have to right number of argument following this instruction
			if(lastIdx - nArg < i) {
				return;
			}

			//
			const lastPos: Record<string, number> & { x: number; y: number } = { x: 0, y: 0 };

			// get the last cursor position
			if(d.length > 0) {
				const prev = d[d.length - 1];

				const hv = ['H', 'V'].indexOf(prev[0]);

				if(hv !== -1) {
					lastPos.x = prev[1+hv]; // x of the last point
					lastPos.y = prev[2-hv]; // y of the last point
				}

				else {
					const k = 1;

					lastPos.x = prev[k]; // x of the last point
					lastPos.y = prev[k+1]; // y of the last point
				}
			}


			// array that is refresh every instruction + argument given
			const arr: any[] = [mode.toUpperCase()];

			// if it's H or V instruction, keep the last X or Y
			const hv = ['H', 'V'].indexOf(arr[0]);


			// add each argument that are following the instruction
			for(let j=0; j < nArg; j++) {
				i++;

				const n = parseFloat(p[i]);

				// it must be a number
				if(isNaN(n)) {
					return;
				}

				// push the treated argument
				arr.push(n);
			}


			// only for H or V
			if(hv !== -1) {
				arr.push(lastPos[Object.keys(lastPos)[1-hv]!]);
			}

			if(arr[0] === 'A') {
				arr[1] -= arr[3];
			}

			// lowercase: relative to last point - only for MLHVA
			if(/[mlhva]/.test(mode)) {
				if(mode === 'v') {
					arr[1] += lastPos.y;
				}

				else if(mode === 'h') {
					arr[1] += lastPos.x;
				}

				else {
					arr[1] += lastPos.x;
					arr[2] += lastPos.y;
				}
			}


			// add the instruction and its arguments to the translated path
			d.push(arr);


			// draw the arc isn't enough, we have to move the cursor to the end of the arc too
			if(arr[0] === 'A') {
				// arr = ['A', x, y, r, start, end, acw]
				const angle = radian(arr[5]);

				const x = arr[1] + cos(angle) * arr[3];
				const y = arr[2] + sin(angle) * arr[3];

				d.push(['M', x, y]);
			}
		}

	}


	// start draw depending on what's written
	beginPath();

	d.forEach(step => {
		// surely Z()
		if(typeof step === 'string') {
			modes[step]!.f();
		}

		// else it's MLHVA with position arguments
		else {
			modes[step[0]]!.f(...step.slice(1));
		}
	});

	if(NOX_PV.bFill)
		ctx.fill();

	if(NOX_PV.bStroke)
		ctx.stroke();
}




/**
 * Adds a text to the current sub-path
 * @param {string} txt text to be displayed
 * @param {number} x text's X position
 * @param {number} y text's Y position
 * @example
 * text('Hello world', 20, 20)
 */
export const text = (txt: string, x: number=0, y: number=0) => {
	// multiple lines
	if(/\n/.test(txt)) {
		const size = parseInt(NOX_PV.fontSize.replace(/(\d+)(\w+)?/, '$1'));
		const lines = txt.split('\n');

		for(let i=0; i < lines.length; i++) {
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
	ctx.textAlign = (['left', 'right', 'center', 'start', 'end'].indexOf(alignment) > -1) ? alignment : 'left';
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
 * Applies a shadow to the shape that needs to be drawn.
 * @param {*} shadowColor The shadow's color
 * @param {number} shadowBlur The shadow's blur. Can be used for glow effect
 * @param {number} shadowOffsetX The shadow X-Axis offset
 * @param {number} shadowOffsetY The shadow Y-Axis offset
 */
export const setShadow = (shadowColor: any, shadowBlur: number=0, shadowOffsetX: number=0, shadowOffsetY: number=0) => {
	ctx.shadowColor = NOX_PV.colorTreatment(shadowColor) as string;
	ctx.shadowBlur = shadowBlur;
	ctx.shadowOffsetX = shadowOffsetX;
	ctx.shadowOffsetY = shadowOffsetY;
};

/**
 * Removes the shadow settings if there's any.
 */
export const removeShadow = () => {
	ctx.shadowColor = "rgba(0, 0, 0, 0)";
	ctx.shadowBlur = 0;
	ctx.shadowOffsetX = 0;
	ctx.shadowOffsetY = 0;
};



/**
 * Saves the entire state of the canvas by pushing the current state onto a stack.
 * The drawing state that gets saved onto a stack consists of:
 * - The current transformation matrix.
 * - The current clipping region.
 * - The current dash list.
 * - The current values of the following attributes:
 * strokeStyle, fillStyle, globalAlpha, lineWidth, lineCap, lineJoin, miterLimit, lineDashOffset,
 * shadowOffsetX, shadowOffsetY, shadowBlur, shadowColor, globalCompositeOperation, font, textAlign,
 * textBaseline, direction, imageSmoothingEnabled.
 * @example
 * push()
 */
export const push = () => {
	NOX_PV.stateStack.push(NOX_PV.bFill, NOX_PV.bStroke, NOX_PV.fontSize, NOX_PV.fontFamily, NOX_PV.offsetLineBlur);
	ctx.save();
};

/**
 * restores the most recently saved canvas state by popping the top entry in the drawing state stack.
 * If there is no saved state, this method does nothing.
 * @example
 * pop()
 */
export const pop = () => {
	// flat stack (5 values per entry) : no allocation per push/pop
	if(NOX_PV.stateStack.length >= 5) {
		NOX_PV.offsetLineBlur = NOX_PV.stateStack.pop() as number;
		NOX_PV.fontFamily = NOX_PV.stateStack.pop() as string;
		NOX_PV.fontSize = NOX_PV.stateStack.pop() as string;
		NOX_PV.bStroke = NOX_PV.stateStack.pop() as boolean;
		NOX_PV.bFill = NOX_PV.stateStack.pop() as boolean;
	}

	ctx.restore();
};

/**
 * Adds a translation transformation to the current matrix.
 * @param {number} x Distance to move in the horizontal direction. Positive values are to the right, and negative to the left.
 * @param {number} y Distance to move in the vertical direction. Positive values are down, and negative are up.
 * @example
 * translate(100, 200)
 */
export const translate = (x: number, y: number) => ctx.translate(x, y);

/**
 * Adds a rotation to the transformation matrix.
 * @param {number} degree The rotation angle, clockwise in degree. You can use radian(deg) to calculate a radian from a degree.
 * @example
 * rotate(45) // rotates 45 degrees
 */
export const rotate = (degree: number) => ctx.rotate(radian(-degree));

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
 * Adds a scaling transformation to the canvas units horizontally and/or vertically.
 * @param {number} x Scaling factor in the horizontal direction. A negative value flips pixels across the vertical axis. A value of 1 results in no horizontal scaling.
 * @param {number} y Scaling factor in the vertical direction. A negative value flips pixels across the horizontal axis. A value of 1 results in no vertical scaling.
 */
export const scale = (x: number, y: number=x) => ctx.scale(x, y);



/**
 * Says to not fill next hapes
 */
export const noFill = () => {
	NOX_PV.bFill = false;
};

/**
 * Says to not stroke next shapes
 */
export const noStroke = () => {
	NOX_PV.bStroke = false;
};


/**
 * Changes the canvas color
 * @param  {...any} color background color
 */
export const background = (...color: any[]) => {
	canvas.style.backgroundColor = NOX_PV.colorTreatment(...color) as string;
};

/**
 * Sets the stroke color for next shapes to draw
 * @param  {...any} color Stroke color
 */
export const stroke = (...color: any[]) => {
	ctx.strokeStyle = NOX_PV.colorTreatment(...color);
	NOX_PV.bStroke = true;
};

/**
 * Sets the strokeweight for next shapes to draw
 * @param {number} weight weight of the stroke
 */
export const strokeWeight = (weight: number) => {
	ctx.lineWidth = weight;
	NOX_PV.offsetLineBlur = (weight % 2 === 0)? 0 : 0.5;
};

/**
 * Set the linecap style
 * @param {CanvasLineCap} style linecap style
 */
export const linecap = (style: CanvasLineCap) => {
	ctx.lineCap = ['butt', 'round', 'square'].indexOf(style) > -1 ? style : 'butt';
};


/**
 * Set the fill color for shapes to draw
 * @param  {...any} color Fill color
 */
export const fill = (...color: any[]) => {
	ctx.fillStyle = NOX_PV.colorTreatment(...color);
	NOX_PV.bFill = true;
};

/**
 * Creates a gradient along the line connecting two given coordinates.
 * @param {number} x1 The x-axis coordinate of the start point.
 * @param {number} y1 The y-axis coordinate of the start point.
 * @param {number} x2 The x-axis coordinate of the end point.
 * @param {number} y2 The y-axis coordinate of the end point.
 * @return {CanvasGradient} A linear CanvasGradient initialized with the specified line.
 */
export const createLinearGradient = (x1: number, y1: number, x2: number, y2: number): CanvasGradient => ctx.createLinearGradient(x1, y1, x2, y2);

/**
 * Creates a gradient along the line connecting two given coordinates.
 * Fills the gradient with given values. It's to merge createLinearGradient() and gradient.addColorStop() in one function.
 * @param {number} x1 The x-axis coordinate of the start point.
 * @param {number} y1 The y-axis coordinate of the start point.
 * @param {number} x2 The x-axis coordinate of the end point.
 * @param {number} y2 The y-axis coordinate of the end point.
 * @param  {(number|string)[]} params The color parameters. It has to be as pair : offset (between 0 & 1), and color
 * @return {CanvasGradient} A linear CanvasGradient initialized with the specified line and colors.
 * @example
 * makeLinearGradient(0, 0, width, height, 0, 'black', 1, 'white')
 */
export const makeLinearGradient = (x1: number, y1: number, x2: number, y2: number, ...params: (number | string)[]): CanvasGradient => {
	if(params.length % 2 !== 0) {
		throw new Error('you have to tell params by pair (offset, color). Odd number of arguments given.');
	}

	const grad = createLinearGradient(x1, y1, x2, y2);

	for(let i=0; i < params.length; i += 2) {
		const offset = params[i] as number;
		const color = NOX_PV.colorTreatment(params[i + 1]);

		grad.addColorStop(offset, color as string);
	}

	return grad;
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
	if(element === null && !(elementOrPath2D instanceof Path2D)) {
		ctx.drawFocusIfNeeded(elementOrPath2D as Element);
	} else {
		ctx.drawFocusIfNeeded(elementOrPath2D as Path2D, element as Element);
	}
};


/**
 * Sets line dashes to current path
 * @param {Array} array line dash to set to the current path
 * @example
 * setLineDash([5, 15])
 */
export const setLineDash = (array: number[]) => {
	if(!Array.isArray(array)) {
		throw new Error('Array type expected. Got ' + typeof array);
	}

	ctx.setLineDash(array);
};

/**
 * Returns the ctx.getLineDash() function's value
 * @return {Array} An Array of numbers that specify distances to alternately draw a line and a gap (in coordinate space units).
 * If the number, when setting the elements, is odd, the elements of the array get copied and concatenated.
 * For example, setting the line dash to [5, 15, 25] will result in getting back [5, 15, 25, 5, 15, 25].
 * console.info(getLineDash())
 */
export const getLineDash = (): Array<any> => ctx.getLineDash();

/**
 * Specifies the alpha (transparency) value that is applied to shapes and images before they are drawn onto the canvas.
 * @param {number} globalAlpha A number between 0.0 (fully transparent) and 1.0 (fully opaque), inclusive. The default value is 1.0.
 * Values outside that range, including Infinity and NaN, will not be set, and globalAlpha will retain its previous value.
 * @example
 * globalAlpha(0.5)
 */
export const globalAlpha = (globalAlpha: number) => {
	ctx.globalAlpha = globalAlpha;
};

/**
 * Sets the type of compositing operation to apply when drawing new shapes.
 * @param {GlobalCompositeOperation} type a string identifying which of the compositing or blending mode operations to use.
 * @see https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/globalCompositeOperation for more details
 * @example
 * globalCompositeOperation('soft-light')
 */
export const globalCompositeOperation = (type: GlobalCompositeOperation) => {
	ctx.globalCompositeOperation = type;
}

/**
 * Sets the image smoothing quality
 * @param {ImageSmoothingQuality} quality smooth quality
 * @example
 * setSmoothingQuality('low')
 */
export const setSmoothingQuality = (quality: ImageSmoothingQuality) => {
	ctx.imageSmoothingQuality = quality;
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
export const isPointInPath = function(x: number | Path2D, y: number, fillRule: CanvasFillRule='nonzero'): boolean {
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
export const isPointInStroke = function(x: number | Path2D, y: number): boolean {
	return ctx.isPointInStroke(...(arguments as unknown as [number, number]));
};

/**
 * Retrieves the current transformation matrix being applied to the context.
 * @return {DOMMatrix} A DOMMatrix object.
 * @example
 * const transformMatrix = getTransform()
 */
export const getTransform = (): DOMMatrix => ctx.getTransform();

/**
 * Sets the line dash offset.
 * @param {number} value A float specifying the amount of the line dash offset. The default value is 0.0.
 * @example
 * lineDashOffset(1)
 */
export const lineDashOffset = (value: number=0.0) => {
	ctx.lineDashOffset = value;
};

/**
 * Determines the shape used to join two line segments where they meet.
 * This property has no effect wherever two connected segments have the same direction, because no joining area will be added in this case.
 * Degenerate segments with a length of zero (i.e., with all endpoints and control points at the exact same position) are also ignored.
 * @param {'round'|'bevel'|'miter'} type 'round', 'bevel' or 'miter'
 * @example
 * lineJoin('round')
 */
export const lineJoin = (type: 'round'|'bevel'|'miter') => {
	ctx.lineJoin = type;
};

/**
 * Returns a TextMetrics object that contains information about the measured text.
 * @param {string} text text string to measure
 * @return {TextMetrics} A TextMetrics object.
 * @example
 * const textLength = measureText('Hello world')
 */
export const measureText = (text: string): TextMetrics => ctx.measureText(text);

/**
 * Resets the current transform to the identity matrix.
 * @example
 * resetTransform()
 */
export const resetTransform = () => ctx.resetTransform();

/**
 * Sets the transformation matrix that will be used when rendering the pattern during a fill or stroke painting operation.
 * @param {DOMMatrix2DInit} transform transform matrix, or 6 numbers parameters
 * @example
 * setTransform(1, .2, .8, 1, 0, 0)
 */
export const setTransform = (...transform: [DOMMatrix2DInit?] | [number, number, number, number, number, number]) => ctx.setTransform(...(transform as [number, number, number, number, number, number]));


/**
 * Creates a pattern using the specified image and repetition. This method returns a CanvasPattern.
 * @param {CanvasImageSource} image A CanvasImageSource to be used as the pattern's image.
 * It can be any of the following:
 * 	- HTMLImageElement (<img>)
 * 	- SVGImageElement (<image>)
 * 	- HTMLVideoElement (<video>, by using the capture of the video)
 * 	- HTMLCanvasElement (<canvas>)
 * 	- ImageBitmap
 * 	- OffscreenCanvas
 * @param {'repeat'|'repeat-x'|'repeat-y'|'no-repeat'} repetition A DOMstring indicating how to repeat the pattern's image.
 * Possible values are:
 * 	- 'repeat' (both directions) (default)
 * 	- 'repeat-x' (horizontal only)
 * 	- 'repeat-y' (vertical only)
 * 	- 'no-repeat' (neither direction)
 * @example
 * const img = new Image();
 * img.src = 'my/image.png';
 * img.onload = () => {
 * 	const pattern = createPattern(img, 'repeat');
 * 	fill(pattern);
 * 	fillRect(0, 0, 300, 300);
 * };
 */
export const createPattern = (image: CanvasImageSource, repetition: 'repeat' | 'repeat-x' | 'repeat-y' | 'no-repeat'='repeat') => {
	return ctx.createPattern(image, repetition);
};

/**
 * creates a new, blank ImageData object with the specified dimensions.
 * All of the pixels in the new object are transparent black.
 * @param {number|ImageData} widthOrImageData The width to give the new ImageData object. A negative value flips the rectangle around the vertical axis.
 * if ImageData passed: An existing ImageData object from which to copy the width and height. The image itself is not copied.
 * @param {number} height The height to give the new ImageData object. A negative value flips the rectangle around the horizontal axis.
 * @return {ImageData} A new ImageData object with the specified width and height. The new object is filled with transparent black pixels.
 * @example
 * const imageData = createImageData(100, 50);
 * // ImageData { width: 100, height: 50, data: Uint8ClampedArray[20000] }
 */
export const createImageData = function(widthOrImageData: number | ImageData, height: number | null = null): ImageData {
	return ctx.createImageData(...(arguments as unknown as [number, number]));
};

/**
 * paints data from the given ImageData object onto the canvas.
 * If a dirty rectangle is provided, only the pixels from that rectangle are painted.
 * This method is not affected by the canvas transformation matrix.
 * @param {ImageData} imageData An ImageData object containing the array of pixel values.
 * @param {number} dx Horizontal position (x coordinate) at which to place the image data in the destination canvas.
 * @param {number} dy Vertical position (y coordinate) at which to place the image data in the destination canvas.
 * @param {number} dirtyX Horizontal position (x coordinate) of the top-left corner from which the image data will be extracted. Defaults to 0.
 * @param {number} dirtyY Vertical position (y coordinate) of the top-left corner from which the image data will be extracted. Defaults to 0.
 * @param {number} dirtyWidth Width of the rectangle to be painted. Defaults to the width of the image data.
 * @param {number} dirtyHeight Height of the rectangle to be painted. Defaults to the height of the image data.
 * @example
 * const imgData = getImageData(0, 0, width, height);
 * putImageData(imgData, 0, 0);
 */
export const putImageData = (imageData: ImageData, dx: number, dy: number, dirtyX: number | null = null, dirtyY: number | null = null, dirtyWidth: number | null = null, dirtyHeight: number | null = null) => {
	if(dirtyX === null) {
		ctx.putImageData(imageData, dx, dy);
	} else {
		ctx.putImageData(imageData, dx, dy, dirtyX, dirtyY!, dirtyWidth!, dirtyHeight!);
	}
}

/**
 * Returns an ImageData object representing the underlying pixel data for a specified portion of the canvas.
 * This method is not affected by the canvas's transformation matrix.
 * If the specified rectangle extends outside the bounds of the canvas, the pixels outside the canvas are transparent black in the returned ImageData object.
 * @param {number} sx The x-axis coordinate of the top-left corner of the rectangle from which the ImageData will be extracted.
 * @param {number} sy The y-axis coordinate of the top-left corner of the rectangle from which the ImageData will be extracted.
 * @param {number} sw The width of the rectangle from which the ImageData will be extracted. Positive values are to the right, and negative to the left.
 * @param {number} sh The height of the rectangle from which the ImageData will be extracted. Positive values are down, and negative are up.
 * @return {ImageData} An ImageData object containing the image data for the rectangle of the canvas specified.
 * The coordinates of the rectangle's top-left corner are (sx, sy), while the coordinates of the bottom corner are (sx + sw, sy + sh).
 * @example
 * const data = getImageData(60, 60, 200, 100);
 */
export const getImageData = (sx: number, sy: number, sw: number, sh: number): ImageData => ctx.getImageData(sx, sy, sw, sh);


/**
 * Provides different ways to draw an image onto the canvas.
 * @param {CanvasImageSource} image An element to draw into the context.
 * The specification permits any canvas image source (CanvasImageSource),
 * specifically, a CSSImageValue, an HTMLImageElement, an SVGImageElement, an HTMLVideoElement, an HTMLCanvasElement, an ImageBitmap, or an OffscreenCanvas.
 * @param {number} sx The x-axis coordinate of the top left corner of the sub-rectangle of the source image to draw into the destination context.
 * @param {number} sy The y-axis coordinate of the top left corner of the sub-rectangle of the source image to draw into the destination context.
 * @param {number} sWidth The width of the sub-rectangle of the source image to draw into the destination context.
 * If not specified, the entire rectangle from the coordinates specified by sx and sy to the bottom-right corner of the image is used.
 * @param {number} sHeight The height of the sub-rectangle of the source image to draw into the destination context.
 * @param {number} dx The x-axis coordinate in the destination canvas at which to place the top-left corner of the source image.
 * @param {number} dy The y-axis coordinate in the destination canvas at which to place the top-left corner of the source image.
 * @param {number} dWidth The width to draw the image in the destination canvas. This allows scaling of the drawn image. If not specified, the image is not scaled in width when drawn.
 * @param {number} dHeight The height to draw the image in the destination canvas. This allows scaling of the drawn image. If not specified, the image is not scaled in height when drawn.
 * @example
 * const image = document.getElementById('source');
 * image.addEventListener('load', e => {
 * 	drawImage(image, 33, 71, 104, 124, 21, 20, 87, 104);
 * });
 */
export const drawImage = (image: CanvasImageSource, sx: number, sy: number, sWidth: number | null = null, sHeight: number | null = null, dx: number | null = null, dy: number | null = null, dWidth: number | null = null, dHeight: number | null = null) => {
	if(sWidth === null) {
		ctx.drawImage(image, sx, sy);
	} else if(dx === null) {
		ctx.drawImage(image, sx, sy, sWidth, sHeight!);
	} else {
		ctx.drawImage(image, sx, sy, sWidth, sHeight!, dx, dy!, dWidth!, dHeight!);
	}
};




/** MATHEMATICAL FUNCTIONS SECTION */



/**
 * Convert from degrees to radians
 * @param {number} deg degree value
 * @example
 * radian(45)
 */
export const radian = (deg: number) => deg * (PI / 180);

/**
 * Convert from radians to degrees
 * @param {number} rad radian value
 * @example
 * degree(0.3)
 */
export const degree = (rad: number) => rad * (180 / PI);

/**
 * Convert an angle to a vector (class instance) (2d vector)
 * @param {number} angle angle in degree
 * @example
 * const v = angleToVector(45); // Vector{x: 0.52, y: 0.85}
 */
export const angleToVector = (angle: number) => {
	const r = radian(angle);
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

    if(vec.y > 0)
        angle *= -1;

    return degree(angle);
}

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

	if(magProduct === 0) {
		return 0;
	}

	const cosO = clamp(-1, ab / magProduct, 1);
	const O = acos(cosO);

	return O;
}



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
	return sqrt(x*x + y*y + z*z);
};

/**
 * Returns a new vector, the magnitude of the two given.
 * @param {Vector} a first point
 * @param {Vector} b second point
 * @returns {Vector} The resulting magnitude vector
 */
export const mag = (a: Vector, b: Vector): Vector => new Vector(b.x - a.x, b.y - a.y);

/**
 * range mapping of a value
 * @param {number[]|number} val value - can be either an array or a number
 * @param {number} start1 start of the current interval
 * @param {number} end1 end of the current interval
 * @param {number} start2 start of the new interval
 * @param {number} end2 end of the new interval
 * @example
 * // converts 0 from interval [-1, 1] to interval [0, 255]
 * console.info(map(0, -1, 1, 0, 255)); // 127.5
 *
 * // can be used for an entire array
 * console.info(map([-0.7, -0.35, 0, 0.1, 0.2, 0.5, 1], -1, 1, 0, 255));
 * // Array(7) [ 38.25000000000001, 82.875, 127.5, 140.25, 153, 191.25, 255 ]
 */
export const map = (arrayOrValue: number | number[], start1: number, end1: number, start2: number, end2: number) => {
	const m = (val: number): number => (val - start1) * (end2 - start2) / (end1 - start1) + start2;

	if(typeof arrayOrValue === 'number') {
		return m(arrayOrValue);
	}

	return arrayOrValue.map((val) => m(val));
};

/**
 * Returns the power of the value (default power: 2)
 * @param {number} n value
 * @param {number} p power
 * @example
 * const powerOfTwo = pow(2); // 4
 * const powerOf3By3 = pow(3, 3); // 27
 */
export const pow = (n: number, p: number = 2) => Math.pow(n, p);

/**
 * Returns the absolute value of the given one
 * @param {number} n value
 * @example
 * abs(-1); // 1
 * abs(1); // 1
 */
export const abs = (n: number) => (n >= 0) ? n : -n;

/**
 * Returns the sqrt of the given value
 * @param {number} n value
 * @example
 * sqrt(16); // 4
 */
export const sqrt = (n: number) => Math.sqrt(n);

/**
 * Returns the minimum of given values
 * @param  {...number} values value(s)
 * @example
 * min(0, 1, 2, 3, -1); // -1
 */
export const min = (...values: number[]) => Math.min(...values);

/**
 * Returns the maximum of given values
 * @param  {...number} values value(s)
 * @example
 * max(0, 1, 2, 3, -1); // 3
 */
export const max = (...values: number[]) => Math.max(...values);

/**
 * Clamps the value b between a and c and returns it.
 * @param {number} a The bottom value of the interval
 * @param {number} b The value to clamp between a and c
 * @param {number} c The top value of the interval
 * @returns {number} The clamped value
 * @example
 * clamp(0, -1, 1); // 0
 * clamp(0, 2, 1); // 1
 * clamp(0, 50, 100); // 50
 */
export const clamp = (a: number, b: number, c: number): number => max(a, min(b, c));

/**
 * Returns the rounded value of the given one
 * @param {number} n value
 * @example
 * round(3.1); // 3
 * round(3.5); // 4
 */
export const round = (n: number) => Math.round(n);

/**
 * Returns the floored value of the given one
 * @param {number} n value
 * @example
 * floor(3.1); // 3
 * floor(3.9); // 3
 * floor(-3.1); // -4
 */
export const floor = (n: number) => Math.floor(n);

/**
 * Returns the ceiled value of the given one
 * @param {number} n value
 * @example
 * ceil(3.1); // 4
 * ceil(3.9); // 4
 * ceil(-3.1); // 3
 */
export const ceil = (n: number) => Math.ceil(n);

/**
 * Returns the trunced value of the given one
 * @param {number} n value
 * @example
 * trunc(3.1); // 3
 * trunc(3.9); // 3
 * trunc(-3.1); // 3
 */
export const trunc = (n: number) => Math.trunc(n);


/**
 * Returns a random integer in a given interval. If 1 argument given, minimum is set to 0.<br>
 * If no argument is given, then just returns a floating value between 0 and 1.
 * @param {number} min minimal value
 * @param {number} max maximal value
 * @example
 * random(100); // a random int between 0 and 100
 * random(20, 25); // a random int between 20 and 25
 * random(-25); // a random between -25 and 0
 * random(); // a random float between 0 and 1
 */
export const random = (iMin: number | null = null, iMax = 0): number => iMin===null? Math.random() : floor(random() * (max(iMin, iMax) - min(iMin, iMax) + 1)) + min(iMin, iMax);


/**
 * Returns the sinus of a number
 * @param {number} x A number
 * @example
 * sin(3); // 0.1411
 */
export const sin = (x: number) => Math.sin(x);


/**
 * Returns the cosinus of a number
 * @param {number} x A number
 * @example
 * cos(3); // -0.9899
 */
export const cos = (x: number) => Math.cos(x);


/**
 * Returns the tangent of a number
 * @param {number} x A number
 * @example
 * tan(3); // -0.1425
 */
export const tan = (x: number) => Math.tan(x);


/**
 * Returns the asinus of a number
 * @param {number} x A number
 * @example
 * asin(-2); // NaN
 * asin(-1); // -1.5707
 * asin(0); // 0
 * asin(0.5); // 0.5235
 */
export const asin = (x: number) => Math.asin(x);


/**
 * Returns the acosinus of a number
 * @param {number} x A number
 * @example
 * acos(2); // NaN
 * acos(0.8); // 0.64350
 */
export const acos = (x: number) => Math.acos(x);


/**
 * Returns the atangent of a number
 * @param {number} x A number
 * @example
 * atan(1.6); // 1.03
 * atan(0.8); // 0.674740
 */
export const atan = (x: number) => Math.atan(x);


/**
 * Returns the atan2 of a number
 * @param {number} x A number
 * @param {number} x A number
 * @example
 *
 */
export const atan2 = (x: number, y: number) => Math.atan2(y, x);


/**
 * Returns the sinh of a number
 * @param {number} x A number
 * @example
 *
 */
export const sinh = (x: number) => Math.sinh(x);

/**
 * Returns the cosh of a number
 * @param {number} x A number
 * @example
 *
 */
export const cosh = (x: number) => Math.cosh(x);


/**
 * Returns the exponential of e^x, where x is the argument, and e is Euler's number
 * @param {number} x A number
 * @example
 * exp(0); // 1
 * exp(1); // 2.71828
 */
export const exp = (x: number) => Math.exp(x);


/**
 * Returns the logarithm of a number
 * @param {number} x A number
 * @example
 * log(0); // -Infinity
 * log(1); // 0
 * log(2); // 0.69314
 */
export const log = (x: number) => Math.log(x);


/**
 * Returns the base 10 logarithm of a number
 * @param {number} x x value to return its log10
 * @example
 * log10(0); // -Infinity
 * log10(1); // 0
 * log10(2); // 0.3010
 */
export const log10 = (x: number) => Math.log10(x);

/**
 * Returns the sum of all values in a list
 * @param  {...number} values all values of a list
 * @example
 * sum(1, 2, 3); // 1+2+3 = 6
 */
export const sum = (...values: number[]) => values.reduce((a, b) => a + b, 0);

/**
 * Returns the mean of the values in a list
 * @param  {...number} values all values of a list
 * @example
 * mean(1, 2, 3); // 2
 */
export const mean = (...values: number[]) => sum(...values) / values.length;

/**
 * Returns the median of the values in a list
 * @param  {...number} values all values of a list
 * @example
 * median(1, 2, 3);
 */
export const median = (...values: number[]) => {
	if(values.length === 0)
		return 0;

	values.sort((a, b) => a - b);

	const half = floor(values.length / 2);

	if(values.length % 2)
		return values[half]!;

	return (values[half - 1]! + values[half]!) / 2.0;
};

/**
 * Returns the mode of the values in a list
 * @param  {...number} values all values of a list
 * @example
 * mode(1, 2, 3)
 */
export const mode = (...values: number[]) => values.reduce<number | null>((a, b, i, arr) => (arr.filter(v => v === a).length >= arr.filter(v => v === b).length ? a : b), null);

/**
 * Returns the variance of the values in a list
 * @param  {...number} values all values of a list
 * @example
 * variance(1, 2, 3)
 */
export const variance = (...values: number[]) => {
	if(values.length === 0) {
		return 0;
	}

	// population variance, mean computed once : O(n)
	const m = mean(...values);

	return values.reduce((a, b) => a + pow(b - m), 0) / values.length;
};

/**
 * Returns the standard deviation of the values in a list
 * @param  {...number} values all values of a list
 * @example
 * std(1, 2, 3)
 */
export const std = (...values: number[]) => sqrt(variance(...values));






//////////////////////////
// EASING FUNCTIONS
// https://spicyyoghurt.com/tools/easing-functions
/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeLinear = (t: number, b: number, c: number, d: number): number => c * t / d + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInQuad = (t: number, b: number, c: number, d: number): number => c * (t /= d) * t + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutQuad = (t: number, b: number, c: number, d: number): number => -c * (t /= d) * (t - 2) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutQuad = (t: number, b: number, c: number, d: number): number => ((t /= d / 2) < 1) ? c / 2 * t * t + b : -c / 2 * ((--t) * (t - 2) - 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInSine = (t: number, b: number, c: number, d: number): number => -c * cos(t / d * (PI / 2)) + c + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutSine = (t: number, b: number, c: number, d: number): number => c * sin(t / d * (PI / 2)) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutSine = (t: number, b: number, c: number, d: number): number => -c / 2 * (cos(PI * t / d) - 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInExpo = (t: number, b: number, c: number, d: number): number => (t === 0) ? b : c * pow(2, 10 * (t / d - 1)) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutExpo = (t: number, b: number, c: number, d: number): number => (t === d) ? b + c : c * (-pow(2, -10 * t / d) + 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutExpo = (t: number, b: number, c: number, d: number): number => (t === 0) ? b :
	(t === d)
		? b + c
		: ((t /= d / 2) < 1)
			? c / 2 * pow(2, 10 * (t - 1)) + b
			: c / 2 * (-pow(2, -10 * --t) + 2) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInCirc = (t: number, b: number, c: number, d: number): number => -c * (sqrt(1 - (t /= d) * t) - 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutCirc = (t: number, b: number, c: number, d: number): number => c * sqrt(1 - (t = t / d - 1) * t) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutCirc = (t: number, b: number, c: number, d: number): number => ((t /= d / 2) < 1) ? -c / 2 * (sqrt(1 - t * t) - 1) + b : c / 2 * (sqrt(1 - (t -= 2) * t) + 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInCubic = (t: number, b: number, c: number, d: number): number => c * (t /= d) * t * t + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutCubic = (t: number, b: number, c: number, d: number): number => c * ((t = t / d - 1) * t * t + 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutCubic = (t: number, b: number, c: number, d: number): number => ((t /= d / 2) < 1) ? c / 2 * t * t * t + b : c / 2 * ((t -= 2) * t * t + 2) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInQuart = (t: number, b: number, c: number, d: number): number => c * (t /= d) * t * t * t + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutQuart = (t: number, b: number, c: number, d: number): number => -c * ((t = t / d - 1) * t * t * t - 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutQuart = (t: number, b: number, c: number, d: number): number => ((t /= d / 2) < 1) ? c / 2 * t * t * t * t + b : -c / 2 * ((t -= 2) * t * t * t - 2) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInQuint = (t: number, b: number, c: number, d: number): number => c * (t /= d) * t * t * t * t + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutQuint = (t: number, b: number, c: number, d: number): number => c * ((t = t / d - 1) * t * t * t * t + 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutQuint = (t: number, b: number, c: number, d: number): number => ((t /= d / 2) < 1) ? c / 2 * t * t * t * t * t + b : c / 2 * ((t -= 2) * t * t * t * t + 2) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInBack = (t: number, b: number, c: number, d: number): number => c * (t /= d) * t * (2.7 * t - 1.7) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutBack = (t: number, b: number, c: number, d: number): number => c * ((t = t / d - 1) * t * (2.7 * t + 1.7) + 1) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutBack = (t: number, b: number, c: number, d: number): number => ((t /= d / 2) < 1) ? c / 2 * (t * t * (3.5925 * t - 1.7)) + b : c / 2 * ((t -= 2) * t * (3.5925 * t + 1.7) + 2) + b;

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInElastic = (t: number, b: number, c: number, d: number): number => NOX_PV.easeElastic('in', t, b, c, d);

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeOutElastic = (t: number, b: number, c: number, d: number): number => NOX_PV.easeElastic('out', t, b, c, d);

/**
 * Returns the coordinate of a point on time t, on a trajectory from b to b+c, with a duration of d.
 * @param {number} t Time passed during the beginning of the animation
 * @param {number} b Beginning - starting point of the animation - Usually static
 * @param {number} c The amount of change during the animation - Usually static
 * @param {number} d The duration of the animation - Usually static
 * @returns {number} The new position's value
 */
export const easeInOutElastic = (t: number, b: number, c: number, d: number): number => NOX_PV.easeElastic('inout', t, b, c, d);

/**
 *
 * @param {number|Vector} v The source value to move to the given target. It can be a number or a Vector.
 * @param {number|Vector} t The target coordinate. If v is a number, the target is a number, otherwise it's a Vector.
 * @param {number} p The percentage of offset to move the value forword
 * @example
 * let x = 0;
 * let target = 100;
 *
 * function update() {
 *     x = lerp(x, target, 0.2);
 * }
 *
 * // or
 *
 * let position = new Vector(0, 0);
 * let target = new Vector(100, 200);
 *
 * function update() {
 *     // even if it returns the vector
 *     // it modifies it by reference.
 *     lerp(position, target, 0.2);
 * }
 */
export const lerp = (v: number | Vector, t: number | Vector, p: number) => {
	if(v instanceof Vector && t instanceof Vector) {
		v.x = lerp(v.x, t.x, p) as number;
		v.y = lerp(v.y, t.y, p) as number;
		return v;
	}
	else if(typeof v === 'number' && typeof t === 'number') {
		return v + (t - v) * p;
	}

	return 0;
};

/**
 * Sets the frame rate of the canvas - only positive number allowed
 * @param {number} f frame rate
 * @example
 * frameRate(60)
 */
export const frameRate = (f: number) => { if(f >= 0) NOX_PV.interval = 1000 / f; };




/**
 * Returns last swipe direction
 * @return {'left'|'right'|'up'|'down'} the last swipe direction.
 * @example
 * const lastSwipe = getSwipe();
 */
export const getSwipe = (): 'left' | 'right' | 'up' | 'down' | null => NOX_PV.lastSwipe;

/**
 * Returns the number of seconds passed since the script started to run.
 * @returns {number}
 */
export const getSecondsPassed = (): number => NOX_PV.timer.asSeconds();

/**
 * Returns the number of milliseconds passed since the script started to run.
 * @returns {number}
 */
export const getMSPassed = (): number => NOX_PV.timer.asMilliseconds();




// key events

/**
 * Returns either the key is currently down or not
 * @param {number} key the key code
 * @return {boolean}
 * @example
 * if(isKeyDown(keyQ)) {
 * 	// ... do stuff
 * }
 */
export const isKeyDown = (key: string): boolean | undefined => NOX_PV.keys[key];

/**
 * Returns either the key is currently up or not (not down)
 * @param {number} key the key code
 * @return {boolean}
 * @example
 * if(isKeyUp(keyQ)) {
 * 	// ... do stuff
 * }
 */
export const isKeyUp = (key: string): boolean => !NOX_PV.keys[key];



/**
 * Returns the mouse's direction.
 * If mouse is not moving, returns null.
 * @return {{x: number, y: number}|'TOP_LEFT'|'UP'|'TOP_RIGHT'|'LEFT'|'RIGHT'|'BOTTOM_LEFT'|'DOWN'|'BOTTOM_RIGHT'|null} mouse's direction.
 * @example
 * if(mouseDir() === 'RIGHT') {
 * 	// ... do stuff
 * }
 */
export const mouseDir = (): { x: number; y: number; } | 'TOP_LEFT' | 'UP' | 'TOP_RIGHT' | 'LEFT' | 'RIGHT' | 'BOTTOM_LEFT' | 'DOWN' | 'BOTTOM_RIGHT' | null =>
	NOX_PV.isPointerLocked ?
		mouseDirection
		:
		(mouseX > NOX_PV.oldMouseX && mouseY > NOX_PV.oldMouseY) 	? 'BOTTOM_RIGHT' :
		(mouseX > NOX_PV.oldMouseX && mouseY < NOX_PV.oldMouseY) 	? 'TOP_RIGHT' :
		(mouseX < NOX_PV.oldMouseX && mouseY < NOX_PV.oldMouseY) 	? 'TOP_LEFT' :
		(mouseX < NOX_PV.oldMouseX && mouseY > NOX_PV.oldMouseY) 	? 'BOTTOM_LEFT' :
		(mouseX > NOX_PV.oldMouseX && mouseY === NOX_PV.oldMouseY) 	? 'RIGHT' :
		(mouseX === NOX_PV.oldMouseX && mouseY > NOX_PV.oldMouseY) 	? 'DOWN' :
		(mouseX === NOX_PV.oldMouseX && mouseY < NOX_PV.oldMouseY) 	? 'UP' :
		(mouseX < NOX_PV.oldMouseX && mouseY === NOX_PV.oldMouseY) 	? 'LEFT' :
		null;



/**
 * Resizes the canvas, affecting context too.
 * @param {number} newWidth canvas width
 * @param {number} newHeight canvas height
 */
export const setCanvasSize = (newWidth: number, newHeight: number) => {
	if(canvas && ctx) {
		const PIXEL_RATIO = window.devicePixelRatio || 1;

		canvas.style.width = newWidth + 'px';
		canvas.style.height = newHeight + 'px';

		canvas.width = newWidth * PIXEL_RATIO;
		canvas.height = newHeight * PIXEL_RATIO;

		// resizing the canvas resets its context : restore the HiDPI transform
		ctx.setTransform(PIXEL_RATIO, 0, 0, PIXEL_RATIO, 0, 0);
		ctx.fontKerning = 'normal';

		width = newWidth;
		height = newHeight;

		camera.size.set(width, height);
	}

	else {
		console.warn('No canvas created yet, so cannot apply changes for its size.');
	}
};

/**
 * Either enables or disables the automatic canvas resizing.
 * @param {boolean} enable Either it has to enable or not this feature.
 * @param {boolean} onceDone Either it has to resize when the user stopped resize the page or at any resize moment.
 */
export const setAutoResize = (enable: boolean, onceDone: boolean=true) => {
	NOX_PV.autoResize = enable? (onceDone? 2 : 1) : 0;
};










/**
 * Creates a new canvas. If already created, then remove the current one and create another canvas
 * @param {number} w width of the canvas
 * @param {number} h height of the canvas
 * @param {Color} bg canvas background color
 * @param {boolean} requestPointerLock request or not the pointer lock
 * @param {HTMLElement} container the html element the canvas will be in. Default is document.body
 * @return {HTMLCanvasElement} created canvas. this created canvas is stored in a global variable named 'canvas'
 * and its context named 'ctx'
 * @example
 * createCanvas(); // fullscreen canvas
 * createCanvas(500, 250); // 500x250 canvas size
 * createCanvas(MIN_DOC_SIZE, MIN_DOC_SIZE); // create a square canvas, depending on screen's size
 * createCanvas(200, 200, '#fff'); // create 200x200 canvas with white background
 * createCanvas(200, 200, 0, true); // create 200x200 canvas with black background, and enable requestPointerLock feature
 */
export const createCanvas = (w: number | null = null, h: number | null = null, bg: Color='#000', requestPointerLock: boolean=false, container: HTMLElement=document.body): HTMLCanvasElement | undefined => {
	if(!('inSetup' in NOX_PV)) {
		console.warn('[Warning] createCanvas : usable only inside the setup() function.');
		return;
	}

	if(!container) {
		console.warn('Canvas container is null. Aborting canvas creation.');
		return;
	}

	if(w == null && h == null) {
		if(container === document.body) {
			w = documentWidth();
			h = documentHeight();
		}
		else {
			w = container.clientWidth;
			h = container.clientHeight;
		}
	}

	if(w! <= 0 || h! <= 0) {
		console.warn('Canvas size must be higher than 0');
		return;
	}

	// if canvas already created, then remove it and recreate it
	if(canvas != null) {
		canvas.remove();
		canvas = null!;
		ctx = null!;
	}

	const PIXEL_RATIO = window.devicePixelRatio || 1;

	canvas = document.createElement('canvas');

	width = w!;
	height = h!;

	canvas.width = width * PIXEL_RATIO;
	canvas.height = height * PIXEL_RATIO;
	canvas.style.width = width + 'px';
	canvas.style.height = height + 'px';

	canvas.id = 'nox-canvas';
	canvas.style.background = NOX_PV.colorTreatment(bg) as string;

	camera.size.set(width, height);

	container.appendChild(canvas);

	if(requestPointerLock) {
		document.addEventListener('pointerlockchange', () => {
			if(!document.pointerLockElement || document.pointerLockElement.id != 'nox-canvas') {
				NOX_PV.isPointerLocked = false;
			}
		}, false);

		canvas.addEventListener('click', () => {
			if(!NOX_PV.isPointerLocked) {
				NOX_PV.isPointerLocked = true;
				canvas.requestPointerLock();
			}
		});
	}

	ctx = canvas.getContext('2d')!;

	ctx.setTransform(PIXEL_RATIO, 0, 0, PIXEL_RATIO, 0, 0);
	ctx.fontKerning = 'normal';

	return canvas;
};





/**
 * Shows cyan guidelines that are following the mouse on the canvas, telling the pixels x,y
 * It's mostly a dev feature
 * @param {boolean} bool either it shows or not
 * @example
 * showGuideLines(true)
 */
export const showGuideLines = (bool: boolean) => {
	NOX_PV.bGuideLines = `${bool}` === 'true';
};







/**
 * Sets the condition on when the draw function has to be executed (pause it if not)
 * @param {Function} condition condition in function
 * @example
 * setDrawCondition(() => x < 10);
 */
export const setDrawCondition = (condition: (() => boolean) | null = null) => {
	if(condition) {
		NOX_PV.drawCond = condition;
	}
};







/**
 * The draw loop. If drawCond returns true, then executes the draw function of the user that uses the library.
 * Manages the frame rate.
 * Show guide lines if enabled.
 * Clear then draw canvas if the draw() function has been created and if the drawCond() returns true.
 * Manages entities and camera.
 * Do not Call it.
 */
export const drawLoop = () => {
	if(NOX_PV.hasErrorThrown)
		return;

	if(NOX_PV.loop === true)
		requestAnimationFrame(drawLoop);

	// Perfs
	const t0 = performance.now();

	if(NOX_PV.logPerfs && NOX_PV.drawLoopInfo.it === 0) {
		NOX_PV.drawLoopInfo.start = t0;
	}
	//

	// FPS
	NOX_PV.now = Date.now();
	NOX_PV.delta = NOX_PV.now - NOX_PV.then;


	// Camera
    if(camera.following) {
        camera.position.set(camera.followPoint!.x, camera.followPoint!.y);
    }

    else if(camera.moving) {
		if(camera.moveType in NOX_PV.easeFuncMap! === false) {
			throw new Error('[ERROR] drawLoop : Invalid easing function for camera move (' + camera.moveType + ')');
		}

        const m = NOX_PV.camera.move!;
		const f = NOX_PV.easeFuncMap![camera.moveType]!;

        const t = m.start.asMilliseconds();
        const x = f(t, m.from.x, m.length.x, m.duration);
        const y = f(t, m.from.y, m.length.y, m.duration);

        if(t >= m.duration) {
            camera.position.set(m.from.x + m.length.x, m.from.y + m.length.y);
            NOX_PV.camera.move = null;
        }
        else
            camera.position.set(x, y);
    }
	//

	mouseWorldPos
		.set(mouseX, mouseY)
		.add(camera.x, camera.y);

	// UPDATE
	for(const module of NOX_PV.updateModules)
		module.update(NOX_PV.delta);

	NOX_PV.updateFunc(NOX_PV.delta); // user update function
	//

	// Perfs
	if(NOX_PV.logPerfs)
		NOX_PV.drawLoopInfo.t1 += performance.now() - t0;

	// FPS -> Draw
	if(NOX_PV.delta > NOX_PV.interval) {
		NOX_PV.then = NOX_PV.now - (NOX_PV.delta % NOX_PV.interval);

		if(NOX_PV.then - NOX_PV.firstThen > 99999) {
			NOX_PV.firstThen = NOX_PV.now;
			NOX_PV.then = NOX_PV.firstThen;
			NOX_PV.counter = 0;
		}

		NOX_PV.time_el = ((NOX_PV.then - NOX_PV.firstThen) / 1000) || 1;

		NOX_PV.counter++;

		fps = round(NOX_PV.counter / NOX_PV.time_el);

		// if canvas created & drawCond returns true
		if(ctx && NOX_PV.drawCond()) {
			const t = performance.now();

			push();
				clearRect(0, 0, width, height); // clear the canvas

				push();

				translate(camera.size.x/2, camera.size.y/2);
				rotate(camera.rotation);
				scale(camera.zoom);
				translate(-camera.size.x/2 - camera.x, -camera.size.y/2 - camera.y);

				// draw extra before the basic drawing
				for(const module of NOX_PV.renderingModules) {
					module.render();
				}

				// user draw function
				NOX_PV.drawFunc();

				pop();

				NOX_PV.drawHUDFunc();

				for(const module of NOX_PV.hudModules)
					module.hud();

				// if guidelines enabled
				if(NOX_PV.bGuideLines) {
					push();
						fill('#46eaea');
						stroke('#46eaea');
						ctx.font = '12px Consolas';
						ctx.textAlign = 'left';
						strokeWeight(1);
						line(0, mouseY, width, mouseY);
						line(mouseX, 0, mouseX, height);

						const sText = `screen : ${floor(mouseX)}, ${floor(mouseY)}\nworld  : ${floor(mouseWorldPos.x)}, ${floor(mouseWorldPos.y)}`;
						const textDim = measureText(sText);

						const textX = (mouseX > width / 2)? mouseX - textDim.width / 2 - 8:  mouseX + 8;
						const textY = (mouseY > height / 2)? mouseY - 20 : mouseY + 25;

						text(sText, textX, textY);
					pop();
				}
			pop();

			// Perfs
			NOX_PV.drawLoopInfo.t2 += performance.now() - t;
		}
	}

	// Perfs
	if(NOX_PV.logPerfs) {
		NOX_PV.drawLoopInfo.it = (NOX_PV.drawLoopInfo.it + 1) % NOX_PV.drawLoopInfo.freq;

		if(NOX_PV.drawLoopInfo.it === 0) {
			NOX_PV.drawLoopInfo.t1 /= NOX_PV.drawLoopInfo.freq;
			NOX_PV.drawLoopInfo.t2 /= NOX_PV.drawLoopInfo.freq;

			const t1 = floor(NOX_PV.drawLoopInfo.t1 * 100) / 100;
			const t2 = floor(NOX_PV.drawLoopInfo.t2 * 100) / 100;
			const t3 = floor((t1 + t2) * 100) / 100;

			NOX_PV.drawLoopInfo.t1 = 0;
			NOX_PV.drawLoopInfo.t2 = 0;

			const data = {
				update: { ms: t1 },
				draw: { ms: t2 },
				total: { ms: t3 },
			};

			console.table(data);
		}
	}
};





/**
 * Disables draw loop. Draw only once.
 * @example
 * noLoop();
 */
export const noLoop = () => {
	NOX_PV.loop = false;
};


/**
 * Enables image's smoothing.
 * Context needs to exist
 * @example
 * enableSmoothing();
 */
export const enableSmoothing = () => {
	if(ctx) ctx.imageSmoothingEnabled = true;
}

/**
 * Disables image's smoothing.
 * Context needs to exist.
 * @example
 * disableSmoothing();
 */
export const disableSmoothing = () => {
	if(ctx) ctx.imageSmoothingEnabled = false;
}



/**
 * Loads an 1D array (imageData) for each pixels of the canvas.
 * Enable variable named 'pixels' which are the data of loaded pixels.
 * Each pixel has 4 values, rgba.
 * So pixels[0], pixels[1], pixels[2] and pixels[3] are the value of the first pixel.
 * @example
 * loadPixels();
 * pixels[0] = 255; // first pixel is now red
 */
export const loadPixels = () => {
	if(ctx instanceof CanvasRenderingContext2D && canvas instanceof HTMLCanvasElement) {
		NOX_PV.pixels = ctx.createImageData(canvas.width, canvas.height);
		pixels = NOX_PV.pixels.data;

		for(let i=0; i < width * height; i++) {
			pixels![i * 4 + 3] = 255; // enable max opacity (to see each pixels)
		}
	}

	else {
		console.warn('Can\'t load canvas\'s pixels : no existing context found.');
	}
};

/**
 * Sends the array of pixels to the canvas.
 * Directly draws on the canvas.
 * Isn't affacted by other canvas's functions like fill() or stroke()
 * @example
 * updatePixels();
 */
export const updatePixels = () => {
	if(typeof pixels !== 'undefined' && ctx instanceof CanvasRenderingContext2D) {
		ctx.putImageData(NOX_PV.pixels!, 0, 0);
	}
};








/**
 * Perlin Noise function.
 *
 * Code from : http://pub.phyks.me/sdz/sdz/bruit-de-perlin.html
 *
 * Returns the perlin noise value between 0 and 1 for a given point (x,y)
 *
 * Lazily generates the perlin seed if not existing.
 *
 * It's the perlin noise of the page, so seed will always be the same.
 *
 * To have multiple custom Perlin noise arrays, create PerlinNoise class instance instead.
 * @param {number} x X-axis point coordinate
 * @param {number} y Y-axis point coordinate
 * @return {number} floating point between 0 and 1
 * @example
 * const value = perlin(0, 0); // value between -1 and 1.
 */
export const perlin = (x: number, y: number=0): number => {
	// create seed if never used perlin noise previously
	if(!NOX_PV.perlin.seed || NOX_PV.perlin.seed.length === 0) {
		NOX_PV.perlin.seed = NOX_PV.perlin.generateSeed();
	}

	return NOX_PV.perlin.get(x, y);
};

/**
 * Sets the level of details for the Perlin noise function.
 *
 * Default is 10. If given argument isn't a number, does nothing.
 * @param {number} detailLevel level of detail for Perlin noise function
 * @example
 * noiseDetails(200);
 */
export const noiseDetails = (detailLevel: number) => {
	if(typeof detailLevel === 'number') {
		NOX_PV.perlin.lod = detailLevel;
	}
};


/**
 * Generates a random UUID
 * @returns {string} the generated UUID
 * @see https://stackoverflow.com/questions/105034/how-to-create-a-guid-uuid#answer-21963136
 */
export const generateUUID = (): string => {
	const d0 = Math.random() * 0xffffffff | 0;
	const d1 = Math.random() * 0xffffffff | 0;
	const d2 = Math.random() * 0xffffffff | 0;
	const d3 = Math.random() * 0xffffffff | 0;
	return NOX_PV.lut[d0 & 0xff]! + NOX_PV.lut[d0 >> 8 & 0xff]! + NOX_PV.lut[d0 >> 16 & 0xff]! + NOX_PV.lut[d0 >> 24 & 0xff]! + '-' +
		NOX_PV.lut[d1 & 0xff]! + NOX_PV.lut[d1 >> 8 & 0xff]! + '-' + NOX_PV.lut[d1 >> 16 & 0x0f | 0x40]! + NOX_PV.lut[d1 >> 24 & 0xff]! + '-' +
		NOX_PV.lut[d2 & 0x3f | 0x80]! + NOX_PV.lut[d2 >> 8 & 0xff]! + '-' + NOX_PV.lut[d2 >> 16 & 0xff]! + NOX_PV.lut[d2 >> 24 & 0xff]! +
		NOX_PV.lut[d3 & 0xff]! + NOX_PV.lut[d3 >> 8 & 0xff]! + NOX_PV.lut[d3 >> 16 & 0xff]! + NOX_PV.lut[d3 >> 24 & 0xff]!;
};



// CLASSES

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
	constructor(r: number, g: number | null = null, b: number | null = null, a: number=255) {
		// alpha is set below through the setter
		this.color = { r: 0, g: 0, b: 0 } as RGB["color"];

		if(r === undefined) {
			r = 0;
		}

		if(g !== null && b === null) {
			a = g;
			g = b = r;
		}

		// only one argument given: 3 are same (do grey)
		if(g === null) {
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
		if(val < 0 || val > 255) {
			throw new Error(`Color interval [0 - 255] no repespected (${val} given)`);
		}

		return val;
	}

	// getters (red, green, blue, alpha)
	/**
	 * Returns the red value of the color
	 * @return {number} red value
	 */
	get r(): number { return this.color.r; }

	/**
	 * Returns the green value of the color
	 * @return {number} green value
	 */
	get g(): number { return this.color.g; }

	/**
	 * Returns the blue value of the color
	 * @return {number} blue value
	 */
	get b(): number { return this.color.b; }

	/**
	 * Returns the alpha value of the color
	 * @return {number} alpha value
	 */
	get a(): number { return this.color.a; }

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
		if(a !== null) this.a = a;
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
		return `rgb${this.a != 255 ? 'a' : ''}(${this.r}, ${this.g}, ${this.b}${this.a != 255 ? `, ${round(this.a / 255 * 10) / 10}` : ''})`;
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
		let r = Math.round(this.r).toString(16).padStart(2, '0');
		let g = Math.round(this.g).toString(16).padStart(2, '0');
		let b = Math.round(this.b).toString(16).padStart(2, '0');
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

		let h!: number, s: number, l = (imax + imin) / 2;

		if(imax === imin) {
			h = s = 0;
		}

		else {
			const d = imax - imin;
			s = (l > 0.5) ? d / (2 - imax - imin) : d / (imax + imin);

			switch (imax) {
				case r: h = (g - b) / d + (g < b ? 6 : 0); break;
				case g: h = (b - r) / d + 2; break;
				case b: h = (r - g) / d + 4; break;
			}

			h *= 60;
		}

		return new HSL(h, s, l);
	}

}

export class HEX {
	color: { int: number; str: string; };
	/**
	 * Creates Hexadecimal color
	 * @param {string|number} HexaColor Hexadecimal number or string (3 or 6 chars accepted only)
	 */
	constructor(hexaColor: string | number) {
		this.color = {
			int: 0x000000,
			str: '#000000'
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
	toString(): string { return this.color.str; }

	/**
	 * Returns the int value of the color
	 * @return {number} color value as int
	 */
	intVal(): number { return this.color.int; }

	/**
	 * Sets the new value of the color
	 * @param {string|number} hexaColor A string or a number as hexadecimal form
	 * @return {HEX} Returns itself
	 * @example
	 * const color = new HEX('#fff'); // white
	 * color.set('#f00'); // red
	 */
	set(hexaColor: string | number): HEX {
		if(typeof hexaColor === 'number') {
			this.color.int = hexaColor;
			this.color.str = '#' + hexaColor.toString(16).padStart(6, '0');
		}

		else if(typeof hexaColor === 'string' && /^#?([0-9a-f]{3}){1,2}$/i.test(hexaColor)) {
			hexaColor = hexaColor.replace('#', '');
			if(hexaColor.length === 3) hexaColor = hexaColor[0]!.repeat(2) + hexaColor[1]!.repeat(2) + hexaColor[2]!.repeat(2);
			this.color.str = '#' + hexaColor;
			this.color.int = parseInt(hexaColor, 16);
		}

		else {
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
		const r = (this.intVal() & 0xFF0000) >>> 16;
		const g = (this.intVal() & 0xFF00) >>> 8;
		const b = this.intVal() & 0xFF;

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

export class HSL {
	color: { h: number; s: number; l: number; };
	/**
	 * Creates HSL color
	 * @param {number} hue hue value [0 - 359] (360 = 0)
	 * @param {number} saturation saturation value [0 - 1]
	 * @param {number} light brightness value [0 - 1]
	 */
	constructor(hue: number, saturation: number=0.5, light: number=0.5) {
		this.color = { h: 0, s: 0, l: 0 };

		if(typeof hue !== 'number') {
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
	get h(): number { return this.color.h; }

	/**
	 * Returns the saturation value of the color
	 * @return {number} saturation
	 */
	get s(): number { return this.color.s; }

	/**
	 * Returns the brightness value of the color
	 * @return {number} brightness (luminosity)
	 */
	get l(): number { return this.color.l; }

	/**
	 * Sets the hue value of the color
	 * @param {number} hue value between 0 and 360. In all cases, it's bounded in the interval.
	 * @example
	 * const color = new HSL(0);
	 * color.h(50);
	 */
	set h(hue: number) {
		this.color.h = (hue >= 0) ? hue % 360 : 360 - (abs(hue) % 360);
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
		const X = C * (1 - abs(hh % 2 - 1));
		let r, g, b;

		r = g = b = 0;

		if(hh >= 0 && hh < 1) [r, g] = [C, X];
		else if(hh >= 1 && hh < 2) [r, g] = [X, C];
		else if(hh >= 2 && hh < 3) [g, b] = [C, X];
		else if(hh >= 3 && hh < 4) [g, b] = [X, C];
		else if(hh >= 4 && hh < 5) [r, b] = [X, C];
		else[r, b] = [C, X];

		const m = this.l - C / 2;

		r = round((r + m) * 255);
		g = round((g + m) * 255);
		b = round((b + m) * 255);

		return new RGB(r, g, b);
	}
}


export class PerlinNoise {
	static mapnumberTypes = ['default', 'rgb', 'hsl', 'bin'];
	static getMapNumberTypeIndex = (typeStr: string): number => PerlinNoise.mapnumberTypes.indexOf(typeStr);
	static bounds: Record<string, [number, number]> = {
		'default': [-1, 1],
		'rgb': [0, 255],
		'hsl': [0, 360],
		'bin': [0, 1]
	};
	numberMapStyle: number;
	array: number[][];
	size: { width: number; height: number; };
	start: { x: number; y: number; };
	seed: number[];
	lod: number;

	/**
	 *
	 * @param {number} lod level of details
	 * @param {number} x start x of the array
	 * @param {number} y start y of the array
	 * @param {number} w width of the array
	 * @param {number} h height of the array
	 * @param {string} mapnumber map values to [auto: (-1,1)], [rgb: (0,255)], [hsl: (0, 360)], [bin: (0, 1)]
	 */
	constructor(lod: number=10, x: number=0, y: number=0, w: number=width, h: number=height, mapnumber: string='default') {
		this.lod = lod;
		this.seed = NOX_PV.perlin.generateSeed();
		this.start = { x, y };
		this.size = { width: w, height: h };
		this.array = [];
		this.numberMapStyle = PerlinNoise.getMapNumberTypeIndex(mapnumber);
		this.generate();
	}

	/**
	 * Sets the level of detail for this class instance.
     *
	 * If the lod changed, then it re-calculates the array.
	 * @param {number} lod level of detail
	 * @returns {PerlinNoise} - Returns itself
	 * @example
	 * const p = new PerlinNoise();
	 * p.setLOD(200);
	 */
	setLOD(lod: number): PerlinNoise {
		const tmp = this.lod;
		this.lod = lod;

		if(tmp !== lod) {
			this.generate();
		}

		return this;
	}

	/**
	 * Regenerates the noise's seed.
     *
	 * Then it re-calculates the array.
	 * @returns {PerlinNoise} - Returns itself
	 * @example
	 * const p = new PerlinNoise();
	 * p.regenerateSeed();
	 */
	regenerateSeed(): PerlinNoise {
		this.seed = NOX_PV.perlin.generateSeed();
		this.generate();
		return this;
	}

	/**
	 * Sets the map number of the array.
     *
	 * Default is [-1,1] (0).
     *
	 * You can choose [0,255] (1), [0,360] (2) or [0,1] (3).
	 * @param {0|1|2|3} mapnumber map style's index
	 * @returns {PerlinNoise} - Returns itself
	 * @example
	 * const p = new PerlinNoise();
	 * p.setMapnumber(1); // sets values between 0 and 255.
	 */
	// FIXME(v1): bounds are keyed by name but indexed by number below, and generate() never maps (same index)
	setMapNumber(mapnumberName: string): PerlinNoise | undefined {
		const mapnumber = PerlinNoise.getMapNumberTypeIndex(mapnumberName);
		
		if(this.numberMapStyle === mapnumber) {
			return;
		}

		const [Lmin, Lmax] = PerlinNoise.bounds[this.numberMapStyle]!;
		const [Rmin, Rmax] = PerlinNoise.bounds[mapnumber]!;

		this.array.forEach((row, i) => {
			this.array[i] = map(this.array[i]!, Lmin, Lmax, Rmin, Rmax) as number[];
		});

		return this;
	}

	/**
	 * Returns the value of the noise at the given coordinates.
	 * 
	 * @example
	 * const p = new PerlinNoise();
	 * console.info(p.get(0, 0)); // value between -1 and 1
	 * 
	 * @param {number} x - The x coordinate of the noise
	 * @param {number} y - The y coordinate of the noise
	 * @returns {number} - The value of the noise at the given coordinates
	 */
	get(x: number, y: number): number {
		return this.array[this.start.y + y]![this.start.x + x]!;
	}

	/**
	 * @deprecated - Use {@link PerlinNoise.generate} instead
	 */
	calculate() {
		return this.generate();
	}

	/**
	 * Calculates the noised array.
     *
	 * You normally don't have to call it.
     *
     * It's automatically called if an option is changed through methods.
	 * @returns {PerlinNoise} - Returns itself
	 * @example
	 * const p = new PerlinNoise();
	 * p.generate();
	 */
	generate(): PerlinNoise {
		this.array = [];

		for(let y = this.start.y; y < this.start.y + this.size.height; y++) {
			const row: number[] = [];

			for(let x = this.start.x; x < this.start.x + this.size.width; x++) {
				row.push(NOX_PV.perlin.get(x, y, this.lod, this.seed));
			}

			this.array.push(row);
		}

		if(this.numberMapStyle > 0) {
			this.setMapNumber(PerlinNoise.mapnumberTypes[this.numberMapStyle]!);
		}

		return this;
	}
}



export class Time {
	static units = {
		// unit => milliseconds to unit
		nano: (ms: number): number => ms * 1000000,
		micro: (ms: number): number => ms * 1000,
		milli: (t: number, unit = 'milli') => {
			switch (unit) {
				case 'nano': return t / 1000000 // nano to ms
				case 'micro': return t / 1000 // micro to ms
				case 'seconds': return t * 1000 // seconds to ms
				case 'minutes': return t * 60000 // minutes to ms
				default: return t;
			}
		},
		seconds: (ms: number): number => ms / 1000,
		minutes: (ms: number): number => ms / 60000
	};
	start: any;
	staticTime: boolean;

	/**
	 * Creates a timer since its instanciation.
	 *
	 * If a parameter is given, the timer will starts from the given time.
	 *
	 * The default time's unity is milliseconds if nothing's precised.
	 * @param {number} value initial time value (by default in milliseconds).
	 * @param {'nano'|'micro'|'milli'|'seconds'|'minutes'} unity unity of given time (by default milliseconds).
	 *
	 * It can be 'nano', 'micro', 'milli', 'seconds', 'minutes'
	 */
	constructor(startingTime=undefined, unity: 'nano' | 'micro' | 'milli' | 'seconds' | 'minutes'='milli') {
		if(typeof startingTime === 'undefined' || !Object.keys(Time.units).includes(unity)) {
			this.reset();
			this.staticTime = false;
		} else {
			this.start = Time.units.milli(startingTime, unity);
			this.staticTime = true;
		}
	}

	/**
	 * Returns the time elapsed as nanoseconds
	 * @return {number}
	 */
	asNanoseconds(): number {
		return Time.units.nano(this.asMilliseconds());
	}

	/**
	 * Returns the time elapsed as microseconds
	 * @return {number}
	 */
	asMicroseconds(): number {
		return Time.units.micro(this.asMilliseconds());
	}

	/**
	 * Returns the time elapsed as milliseconds
	 * @return {number}
	 */
	asMilliseconds(): number {
		return Time.units.milli(this.staticTime? this.start : (Date.now() - this.start));
	}

	/**
	 * Returns the time elapsed as seconds
	 * @return {number}
	 */
	asSeconds(): number {
		return Time.units.seconds(this.asMilliseconds());
	}

	/**
	 * Returns the time elapsed as minutes
	 * @return {number}
	 */
	asMinutes(): number {
		return Time.units.minutes(this.asMilliseconds());
	}

	/**
	 * Resets the start timestamp of the timer
	 * @returns {Time} - Returns itself
	 */
	reset(): Time {
		this.start = Date.now();
		return this;
	}
}




export class Vector {
	constants: Readonly<{ dimension: number; }>;
	coords: Record<string, number> & { x: number; y: number; z: number; w: number; };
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
			w: 0
		};

		const tmp: { x: number; y: number | null; z: number | null; w: number | null } = { x: 0, y: 0, z: 0, w: 0 };

		// import from another vector
		if(x instanceof Vector) {
			// same dimension
			dimension = x.dimension;
			tmp.x = x.x;
			tmp.y = x.y;
			tmp.z = x.z;
			tmp.w = x.w;
		}

		// create new vector
		else {
			dimension = Array.from(arguments).filter(a => typeof a === 'number').length;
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
	get dimension(): number { return this.constants.dimension; }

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
	get x(): number { return this.coords.x; }

	/**
	 * Returns the y value of the vector.
	 * By default, for a 1D vector, Y equals 0.
	 * @return {number} y value
	 * @example
	 * const v = new Vector(10, 20);
	 * console.info(v.y); // 20
	 */
	get y(): number { return this.coords.y; }

	/**
	 * Returns the z value of the vector.
	 * By default, for a 1D or 2D vector, Z equals 0
	 * @return {number} z value
	 * @example
	 * const v = new Vector(10, 20, 30);
	 * console.info(v.z); // 30
	 */
	get z(): number { return this.coords.z; }

	/**
	 * Returns the w value of the vector.
	 * By default, for a 1D, 2D or 3D vector, W equals 0
	 * @return {number} w value
	 * @example
	 * const v = new Vector(10, 20, 30, 40);
	 * console.info(v.w); // 40
	 */
	get w(): number { return this.coords.w; }

	/**
	 * Sets the x value of the vector
	 * @param {number} x A number
	 * @example
	 * const v = new Vector(10, 20);
	 * v.x = 0;
	 */
	set x(x: number) { this.coords.x = x; }

	/**
	 * Sets the y value of the vector.
	 * Does an error if trying to modify 1D vector.
	 * @param {number} y A number
	 * @example
	 * const v = new Vector(10, 20);
	 * v.y = 10;
	 */
	set y(y: number) {
		if(this.dimension > 1) {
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
		if(this.dimension > 2) {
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
		if(this.dimension > 3) {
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
	normalize(apply: boolean=false): Vector {
		// does not care about vector dimension
		const norm = Math.hypot(this.x, this.y, this.z, this.w);

		if(!apply) {
			return new Vector(this).normalize(true);
		}

		if(norm !== 0) {
			this.x /= norm;

			if(this.dimension > 1) {
				this.y /= norm;

				if(this.dimension > 2) {
					this.z /= norm;
				}

				if(this.dimension > 3) {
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
	equals(x: number | Vector, y: number | null=null, z: number | null=null, w: number | null=null) {
		let vector;

		if(x instanceof Vector) {
			vector = x;
		}
		else {
			vector = new Vector(x, y, z, w);
		}

		if(this.dimension !== vector.dimension) {
			return false;
		}

		for(const coord in this.coords) {
			if(this.coords[coord] !== vector.coords[coord]) {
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
		if(x instanceof Vector) {
			this.x = x.x;
			if(this.dimension > 1) this.y = x.y;
			if(this.dimension > 2) this.z = x.z;
			if(this.dimension > 3) this.w = x.w;
		}

		else if(typeof x !== 'number') {
			throw new Error('[Error] Vector::set : x parameter must be a number or a Vector');
		}

		else {
			if(this.dimension > 1) {
				if(y !== null && typeof y !== 'number') {
					throw new Error('[Error] Vector::set : y parameter must be a number');
				}

				if(z !== null && this.dimension > 2 && typeof z !== 'number') {
					throw new Error('[Error] Vector::set : z parameter must be a number');
				}

				if(w !== null && this.dimension > 3 && typeof w !== 'number') {
					throw new Error('[Error] Vector::set : w parameter must be a number');
				}
			}

			this.x = x;

			if(this.dimension > 1) {
				if(y !== null) {
					this.y = y;
				}

				if(this.dimension > 2 && z != null) {
					this.z = z;

					if(this.dimension > 3 && w != null) {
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
		if(x instanceof Vector) {
			return this.set(this.x + x.x, this.y + x.y, this.z + x.z, this.w + x.w);
		}

		if(y === null) {
			y = x;
		}

		if(z === null) {
			z = x;
		}

		if(w === null) {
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
		if(x instanceof Vector) {
			return this.set(this.x - x.x, this.y - x.y, this.z - x.z, this.w - x.w);
		}

		if(y === null) {
			y = x;
		}

		if(z === null) {
			z = x;
		}

		if(w === null) {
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
		if(x instanceof Vector) {
			return this.set(this.x * x.x, this.y * x.y, this.z * x.z, this.w * x.w);
		}

		if(y === null) {
			y = x;
		}

		if(z === null) {
			z = x;
		}

		if(w === null) {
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
		if(x instanceof Vector) {
			return this.set(this.x / x.x, this.y / x.y, this.z / x.z, this.w / x.w);
		}

		if(y === null) {
			y = x;
		}

		if(z === null) {
			z = x;
		}

		if(w === null) {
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
	invert(antiClockwise: boolean=false): Vector {
		// not 1D, else we just have to do x = x
		if(this.dimension > 1) {
			// 2D
			if(this.dimension === 2) {
				[this.x, this.y] = [this.y, this.x];
			}

			// 3D
			else if(this.dimension === 3) {
				if(antiClockwise) {
					[this.x, this.y, this.z] = [this.y, this.z, this.x];
				} else {
					[this.x, this.y, this.z] = [this.z, this.x, this.y];
				}
			}

			else if(this.dimension === 4) {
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

		if(mag === 0) {
			return this;
		}

		const factor = newMag / mag;

		this.x *= factor;
		if(this.dimension > 1) this.y *= factor;
		if(this.dimension > 2) this.z *= factor;
		if(this.dimension > 3) this.w *= factor;

		return this;
	}

	/**
	 * Calculates the dot product of this vector and another vector
	 * @param {Vector} other The other vector
	 * @return {number} The dot product
	 */
	dot(other: Vector): number {
		return Object.keys(this.coords)
			.reduce((acc, key) => acc + this.coords[key]! * other.coords[key]!, 0);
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
		const radians = angle * Math.PI / 180;
		const cosius = cos(radians);
		const sinus = sin(radians);

		// rotation in the XY plane : z and w are unchanged
		const x = this.x;
		const y = this.y;

		this.x = x * cosius - y * sinus;

		if(this.dimension > 1) {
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

		if(this.dimension > 0) str += ` x: ${this.x}`;
		if(this.dimension > 1) str += `, y: ${this.y}`;
		if(this.dimension > 2) str += `, z: ${this.z}`;
		if(this.dimension > 3) str += `, w: ${this.w}`;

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
		if(this.dimension > 1) arr.push(this.y);
		if(this.dimension > 2) arr.push(this.z);
		if(this.dimension > 3) arr.push(this.w);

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

        if(this.dimension > 1) {
            o.y = this.y;

            if(this.dimension > 2) {
                o.z = this.z;
            }

			if(this.dimension > 3) {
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
	bow(x: number, y: number, style: { strokeWeight?: number; stroke?: Color } = {}) {
		// not implemented for the 3rd and 4th dimension
		if(this.dimension > 2)
			return;

		// arrow's style
		if(style.strokeWeight) strokeWeight(style.strokeWeight);
		else strokeWeight(1);

		if(style.stroke) stroke(style.stroke);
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


export class Matrix {

	// width/height are only used while constructing, then replaced by size
	properties: { array: number[][]; width?: number; height?: number; size: Readonly<{ x: number; y: number }> } = {
		array: [],
		width: 0,
		height: 0
	} as unknown as Matrix['properties'];
	op?: (a: any, b: any) => any;


	/**
	 * Creates a Matrix of numbers, with 4 signatures.
	 *
	 * 1. with matrix's size (and default fill value ? - default 0)
	 *
	 * 2. with multiple arrays of numbers
	 *
	 * 3. with a 2D array of numbers
	 *
	 * 4. from another Matrix
	 *
	 * @signature new Matrix(width, height, fill)
	 * @param {number} width size X of the matrix
	 * @param {number} height size Y of the matrix. If not precised, a square matrix is created
	 * @param {number} fill fill value in the matrix (default is 0)
	 * @example
	 * // [ [0, 0, 0], [0, 0, 0], [0, 0, 0] ]
	 * const m1 = new Matrix(3);
	 * // [ [0, 0, 0], [0, 0, 0] ]
	 * const m2 = new Matrix(3, 2);
	 * // [ [1, 1], [1, 1] ]
	 * const m3 = new Matrix(2, 2, 1);
	 *
	 * @signature new Matrix([0, 0, 0], ...)
	 * @param {...number[]} args multiple arrays of numbers
	 * @example
	 * // [ [0, 0, 0], [0, 0, 0] ]
	 * const m1 = new Matrix([0, 0, 0], [0, 0, 0]);
	 *
	 * @signature new Matrix([[0, 0, 0], ...])
	 * @param {number[][]} args 2D array of numbers
	 * @example
	 * // [ [0, 0, 0], [0, 0, 0] ]
	 * const m1 = new Matrix([[0, 0, 0], [0, 0, 0]]);
	 *
	 * @signature new Matrix(matrix)
	 * @param {Matrix} args existing matrix
	 * @example
	 * const m1 = new Matrix(3);
	 * const m2 = new Matrix(m1); // creates a copy of m1
	 */
	// TODO(v2-types): overloaded constructor (Matrix | [w, h, fill?] | number[][] | ...number[])
	constructor(...args: any[]) {
		if(args.length > 0) {
			if(args[0] instanceof Matrix) {
				this.properties.width = args[0].width;
				this.properties.height = args[0].height;

				for(let i=0; i < args[0].height; i++) {
					const row: number[] = [];
					for(let j=0; j < args[0].width; j++) {
						row.push(args[0].at(j, i)!);
					}
					this.properties.array.push(row);
				}
			}

			// [width, height, fill?]
			else if(typeof args[0] === 'number') {
				let fill = 0;
				const w = args[0];
				let h = w;

				if(args.length > 1 && typeof args[1] === 'number') {
					h = args[1];

					if(args.length > 2 && typeof args[2] === 'number') {
						fill = args[2];
					}
				} // else square matrix if only 1 number given

				for(let i=0; i < h; i++) {
					const row: number[] = [];
					for(let j=0; j < w; j++) {
						row.push(fill);
					}
					this.properties.array.push(row);
				}

				this.properties.width = w;
				this.properties.height = h;
			}

			// argument is an array (of arrays ?)
			else if(args.length === 1 && Array.isArray(args[0]) && args[0].every((a: any) => Array.isArray(a) && a.length === args[0][0].length && a.every(e => typeof e === 'number'))) {
				// all elements of parent array are arrays
				// form of argument :
				// [[0, 0, 0],[0, 0, 0]] : 2D array
				this.properties.array = args[0];
				if(args[0].length > 0) this.properties.width = args[0][0].length;
				this.properties.height = args[0].length;
			}

			// all elements of parent array are numbers
			// form of argument :
			// [0, 0, 0], [0, 0, 0] : multiple arguments which are arrays of numbers
			else if(args.every(a => Array.isArray(a) && a.length === args[0].length && a.every(e => typeof e === 'number'))) {
				this.properties.array = args;
				this.properties.width = args[0].length;
				this.properties.height = args.length;
			}

			else {
				throw new Error('[Error] Matrix constructor : Unrecognized parameters.');
			}
		}

		this.properties.size = Object.freeze({
			x: this.properties.width!,
			y: this.properties.height!
		});

		delete this.properties.width;
		delete this.properties.height;
	}

	/**
	 * Returns the matrix as 2D array.
	 * @returns {number[][]} The matrix
	 */
	get array(): number[][] {
		return this.properties.array;
	}

	/**
	 * Returns the matrix's values in an 1D array
	 * @returns {number[]} The matrix as 1D array
	 */
	get array1D(): number[] {
		return this.array.reduce((a, b) => [...a, ...b], []);
	}

	/**
	 * Returns the matrix's width.
	 * @returns {number} The matrix's width
	 */
	get width(): number {
		return this.properties.size.x;
	}

	/**
	 * Returns the matrix's height.
	 * @returns {number} The matrix's height
	 */
	get height(): number {
		return this.properties.size.y;
	}

	/**
	 * Returns the dimension of the matrix
	 * @returns {object} The dimension of the matrix {x, y}
	 */
	get dimension(): object {
		return this.properties.size;
	}

	/**
	 * Returns the matrix as a string
	 * @returns {string} The matrix as string
	 */
	toString(uncluttered = false): string {
		const sep = this.height > 0 ? '\n' : '';
		const brackets = {
			open: uncluttered ? '' : '[',
			close: uncluttered ? '' : ']'
		};
		const m = uncluttered ? max(...this.array.map(a => max(...a.map(e => e.toString().length)))) : 0;

		const _format = uncluttered ?
			(arr: number[]): string => {
				return arr.map((e): string => ' '.repeat(6 + m - e.toString().length * 2) + e).join(' ');
			} :
			(arr: number[]): string => arr.join(', ');

		return brackets.open + sep +
			this.properties.array.map(a => '\t' + brackets.open + _format(a) + brackets.close).join('\n') +
			sep + brackets.close;
	}

	/**
	 * Returns the value of an element at given indexes
	 * @param {number} x X-Axis index of the element
	 * @param {number} y Y-Axis index of the element
	 * @returns {number|null} The value of the element - null if wrong indexes given
	 * @example
	 * const m1 = new Matrix(3);
	 * m1.at(0, 0); // first element of first row - 0
	 */
	at(x: number, y: number): number | null {
		if(typeof x === 'number' && typeof y === 'number' && x > -1 && y > -1 && x < this.width && y < this.height) {
			return this.array[y]![x]!;
		}

		return null;
	}

	/**
	 * Set the given value at the given indexes in the matrix
	 * @param {number} x X-Axis index in the matrix
	 * @param {number} y Y-Axis index in the matrix
	 * @param {number} value Value to set at the given indexes in the matrix
	 * @returns {Matrix} Returns itself
	 * @example
	 * const m1 = new Matrix(3);
	 * m1.set(0, 0, 1); // m1[0][0] = 1
	 */
	set(x: number, y: number, value: number): Matrix {
		if(this.at(x, y) !== null && typeof value === 'number') {
			this.array[y]![x] = value;
		}

		return this;
	}

	/**
	 * Compares the two matrices and returns either these have the same matrix or not
	 * @param {Matrix} matrix the matrix to compare with
	 * @returns {boolean} Either the 2 matrices are equals or not
	 * @example
	 * const m1 = new Matrix(3);
	 * const m2 = new Matrix(3);
	 * m1.equals(m2); // true
	 * m1.set(0, 0, 1);
	 * m1.equals(m2); // false
	 */
	equals(matrix: Matrix): boolean {
		if(matrix.width !== this.width || matrix.height !== this.height)
			return false;

		for(let i=0; i < this.height; i++) {
			for(let j=0; j < this.width; j++) {
				if(matrix.at(j, i) !== this.at(j, i))
					return false;
			}
		}

		return true;
	}

	/**
	 * Returns either the matrix is symmetrical or not
	 * @returns {boolean} Either the matrix is symmetrical or not
	 */
	get isSymmetrical(): boolean {
		for(let i=0; i < this.width; i++) {
			for(let j=0; j < this.height; j++) {
				if(this.at(i, j) !== this.at(j, i))
					return false;
			}
		}

		return true;
	}

	/**
	 * Returns either the matrix is a square matrix or not.
	 *
	 * A square matrix has its width equals to its height.
	 * @returns {boolean} Either it's a square matrix or not
	 */
	get isSquare(): boolean {
		return this.width === this.height;
	}

	/**
	 * Returns either the matrix is idendity/unity matrix.
	 *
	 * An idendity/unity matrix has its diagonal filled by 1, all other elements are 0
	 * @returns {boolean} Either the matrix is an identity/unity matrix or not
	 */
	get isIdentity(): boolean {
		return this.isSquare && this.array.every((arr, i) => arr.every((e, j) => (i === j && e === 1) || (i !== j && e === 0)));
	}

	/**
	 * Returns either the matrix has is a diagonal matrix or not.
	 *
	 * A diagonal matrix is a matrix with a diagonal filled by values different from 0, all other elements are 0
	 * @returns {boolean} Either the matrix is a diagonal matrix or not
	 */
	get isDiagonal(): boolean {
		return this.isSquare && this.array.every((arr, i) => arr.every((e, j) => (i === j && e !== 0) || (i !== j && e === 0)));
	}

	/**
	 * Returns either the matrix is triangular or not. (lower triangular or upper triangular)
	 * @returns {boolean} Either the matrix is triangular or not
	 */
	get isTriangular(): boolean {
		const a = this.isLowerTri;
		const b = this.isUpperTri;
		return a || b;
	}

	/**
	 * Returns either the matrix is lower triangular or not.
	 *
	 * A lower triangular matrix is a matrix with all the entries above the main diagonal equals to zero
	 * @returns {boolean} Either the matrix is lower triangular or not
	 */
	get isLowerTri(): boolean {
		if(!this.isSquare)
			return false;

		for(let i=0; i < this.height; i++) {
			for(let j=0; j < this.width; j++) {
				const e = this.at(j, i);
				if(j > i && e !== 0)
					return false;
			}
		}

		return true;
	}

	/**
	 * Returns either the matrix is upper triangular or not.
	 *
	 * An upper triangular matrix is a matrix with all the entries below the main diagonal equals to zero
	 * @returns {boolean} Either the matrix is upper triangular or not
	 */
	get isUpperTri(): boolean {
		if(!this.isSquare)
			return false;

		for(let i=0; i < this.height; i++) {
			for(let j=0; j < this.width; j++) {
				const e = this.at(j, i);
				if(j < i && e !== 0)
					return false;
			}
		}

		return true;
	}

	/**
	 * Returns a 1D array with the diagonal of the matrix if the matrix is a square matrix.
	 *
	 * If the matrix is not a square matrix, then it returns an empty array.
	 * @returns {number[]} The diagonal values
	 */
	get diagonal(): number[] {
		if(this.isSquare)
			return this.array.map((arr, i) => arr[i]!);

		return [];
	}

	/**
	 * Returns the matrix determining. det(M).
	 * @returns {number} The determining of the matrix
	 */
	get det(): number {
		if(!this.isSquare)
			return 0;

		if(this.isIdentity)
			return 1;

		if(this.isDiagonal || this.isTriangular) {
			const diag = this.diagonal;
			return diag.reduce((acc, curr) => acc * curr, 1);
		}

		if(this.width === 2) {
			return this.at(0, 0)! * this.at(1, 1)! - this.at(1, 0)! * this.at(0, 1)!;
		}

		else if(this.width === 3) {
			const [a, b, c, d, e, f, g, h, i] = this.array1D as [number, number, number, number, number, number, number, number, number];
			return a * e * i + d * h * c + b * f * g - (g * e * c + d * b * i + a * h * f);
		}

		else {
			const det = (m: any): number =>
				m.length === 1 ? m[0][0] :
					m.length === 2 ? m[0][0] * m[1][1] - m[0][1] * m[1][0] :
						m[0].reduce((r: number, e: number, i: number) => r + (-1) ** (i + 2) * e * det(m.slice(1).map((c: any): any[] => c.filter((_: any, j: any) => i != j))), 0);
			return det(this.array);
		}
	}

	/**
	 * Operates an addition between 2 matrices. Matrices must have the same dimension
	 * @param {Matrix|number} matrix The matrix to addition with, or a number to apply the operation on each element of the matrix
	 * @param {boolean} onACopy Either it has to store the result in the current matrix or just return the result
	 * @returns {Matrix} Either 'this' or a newly created matrix, the result of the operation
	 * @example
	 * const m1 = new Matrix(3, 2, 1);
	 * const m2 = new Matrix(3, 2, 1);
	 * const m3 = m1.add(m2);
	 * // m3 = [ [2, 2, 2], [2, 2, 2] ]
	 * const m4 = m1.add(m2, true);
	 * // m4 = m1 = [ [2, 2, 2], [2, 2, 2]]
	 */
	add(matrix: Matrix | number, onACopy: boolean = false): Matrix {
		if(!('op' in this))
			this.op = (a: any, b: any) => a + b;

		if(!(matrix instanceof Matrix) && typeof matrix !== 'number') {
			delete this.op;
			throw new Error(`[Error] Matrix::add : Matrix expected, ${typeof matrix} given`);
		}

		if(matrix instanceof Matrix) {
			if(matrix.width !== this.width || matrix.height !== this.height) {
				delete this.op;
				throw new Error('[Error] Matrix::add : Cannot operate an addition between 2 matrices with different dimensions.');
			}
		}

		const result = onACopy ? new Matrix(this) : this;
		const b = matrix instanceof Matrix;

		// operate
		for(let i=0; i < result.height; i++) {
			for(let j=0; j < result.width; j++) {
				result.set(j, i, this.op!(result.at(j, i), (b ? (matrix as Matrix).at(j, i) : matrix)));
			}
		}

		delete this.op;
		return result;
	}

	/**
	 * Operates a substraction between 2 matrices. Matrices must have the same dimension
	 * @param {Matrix|number} matrix The matrix to substract, or a number to apply the operation on each element of the matrix
	 * @param {boolean} onACopy Either it has to store the result in the current matrix or just return the result
	 * @returns {Matrix} Either 'this' or a newly created matrix, the result of the operation
	 * @example
	 * const m1 = new Matrix(3, 2, 1);
	 * const m2 = new Matrix(3, 2, 1);
	 * const m3 = m1.add(m2);
	 * // m3 = [ [0, 0, 0], [0, 0, 0] ]
	 * const m4 = m1.add(m2, true);
	 * // m4 = m1 = [ [0, 0, 0], [0, 0, 0]]
	 */
	sub(matrix: Matrix | number, onACopy: boolean = false): Matrix {
		this.op = (a: number, b: number) => a - b;
		return this.add(matrix, onACopy);
	}

	/**
	 * Multiplies the matrix by a number (scalar) or another matrix.
	 * @param {Matrix|number} matrixOrnumber Either a matrix or a number
	 * @param {boolean} onACopy Either it has to operate on a copy or on the matrix itself. If it's a matrix product, it's on another matrix
	 * @return {Matrix} Either 'this' or a copy, depending of the parameter 'save'
	 */
	mult(matrixOrnumber: Matrix | number, onACopy: boolean = false): Matrix {
		const m = matrixOrnumber;
		let result: Matrix = onACopy ? new Matrix(this) : this;

		// scalar product
		if(typeof m === 'number') {
			for(let i=0; i < result.height; i++) {
				for(let j=0; j < result.width; j++) {
					result.set(j, i, result.at(j, i)! * m);
				}
			}
		}

		// matrices multiplication
		else if(m instanceof Matrix) {
			if(m.height !== this.width) {
				throw new Error('[Error] Matrix::mult : the given matrix\'s height must equal this matrix\'s width.');
			}

			else {
				result = new Matrix(m.width, this.height);

				for(let i=0; i < this.height; i++) {
					for(let j=0; j < m.width; j++) {
						let s = 0;
						for(let k=0; k < this.width; k++) {
							s += this.at(k, i)! * m.at(j, k)!;
						}
						result.set(j, i, s);
					}
				}
			}
		}

		else {
			throw new Error(`[Error] Matrix::mult : Matrix or number expected, got ${typeof matrixOrnumber}`);
		}

		return result;
	}

	/**
	 * Transposes the rows and columns of the matrix
	 * @param {boolean} onACopy Either it has to operate on the matrix itself or on a copy. By default false
	 * @returns {Matrix} The transformed matrix
	 */
	transpose(onACopy: boolean = false): Matrix {
		let copy = new Matrix(this);
		let me: Matrix = this;

		if(onACopy)
			[copy, me] = [me, copy];

		me.properties.size = Object.freeze({
			x: me.properties.size.y,
			y: me.properties.size.x
		});

		me.properties.array = [];

		for(let i=0; i < copy.width; i++) {
			const row: number[] = [];
			for(let j=0; j < copy.height; j++) {
				row.push(0);
			}
			me.properties.array.push(row);
		}

		for(let i=0; i < copy.height; i++) {
			for(let j=0; j < copy.width; j++) {
				me.set(i, j, copy.at(j, i)!);
			}
		}

		return me;
	}

	/**
	 * Returns the column at given index.
	 *
	 * If wrong index given returns an empty array.
	 * @param {number} x The index of the column to get
	 * @returns {number[]} The column
	 */
	getColumn(x: number): number[] {
		if(x < 0 || x >= this.width)
			return [];

		const column: number[] = [];
		for(let i=0; i < this.height; i++)
			column.push(this.at(x, i)!);
		return column;
	}

	/**
	 * Returns the column at given idnex.
	 *
	 * If wrong idnex given, returns an empty array.
	 * @param {number} y The index of the row to get
	 * @returns {number[]} The row
	 */
	getRow(y: number): number[] {
		if(y < 0 || y >= this.height)
			return [];

		return this.properties.array[y]!;
	}

	/**
	 * Updates a column in the matrix.
	 * @param {number} x The index of the column
	 * @param {number[]} column The column of values to set
	 * @returns {Matrix} 'this'
	 */
	setColumn(x: number, column: number[]): Matrix {
		if(x < 0 || x >= this.width)
			throw new Error('[Error] Matrix::setColumn : wrong index given.');

		if(column.length !== this.height)
			throw new Error('[Error] Matrix::setColumn : column must have the same length as the matrix\'s height.');

		for(let i=0; i < this.height; i++)
			this.set(x, i, column[i]!);

		return this;
	}

	/**
	 * Updates a row in the matrix.
	 * @param {number} y The index of the row
	 * @param {number[]} row The row of values to set
	 * @returns {Matrix} 'this'
	 */
	setRow(y: number, row: number[]): Matrix {
		if(y < 0 || y >= this.height)
			throw new Error('[Error] Matrix::setRow : wrong index given.');

		if(row.length !== this.width)
			throw new Error('[Error] Matrix::setRow : row must have the same length as the matrix\'s width.');

		this.properties.array[y] = row;

		return this;
	}
}



export class Camera {
    uuid = generateUUID();
    position = new Vector(0, 0);
    followPoint: Vector | null = null;
	rotation = 0; // in degrees
	zoom = 1; // factor. 1 is default zoom. 2 is 200% zoom. 0.5 is 50% zoom.
	size = new Vector(width, height);
	moveType = 'quadInOut';

    /**
     * Creates a Camera which can moves in the canvas.
     *
     * Default position is (0, 0), and default anchor is top-left corner.
     *
     * The camera is by default activated. You can disable and enable it with
     * `disableCamera()` and `enableCamera()`.
     *
     * <b>The Camera is NOT using the `translate()` function.</b>
     *
     * You can create your own camera, but never replace the one used by the library.
     *
     * Instead, use `camera.set(myCamera)` to copy the position of your camera.
     *
     * You can draw static HUD using the `disableCamera()`. It will stay static in your
     * screen even if you move your camera.
     * @see {@link disableCamera}
     * @see {@link enableCamera}
     * @param {Vector} position position of the Camera at its creation.
     */
    constructor(position: Vector | null = null) {
        if(position instanceof Vector)
            this.position = position;
    }

    /**
     * Returns the in-world anchor X-axis point of the camera.
     * @return {number}
     */
    get x(): number { return this.position.x - this.size.x/2; }

    /**
     * Returns the in-world anchor Y-axis point of the camera.
     * @return {number}
     */
    get y(): number { return this.position.y - this.size.y/2; }

    /**
     * Returns either the camera is following a point or not.
     * @return {boolean}
     */
    get following(): boolean { return this.followPoint !== null; }

    /**
     * Returns either the camera is currently moving or not.
     * @return {boolean}
     */
    get moving(): boolean { return NOX_PV.camera.move !== null; }

	/**
	 * Returns the bounds of the camera.
     * Be careful, it returns the real-x and real-y, not
     * its in-world-x and in-world-y.
     * Use camera.position instead.
	 * @returns {object} The bounds of the camera (x, y, width, height)
	 */
	getBounds(): object {
		return {
			x: this.x,
			y: this.y,
			width: this.size.x,
			height: this.size.y
		};
	}

    /**
     * Defines the ease movement's type of the camera while its moving.<br>
     * Default is 'quadInOut'.
     * @param {'linear'
     * |'quadIn'|'quadOut'|'quadInOut'
     * |'sineIn'|'sineOut'|'sineInOut'
     * |'expoIn'|'expoOut'|'expoInOut'
     * |'circIn'|'circOut'|'circInOut'
     * |'cubicIn'|'cubicOut'|'cubicInOut'
     * |'quartIn'|'quartOut'|'quartInOut'
     * |'quintIn'|'quintOut'|'quintInOut'
     * |'backIn'|'backOut'|'backInOut'
     * |'elasticIn'|'elasticOut'|'elasticInOut'} moveType
     * @return {Camera} this
     */
    setMoveType(moveType: 'linear' |
		'quadIn' | 'quadOut' | 'quadInOut' |
		'sineIn' | 'sineOut' | 'sineInOut' |
		'expoIn' | 'expoOut' | 'expoInOut' |
		'circIn' | 'circOut' | 'circInOut' |
		'cubicIn' | 'cubicOut' | 'cubicInOut' |
		'quartIn' | 'quartOut' | 'quartInOut' |
		'quintIn' | 'quintOut' | 'quintInOut' |
		'backIn' | 'backOut' | 'backInOut' |
		'elasticIn' | 'elasticOut' | 'elasticInOut'): Camera {
        if(moveType in NOX_PV.easeFuncMap!)
            this.moveType = moveType;

        return this;
    }

    /**
     * Tells the camera to follow a point. This must be a Vector.
     *
     * If you instead give an object than contains a `position` attribute
     * which is of type Vector, then it will follow its position.
     * @param {Vector|{position: Vector}} point The point to follow
     * @returns {Camera} this
     */
    follow(point: Vector | { position: Vector; }): Camera {
        if(point instanceof Vector)
            this.followPoint = point;
        else if(typeof point === 'object' && point.position instanceof Vector)
            this.followPoint = point.position;
        else
            throw new Error('[Error] Camera::follow : parameter should be a Vector.');

        return this;
    }

    /**
     * Tells the camera to stop follow if it was.
     * @return {Camera} this
     */
    stopFollow(): Camera {
        this.followPoint = null;
        return this;
    }

    /**
     * Moves the camera with the given vector.
     *
     * Default duration of the move is 1000 ms.
     *
     * You can change the ease animation of the move with `Camera.setMoveType()`
     * @see {@link Camera.setMoveType}
     * @param {number|Vector} x A Vector or a X-axis point to move
     * @param {number} y The Y-axis point to move - or the duration if the first argument is a Vector
     * @param {number} duration The duration of the move
     * @return {Camera} this
     */
    move(x: number | Vector, y: number, duration: number=1000): Camera | undefined {
        if(this.moving)
            return;

        if(this.following)
            this.stopFollow();

        const length = new Vector(0, 0);

        if(x instanceof Vector) {
            length.set(x);
            duration = y || 1000;
        }
        else
            length.set(x, y);

        NOX_PV.camera.move = {
            from: this.position.copy(),
            length,
            duration,
            start: new Time()
        };

        return this;
    }

    /**
     * Moves the camera to the given point.
     *
     * Default duration of the move is 1000 ms.
     *
     * You can change the ease animation of the move with `Camera.setMoveType()`
     * @see {@link Camera.setMoveType}
     * @param {number|Vector} x A Vector or a X-axis point to move
     * @param {number} y The Y-axis point to move - or the duration if the first argument is a Vector
     * @param {number} duration The duration of the move
     * @return {Camera} this
     */
    moveTo(x: number | Vector, y: number, duration: number=1000): Camera {
        const v = new Vector(0, 0);

        if(x instanceof Vector) {
            v.set(x.x, x.y);
            duration = y;
        }
        else
            v.set(x, y);

        v.sub(this.position);

        this.move(v.x, v.y, duration);

        return this;
    }

    /**
     * Immediatly stops to move the camera.
     * @returns {Camera} this
     */
    stop(): Camera {
        NOX_PV.camera.move = null;
        return this;
    }
}





export class Path {
	isClosed: boolean;
	d: string | null;
	/**
	 * Creates Path instance
	 * @param {number} x where must start the path X
	 * @param {number} y where must start the path Y
	 */
	constructor(x: number | null = null, y: number | null = null) {
		this.d = null;
		this.isClosed = false;

		if(x !== null && y !== null) {
			this.MoveTo(x, y);
		}
	}

	/**
	 * Removes everyting from the path
	 */
	clear() {
		this.d = null;
	}

	/**
	 * Draws the path
	 */
	draw() {
		if(this.d !== null) {
			path(this.d + (this.isClosed ? ' Z' : ''));
		}

		else {
			throw new Error('Cannot draw it because you didn\'t make a path');
		}
	}

	/**
	 * MoveTo instruction - absolute
	 * @param {number} x X-axis coordinate
	 * @param {number} y Y-axis coordinate
	 */
	MoveTo(x: number, y: number) {
		if(this.d === null) {
			this.d = `M ${x} ${y}`;
		}

		else {
			this.d += ` M ${x} ${y}`;
		}
	}

	/**
	 * moveTo instruction - relative
	 * @param {number} x X-axis coordinate
	 * @param {number} y Y-axis coordinate
	 */
	moveTo(x: number, y: number) {
		if(this.d === null)
			throw new Error('You have to initialize the fist path\'s position');
		this.d += ` m ${x} ${y}`;
	}


	/**
	 * LineTo instruction - absolute
	 * @param {number} x X-axis coordinate
	 * @param {number} y y-axis coordinate
	 */
	LineTo(x: number, y: number) {
		if(this.d === null)
			throw new Error('You have to initialize the first path\'s position');
		this.d += ` L ${x} ${y}`;
	}

	/**
	 * lineTo instruction - relative
	 * @param {number} x X-axis coordinate
	 * @param {number} y y-axis coordinate
	 */
	lineTo(x: number, y: number) {
		if(this.d === null)
			throw new Error('You have to initialize the first path\'s position');
		this.d += ` l ${x} ${y}`;

	}


	/**
	 * Horizontal instruction - absolute
	 * @param {number} x X-axis coordinate
	 */
	Horizontal(x: number) {
		if(this.d === null)
			throw new Error('You have to initialize the first path\'s position');
		this.d += ` H ${x}`;
	}

	/**
	 * horizontal instruction - relative
	 * @param {number} x X-axis coordinate
	 */
	horizontal(x: number) {
		if(this.d === null)
			throw new Error('You have to initialize the first path\'s position');
		this.d += ` h ${x}`;
	}


	/**
	 * Vertical instruction - absolute
	 * @param {number} y Y-axis coordinate
	 */
	Vertical(y: number) {
		if(this.d === null)
			throw new Error('You have to initialize the first path\'s position');
		this.d += ` V ${y}`;
	}

	/**
	 * Vertical instruction - relative
	 * @param {number} y Y-axis coordinate
	 */
	vertical(y: number) {
		if(this.d === null)
			throw new Error('You have to initialize the first path\'s position');
		this.d += ` v ${y}`;
	}


	/**
	 * Arc instruction - absolute
	 * @param {number} x X-axis coordinate
	 * @param {number} y Y-axis coordinate
	 * @param {number} r radius. Must be positive
	 * @param {number} start start angle
	 * @param {number} end end angle
	 * @param {boolean} antiClockwise either it has to draw it anti-clockwisly or not
	 */
	Arc(x: number, y: number, r: number, start: number, end: number, antiClockwise: boolean = false) {
		if(this.d === null)
			throw new Error('You have to initialize the first path\'s position');
		this.d += ` A ${x} ${y} ${r} ${start} ${end} ${(antiClockwise === true) ? 1 : 0}`;
	}

	/**
	 * Arc instruction - relative
	 * @param {number} x X-axis coordinate
	 * @param {number} y Y-axis coordinate
	 * @param {number} r radius. Must be positive
	 * @param {number} start start angle
	 * @param {number} end end angle
	 * @param {boolean} antiClockwise either it has to draw it anti-clockwisly or not
	 */
	arc(x: number, y: number, r: number, start: number, end: number, antiClockwise: boolean = false) {
		if(this.d === null)
			throw new Error('You have to initialize the first path\'s position');
		this.d += ` a ${x} ${y} ${r} ${start} ${end} ${(antiClockwise === true) ? 1 : 0}`;
	}


	/**
	 * Close path
	 */
	close() {
		if(this.d === null)
			throw new Error('You have to initialize the first path\'s position');
		this.isClosed = true;
	}

	/**
	 * Removes the instruction that close the path if it was.
	 */
	open() {
		if(this.d === null)
			throw new Error('You have to initialize the first path\'s position');
		this.isClosed = false;
	}

	/**
	 * Moves the entire path.
	 * @param {number} x X-axis coordinate
	 * @param {number} y Y-axis coordinate
	 */
	move(x: number | Vector, y: number | null = null) {
		// 1 argument and it's a vector
		if(y === null && x instanceof Vector) {
			[x, y] = [x.x, x.y];
		}

		if(this.d === null) return;

		this.d = this.d.replace(/([MLHVA])\s([\d\.]+)(\s([\d\.]+))?/g, (c: any, p1: string, p2: string, p3: string) => {
			if(p1 === 'H') return `${p1} ${parseFloat(p2) + (x as number)}`;

			if(p1 === 'V') return `${p1} ${parseFloat(p2) + y!}`;

			return `${p1} ${parseFloat(p2) + (x as number)} ${parseFloat(p3) + y!}`;
		});
	}
}



/**
 * A 4-children based tree that is used to manage world entities relations
 * with better performances.
 */
/** Point stored in a Quadtree. */
export type QuadtreePoint = InstanceType<typeof Quadtree.Point>;
/** Axis-aligned rectangle used by a Quadtree. */
export type QuadtreeRectangle = InstanceType<typeof Quadtree.Rectangle>;

export class Quadtree {
    /**
     * A Quadtree's Point has a position and a pointer to an object
     */
    static MAX_DEPTH = 16;

    static Point = class Point {
		dataPtr: object | undefined;
		y: number;
		x: number;
        /**
         * A Quadtree's Point that has a position and a pointer to an object
         * @param {number} x Point's X
         * @param {number} y Point's Y
         * @param {object} dataPtr Object data
         */
        constructor(x: number, y: number, dataPtr?: object) {
            this.x = x;
            this.y = y;
            this.dataPtr = dataPtr;
        }
    }

    /**
     * A Quadtree's Rectangle is a basic rectangle that checks<br>
     * if it contains a given point or intersects with a given Rectangle
     */
    static Rectangle = class Rectangle {
		h: number;
		w: number;
		y: number;
		x: number;
        /**
         * Creates a Quadtree's Rectangle.
         * @param {number} x Rectangle top-left corner's X
         * @param {number} y Rectangle top-left corner's Y
         * @param {number} w Rectangle's width
         * @param {number} h Rectangle's height
         */
        constructor(x: number, y: number, w: number, h: number) {
            this.x = x;
            this.y = y;
            this.w = w;
            this.h = h;
        }

        /**
         * Checks if a given Quadtree's Point is in the Rectangle or not.
         * @param {Quadtree.Point} point A Quadtree's Point
         * @returns boolean - either the point is in the Rectangle or not
         */
        contains(point: QuadtreePoint) {
            return (
                this.x <= point.x && point.x <= this.x + this.w &&
                this.y <= point.y && point.y <= this.y + this.h
            );
        }

        /**
         * Checks if 2 Quadtree's Rectangles are intersecting or not.
         * @param {QuadTree.Rectangle} rectangle A Quadtree's Rectangle
         * @returns boolean - either both Rectangles intersect or not
         */
        intersect(rectangle: QuadtreeRectangle) {
            return !(
                rectangle.x > this.x + this.w ||
                rectangle.x + rectangle.w < this.x ||
                rectangle.y > this.y + this.h ||
                rectangle.y + rectangle.h < this.y
            );
        }

        /**
         * Checks if this Quadtree's Rectangle totally wraps the given Rectangle or not.
         * @param {Quadtree.Rectangle} rectangle A Quadtree's Rectangle
         * @returns boolean - either this Rectangle totally wraps the given rectangle or not
         */
        wrap(rectangle: QuadtreeRectangle) {
            return (
                this.x <= rectangle.x && rectangle.x + rectangle.w <= this.x + this.w &&
                this.y <= rectangle.y && rectangle.y + rectangle.h <= this.y + this.h
            )
        }
    }
	southeast!: Quadtree;
	southwest!: Quadtree;
	northeast!: Quadtree;
	northwest!: Quadtree;
	divided: boolean;
	points: QuadtreePoint[];
	depth: number;
	capacity: number;
	boundary: QuadtreeRectangle;

    /**
     * Creates a new Quadtree.
     * @param {Quadtree.Rectangle} boundary The region covered by the Quadtree
     * @param {number} capacity The max capacity of Points that can supports this Quadtree
     */
    constructor(boundary: QuadtreeRectangle, capacity: number = 5, depth = 0) {
		if(!(boundary instanceof Quadtree.Rectangle)) {
			throw new Error('[Quadtree::constructor] boundary must be a Quadtree.Rectangle');
		}

        this.boundary = boundary;
        this.capacity = capacity;
        this.depth = depth;
        this.points = [];
        this.divided = false;
    }

	/**
     * Returns an array containing the tree's children.
     * @returns {Quadtree[]} All tree's children
     */
	get children(): Quadtree[] {
		return this.divided
			? [this.northwest, this.northeast, this.southwest, this.southeast]
			: [];
	}

    /**
     * Clears the Quadtree and delete its 4 children if divided.
     */
    clear() {
        this.points = [];
        this.divided = false;
        delete (this as Partial<Quadtree>).northeast;
        delete (this as Partial<Quadtree>).northwest;
        delete (this as Partial<Quadtree>).southeast;
        delete (this as Partial<Quadtree>).southwest;
    }

    /**
     * Subdivides the Quadtree if it isn't.<br>
     * Separates itself in 4 regions that fill itself.
     */
    subdivide() {
        if(!this.divided) {
            const { x, y, w, h } = this.boundary;

            const ne = new Quadtree.Rectangle(x + w/2, y, w/2, h/2);
            const nw = new Quadtree.Rectangle(x, y, w/2, h/2);
            const se = new Quadtree.Rectangle(x + w/2, y + h/2, w/2, h/2);
            const sw = new Quadtree.Rectangle(x, y + h/2, w/2, h/2);

            this.northwest = new Quadtree(nw, this.capacity, this.depth + 1);
            this.northeast = new Quadtree(ne, this.capacity, this.depth + 1);
            this.southwest = new Quadtree(sw, this.capacity, this.depth + 1);
            this.southeast = new Quadtree(se, this.capacity, this.depth + 1);

            this.divided = true;

			for(const p of this.points) {
				this.insert(p);
			}

			this.points = [];
        }
    }

    /**
     * Tries to insert a Quadtree's Point in itself.<br>
     * If the Point is already present in the Quadtree, does nothing.<br>
     * Two Points cannot have the same position in it.<br>
     * If the Quadtree has reach its max capacity, then splits / subdivides
     * itself and tries to insert the Point in one of its child.
     * @param {Quadtree.Point[]} points The Points to insert
     * @returns Either the Point is well inserted or not in the Quadtree
     */
    insert(...points: QuadtreePoint[]) {
		let inserted = points.length > 0;

		for(const point of points) {
			inserted = this.#insertPoint(point) && inserted;
		}

		return inserted;
    }

    /**
     * Inserts a single point, subdividing if needed.
     * @param {Quadtree.Point} point
     * @returns {boolean} either the point has been inserted or not
     */
    #insertPoint(point: QuadtreePoint): boolean {
		if(!this.boundary.contains(point)) {
			return false;
		}

		if(!this.divided) {
			// max depth reached : many points at the same place would subdivide forever
			if(this.points.length < this.capacity || this.depth >= Quadtree.MAX_DEPTH) {
				this.points.push(point);
				return true;
			}

			this.subdivide();
		}

		return this.northeast.insert(point)
			|| this.northwest.insert(point)
			|| this.southeast.insert(point)
			|| this.southwest.insert(point);
    }

	/**
	 * 
	 * @param {number} x 
	 * @param {number} y 
	 * @returns {Quadtree}
	 */
	getRegion(x: number, y: number): Quadtree {
		if (!this.divided) {
			return this;
		}
	  
		const index = (x >= this.boundary.x + this.boundary.w / 2 ? 1 : 0) + (y >= this.boundary.y + this.boundary.h / 2 ? 2 : 0);
		return this.children[index]!.getRegion(x, y);
	}

	/**
	 * 
	 * @param {Quadtree} region 
	 * @returns 
	 */
	getNeighboringRegions(region: Quadtree) {
		if(!(region instanceof Quadtree)) {
			throw new Error('[Quadtree::getNeighboringRegions] region must be a Quadtree');
		}

		// leaves touching or overlapping the given region, except the region itself
		const neighbors: Quadtree[] = [];

		const visit = (node: Quadtree): void => {
			if(node === region || !node.boundary.intersect(region.boundary)) {
				return;
			}

			if(node.divided) {
				for(const child of node.children) {
					visit(child);
				}
			}
			else {
				neighbors.push(node);
			}
		};

		visit(this);

		return neighbors;
	}

    /**
     * Finds and returns all Quadtree's Points that are in the requested area
     * @param {Quadtree.Rectangle} range The Rectangle where to find and returns all points
     * @returns {Quadtree.Point[]} Returns an array of all Points that are in the requested area.
     */
    query(range: QuadtreeRectangle): QuadtreePoint[] {
		if(!(range instanceof Quadtree.Rectangle)) {
			throw new Error('[Quadtree::query] range must be a Quadtree.Rectangle');
		}

		// leaf
		if(!this.divided) {
			if(range.wrap(this.boundary)) {
				return this.points;
			}
			else if(range.intersect(this.boundary)) {
				const found: QuadtreePoint[] = [];

				for(const p of this.points) {
					if(range.contains(p))
						found.push(p);
				}

				return found;
			}

			return [];
		}

		// node
		// totally wraps the boundary : add all leafs
		if(range.wrap(this.boundary)) {
			return this.getAllPoints();
		}

		// partially or does not collides the range
		const found: QuadtreePoint[] = [];

		found.push(...this.northwest.query(range));
		found.push(...this.northeast.query(range));
		found.push(...this.southwest.query(range));
		found.push(...this.southeast.query(range));

		return found;
    }

    /**
     * Delimits the bounds of the Quadtree and recursivly do it for its children
     * if it is splitted.<br>
     * Default stroke color is #141414, but you can change it.
     * @param {any} color The color of the limits. Default is #141414
     */
    show(color: any=20) {
        noFill();
        stroke(color);
        strokeWeight(1);
        strokeRect(this.boundary.x, this.boundary.y, this.boundary.w-1, this.boundary.h-1);

        if(this.divided) {
            this.northeast.show(color);
            this.northwest.show(color);
            this.southeast.show(color);
            this.southwest.show(color);
        }
    }

	/**
	 * Returns all the children of this tree and its regions.
	 * @returns {Quadtree.Point[]} A list of all children and subchildren of this tree
	 */
	getAllPoints(): QuadtreePoint[] {
		if(!this.divided)
			return this.points;

		const points: QuadtreePoint[] = [];

		for(const region of this.children)
			points.push(...region.getAllPoints());

		return points;
	}

    /**
     * Returns the total size of the tree, containing its point and the points of its children.
     * @returns {number} The total size of the tree (number of points contained inside it)
     */
    size(): number {
        let n = this.points.length;

        for(const region of this.children)
            n += region.size();

        return n;
    }
}





export class NoxCanvasModule {
	hud: any;
	render: any;
	update: any;
	constructor() {
		if(this.constructor === NoxCanvasModule) {
			throw new Error("[NoxCanvasModule] Object of Abstract Class cannot be created");
		}
	}
}

/**
 *
 * @param {NoxCanvasModule} module
 */
export const addModule = (module: NoxCanvasModule) => {
	if(!(module instanceof NoxCanvasModule)) {
		throw new Error("[addModule] given module does not extends NoxCanvasModule.");
	}

	if(typeof module.update === 'function')
		NOX_PV.updateModules.push(module);

	if(typeof module.render === 'function')
		NOX_PV.renderingModules.push(module);

	if(typeof module.hud === 'function')
		NOX_PV.hudModules.push(module);

	NOX_PV.modules.push(module);
};

/**
 * This will tell the library to log in the console the performances about the initialization of the canvas.
 */
export const logPerformances = () => {
	NOX_PV.logPerfs = true;
};


/** Easing function signature: (time, begin, change, duration) => value */
export type EaseFunction = (t: number, b: number, c: number, d: number) => number;

/** Shape of the library's private state. */
export interface NoxPrivateState {
	updateFunc: (delta: number) => void;
	drawFunc: () => void;
	drawHUDFunc: () => void;
	hasErrorThrown: boolean;
	modules: NoxCanvasModule[];
	updateModules: NoxCanvasModule[];
	renderingModules: NoxCanvasModule[];
	hudModules: NoxCanvasModule[];
	notSetup?: boolean;
	inSetup?: boolean;
	logPerfs: boolean;
	drawLoopInfo: { it: number; t0: number; t1: number; t2: number; freq: number; start?: number };
	drawCond: () => boolean;
	camera: {
		enabled: boolean;
		move: { from: Vector; length: Vector; duration: number; start: Time } | null;
	};
	cam: Camera | null;
	lut: string[];
	bFill: boolean;
	bStroke: boolean;
	/** flat stack, 5 values per entry: bFill, bStroke, fontSize, fontFamily, offsetLineBlur */
	stateStack: (boolean | string | number)[];
	keys: Record<string, boolean>;
	isMouseDown: boolean;
	oldMouseX: number;
	oldMouseY: number;
	isPointerLocked: boolean;
	swipexDown: number | null;
	swipeyDown: number | null;
	/** 0: disabled, 1: on every resize, 2: once the resize ended */
	autoResize: number;
	lastSwipe: 'left' | 'right' | 'up' | 'down' | null;
	bGuideLines: boolean;
	fontSize: string;
	fontFamily: string;
	offsetLineBlur: number;
	loop: boolean;
	/** a number until the page has loaded, then a Time */
	timer: Time;
	now: number;
	then: number;
	firstThen: number;
	interval: number;
	delta: number;
	counter: number;
	time_el: number;
	pixels?: ImageData;
	resizeEndedCallback?: ReturnType<typeof setTimeout>;
	easeFuncMap?: Record<string, EaseFunction>;
	colorTreatment: (...oColor: any[]) => string | CanvasGradient | CanvasPattern;
	perlin: {
		lod: number;
		unit: number;
		gradient: number[][];
		seed: number[];
		generateSeed: () => number[];
		get: (x: number, y: number, lod?: number, seed?: number[]) => number;
	};
	easeElastic: (type: string, t: number, b: number, c: number, d: number) => number;
}

/** Any value accepted as a color by the library (see NOX_PV.colorTreatment). */
export type Color = string | number | RGB | HEX | HSL | CanvasGradient | CanvasPattern;

// private vars
export const NOX_PV: NoxPrivateState = {
	updateFunc: () => {},
	drawFunc: () => {},
	drawHUDFunc: () => {},

	hasErrorThrown: false,

	modules: [],
	updateModules: [],
	renderingModules: [],
	hudModules: [],

	notSetup: true,
	logPerfs: false,
	drawLoopInfo: {
		it: 0,
		t0: 0, // start
		t1: 0, // update time
		t2: 0, // draw time
		freq: 720
	},
	/**
	 * Default draw condition - run in every cases
	 * Do not use it. Use setDrawCondition instead.
	 */
	drawCond: () => true,

    camera: {
        enabled: true,
        move: null
    },

    cam: null,

	lut: [],

	// either the fill | stroke is enable
	bFill: true, bStroke: true,
	// saved library state for push()/pop()
	stateStack: [],

	// pressed keys
	keys: {},
	// boolean - mouse down
	isMouseDown: false,
	// last frame mouse's position to know the mouse direction
	oldMouseX: 0, oldMouseY: 0,

	// boolean - pointer lock
	isPointerLocked: false,

	// swipe direction
	swipexDown: null, swipeyDown: null,
	// automatic canvas resizing
	autoResize: 0,
	// swipe direction
	lastSwipe: null,

	// guide lines (cyan)
	bGuideLines: false,

	// default text size & font-family
	fontSize: '12px',
	fontFamily: 'Monospace',

	offsetLineBlur: 0.5,

	loop: true,

	timer: 0 as unknown as Time,
	now: 0, then: Date.now(), firstThen: Date.now(), interval: 1000 / fps, delta: 0, counter: 0, time_el: 0,

	// Treat color's entries
	colorTreatment: (...oColor: any[]): string | CanvasGradient | CanvasPattern => {
		const n = oColor.length;
		const color0 = oColor[0];

		if(color0 instanceof CanvasGradient || color0 instanceof CanvasPattern)
			return color0;

		// color class instance
		else if(color0 instanceof HEX || color0 instanceof RGB || color0 instanceof HSL)
			return color0.toString();

		// rgb[a]
		else if(n > 0 && n < 5 && oColor.every(c => typeof c === 'number')) {
			let p = 'rgb';
			let g = 0, b = 0, a = 0;

			if(n === 3 || n === 4) {
				g = 1;
				b = 2;
			}
			if(n === 2 || n === 4) {
				p += 'a';
				a = n-1;
			}

			let color = `${p}(${color0}, ${oColor[g]}, ${oColor[b]}`;

			if(a > 0)
				color += `, ${oColor[a]}`;

			color += ')';

			return color;
		}

		// hex, hsl[a], rgb[a], color name
		else if(n === 1 && typeof color0 === 'string') {
			const sColor = color0.replace(/\s/gi, '');

			const reg: Record<string, RegExp> = {
				hex: /^#([0-9a-z]{3}){1,2}$/i,
				rgb: /^rgba?\((\d{1,3},){2}\d{1,3}(,(0|1|(0?\.\d+)))?\)$/,
				hsl: /^hsl\(\d{1,3},\d{1,3}%,\d{1,3}%\)$/,
				hsla: /^hsla\(\d{1,3},\d{1,3}%,\d{1,3}%,(0|1|(0?.\d+))\)$/,
				name: /^\w{3,30}$/
			};

			for(const regex in reg) {
				if(reg[regex]!.test(sColor))
					return sColor;
			}
		}

		// default returned color if bad entry
		return '#000';
	},

	perlin: {
		lod: 10,
		unit: 1.0,
		gradient: [],
		seed: [],
		generateSeed: () => {
			// Fisher-Yates shuffle of [0..255], duplicated to 512 entries so lookups never overflow
			const p = Array.from({ length: 256 }, (_, i) => i);

			for(let i = 255; i > 0; i--) {
				const j = Math.floor(Math.random() * (i + 1));
				[p[i], p[j]] = [p[j]!, p[i]!];
			}

			return p.concat(p);
		},
		get: (x: number, y: number, lod=NOX_PV.perlin.lod, seed=NOX_PV.perlin.seed) => {
			// adapt the resolution
			x /= lod;
			y /= lod;

			// get table integer indexes
			const [x0, y0] = [floor(x), floor(y)];

			// get decimal part (dx,dy) & create mask (ii, jj)
			const [dx, dy, ii, jj] = [x - x0, y - y0, x0 & 255, y0 & 255];

			// recover vectors
			const stuv: number[] = [];
			for(let i=0; i < 4; i++) {
				const v = seed[ii + i % 2 + seed[jj + floor(i / 2)]!]! % NOX_PV.perlin.gradient.length;
				stuv.push(NOX_PV.perlin.gradient[v]![0]! * (dx - i % 2) + NOX_PV.perlin.gradient[v]![1]! * (dy - floor(i / 2)));
			}

			// smoothing
			const [Cx, Cy] = [3 * dx * dx - 2 * dx * dx * dx, 3 * dy * dy - 2 * dy * dy * dy];
			const [Li1, Li2] = [stuv[0]! + Cx * (stuv[1]! - stuv[0]!), stuv[2]! + Cx * (stuv[3]! - stuv[2]!)];

			return Li1 + Cy * (Li2 - Li1);
		}
	},

	easeElastic: (type: string, t: number, b: number, c: number, d: number) => {
		if(t === 0) return b;
		if((t /= d) === 1) return b + c;
		const p = d * .45;
		const s = p / ((c < 0) ? 4 : (2 * PI) * 1.57);
		const x = sin((t * d - s) * (2 * PI) / p);
		return (
            // in
            (type === 'in') ?
                -(c * pow(2, 10 * --t) * x) + b :
            // out
            (type === 'out') ?
                c * pow(2, -10 * t) * x + c + b :
            // in-out
            (t < 1) ?
                c * pow(2, 10 * --t) * x * -.5 + b :
                c * pow(2, -10 * --t) * x * .5 + c + b
        );
	}
};

NOX_PV.perlin.gradient = [
	[NOX_PV.perlin.unit, NOX_PV.perlin.unit],
	[-NOX_PV.perlin.unit, NOX_PV.perlin.unit],
	[NOX_PV.perlin.unit, -NOX_PV.perlin.unit],
	[-NOX_PV.perlin.unit, -NOX_PV.perlin.unit]
];

for(let i=0; i < 256; i++) {
	NOX_PV.lut[i] = (i < 16 ? '0' : '') + (i).toString(16);
}

NOX_PV.easeFuncMap = {
	linear: easeLinear,
	quadIn: easeInQuad, quadOut: easeOutQuad, quadInOut: easeInOutQuad,
	sineIn: easeInSine, sineOut: easeOutSine, sineInOut: easeInOutSine,
	expoIn: easeInExpo, expoOut: easeOutExpo, expoInOut: easeInOutExpo,
	circIn: easeInCirc, circOut: easeOutCirc, circInOut: easeInOutCirc,
	cubicIn: easeInCubic, cubicOut: easeOutCubic, cubicInOut: easeInOutCubic,
	quartIn: easeInQuart, quartOut: easeOutQuart, quartInOut: easeInOutQuart,
	quintIn: easeInQuint, quintOut: easeOutQuint, quintInOut: easeInOutQuint,
	backIn: easeInBack, backOut: easeOutBack, backInOut: easeInOutBack,
	elasticIn: easeInElastic, elasticOut: easeOutElastic, elasticInOut: easeInOutElastic
};


export const camera = new Camera();
NOX_PV.cam = camera;

export const mouseWorldPos = new Vector(0, 0);

/**
 * initialize everything from here
 * When the page has loaded
 */
// initialize all the canvas's environment, when window is ready
(() => {
	window && window.addEventListener('load', () => {
		const t0 = performance.now();

		// the minimum between document width | height
		MIN_DOC_SIZE = min(documentWidth(), documentHeight());

		// if user created a setup function
		if(typeof setup === 'function') {
			NOX_PV.inSetup = true;
			setup();
			delete NOX_PV.notSetup;

		}

		window.addEventListener('error', e => {
			NOX_PV.hasErrorThrown = true;
			console.warn("An error has been thrown, thus, the renderer has stopped to avoid further issues.");
			console.error(e);
		});

		const t1 = performance.now();

		if(typeof draw === 'function') {
			NOX_PV.drawFunc = draw;
		}

		if(typeof drawHUD === 'function') {
			NOX_PV.drawHUDFunc = drawHUD;
		}

		if(typeof update === 'function') {
			NOX_PV.updateFunc = update;
		}

		/**
		 * Calculate the {top, left} offset of a DOM element
		 * @param {Element} elt the dom Element
		 */

		// if the user created the canvas on the setup function
		if(canvas) {
			canvas.addEventListener('pointerdown', e => {
				canvas.setPointerCapture(e.pointerId);

				NOX_PV.isMouseDown = true;

				const rect = canvas.getBoundingClientRect();

				dragPoint = {
					x: e.clientX - rect.left,
					y: e.clientY - rect.top
				};

				if(typeof mouseDown === 'function')
					mouseDown(e);

				canvas.addEventListener('pointerup', () => {
					try {
						canvas.releasePointerCapture(e.pointerId);
					} catch(e) {}

					dragPoint = null;

					NOX_PV.isMouseDown = false;

					if(typeof mouseUp === 'function')
						mouseUp(e);
				}, { once: true });
			});

			canvas.addEventListener('pointermove', e => {
				const rect = canvas.getBoundingClientRect();
				mouseX = e.clientX - rect.left;
				mouseY = e.clientY - rect.top;

				mouseDirection.x = e.movementX;
				mouseDirection.y = e.movementY;

				if(NOX_PV.isMouseDown) {
					// same frame of reference as dragPoint (canvas-relative)
					const xUp = mouseX;
					const yUp = mouseY;

					const xDiff = dragPoint!.x - xUp;
					const yDiff = dragPoint!.y - yUp;

					let swipeDir: 'left' | 'right' | 'up' | 'down';

					if(abs(xDiff) > abs(yDiff))
						swipeDir = (xDiff > 0)? 'left' : 'right';
					else
						swipeDir = (yDiff > 0)? 'up' : 'down';

					NOX_PV.lastSwipe = swipeDir;

					if(typeof onSwipe === 'function') {
						onSwipe(swipeDir);
					}

					if(typeof onDrag === 'function') {
						onDrag(e);
					}
				}
				else if(typeof mouseMove === 'function') {
					mouseMove(e);
				}
			});


			if(typeof onClick === 'function') canvas.addEventListener('click', onClick);
			if(typeof mouseEnter === 'function') canvas.addEventListener('mouseenter', mouseEnter);
			if(typeof mouseLeave === 'function') canvas.addEventListener('mouseleave', mouseLeave);
			if(typeof mouseWheel === 'function') canvas.addEventListener('wheel', mouseWheel);
			if(typeof onContextmenu === 'function') canvas.addEventListener('contextmenu', onContextmenu);
			if(typeof onDblClick === 'function') canvas.addEventListener('dblclick', onDblClick);
		}


		// keyboard events

		// key pressed
		window.addEventListener('keypress', e => {
			NOX_PV.keys[e.code] = true;

			if(typeof keyPress === 'function')
				keyPress(e);
		});


		// key downed
		window.addEventListener('keydown', e => {
			NOX_PV.keys[e.code] = true;

			if(typeof keyDown === 'function')
				keyDown(e);
		});


		// key upped
		window.addEventListener('keyup', e => {
			NOX_PV.keys[e.code] = false;

			if(typeof keyUp === 'function')
				keyUp(e);
		});

		// release every key when the window loses focus (keyup would never be received)
		window.addEventListener('blur', () => {
			NOX_PV.keys = {};
		});

		// when user resize window or document
		window.addEventListener('resize', () => {
			const newWidth = document.documentElement.clientWidth,
				newHeight = document.documentElement.clientHeight;

			// avoids performance's hit if the user plays to resize a lot
			// if never defined before, it does not throw an error
			clearTimeout(NOX_PV.resizeEndedCallback);

			NOX_PV.resizeEndedCallback = setTimeout(() => {
				MIN_DOC_SIZE = min(newWidth, newHeight);
				NOX_PV.loop = true;

				if(NOX_PV.autoResize === 2) {
					setCanvasSize(newWidth, newHeight);
				}

				if(typeof onResizeEnd === 'function')
					onResizeEnd(newWidth, newHeight);
			}, 100);

			if(NOX_PV.autoResize === 1) {
				setCanvasSize(newWidth, newHeight);
			}

			if(typeof onResize === 'function')
				onResize(newWidth, newHeight);
		});

		if(typeof onBlur === 'function') window.addEventListener('blur', onBlur);
		if(typeof onFocus === 'function') window.addEventListener('focus', onFocus);
		if(typeof onOnline === 'function') window.addEventListener('online', onOnline);
		if(typeof onOffline === 'function') window.addEventListener('offline', onOffline);

		const t2 = performance.now();

		if(NOX_PV.logPerfs) {
			const perfData = {
				setup: { ms: (t1 - t0) },
				InitWorld: { ms: (t2 - t1) }
			};

			console.info('Performances while initializing the canvas environment :');
			console.table(perfData);
		}

		NOX_PV.timer = new Time();

		drawLoop();
	}, {
		once: true
	});
})();
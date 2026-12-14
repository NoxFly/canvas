import { canvas, ctx, height, setCanvas, setCtx, setHeight, setWidth, width } from '../bindings';
import { documentHeight, documentWidth } from '../platform/browser';
import type { Paint } from '../render/canvas2d/paint';
import { toCanvasStyle } from '../render/canvas2d/paint';
import { NOX_PV } from '../state';
import { camera } from './camera';

/**
 * Resizes the canvas, affecting context too.
 * @param {number} newWidth canvas width
 * @param {number} newHeight canvas height
 */
export const setCanvasSize = (newWidth: number, newHeight: number) => {
	if (canvas && ctx) {
		const PIXEL_RATIO = window.devicePixelRatio || 1;

		canvas.style.width = newWidth + 'px';
		canvas.style.height = newHeight + 'px';

		canvas.width = newWidth * PIXEL_RATIO;
		canvas.height = newHeight * PIXEL_RATIO;

		// resizing the canvas resets its context : restore the HiDPI transform
		ctx.setTransform(PIXEL_RATIO, 0, 0, PIXEL_RATIO, 0, 0);
		ctx.fontKerning = 'normal';

		setWidth(newWidth);
		setHeight(newHeight);

		camera.size.set(width, height);
	} else {
		console.warn('No canvas created yet, so cannot apply changes for its size.');
	}
};

/**
 * Either enables or disables the automatic canvas resizing.
 * @param {boolean} enable Either it has to enable or not this feature.
 * @param {boolean} onceDone Either it has to resize when the user stopped resize the page or at any resize moment.
 */
export const setAutoResize = (enable: boolean, onceDone: boolean = true) => {
	NOX_PV.autoResize = enable ? (onceDone ? 2 : 1) : 0;
};

/**
 * Creates a new canvas. If already created, then remove the current one and create another canvas
 * @param {number} w width of the canvas
 * @param {number} h height of the canvas
 * @param {Paint} bg canvas background color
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
export const createCanvas = (
	w: number | null = null,
	h: number | null = null,
	bg: Paint = '#000',
	requestPointerLock: boolean = false,
	container: HTMLElement = document.body,
): HTMLCanvasElement | undefined => {
	if (!('inSetup' in NOX_PV)) {
		console.warn('[Warning] createCanvas : usable only inside the setup() function.');
		return;
	}

	if (!container) {
		console.warn('Canvas container is null. Aborting canvas creation.');
		return;
	}

	if (w == null && h == null) {
		if (container === document.body) {
			w = documentWidth();
			h = documentHeight();
		} else {
			w = container.clientWidth;
			h = container.clientHeight;
		}
	}

	if (w! <= 0 || h! <= 0) {
		console.warn('Canvas size must be higher than 0');
		return;
	}

	// if canvas already created, then remove it and recreate it
	if (canvas != null) {
		canvas.remove();
		setCanvas(null!);
		setCtx(null!);
	}

	const PIXEL_RATIO = window.devicePixelRatio || 1;

	setCanvas(document.createElement('canvas'));

	setWidth(w!);
	setHeight(h!);

	canvas.width = width * PIXEL_RATIO;
	canvas.height = height * PIXEL_RATIO;
	canvas.style.width = width + 'px';
	canvas.style.height = height + 'px';

	canvas.id = 'nox-canvas';
	canvas.style.background = toCanvasStyle(bg) as string;

	camera.size.set(width, height);

	container.appendChild(canvas);

	if (requestPointerLock) {
		document.addEventListener(
			'pointerlockchange',
			() => {
				if (!document.pointerLockElement || document.pointerLockElement.id != 'nox-canvas') {
					NOX_PV.isPointerLocked = false;
				}
			},
			false,
		);

		canvas.addEventListener('click', () => {
			if (!NOX_PV.isPointerLocked) {
				NOX_PV.isPointerLocked = true;
				canvas.requestPointerLock();
			}
		});
	}

	setCtx(canvas.getContext('2d')!);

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

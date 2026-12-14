import { canvas, ctx } from '../../bindings';
import { NOX_PV } from '../../state';
import { toCanvasStyle } from './paint';

/**
 * Applies a shadow to the shape that needs to be drawn.
 * @param {*} shadowColor The shadow's color
 * @param {number} shadowBlur The shadow's blur. Can be used for glow effect
 * @param {number} shadowOffsetX The shadow X-Axis offset
 * @param {number} shadowOffsetY The shadow Y-Axis offset
 */
export const setShadow = (
	shadowColor: any,
	shadowBlur: number = 0,
	shadowOffsetX: number = 0,
	shadowOffsetY: number = 0,
) => {
	ctx.shadowColor = toCanvasStyle(shadowColor) as string;
	ctx.shadowBlur = shadowBlur;
	ctx.shadowOffsetX = shadowOffsetX;
	ctx.shadowOffsetY = shadowOffsetY;
};

/**
 * Removes the shadow settings if there's any.
 */
export const removeShadow = () => {
	ctx.shadowColor = 'rgba(0, 0, 0, 0)';
	ctx.shadowBlur = 0;
	ctx.shadowOffsetX = 0;
	ctx.shadowOffsetY = 0;
};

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
	canvas.style.backgroundColor = toCanvasStyle(...color) as string;
};

/**
 * Sets the stroke color for next shapes to draw
 * @param  {...any} color Stroke color
 */
export const stroke = (...color: any[]) => {
	ctx.strokeStyle = toCanvasStyle(...color);
	NOX_PV.bStroke = true;
};

/**
 * Sets the strokeweight for next shapes to draw
 * @param {number} weight weight of the stroke
 */
export const strokeWeight = (weight: number) => {
	ctx.lineWidth = weight;
	NOX_PV.offsetLineBlur = weight % 2 === 0 ? 0 : 0.5;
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
	ctx.fillStyle = toCanvasStyle(...color);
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
export const createLinearGradient = (x1: number, y1: number, x2: number, y2: number): CanvasGradient =>
	ctx.createLinearGradient(x1, y1, x2, y2);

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
export const makeLinearGradient = (
	x1: number,
	y1: number,
	x2: number,
	y2: number,
	...params: (number | string)[]
): CanvasGradient => {
	if (params.length % 2 !== 0) {
		throw new Error('you have to tell params by pair (offset, color). Odd number of arguments given.');
	}

	const grad = createLinearGradient(x1, y1, x2, y2);

	for (let i = 0; i < params.length; i += 2) {
		const offset = params[i] as number;
		const color = toCanvasStyle(params[i + 1]);

		grad.addColorStop(offset, color as string);
	}

	return grad;
};

/**
 * Sets line dashes to current path
 * @param {Array} array line dash to set to the current path
 * @example
 * setLineDash([5, 15])
 */
export const setLineDash = (array: number[]) => {
	if (!Array.isArray(array)) {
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
};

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
 * Sets the line dash offset.
 * @param {number} value A float specifying the amount of the line dash offset. The default value is 0.0.
 * @example
 * lineDashOffset(1)
 */
export const lineDashOffset = (value: number = 0.0) => {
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
export const lineJoin = (type: 'round' | 'bevel' | 'miter') => {
	ctx.lineJoin = type;
};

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
export const createPattern = (
	image: CanvasImageSource,
	repetition: 'repeat' | 'repeat-x' | 'repeat-y' | 'no-repeat' = 'repeat',
) => {
	return ctx.createPattern(image, repetition);
};

/**
 * Enables image's smoothing.
 * Context needs to exist
 * @example
 * enableSmoothing();
 */
export const enableSmoothing = () => {
	if (ctx) ctx.imageSmoothingEnabled = true;
};

/**
 * Disables image's smoothing.
 * Context needs to exist.
 * @example
 * disableSmoothing();
 */
export const disableSmoothing = () => {
	if (ctx) ctx.imageSmoothingEnabled = false;
};

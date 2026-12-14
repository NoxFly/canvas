import { canvas, ctx, height, pixels, setPixels, width } from '../../bindings';
import { NOX_PV } from '../../state';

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
export const createImageData = function (
	widthOrImageData: number | ImageData,
	height: number | null = null,
): ImageData {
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
export const putImageData = (
	imageData: ImageData,
	dx: number,
	dy: number,
	dirtyX: number | null = null,
	dirtyY: number | null = null,
	dirtyWidth: number | null = null,
	dirtyHeight: number | null = null,
) => {
	if (dirtyX === null) {
		ctx.putImageData(imageData, dx, dy);
	} else {
		ctx.putImageData(imageData, dx, dy, dirtyX, dirtyY!, dirtyWidth!, dirtyHeight!);
	}
};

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
export const getImageData = (sx: number, sy: number, sw: number, sh: number): ImageData =>
	ctx.getImageData(sx, sy, sw, sh);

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
export const drawImage = (
	image: CanvasImageSource,
	sx: number,
	sy: number,
	sWidth: number | null = null,
	sHeight: number | null = null,
	dx: number | null = null,
	dy: number | null = null,
	dWidth: number | null = null,
	dHeight: number | null = null,
) => {
	if (sWidth === null) {
		ctx.drawImage(image, sx, sy);
	} else if (dx === null) {
		ctx.drawImage(image, sx, sy, sWidth, sHeight!);
	} else {
		ctx.drawImage(image, sx, sy, sWidth, sHeight!, dx, dy!, dWidth!, dHeight!);
	}
};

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
	if (ctx instanceof CanvasRenderingContext2D && canvas instanceof HTMLCanvasElement) {
		NOX_PV.pixels = ctx.createImageData(canvas.width, canvas.height);
		setPixels(NOX_PV.pixels.data);

		for (let i = 0; i < width * height; i++) {
			pixels![i * 4 + 3] = 255; // enable max opacity (to see each pixels)
		}
	} else {
		console.warn("Can't load canvas's pixels : no existing context found.");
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
	if (typeof pixels !== 'undefined' && ctx instanceof CanvasRenderingContext2D) {
		ctx.putImageData(NOX_PV.pixels!, 0, 0);
	}
};

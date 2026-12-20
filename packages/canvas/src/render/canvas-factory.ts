/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The only place that makes canvases off the screen. It works on the page and in a worker, where there is no
 * `document`: the library never calls `document.createElement("canvas")` anywhere else. @internal
 */

/** A DOM canvas or an `OffscreenCanvas`: both have a size, `getContext` and the WebGL context events. */
export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

/** A 2D context of a DOM canvas or of an `OffscreenCanvas`: the drawing methods are the same. */
export type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

let measuring: Context2D | null = null;

/** A canvas that is not on the screen: a DOM canvas when there is a `document`, else an `OffscreenCanvas`. */
export function createCanvas(width: number, height: number): AnyCanvas {
    if (typeof document === "undefined") {
        return new OffscreenCanvas(width, height);
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

/**
 * A canvas with its 2D context; `settings` as `getContext` takes them (`willReadFrequently` for a
 * canvas read back on the CPU: SDF glyphs, normal maps). Throws when the browser gives no 2D context.
 */
export function create2d(
    width: number,
    height: number,
    settings?: CanvasRenderingContext2DSettings,
): { canvas: AnyCanvas; context: Context2D } {
    const canvas = createCanvas(width, height);
    const context = canvas.getContext("2d", settings) as Context2D | null;

    if (!context) {
        throw new Error("canvas: the browser gives no 2D context");
    }

    return { canvas, context };
}

/** One shared 1×1 context to measure text (`font` then `measureText`): the WebGL renderer and `/text`. */
export function measureContext(): Context2D {
    measuring ??= create2d(1, 1).context;
    return measuring;
}

/** The font set of this thread: `document.fonts` on the page, `self.fonts` in a worker; `null` without one. */
export function fontSet(): FontFaceSet | null {
    const scope = (typeof document === "undefined" ? globalThis : document) as { fonts?: FontFaceSet };
    return scope.fonts ?? null;
}

/** PNG (or `type`) of a canvas: `toBlob` for a DOM canvas, `convertToBlob` for an `OffscreenCanvas`. */
export function canvasToBlob(canvas: AnyCanvas, type = "image/png", quality?: number): Promise<Blob> {
    if ("convertToBlob" in canvas) {
        const options: ImageEncodeOptions = quality === undefined ? { type } : { type, quality };
        return canvas.convertToBlob(options);
    }

    return new Promise((resolve, reject) => {
        const done = (blob: Blob | null): void => {
            if (blob) {
                resolve(blob);
            } else {
                reject(new Error(`canvasToBlob: the canvas cannot be encoded as ${type}`));
            }
        };

        canvas.toBlob(done, type, quality);
    });
}

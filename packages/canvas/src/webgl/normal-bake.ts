/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Makes normal maps on the CPU: from a height map (Sobel), or from the outline of a sprite (exact distance to its
 * edge, a bevel, plus the relief of its luminance). The whole computation is one pure kernel, so that it also runs
 * in a worker (`runTask`) for the asynchronous variants.
 */
import { runTask } from "../core/task-worker";
import { type AnyCanvas, create2d } from "../render/canvas-factory";
import { type ImageSource, imageOf, VERSION } from "../render/image-source";
import type { NormalMapFormat } from "../render/normal-map";
import { sourceSize } from "../render/source-size";

/** The pixels of a picture, RGBA, row by row from the top: an `ImageData` is one. */
export interface NormalPixels {
    readonly data: Uint8ClampedArray;
    readonly width: number;
    readonly height: number;
}

/** Which value of a pixel is its height: its luminance, or one of its channels. */
export type HeightChannel = "luma" | "r" | "g" | "b" | "a";

/** The shape of a bevel across its width: a quarter of a circle (rounded), or a straight slope. */
export type BevelProfile = "round" | "linear";

/** What both generators share. */
export interface NormalBakeOptions {
    /** How steep the relief is. Default 2 for {@link normalFromHeight}, 1 for {@link normalFromAlpha}. */
    strength?: number;
    /** The picture repeats: its edges join the opposite ones (a texture drawn as a pattern). Default `false`. */
    wrap?: boolean;
    /** Default `"opengl"` (green up the picture); `"directx"` points green down it. */
    format?: NormalMapFormat;
}

/** Settings of {@link normalFromHeight}. */
export interface NormalFromHeightOptions extends NormalBakeOptions {
    /** Which value is the height, black low and white high. Default `"luma"`. */
    channel?: HeightChannel;
}

/** The size of the cells of a grid, in pixels: each cell has its own edges (bricks, tiles). */
export interface NormalCells {
    width: number;
    height: number;
}

/** Settings of {@link normalFromAlpha}. */
export interface NormalFromAlphaOptions extends NormalBakeOptions {
    /** The width of the bevel, in pixels, from the edge of the outline inward. Default 4. */
    bevel?: number;
    /** The shape of the bevel. Default `"round"`. */
    profile?: BevelProfile;
    /** How much the luminance of the picture adds its own relief inside the outline, from 0 to 1. Default 0.3. */
    detail?: number;
    /** Cuts the picture in cells that each have their own edges: the tiles of a tileset, opaque bricks. */
    cells?: NormalCells;
}

/** {@link normalPixels} from a height map. */
export interface NormalPixelsFromHeight extends NormalFromHeightOptions {
    from: "height";
}

/** {@link normalPixels} from the outline (the alpha) of a picture. */
export interface NormalPixelsFromAlpha extends NormalFromAlphaOptions {
    from: "alpha";
}

/** Settings of {@link normalPixels}: what the normals come from, and the settings of that generator. */
export type NormalPixelsOptions = NormalPixelsFromHeight | NormalPixelsFromAlpha;

/** What the kernel is given: the pixels and the settings. @internal */
export interface NormalBakeInput extends NormalPixels {
    readonly options: NormalPixelsOptions;
}

/** From this size (256 × 256 pixels, in bytes), the asynchronous variants compute in a worker. */
const WORKER_BYTES = 256 * 256 * 4;

/**
 * The whole computation, as one pure function (a kernel of `runTask`): nothing from outside its body, so that a
 * worker can run it from its text. Heights first, then a Sobel gradient, then the normal of each pixel,
 * `normalize(−∂h/∂x · s, ∂h/∂y · s, 1)` with y going down the picture: green is up (OpenGL). @internal
 */
export function normalBakeKernel(input: NormalBakeInput): NormalPixels {
    const { data, width, height, options } = input;
    const count = width * height;
    const heights = new Float32Array(count);
    const fromAlpha = options.from === "alpha";
    const strength = options.strength ?? (fromAlpha ? 1 : 2);
    const green = options.format === "directx" ? -1 : 1;
    const cells = fromAlpha ? options.cells : undefined;
    const cellWidth = cells ? Math.max(1, Math.round(cells.width)) : width;
    const cellHeight = cells ? Math.max(1, Math.round(cells.height)) : height;
    const wrap = options.wrap === true && !cells;
    // what lies past an edge: the other side (wrap), nothing (outside an outline), or the edge pixel again
    const zeroOutside = fromAlpha && !wrap;

    const luma = (i: number): number => {
        const r = data[i * 4] ?? 0;
        const g = data[i * 4 + 1] ?? 0;
        const b = data[i * 4 + 2] ?? 0;
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    };

    const isInside = (i: number): boolean => (data[i * 4 + 3] ?? 0) >= 128;

    // squared distance of each sample of f to the nearest site (f = 0), by the lower envelope of the parabolas
    // rooted at each sample (Felzenszwalb and Huttenlocher, exact, linear)
    const longest = 3 * Math.max(cellWidth, cellHeight) + 4;
    const roots = new Int32Array(longest);
    const bounds = new Float64Array(longest + 1);
    const line = new Float64Array(longest);
    const lineOut = new Float64Array(longest);

    const envelope = (f: Float64Array, n: number, out: Float64Array): void => {
        let k = 0;
        roots[0] = 0;
        bounds[0] = -Infinity;
        bounds[1] = Infinity;

        for (let q = 1; q < n; q++) {
            const fq = (f[q] ?? 0) + q * q;
            let root = roots[k] ?? 0;
            let s = (fq - (f[root] ?? 0) - root * root) / (2 * q - 2 * root);

            while (s <= (bounds[k] ?? 0)) {
                k--;
                root = roots[k] ?? 0;
                s = (fq - (f[root] ?? 0) - root * root) / (2 * q - 2 * root);
            }

            k++;
            roots[k] = q;
            bounds[k] = s;
            bounds[k + 1] = Infinity;
        }

        k = 0;

        for (let q = 0; q < n; q++) {
            while ((bounds[k + 1] ?? 0) < q) {
                k++;
            }

            const root = roots[k] ?? 0;
            const dq = q - root;
            out[q] = dq * dq + (f[root] ?? 0);
        }
    };

    // one row or column of a grid, read with a stride, through the envelope; a periodic one is laid three times
    // in a row so that its sites on the other side count, and the middle copy kept
    const transformLine = (grid: Float32Array, start: number, stride: number, n: number, periodic: boolean): void => {
        const copies = periodic ? 3 : 1;

        for (let q = 0; q < n; q++) {
            line[q] = grid[start + q * stride] ?? 0;
        }

        if (periodic) {
            line.copyWithin(n, 0, n);
            line.copyWithin(2 * n, 0, n);
        }

        envelope(line, n * copies, lineOut);
        const offset = periodic ? n : 0;

        for (let q = 0; q < n; q++) {
            grid[start + q * stride] = lineOut[q + offset] ?? 0;
        }
    };

    // squared distances in a grid: by columns, then by rows of the column results (separable, still exact)
    const transformGrid = (grid: Float32Array, gridWidth: number, gridHeight: number, periodic: boolean): void => {
        for (let x = 0; x < gridWidth; x++) {
            transformLine(grid, x, gridWidth, gridHeight, periodic);
        }

        for (let y = 0; y < gridHeight; y++) {
            transformLine(grid, y * gridWidth, 1, gridWidth, periodic);
        }
    };

    // a row or a column of a grid blurred by the binomial kernel (1 4 6 4 1) / 16: a Gaussian of one pixel,
    // past the ends the other side (periodic) or the end sample again
    const blurLine = (grid: Float32Array, start: number, stride: number, n: number, periodic: boolean): void => {
        for (let q = 0; q < n; q++) {
            line[q] = grid[start + q * stride] ?? 0;
        }

        const at = (q: number): number => {
            const index = periodic ? (q + 2 * n) % n : Math.min(Math.max(q, 0), n - 1);
            return line[index] ?? 0;
        };

        for (let q = 0; q < n; q++) {
            let sum: number;

            // the ends only look past them
            if (q >= 2 && q < n - 2) {
                const sides = (line[q - 2] ?? 0) + (line[q + 2] ?? 0);
                const near = (line[q - 1] ?? 0) + (line[q + 1] ?? 0);
                sum = sides + 4 * near + 6 * (line[q] ?? 0);
            } else {
                sum = at(q - 2) + 4 * at(q - 1) + 6 * at(q) + 4 * at(q + 1) + at(q + 2);
            }

            grid[start + q * stride] = sum / 16;
        }
    };

    // how far each pixel is inside the outline: the distance to the edge, negative outside. The edge is half a pixel
    // from the centers on both sides of it: two exact transforms (to the nearest pixel outside, to the nearest one
    // inside). Then blurred by one pixel: the stairs of a slanted edge would ripple the bevel, and a blur keeps a
    // distance that grows straight as it is. The edges of the picture, or of each cell, are outside (a margin of
    // two pixels around), unless the picture wraps.
    const signedDistances = (): Float32Array => {
        const result = new Float32Array(count);
        const far = 1e20;
        const margin = wrap ? 0 : 2;
        const gridWidth = cellWidth + 2 * margin;
        const gridHeight = cellHeight + 2 * margin;
        const inward = new Float32Array(gridWidth * gridHeight);
        const outward = new Float32Array(gridWidth * gridHeight);

        for (let y0 = 0; y0 < height; y0 += cellHeight) {
            for (let x0 = 0; x0 < width; x0 += cellWidth) {
                const w = Math.min(cellWidth, width - x0) + 2 * margin;
                const h = Math.min(cellHeight, height - y0) + 2 * margin;

                for (let y = 0; y < h; y++) {
                    for (let x = 0; x < w; x++) {
                        const px = x0 + x - margin;
                        const py = y0 + y - margin;
                        const inPicture = px >= x0 && px < x0 + w - 2 * margin && py >= y0 && py < y0 + h - 2 * margin;
                        const inside = inPicture && isInside(py * width + px);
                        inward[y * w + x] = inside ? far : 0;
                        outward[y * w + x] = inside ? 0 : far;
                    }
                }

                transformGrid(inward, w, h, wrap);
                transformGrid(outward, w, h, wrap);

                for (let k = 0; k < w * h; k++) {
                    const toOutside = Math.sqrt(inward[k] ?? 0);
                    const toInside = Math.sqrt(outward[k] ?? 0);
                    inward[k] = toOutside > 0 ? toOutside - 0.5 : 0.5 - toInside;
                }

                for (let x = 0; x < w; x++) {
                    blurLine(inward, x, w, h, wrap);
                }

                for (let y = 0; y < h; y++) {
                    blurLine(inward, y * w, 1, w, wrap);
                }

                for (let y = margin; y < h - margin; y++) {
                    for (let x = margin; x < w - margin; x++) {
                        result[(y0 + y - margin) * width + x0 + x - margin] = inward[y * w + x] ?? 0;
                    }
                }
            }
        }

        return result;
    };

    if (fromAlpha) {
        const bevel = Math.max(options.bevel ?? 4, 0);
        const detail = options.detail ?? 0.3;
        const round = (options.profile ?? "round") === "round";
        const distance = signedDistances();
        // a straight bevel rises by its width: at strength 1, a slope of 45° (the Sobel response is 8 × the slope)
        const rise = bevel / 8;

        for (let i = 0; i < count; i++) {
            if (!isInside(i)) {
                continue;
            }

            const across = bevel > 0 ? (distance[i] ?? 0) / bevel : 1;
            const t = Math.min(Math.max(across, 0), 1);
            const profile = round ? Math.sqrt(1 - (1 - t) * (1 - t)) : t;
            heights[i] = profile * (rise + detail * luma(i));
        }
    } else {
        const channel = options.channel ?? "luma";
        const offset = { luma: -1, r: 0, g: 1, b: 2, a: 3 }[channel];

        for (let i = 0; i < count; i++) {
            heights[i] = offset < 0 ? luma(i) : (data[i * 4 + offset] ?? 0) / 255;
        }
    }

    // the height at (x, y), or past the edge of the cell [x0, x1) × [y0, y1): wrapped, nothing, or the edge again
    const heightAt = (x: number, y: number, x0: number, y0: number, x1: number, y1: number): number => {
        let px = x;
        let py = y;

        if (px < x0 || px >= x1 || py < y0 || py >= y1) {
            if (wrap) {
                px = (px + width) % width;
                py = (py + height) % height;
            } else if (zeroOutside) {
                return 0;
            } else {
                px = Math.min(Math.max(px, x0), x1 - 1);
                py = Math.min(Math.max(py, y0), y1 - 1);
            }
        }

        return heights[py * width + px] ?? 0;
    };

    const out = new Uint8ClampedArray(count * 4);

    for (let y = 0; y < height; y++) {
        const y0 = y - (y % cellHeight);
        const y1 = Math.min(y0 + cellHeight, height);

        const rowInside = y > y0 && y < y1 - 1;

        for (let x = 0; x < width; x++) {
            const x0 = x - (x % cellWidth);
            const x1 = Math.min(x0 + cellWidth, width);
            const i = y * width + x;
            let gx: number;
            let gy: number;

            // most pixels have their 8 neighbours in their cell: read them straight
            if (rowInside && x > x0 && x < x1 - 1) {
                const topLeft = heights[i - width - 1] ?? 0;
                const topRight = heights[i - width + 1] ?? 0;
                const bottomLeft = heights[i + width - 1] ?? 0;
                const bottomRight = heights[i + width + 1] ?? 0;
                const vertical = 2 * ((heights[i + width] ?? 0) - (heights[i - width] ?? 0));
                const horizontal = 2 * ((heights[i + 1] ?? 0) - (heights[i - 1] ?? 0));
                gx = topRight + bottomRight - topLeft - bottomLeft + horizontal;
                gy = bottomLeft + bottomRight - topLeft - topRight + vertical;
            } else {
                const topLeft = heightAt(x - 1, y - 1, x0, y0, x1, y1);
                const top = heightAt(x, y - 1, x0, y0, x1, y1);
                const topRight = heightAt(x + 1, y - 1, x0, y0, x1, y1);
                const left = heightAt(x - 1, y, x0, y0, x1, y1);
                const right = heightAt(x + 1, y, x0, y0, x1, y1);
                const bottomLeft = heightAt(x - 1, y + 1, x0, y0, x1, y1);
                const bottom = heightAt(x, y + 1, x0, y0, x1, y1);
                const bottomRight = heightAt(x + 1, y + 1, x0, y0, x1, y1);
                gx = topRight + 2 * right + bottomRight - topLeft - 2 * left - bottomLeft;
                gy = bottomLeft + 2 * bottom + bottomRight - topLeft - 2 * top - topRight;
            }

            const nx = -gx * strength;
            const ny = gy * strength * green;
            const length = Math.sqrt(nx * nx + ny * ny + 1);
            const o = i * 4;
            out[o] = (nx / length + 1) * 127.5;
            out[o + 1] = (ny / length + 1) * 127.5;
            out[o + 2] = (1 / length + 1) * 127.5;
            out[o + 3] = 255;
        }
    }

    return { data: out, width, height };
}

/**
 * The normal map of pixels, as pixels: the pure computation behind {@link normalFromHeight} and
 * {@link normalFromAlpha}, for a worker of your own or pixels that are not a picture. The result is opaque.
 * ```
 * const normals = normalPixels(context.getImageData(0, 0, w, h), { from: "alpha", bevel: 6 });
 * ```
 */
export function normalPixels(pixels: NormalPixels, options: NormalPixelsOptions): NormalPixels {
    const { data, width, height } = pixels;

    if (data.length !== width * height * 4) {
        throw new Error(`normalPixels(): ${data.length} bytes for ${width} × ${height} RGBA pixels`);
    }

    return normalBakeKernel({ data, width, height, options });
}

/** The pixels of a picture, read through a 2D canvas. */
function pixelsOf(image: ImageSource, caller: string): NormalPixels {
    const source = imageOf(image);
    const [width, height] = sourceSize(source);

    if (width < 1 || height < 1) {
        throw new Error(`${caller}(): the image has no size (not loaded yet?)`);
    }

    const { context } = create2d(width, height, { willReadFrequently: true });
    context.drawImage(source, 0, 0);
    const { data } = context.getImageData(0, 0, width, height);
    return { data, width, height };
}

/**
 * A canvas off the screen holding the pixels. It has a version, as the canvas of a render texture: the WebGL renderer
 * sends it to the GPU once, not at each frame as another canvas (it never changes).
 */
function canvasOf(pixels: NormalPixels): AnyCanvas {
    const { canvas, context } = create2d(pixels.width, pixels.height);
    const picture = context.createImageData(pixels.width, pixels.height);
    picture.data.set(pixels.data);
    context.putImageData(picture, 0, 0);
    (canvas as unknown as Record<symbol, number>)[VERSION] = 1;
    return canvas;
}

/** Computes in a worker from 256 × 256 pixels, on this thread below (or when no worker starts). */
async function bakeLater(image: ImageSource, options: NormalPixelsOptions, caller: string): Promise<AnyCanvas> {
    const pixels = pixelsOf(image, caller);
    const input: NormalBakeInput = { ...pixels, options };
    const transfer = [pixels.data.buffer as ArrayBuffer];
    const normals = await runTask(normalBakeKernel, input, { transfer, threshold: WORKER_BYTES });
    return canvasOf(normals);
}

/**
 * The normal map of a height map: a grey picture, black low and white high (or one of its channels). The slope
 * comes from the 3 × 3 Sobel filter, as in most tools; `wrap` for a texture that repeats. Gives an opaque canvas off
 * the screen, for {@link normalMap}. Synchronous: about 20 ms for 1024 × 1024; see {@link normalFromHeightAsync}.
 * ```
 * normalMap(stone, normalFromHeight(stoneHeight, { strength: 3, wrap: true }));
 * ```
 */
export function normalFromHeight(image: ImageSource, options: NormalFromHeightOptions = {}): AnyCanvas {
    const pixels = pixelsOf(image, "normalFromHeight");
    return canvasOf(normalBakeKernel({ ...pixels, options: { ...options, from: "height" } }));
}

/**
 * The normal map of a sprite from its outline, as Laigter or SpriteIlluminator make them: a bevel along its edge
 * (the exact distance of each pixel to the edge, `bevel` pixels wide), plus the relief of its luminance (`detail`).
 * `cells` gives each cell of a grid its own edges (tiles, opaque bricks). Gives an opaque canvas off the screen,
 * for {@link normalMap}. Synchronous; see {@link normalFromAlphaAsync}.
 * ```
 * normalMap(hero, normalFromAlpha(hero.image, { bevel: 4, detail: 0.3 }));
 * normalMap(tiles, normalFromAlpha(tiles.sheet.image, { bevel: 3, cells: { width: 16, height: 16 } }));
 * ```
 */
export function normalFromAlpha(image: ImageSource, options: NormalFromAlphaOptions = {}): AnyCanvas {
    const pixels = pixelsOf(image, "normalFromAlpha");
    return canvasOf(normalBakeKernel({ ...pixels, options: { ...options, from: "alpha" } }));
}

/**
 * {@link normalFromHeight} without blocking the page: from 256 × 256 pixels the computation runs in a worker,
 * while the sketch keeps drawing. For large textures made at load time.
 * ```
 * normalMap(stone, await normalFromHeightAsync(stoneHeight, { wrap: true }));
 * ```
 */
export function normalFromHeightAsync(image: ImageSource, options: NormalFromHeightOptions = {}): Promise<AnyCanvas> {
    return bakeLater(image, { ...options, from: "height" }, "normalFromHeightAsync");
}

/** {@link normalFromAlpha} without blocking the page: from 256 × 256 pixels the computation runs in a worker. */
export function normalFromAlphaAsync(image: ImageSource, options: NormalFromAlphaOptions = {}): Promise<AnyCanvas> {
    return bakeLater(image, { ...options, from: "alpha" }, "normalFromAlphaAsync");
}

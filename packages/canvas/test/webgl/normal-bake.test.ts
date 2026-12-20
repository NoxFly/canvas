/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { TaskKernel, TaskOptions } from "../../src/core/task-worker";
import { type ImageSource, versionOf } from "../../src/render/image-source";
import {
    type NormalBakeInput,
    type NormalPixels,
    type NormalPixelsOptions,
    normalBakeKernel,
    normalFromAlpha,
    normalFromAlphaAsync,
    normalFromHeight,
    normalFromHeightAsync,
    normalPixels,
} from "../../src/webgl/normal-bake";
import { kernelFromText } from "../helpers/task-kernel";

/** The calls of `runTask`, which runs the kernel here: happy-dom has no `Worker`. */
const tasks = vi.hoisted(() => [] as { input: unknown; options: unknown }[]);

vi.mock("../../src/core/task-worker", () => ({
    runTask: async (kernel: TaskKernel<unknown, unknown>, input: unknown, options: TaskOptions): Promise<unknown> => {
        tasks.push({ input, options });
        return kernel(input);
    },
}));

/** The 2D contexts made by the factory: a fake one that holds pixels (happy-dom draws nothing). */
const contexts = vi.hoisted(() => [] as { canvas: { width: number; height: number }; put: Uint8ClampedArray | null }[]);
const source = vi.hoisted(() => ({ pixels: new Uint8ClampedArray(0) as Uint8ClampedArray }));

vi.mock("../../src/render/canvas-factory", () => ({
    create2d: (width: number, height: number): unknown => {
        const record = { canvas: { width, height }, put: null as Uint8ClampedArray | null };
        contexts.push(record);
        const context = {
            drawImage: (): void => undefined,
            getImageData: (): { data: Uint8ClampedArray } => ({ data: source.pixels.slice() }),
            createImageData: (w: number, h: number): { data: Uint8ClampedArray } => ({
                data: new Uint8ClampedArray(w * h * 4),
            }),
            putImageData: (picture: { data: Uint8ClampedArray }): void => {
                record.put = picture.data;
            },
        };
        return { canvas: record.canvas, context };
    },
}));

afterEach(() => {
    tasks.length = 0;
    contexts.length = 0;
});

/** A picture whose pixel (x, y) is `color(x, y)`: [r, g, b, a]. */
function picture(width: number, height: number, color: (x: number, y: number) => number[]): NormalPixels {
    const data = new Uint8ClampedArray(width * height * 4);

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            data.set(color(x, y), (y * width + x) * 4);
        }
    }

    return { data, width, height };
}

/** The normal of pixel (x, y), decoded from its bytes: each component from -1 to 1. */
function normalAt(pixels: NormalPixels, x: number, y: number): [number, number, number] {
    const i = (y * pixels.width + x) * 4;
    const decode = (k: number): number => (pixels.data[i + k] ?? 0) / 127.5 - 1;
    return [decode(0), decode(1), decode(2)];
}

/** The bytes of pixel (x, y). */
function bytesAt(pixels: NormalPixels, x: number, y: number): number[] {
    const i = (y * pixels.width + x) * 4;
    return [...pixels.data.subarray(i, i + 4)];
}

/** A random generator with a seed, for masks that are the same at every run. */
function seeded(seed: number): () => number {
    let state = seed;

    return (): number => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 2 ** 32;
    };
}

/** A row or column blurred by the binomial kernel (1 4 6 4 1) / 16, past the ends wrapped or the end again. */
function blurred(values: number[], wrap: boolean): number[] {
    const n = values.length;

    const at = (q: number): number => {
        const index = wrap ? (q + 2 * n) % n : Math.min(Math.max(q, 0), n - 1);
        return values[index] ?? 0;
    };

    return values.map((_: number, q: number): number => {
        const sum = at(q - 2) + 4 * at(q - 1) + 6 * at(q) + 4 * at(q + 1) + at(q + 2);
        return sum / 16;
    });
}

/**
 * How far each pixel is inside the mask, by trying every pixel: the distance to the nearest pixel on the other side
 * of the edge, less half a pixel, negative outside; in a margin of two outside pixels round each cell (none when the
 * picture wraps), then blurred by the binomial kernel, as the documentation says.
 */
function bruteDistances(
    inside: boolean[],
    width: number,
    height: number,
    cell: { width: number; height: number } | null,
    wrap: boolean,
): number[] {
    const result = new Array<number>(width * height).fill(0);
    const cw = cell?.width ?? width;
    const ch = cell?.height ?? height;
    const margin = wrap ? 0 : 2;

    for (let y0 = 0; y0 < height; y0 += ch) {
        for (let x0 = 0; x0 < width; x0 += cw) {
            const w = Math.min(cw, width - x0) + 2 * margin;
            const h = Math.min(ch, height - y0) + 2 * margin;

            const inGrid = (x: number, y: number): boolean => {
                const px = x0 + x - margin;
                const py = y0 + y - margin;
                const inCell = x >= margin && x < w - margin && y >= margin && y < h - margin;
                return inCell && (inside[py * width + px] ?? false);
            };

            let grid: number[] = [];

            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    let best = Infinity;

                    for (let oy = 0; oy < h; oy++) {
                        for (let ox = 0; ox < w; ox++) {
                            if (inGrid(ox, oy) === inGrid(x, y)) {
                                continue;
                            }

                            let dx = Math.abs(ox - x);
                            let dy = Math.abs(oy - y);

                            if (wrap) {
                                dx = Math.min(dx, w - dx);
                                dy = Math.min(dy, h - dy);
                            }

                            best = Math.min(best, Math.hypot(dx, dy));
                        }
                    }

                    grid.push(inGrid(x, y) ? best - 0.5 : 0.5 - best);
                }
            }

            for (let x = 0; x < w; x++) {
                const column = blurred(
                    Array.from({ length: h }, (_: unknown, y: number): number => grid[y * w + x] ?? 0),
                    wrap,
                );

                column.forEach((value: number, y: number): void => {
                    grid[y * w + x] = value;
                });
            }

            grid = Array.from({ length: h }, (_: unknown, y: number): number[] =>
                blurred(grid.slice(y * w, y * w + w), wrap),
            ).flat();

            for (let y = margin; y < h - margin; y++) {
                for (let x = margin; x < w - margin; x++) {
                    result[(y0 + y - margin) * width + x0 + x - margin] = grid[y * w + x] ?? 0;
                }
            }
        }
    }

    return result;
}

/**
 * The normal map of a mask from {@link bruteDistances}, by the formulas of the documentation, plainly: a straight
 * bevel without detail, so that the heights are the distances, and a Sobel gradient. For the exactness of the
 * transform of the library.
 */
function referenceAlpha(
    inside: boolean[],
    width: number,
    height: number,
    options: { bevel: number; strength: number; cell: { width: number; height: number } | null; wrap: boolean },
): number[][] {
    const distance = bruteDistances(inside, width, height, options.cell, options.wrap);
    const cw = options.cell?.width ?? width;
    const ch = options.cell?.height ?? height;
    const heights = distance.map((d: number, i: number): number => {
        if (!inside[i]) {
            return 0;
        }

        const t = Math.min(Math.max(d / options.bevel, 0), 1);
        return (t * options.bevel) / 8;
    });
    const normals: number[][] = [];

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const x0 = x - (x % cw);
            const y0 = y - (y % ch);

            const at = (px: number, py: number): number => {
                if (options.wrap) {
                    return heights[((py + height) % height) * width + ((px + width) % width)] ?? 0;
                }

                const outside = px < x0 || px >= Math.min(x0 + cw, width) || py < y0 || py >= Math.min(y0 + ch, height);
                return outside ? 0 : (heights[py * width + px] ?? 0);
            };

            const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1);
            const gxLeft = at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1);
            const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
            const gyTop = at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1);
            const nx = -(gx - gxLeft) * options.strength;
            const ny = (gy - gyTop) * options.strength;
            const length = Math.hypot(nx, ny, 1);
            normals.push([nx / length, ny / length, 1 / length]);
        }
    }

    return normals;
}

/** A random mask of blobs, as an alpha channel. */
function randomMask(width: number, height: number, seed: number): boolean[] {
    const random = seeded(seed);
    const blobs = Array.from({ length: 5 }, (): number[] => [random() * width, random() * height, 2 + random() * 6]);

    return Array.from({ length: width * height }, (_: unknown, i: number): boolean => {
        const x = i % width;
        const y = Math.floor(i / width);
        const inBlob = blobs.some(([bx = 0, by = 0, r = 0]: number[]): boolean => Math.hypot(x - bx, y - by) < r);
        return inBlob !== random() < 0.04;
    });
}

function maskPicture(inside: boolean[], width: number, height: number): NormalPixels {
    return picture(width, height, (x: number, y: number): number[] => {
        const alpha = inside[y * width + x] ? 255 : 0;
        return [200, 200, 200, alpha];
    });
}

function expectClose(pixels: NormalPixels, reference: number[][]): void {
    let worst = 0;

    reference.forEach((n: number[], i: number): void => {
        const x = i % pixels.width;
        const y = Math.floor(i / pixels.width);
        const got = normalAt(pixels, x, y);

        for (let k = 0; k < 3; k++) {
            worst = Math.max(worst, Math.abs((got[k] ?? 0) - (n[k] ?? 0)));
        }
    });

    // one byte is 2 / 255 of a component: rounding only
    expect(worst).toBeLessThan(1.01 / 127.5);
}

describe("normalPixels from a height map", () => {
    it("gives a flat picture the normal (0, 0, 1): (128, 128, 255), opaque", () => {
        const flat = picture(5, 4, (): number[] => [90, 90, 90, 40]);
        const normals = normalPixels(flat, { from: "height" });

        for (let i = 0; i < 20; i++) {
            expect([...normals.data.subarray(i * 4, i * 4 + 4)]).toEqual([128, 128, 255, 255]);
        }
    });

    it("tilts a known slope by the Sobel response times strength", () => {
        // red rises by 10 per pixel to the right: h = 10x / 255, Sobel gx = 8 × 10 / 255
        const ramp = picture(8, 5, (x: number): number[] => [10 * x, 0, 0, 255]);
        const normals = normalPixels(ramp, { from: "height", channel: "r", strength: 2 });
        const nx = (-8 * 10 * 2) / 255;
        const length = Math.hypot(nx, 1);
        const [x, y, z] = normalAt(normals, 4, 2);

        expect(x).toBeCloseTo(nx / length, 2);
        expect(y).toBeCloseTo(0, 2);
        expect(z).toBeCloseTo(1 / length, 2);
        // the higher side is on the right: the surface faces left
        expect(x).toBeLessThan(0);
    });

    it("points green up the picture (OpenGL), down with format directx", () => {
        // brighter toward the bottom of the picture: the surface faces up
        const ramp = picture(5, 6, (_x: number, y: number): number[] => [30 * y, 30 * y, 30 * y, 255]);
        const opengl = normalPixels(ramp, { from: "height" });
        const directx = normalPixels(ramp, { from: "height", format: "directx" });

        expect(normalAt(opengl, 2, 3)[1]).toBeGreaterThan(0.3);
        expect(normalAt(directx, 2, 3)[1]).toBeCloseTo(-normalAt(opengl, 2, 3)[1], 2);
        expect(normalAt(directx, 2, 3)[0]).toBeCloseTo(normalAt(opengl, 2, 3)[0], 5);
    });

    it("reads the height from the channel given", () => {
        const blueRamp = picture(6, 3, (x: number): number[] => [0, 0, 40 * x, 255]);

        expect(bytesAt(normalPixels(blueRamp, { from: "height", channel: "r" }), 3, 1)).toEqual([128, 128, 255, 255]);
        expect(normalAt(normalPixels(blueRamp, { from: "height", channel: "b" }), 3, 1)[0]).toBeLessThan(-0.5);
    });

    it("joins the opposite edges with wrap, repeats the edge pixel without", () => {
        // one bright column at x = 0: the last column sees it on its right only when the picture wraps
        const line = picture(6, 3, (x: number): number[] => (x === 0 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
        const clamped = normalPixels(line, { from: "height" });
        const wrapped = normalPixels(line, { from: "height", wrap: true });

        expect(bytesAt(clamped, 5, 1)).toEqual([128, 128, 255, 255]);
        expect(normalAt(wrapped, 5, 1)[0]).toBeLessThan(-0.5);
        expect(normalAt(wrapped, 1, 1)[0]).toBeCloseTo(-normalAt(wrapped, 5, 1)[0], 5);
    });

    it("is symmetric: a mirrored picture gives mirrored normals", () => {
        const bump = picture(9, 9, (x: number, y: number): number[] => {
            const h = Math.max(0, 255 - 40 * Math.hypot(x - 4, y - 4));
            return [h, h, h, 255];
        });
        const normals = normalPixels(bump, { from: "height" });

        for (let y = 0; y < 9; y++) {
            for (let x = 0; x < 9; x++) {
                const [nx, ny, nz] = normalAt(normals, x, y);
                const [mx, my, mz] = normalAt(normals, 8 - x, 8 - y);

                expect(nx).toBeCloseTo(-mx, 1);
                expect(ny).toBeCloseTo(-my, 1);
                expect(nz).toBeCloseTo(mz, 5);
            }
        }
    });

    it("refuses pixels that do not fill width × height", () => {
        const wrong = { data: new Uint8ClampedArray(10), width: 2, height: 2 };

        expect(() => normalPixels(wrong, { from: "height" })).toThrow(/10 bytes for 2 × 2/);
    });
});

describe("normalPixels from an outline", () => {
    it("bevels the edge of a disc outward, flat in its middle", () => {
        const disc = picture(21, 21, (x: number, y: number): number[] => {
            const alpha = Math.hypot(x - 10, y - 10) <= 9 ? 255 : 0;
            return [255, 255, 255, alpha];
        });
        const normals = normalPixels(disc, { from: "alpha", bevel: 3, detail: 0 });

        expect(bytesAt(normals, 10, 10)).toEqual([128, 128, 255, 255]);
        // left edge faces left, top edge (top of the picture) faces up, bottom edge faces down
        expect(normalAt(normals, 2, 10)[0]).toBeLessThan(-0.4);
        expect(normalAt(normals, 10, 2)[1]).toBeGreaterThan(0.4);
        expect(normalAt(normals, 10, 18)[1]).toBeLessThan(-0.4);
        // transparent pixels far from the edge are flat
        expect(bytesAt(normals, 0, 0)).toEqual([128, 128, 255, 255]);
    });

    it("bevels a slanted edge evenly: the stairs of its pixels do not ripple the relief", () => {
        // the edge rises by one pixel every three: inside below it, in the picture
        const slope = picture(64, 64, (x: number, y: number): number[] => {
            const alpha = y > 10 + x / 3 ? 255 : 0;
            return [0, 0, 0, alpha];
        });
        const normals = normalPixels(slope, { from: "alpha", bevel: 12, profile: "linear", detail: 0 });
        const across: number[] = [];

        // four pixels inside the edge, along it, away from the sides of the picture
        for (let x = 12; x < 52; x++) {
            const y = Math.ceil(10 + x / 3 + 4);
            across.push(normalAt(normals, x, y)[1]);
        }

        const mean = across.reduce((sum: number, n: number): number => sum + n, 0) / across.length;
        const spread = Math.max(...across.map((n: number): number => Math.abs(n - mean)));

        expect(mean).toBeGreaterThan(0.5);
        expect(spread).toBeLessThan(0.06);
    });

    it("gives a straight bevel at strength 1 a slope of 45°", () => {
        // a tall opaque picture: across its bevel the height rises by 1/8 per pixel, a Sobel response of 1
        const band = picture(30, 60, (): number[] => [0, 0, 0, 255]);
        const normals = normalPixels(band, { from: "alpha", bevel: 10, profile: "linear", detail: 0, wrap: false });
        const [x, , z] = normalAt(normals, 4, 30);

        expect(x).toBeCloseTo(-Math.SQRT1_2, 1);
        expect(z).toBeCloseTo(Math.SQRT1_2, 1);
    });

    it("computes the exact distance to the edge, as trying every pixel", () => {
        for (const seed of [1, 7, 42]) {
            const inside = randomMask(37, 29, seed);
            const pixels = maskPicture(inside, 37, 29);
            const options: NormalPixelsOptions = {
                from: "alpha",
                bevel: 40,
                profile: "linear",
                detail: 0,
                strength: 3,
            };
            const reference = referenceAlpha(inside, 37, 29, { bevel: 40, strength: 3, cell: null, wrap: false });

            expectClose(normalPixels(pixels, options), reference);
        }
    });

    it("computes it exactly across the edges of a picture that wraps", () => {
        const inside = randomMask(31, 26, 3);
        const pixels = maskPicture(inside, 31, 26);
        const options: NormalPixelsOptions = {
            from: "alpha",
            bevel: 40,
            profile: "linear",
            detail: 0,
            strength: 3,
            wrap: true,
        };
        const reference = referenceAlpha(inside, 31, 26, { bevel: 40, strength: 3, cell: null, wrap: true });

        expectClose(normalPixels(pixels, options), reference);
    });

    it("computes it exactly in each cell, a partial last cell included", () => {
        const inside = randomMask(34, 27, 11);
        const pixels = maskPicture(inside, 34, 27);
        const cell = { width: 12, height: 10 };
        const options: NormalPixelsOptions = {
            from: "alpha",
            bevel: 40,
            profile: "linear",
            detail: 0,
            strength: 3,
            cells: cell,
        };
        const reference = referenceAlpha(inside, 34, 27, { bevel: 40, strength: 3, cell, wrap: false });

        expectClose(normalPixels(pixels, options), reference);
    });

    it("gives each cell its own edges: two equal tiles, equal normals, bevels on both sides of the seam", () => {
        const tiles = picture(16, 8, (x: number, y: number): number[] => {
            const shade = 100 + 10 * ((x % 8) + y);
            return [shade, shade, shade, 255];
        });
        const normals = normalPixels(tiles, { from: "alpha", bevel: 2, cells: { width: 8, height: 8 } });

        for (let y = 0; y < 8; y++) {
            for (let x = 0; x < 8; x++) {
                expect(bytesAt(normals, x + 8, y)).toEqual(bytesAt(normals, x, y));
            }
        }

        expect(normalAt(normals, 7, 4)[0]).toBeGreaterThan(0.4);
        expect(normalAt(normals, 8, 4)[0]).toBeLessThan(-0.4);
    });

    it("keeps an opaque picture flat when it wraps, bevels its edges when it does not", () => {
        const opaque = picture(10, 10, (): number[] => [80, 80, 80, 255]);
        const wrapped = normalPixels(opaque, { from: "alpha", wrap: true });
        const bounded = normalPixels(opaque, { from: "alpha" });

        expect(bytesAt(wrapped, 0, 0)).toEqual([128, 128, 255, 255]);
        expect(bytesAt(wrapped, 9, 5)).toEqual([128, 128, 255, 255]);
        expect(normalAt(bounded, 0, 5)[0]).toBeLessThan(-0.4);
    });

    it("adds the relief of the luminance with detail, none with 0", () => {
        // an opaque wrapped picture: no bevel, only the stripes of light
        const stripes = picture(8, 4, (x: number): number[] => (x % 4 < 2 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
        const plain = normalPixels(stripes, { from: "alpha", wrap: true, detail: 0 });
        const detailed = normalPixels(stripes, { from: "alpha", wrap: true, detail: 0.5 });

        expect(bytesAt(plain, 2, 1)).toEqual([128, 128, 255, 255]);
        // bright on the left of x = 2: the surface faces right
        expect(normalAt(detailed, 2, 1)[0]).toBeGreaterThan(0.3);
    });

    it("bevels rounder than straight: steeper at the edge, flatter inside", () => {
        const band = picture(40, 40, (): number[] => [0, 0, 0, 255]);
        const settings = { bevel: 8, detail: 0, strength: 1 } as const;
        const round = normalPixels(band, { from: "alpha", ...settings, profile: "round" });
        const linear = normalPixels(band, { from: "alpha", ...settings, profile: "linear" });

        expect(normalAt(round, 0, 20)[0]).toBeLessThan(normalAt(linear, 0, 20)[0]);
        expect(normalAt(round, 6, 20)[0]).toBeGreaterThan(normalAt(linear, 6, 20)[0]);
    });
});

describe("the kernel", () => {
    it("is pure: run from its text alone, as a worker does, it gives the same pixels", () => {
        const inside = randomMask(20, 14, 5);
        const input: NormalBakeInput = {
            ...maskPicture(inside, 20, 14),
            options: { from: "alpha", bevel: 3, detail: 0.4, cells: { width: 10, height: 7 } },
        };
        const fromText = kernelFromText(normalBakeKernel);

        expect(fromText(input)).toEqual(normalBakeKernel(input));
        expect(kernelFromText(normalBakeKernel)({ ...input, options: { from: "height", wrap: true } })).toEqual(
            normalBakeKernel({ ...input, options: { from: "height", wrap: true } }),
        );
    });
});

describe("normalFromHeight and normalFromAlpha", () => {
    const image = { width: 4, height: 3 } as unknown as ImageSource;

    it("read the picture through a 2D canvas and give a canvas of the normals", () => {
        source.pixels = picture(4, 3, (x: number): number[] => [60 * x, 0, 0, 255]).data;
        const canvas = normalFromHeight(image, { channel: "r" });
        const expected = normalPixels({ data: source.pixels, width: 4, height: 3 }, { from: "height", channel: "r" });

        expect(canvas).toMatchObject({ width: 4, height: 3 });
        expect(contexts.at(-1)?.put).toEqual(expected.data);
        // it never changes: the WebGL renderer sends it once, as a render texture
        expect(versionOf(canvas)).toBe(1);

        normalFromAlpha(image, { bevel: 1 });
        const outline = normalPixels({ data: source.pixels, width: 4, height: 3 }, { from: "alpha", bevel: 1 });

        expect(contexts.at(-1)?.put).toEqual(outline.data);
    });

    it("refuse an image that has no size yet", () => {
        const empty = { width: 0, height: 0 } as unknown as ImageSource;

        expect(() => normalFromAlpha(empty)).toThrow(/normalFromAlpha\(\): the image has no size/);
    });

    it("hand the async variants to a worker from 256 × 256, the pixels moved", async () => {
        source.pixels = picture(4, 3, (x: number): number[] => [0, 60 * x, 0, 255]).data;
        const canvas = await normalFromHeightAsync(image, { channel: "g", strength: 3 });
        const expected = normalPixels(
            { data: source.pixels, width: 4, height: 3 },
            { from: "height", channel: "g", strength: 3 },
        );
        const task = tasks[0] as { input: NormalBakeInput; options: TaskOptions };

        expect(canvas).toMatchObject({ width: 4, height: 3 });
        expect(contexts.at(-1)?.put).toEqual(expected.data);
        expect(task.options.threshold).toBe(256 * 256 * 4);
        expect(task.options.transfer).toEqual([task.input.data.buffer]);
        expect(task.input.options).toEqual({ channel: "g", strength: 3, from: "height" });

        await normalFromAlphaAsync(image, { bevel: 2 });

        expect((tasks[1] as { input: NormalBakeInput }).input.options).toEqual({ bevel: 2, from: "alpha" });
    });
});

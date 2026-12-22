/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { type GifKernelInput, gifKernel } from "../../src/capture/gif";
import { encodeGif, type GifFrame, type GifOptions } from "../../src/capture/index";
import { Random } from "../../src/index";
import { decodeGif } from "../helpers/gif-decoder";
import { kernelFromText } from "../helpers/task-kernel";

/** A frame of `width × height` whose pixel i is `color(i)`. */
function frameOf(width: number, height: number, color: (i: number) => number[]): GifFrame {
    const data = new Uint8ClampedArray(width * height * 4);

    for (let i = 0; i < width * height; i++) {
        const [r = 0, g = 0, b = 0, a = 255] = color(i);
        data.set([r, g, b, a], i * 4);
    }

    return { data, width, height };
}

async function roundTrip(frames: GifFrame[], options: GifOptions = {}): Promise<ReturnType<typeof decodeGif>> {
    const blob = await encodeGif(frames, options);
    expect(blob.type).toBe("image/gif");
    return decodeGif(new Uint8Array(await blob.arrayBuffer()));
}

/** 256 colors, each in a bin of its own (5 bits per channel). */
function distinct(i: number): number[] {
    const k = i & 255;
    return [(k & 15) * 16 + 3, (k >> 4) * 16 + 5, 40];
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe("GIF encoder", () => {
    it("writes the size, a palette per frame, the loop and the delays that hold the rate", async () => {
        const colors = [
            [255, 0, 0],
            [0, 255, 0],
            [0, 0, 255],
        ];
        const frames = [0, 1, 2].map((shift: number) => frameOf(4, 3, (i: number) => colors[(i + shift) % 3] ?? []));
        const gif = await roundTrip(frames, { fps: 30 });
        expect([gif.width, gif.height, gif.global, gif.loop]).toEqual([4, 3, null, 0]);
        expect(gif.frames.map(f => f.delay)).toEqual([3, 3, 4]);
        expect(gif.frames.every(f => f.local && f.disposal === 1 && f.transparent === -1)).toBe(true);

        for (let k = 0; k < 3; k++) {
            expect(gif.frames[k]?.pixels).toEqual(new Uint8Array(frames[k]?.data ?? []));
        }
    });

    it("keeps 256 colors exact, through the resets of the LZW table", async () => {
        const random = new Random(5);
        const indexes = Array.from({ length: 128 * 96 }, () => random.int(0, 255));
        const frame = frameOf(128, 96, (i: number) => distinct(indexes[i] ?? 0));
        const gif = await roundTrip([frame]);
        expect(gif.frames[0]?.palette.length).toBe(256 * 3);
        expect(gif.frames[0]?.pixels).toEqual(new Uint8Array(frame.data));
    });

    it("reduces many colors to a palette close to them, with or without dithering", async () => {
        // a gradient of 4096 colors
        const frame = frameOf(64, 64, (i: number) => [(i % 64) * 4, Math.floor(i / 64) * 4, 128]);

        const error = (pixels: Uint8Array | undefined): number => {
            let sum = 0;

            for (let i = 0; i < frame.data.length; i += 4) {
                for (let c = 0; c < 3; c++) {
                    sum += Math.abs((pixels?.[i + c] ?? 0) - (frame.data[i + c] ?? 0));
                }
            }

            return sum / ((frame.data.length / 4) * 3);
        };

        const plain = await roundTrip([frame], { colors: 64 });
        const dithered = await roundTrip([frame], { colors: 64, dither: true });
        expect(plain.frames[0]?.palette.length).toBe(64 * 3);
        expect(error(plain.frames[0]?.pixels)).toBeLessThan(6);
        expect(error(dithered.frames[0]?.pixels)).toBeLessThan(8);

        // dithering keeps the mean color of an area: compare a block of 8 × 8
        const block = (pixels: Uint8Array | ArrayLike<number> | undefined): number => {
            let sum = 0;

            for (let y = 20; y < 28; y++) {
                for (let x = 20; x < 28; x++) {
                    sum += pixels?.[(y * 64 + x) * 4] ?? 0;
                }
            }

            return sum / 64;
        };

        expect(Math.abs(block(dithered.frames[0]?.pixels) - block(frame.data))).toBeLessThan(3);
    });

    it("shares one global palette, without local tables", async () => {
        const a = frameOf(8, 8, () => [250, 10, 10]);
        const b = frameOf(8, 8, () => [10, 10, 250]);
        const gif = await roundTrip([a, b], { palette: "global", loop: false });
        const first = [...(gif.global?.subarray(0, 6) ?? [])];
        expect([first.slice(0, 3), first.slice(3)]).toEqual(
            expect.arrayContaining([
                [250, 10, 10],
                [10, 10, 250],
            ]),
        );
        expect(gif.loop).toBeNull();
        expect(gif.frames.map(f => f.local)).toEqual([false, false]);
        expect(gif.frames[1]?.pixels.subarray(0, 4)).toEqual(new Uint8Array([10, 10, 250, 255]));
    });

    it("turns the pixels under half alpha into the transparent color, and clears each frame", async () => {
        const frame = frameOf(4, 4, (i: number) => (i < 8 ? [200, 100, 50, 255] : [0, 0, 0, 40]));
        const gif = await roundTrip([frame], { transparent: true });
        const decoded = gif.frames[0];
        expect([decoded?.transparent, decoded?.disposal]).toEqual([1, 2]);
        expect(decoded?.pixels.subarray(0, 4)).toEqual(new Uint8Array([200, 100, 50, 255]));
        expect(decoded?.pixels.subarray(32, 36)).toEqual(new Uint8Array([0, 0, 0, 0]));
    });

    it("caps the rate at 50 frames per second, and refuses what it cannot write", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const frame = frameOf(2, 2, () => [0, 0, 0]);
        const gif = await roundTrip([frame, frame], { fps: 100 });
        expect(gif.frames.map(f => f.delay)).toEqual([2, 2]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("50 is used"));
        await expect(encodeGif([])).rejects.toThrow("no frame");
        await expect(encodeGif([frame, frameOf(3, 2, () => [0, 0, 0])])).rejects.toThrow("same size");
    });

    it("leaves the frames it is given usable", async () => {
        const frame = frameOf(2, 2, () => [9, 9, 9]);
        await encodeGif([frame]);
        expect(frame.data[0]).toBe(9);
    });

    it("runs from its text alone, as a worker runs it", () => {
        const frame = frameOf(16, 16, (i: number) => [i, 255 - i, (i * 7) % 256, i % 3 === 0 ? 0 : 255]);
        const input = (): GifKernelInput => ({
            frames: [new Uint8ClampedArray(frame.data)],
            width: 16,
            height: 16,
            colors: 32,
            dither: true,
            transparent: true,
        });
        expect(kernelFromText(gifKernel)(input())).toEqual(gifKernel(input()));
    });
});

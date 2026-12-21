/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { runTask } from "../core/task-worker";
import { warnOnce } from "../render/paint";

/** Settings of a GIF: {@link encodeGif} and `capture().record({ format: "gif" })`. */
export interface GifOptions {
    /** Frames per second, at most 50 (browsers slow down shorter delays). Default 30. */
    fps?: number;
    /** Colors of each palette, from 2 to 256. Default 256. */
    colors?: number;
    /** Floyd–Steinberg dithering: smoother gradients, a grain that moves from frame to frame. Default `false`. */
    dither?: boolean;
    /**
     * `"local"` (default): a palette per frame, encoded as it comes. `"global"`: one palette for every frame, less
     * flicker, but the frames are kept until the end (width × height × 4 bytes each).
     */
    palette?: "local" | "global";
    /** How many times it plays again: `0` (default) forever, `false` once. */
    loop?: number | false;
    /** Pixels whose alpha is under 128 become transparent (one color of the palette). Default `false`. */
    transparent?: boolean;
}

/** The pixels of a frame, as an `ImageData` holds them. */
export interface GifFrame {
    readonly data: Uint8ClampedArray | Uint8Array;
    readonly width: number;
    readonly height: number;
}

/** What the kernel is given: frames of the same size, RGBA. @internal */
export interface GifKernelInput {
    readonly frames: readonly (Uint8ClampedArray | Uint8Array)[];
    readonly width: number;
    readonly height: number;
    readonly colors: number;
    readonly dither: boolean;
    readonly transparent: boolean;
}

/** What the kernel gives: one palette for all the frames it was given, and their image data one after the other. */
export interface GifKernelOutput {
    /** RGB, a power of 2 of colors. */
    readonly palette: Uint8Array;
    /** For each frame: the LZW minimum code size, the data sub-blocks, the empty block. */
    readonly data: Uint8Array;
    /** Where the data of each frame ends in `data`. */
    readonly ends: Uint32Array;
    /** The transparent color of the palette, or -1. */
    readonly transparent: number;
}

/**
 * The encoder, as one pure function (a kernel of `runTask`): nothing from outside its body, so that a worker can run
 * it from its text. A histogram of 15-bit colors (with the exact sum of the colors in each bin), a median cut into
 * `colors` boxes, the nearest color of the palette for each pixel (Floyd–Steinberg error diffusion with `dither`),
 * then the LZW code of GIF in sub-blocks. @internal
 */
export function gifKernel(input: GifKernelInput): GifKernelOutput {
    const { frames, width, height, dither, transparent } = input;
    const count = width * height;
    const bins = 32768;
    const histogram = new Float64Array(bins);
    const sums = new Float64Array(bins * 3);
    let hidden = false;

    // ── histogram ──
    for (const pixels of frames) {
        for (let i = 0; i < count; i++) {
            const o = i * 4;

            if (transparent && (pixels[o + 3] ?? 0) < 128) {
                hidden = true;
                continue;
            }

            const r = pixels[o] ?? 0;
            const g = pixels[o + 1] ?? 0;
            const b = pixels[o + 2] ?? 0;
            const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
            histogram[key] = (histogram[key] ?? 0) + 1;
            sums[key * 3] = (sums[key * 3] ?? 0) + r;
            sums[key * 3 + 1] = (sums[key * 3 + 1] ?? 0) + g;
            sums[key * 3 + 2] = (sums[key * 3 + 2] ?? 0) + b;
        }
    }

    // ── median cut ──
    const wanted = Math.max(1, Math.min(256, Math.floor(input.colors)) - (hidden ? 1 : 0));
    const used: number[] = [];

    for (let key = 0; key < bins; key++) {
        if ((histogram[key] ?? 0) > 0) {
            used.push(key);
        }
    }

    const keys = Int32Array.from(used);
    const channel = (key: number, axis: number): number => (key >> (10 - axis * 5)) & 31;

    interface Box {
        start: number;
        end: number;
        weight: number;
        axis: number;
        range: number;
    }

    const measure = (start: number, end: number): Box => {
        const low = [31, 31, 31];
        const high = [0, 0, 0];
        let weight = 0;

        for (let i = start; i < end; i++) {
            const key = keys[i] ?? 0;
            weight += histogram[key] ?? 0;

            for (let axis = 0; axis < 3; axis++) {
                const v = channel(key, axis);
                low[axis] = Math.min(low[axis] ?? 31, v);
                high[axis] = Math.max(high[axis] ?? 0, v);
            }
        }

        let axis = 0;
        let range = -1;

        for (let a = 0; a < 3; a++) {
            const side = (high[a] ?? 0) - (low[a] ?? 0);

            if (side > range) {
                range = side;
                axis = a;
            }
        }

        return { start, end, weight, axis, range };
    };

    const boxes: Box[] = keys.length > 0 ? [measure(0, keys.length)] : [];

    while (boxes.length < wanted) {
        // the box that weighs most for its extent: big flat areas and wide spreads of color are split first
        let best = -1;
        let score = 0;

        for (let i = 0; i < boxes.length; i++) {
            const box = boxes[i];

            if (box && box.end - box.start > 1 && box.range > 0) {
                const s = box.weight * (box.range + 1);

                if (s > score) {
                    score = s;
                    best = i;
                }
            }
        }

        const box = boxes[best];

        if (!box) {
            break;
        }

        const axis = box.axis;
        keys.subarray(box.start, box.end).sort((a: number, b: number) => channel(a, axis) - channel(b, axis));

        // the median by weight, leaving at least one bin on each side
        const half = box.weight / 2;
        let split = box.start + 1;
        let below = histogram[keys[box.start] ?? 0] ?? 0;

        while (split < box.end - 1 && below + (histogram[keys[split] ?? 0] ?? 0) <= half) {
            below += histogram[keys[split] ?? 0] ?? 0;
            split++;
        }

        boxes.splice(best, 1, measure(box.start, split), measure(split, box.end));
    }

    // ── palette ──
    const colorCount = boxes.length + (hidden ? 1 : 0);
    let size = 2;

    while (size < colorCount) {
        size *= 2;
    }

    const palette = new Uint8Array(size * 3);

    for (let b = 0; b < boxes.length; b++) {
        const box = boxes[b];

        if (!box) {
            continue;
        }

        let r = 0;
        let g = 0;
        let bl = 0;

        for (let i = box.start; i < box.end; i++) {
            const key = keys[i] ?? 0;
            r += sums[key * 3] ?? 0;
            g += sums[key * 3 + 1] ?? 0;
            bl += sums[key * 3 + 2] ?? 0;
        }

        palette[b * 3] = Math.round(r / box.weight);
        palette[b * 3 + 1] = Math.round(g / box.weight);
        palette[b * 3 + 2] = Math.round(bl / box.weight);
    }

    const hiddenIndex = hidden ? boxes.length : -1;

    // ── nearest color, cached by 15-bit key ──
    const nearestOf = new Int16Array(bins).fill(-1);

    const nearest = (r: number, g: number, b: number): number => {
        const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        const known = nearestOf[key] ?? -1;

        if (known >= 0) {
            return known;
        }

        // the color the key stands for: the mean of its pixels when it has some, else the middle of the bin
        const weight = histogram[key] ?? 0;
        const cr = weight > 0 ? (sums[key * 3] ?? 0) / weight : (r & 0xf8) + 4;
        const cg = weight > 0 ? (sums[key * 3 + 1] ?? 0) / weight : (g & 0xf8) + 4;
        const cb = weight > 0 ? (sums[key * 3 + 2] ?? 0) / weight : (b & 0xf8) + 4;
        let best = 0;
        let distance = Infinity;

        for (let i = 0; i < boxes.length; i++) {
            const dr = (palette[i * 3] ?? 0) - cr;
            const dg = (palette[i * 3 + 1] ?? 0) - cg;
            const db = (palette[i * 3 + 2] ?? 0) - cb;
            const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;

            if (d < distance) {
                distance = d;
                best = i;
            }
        }

        nearestOf[key] = best;
        return best;
    };

    // ── output, grown on demand ──
    let out = new Uint8Array(Math.max(1024, (count * frames.length) >> 1));
    let length = 0;

    const put = (byte: number): void => {
        if (length === out.length) {
            const grown = new Uint8Array(out.length * 2);
            grown.set(out);
            out = grown;
        }

        out[length++] = byte;
    };

    // Floyd–Steinberg: 7/16 to the right, 3/16, 5/16 and 1/16 to the row below, from its left
    const spread = (errors: Float32Array, right: number, below: number, error: number): void => {
        errors[right] = (errors[right] ?? 0) + (error * 7) / 16;
        errors[below] = (errors[below] ?? 0) + (error * 3) / 16;
        errors[below + 3] = (errors[below + 3] ?? 0) + (error * 5) / 16;
        errors[below + 6] = (errors[below + 6] ?? 0) + error / 16;
    };

    const ends = new Uint32Array(frames.length);
    const indexes = new Uint8Array(count);
    const errors = dither ? new Float32Array((width + 2) * 2 * 3) : null;
    let minCodeSize = 2;

    while (1 << minCodeSize < size) {
        minCodeSize++;
    }

    // LZW dictionary: (prefix << 8 | index) → code, open addressing in a table twice as large as 4096 codes
    const tableSize = 8192;
    const tableKeys = new Int32Array(tableSize);
    const tableCodes = new Int16Array(tableSize);

    for (let f = 0; f < frames.length; f++) {
        const pixels = frames[f];

        if (!pixels) {
            continue;
        }

        // ── indexes ──
        if (errors) {
            errors.fill(0);
        }

        for (let y = 0; y < height; y++) {
            // two rows of errors, swapped at each row; one cell of margin on each side
            const current = (y & 1) * (width + 2) * 3;
            const next = ((y + 1) & 1) * (width + 2) * 3;

            if (errors) {
                errors.fill(0, next, next + (width + 2) * 3);
            }

            for (let x = 0; x < width; x++) {
                const i = y * width + x;
                const o = i * 4;

                if (hidden && (pixels[o + 3] ?? 0) < 128) {
                    indexes[i] = hiddenIndex;
                    continue;
                }

                let r = pixels[o] ?? 0;
                let g = pixels[o + 1] ?? 0;
                let b = pixels[o + 2] ?? 0;

                if (!errors) {
                    indexes[i] = nearest(r, g, b);
                    continue;
                }

                const e = current + (x + 1) * 3;
                r = Math.min(255, Math.max(0, Math.round(r + (errors[e] ?? 0))));
                g = Math.min(255, Math.max(0, Math.round(g + (errors[e + 1] ?? 0))));
                b = Math.min(255, Math.max(0, Math.round(b + (errors[e + 2] ?? 0))));
                const index = nearest(r, g, b);
                indexes[i] = index;

                spread(errors, e + 3, next + x * 3, r - (palette[index * 3] ?? 0));
                spread(errors, e + 4, next + x * 3 + 1, g - (palette[index * 3 + 1] ?? 0));
                spread(errors, e + 5, next + x * 3 + 2, b - (palette[index * 3 + 2] ?? 0));
            }
        }

        // ── LZW, packed in sub-blocks of 255 bytes ──
        put(minCodeSize);
        const clear = 1 << minCodeSize;
        const end = clear + 1;
        let codeSize = minCodeSize + 1;
        let nextCode = end + 1;
        let bits = 0;
        let bitCount = 0;
        let block = length;
        put(0);

        const emit = (code: number): void => {
            bits |= code << bitCount;
            bitCount += codeSize;

            while (bitCount >= 8) {
                put(bits & 0xff);
                bits >>>= 8;
                bitCount -= 8;

                if (length - block === 256) {
                    out[block] = 255;
                    block = length;
                    put(0);
                }
            }
        };

        tableKeys.fill(-1);
        emit(clear);
        let prefix = indexes[0] ?? 0;

        for (let i = 1; i < count; i++) {
            const index = indexes[i] ?? 0;
            const key = (prefix << 8) | index;
            let slot = (Math.imul(key, 0x9e3779b1) >>> 19) & (tableSize - 1);
            let found = -1;

            while ((tableKeys[slot] ?? -1) !== -1) {
                if (tableKeys[slot] === key) {
                    found = tableCodes[slot] ?? -1;
                    break;
                }

                slot = (slot + 1) & (tableSize - 1);
            }

            if (found >= 0) {
                prefix = found;
                continue;
            }

            emit(prefix);

            if (nextCode === 4096) {
                emit(clear);
                tableKeys.fill(-1);
                codeSize = minCodeSize + 1;
                nextCode = end + 1;
            } else {
                if (nextCode >= 1 << codeSize) {
                    codeSize++;
                }

                tableKeys[slot] = key;
                tableCodes[slot] = nextCode++;
            }

            prefix = index;
        }

        emit(prefix);
        emit(end);

        if (bitCount > 0) {
            put(bits & 0xff);
        }

        out[block] = length - block - 1;

        if (length - block > 1) {
            put(0);
        }

        ends[f] = length;
    }

    return { palette, data: out.slice(0, length), ends, transparent: hiddenIndex };
}

/** A frame encoded by the kernel, waiting for its place in the file. */
interface Encoded {
    readonly palette: Uint8Array;
    readonly data: Uint8Array;
    readonly transparent: number;
}

/** Little-endian 16 bits. */
function word(value: number): number[] {
    return [value & 0xff, (value >> 8) & 0xff];
}

/** The size bits of a color table of `palette.length / 3` colors (a power of 2): 2^(n + 1) colors. */
function sizeBits(palette: Uint8Array): number {
    const colors = palette.length / 3;
    return Math.round(Math.log2(colors)) - 1;
}

/**
 * Writes a GIF frame by frame: each frame is encoded in a worker as it comes (`runTask`), or all at the end with a
 * global palette. @internal
 */
export class GifEncoder {
    public readonly width: number;
    public readonly height: number;
    readonly #fps: number;
    readonly #colors: number;
    readonly #dither: boolean;
    readonly #global: boolean;
    readonly #loop: number | false;
    readonly #transparent: boolean;
    readonly #frames: Promise<Encoded>[] = [];
    /** The pixels of every frame, with a global palette. */
    readonly #kept: (Uint8ClampedArray | Uint8Array)[] = [];

    public constructor(width: number, height: number, options: GifOptions = {}) {
        if (!(width >= 1 && height >= 1 && width <= 65_535 && height <= 65_535)) {
            throw new RangeError(`GIF: the size must be from 1 to 65535 pixels, got ${width} × ${height}`);
        }

        const fps = options.fps ?? 30;

        if (!(fps > 0 && Number.isFinite(fps))) {
            throw new RangeError(`GIF: fps must be a positive number, got ${fps}`);
        }

        if (fps > 50) {
            warnOnce("gif-fps", `GIF: ${fps} frames per second is more than browsers play: 50 is used.`);
        }

        this.width = Math.round(width);
        this.height = Math.round(height);
        this.#fps = Math.min(fps, 50);
        this.#colors = Math.min(256, Math.max(2, Math.round(options.colors ?? 256)));
        this.#dither = options.dither ?? false;
        this.#global = options.palette === "global";
        this.#loop = options.loop ?? 0;
        this.#transparent = options.transparent ?? false;
    }

    /** Frames added so far. */
    public get frameCount(): number {
        return this.#global ? this.#kept.length : this.#frames.length;
    }

    /**
     * Adds a frame: `width × height × 4` bytes, RGBA. Its buffer is moved to the worker: it cannot be read after.
     * The promise settles once the frame is encoded (at once with a global palette).
     */
    public add(pixels: Uint8ClampedArray | Uint8Array): Promise<void> {
        if (pixels.length !== this.width * this.height * 4) {
            throw new RangeError(
                `GIF: a frame of ${this.width} × ${this.height} needs ${this.width * this.height * 4} bytes`,
            );
        }

        if (this.#global) {
            this.#kept.push(pixels);
            return Promise.resolve();
        }

        const encoded = this.#encode([pixels]).then((output: GifKernelOutput) => ({
            palette: output.palette,
            data: output.data,
            transparent: output.transparent,
        }));
        this.#frames.push(encoded);
        return encoded.then(() => undefined);
    }

    /** The file, once every frame is encoded. */
    public async finish(): Promise<Blob> {
        let global: Uint8Array | null = null;
        let frames: Encoded[];

        if (this.#global) {
            const kept = this.#kept.splice(0);
            const output = await this.#encode(kept);
            global = output.palette;
            frames = [];
            let start = 0;

            for (const end of output.ends) {
                frames.push({
                    palette: output.palette,
                    data: output.data.subarray(start, end),
                    transparent: output.transparent,
                });
                start = end;
            }
        } else {
            frames = await Promise.all(this.#frames);
        }

        const parts: BlobPart[] = [this.#header(global)];

        for (let i = 0; i < frames.length; i++) {
            const frame = frames[i];

            if (frame) {
                parts.push(this.#frameHeader(frame, i, global === null), frame.data as Uint8Array<ArrayBuffer>);
            }
        }

        parts.push(new Uint8Array([0x3b]));
        return new Blob(parts, { type: "image/gif" });
    }

    #encode(frames: (Uint8ClampedArray | Uint8Array)[]): Promise<GifKernelOutput> {
        const input: GifKernelInput = {
            frames,
            width: this.width,
            height: this.height,
            colors: this.#colors,
            dither: this.#dither,
            transparent: this.#transparent,
        };
        const transfer = frames.map((frame: Uint8ClampedArray | Uint8Array) => frame.buffer as ArrayBuffer);
        return runTask(gifKernel, input, { transfer });
    }

    /** Signature, size, global palette, and the loop block. */
    #header(global: Uint8Array | null): Uint8Array<ArrayBuffer> {
        // color resolution 7 (8 bits per channel), and the global table when there is one
        const packed = global === null ? 0x70 : 0xf0 | sizeBits(global);
        const bytes = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, ...word(this.width), ...word(this.height), packed, 0, 0];

        if (global !== null) {
            bytes.push(...global);
        }

        if (this.#loop !== false) {
            const netscape = [0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30];
            const count = Math.min(65_535, Math.max(0, Math.round(this.#loop)));
            bytes.push(0x21, 0xff, 0x0b, ...netscape, 0x03, 0x01, ...word(count), 0x00);
        }

        return new Uint8Array(bytes);
    }

    /** Delay, transparency, position, and the local palette of frame `index`. */
    #frameHeader(frame: Encoded, index: number, local: boolean): Uint8Array<ArrayBuffer> {
        // delays in hundredths of a second, spread so that the rate holds: 30 fps gives 3, 3, 4
        const step = 100 / this.#fps;
        const delay = Math.floor((index + 1) * step) - Math.floor(index * step);
        const hasHole = frame.transparent >= 0;
        // a frame with holes clears the previous one, else it would show through
        const control = hasHole ? (2 << 2) | 1 : 1 << 2;
        const hole = hasHole ? frame.transparent : 0;
        const bytes = [0x21, 0xf9, 0x04, control, ...word(delay), hole, 0x00];
        const table = local ? 0x80 | sizeBits(frame.palette) : 0;
        bytes.push(0x2c, 0, 0, 0, 0, ...word(this.width), ...word(this.height), table);

        if (local) {
            bytes.push(...frame.palette);
        }

        return new Uint8Array(bytes);
    }
}

/**
 * An animated GIF from frames of the same size (`ImageData`, or `{ data, width, height }`), encoded in a worker by an
 * encoder of the library: palettes of up to 256 colors by median cut, optional dithering, LZW. The pixels are copied
 * first: the frames stay usable.
 * ```
 * const gif = await encodeGif(frames, { fps: 25, palette: "global" });
 * download(gif, "loop.gif");
 * ```
 */
export async function encodeGif(frames: readonly GifFrame[], options: GifOptions = {}): Promise<Blob> {
    const first = frames[0];

    if (!first) {
        throw new Error("encodeGif: no frame");
    }

    const encoder = new GifEncoder(first.width, first.height, options);

    for (const frame of frames) {
        if (frame.width !== first.width || frame.height !== first.height) {
            throw new RangeError("encodeGif: the frames must all have the same size");
        }

        // the error comes again from finish()
        encoder.add(frame.data.slice()).catch(() => undefined);
    }

    return encoder.finish();
}

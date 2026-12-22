/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * A small GIF decoder, written apart from the encoder of the library to check what it writes: the blocks, the
 * palettes and the LZW code, read as a browser reads them.
 */

/** A frame as read back. */
export interface DecodedFrame {
    /** Hundredths of a second. */
    delay: number;
    disposal: number;
    /** The transparent index, or -1. */
    transparent: number;
    /** Whether the frame has its own palette. */
    local: boolean;
    palette: Uint8Array;
    indexes: Uint8Array;
    /** RGBA; transparent pixels are (0, 0, 0, 0). */
    pixels: Uint8Array;
}

export interface DecodedGif {
    width: number;
    height: number;
    global: Uint8Array | null;
    /** Times it plays again (0: forever), or null without the NETSCAPE block. */
    loop: number | null;
    frames: DecodedFrame[];
}

/** The LZW code of a frame back to its indexes. */
function lzwDecode(data: Uint8Array, minCodeSize: number, count: number): Uint8Array {
    const out = new Uint8Array(count);
    const clear = 1 << minCodeSize;
    const end = clear + 1;
    let codeSize = minCodeSize + 1;
    let dictionary: number[][] = [];

    const reset = (): void => {
        dictionary = [];

        for (let i = 0; i < clear; i++) {
            dictionary.push([i]);
        }

        dictionary.push([], []);
        codeSize = minCodeSize + 1;
    };

    reset();
    let bit = 0;
    let written = 0;
    let previous: number[] | null = null;

    const read = (): number => {
        let code = 0;

        for (let i = 0; i < codeSize; i++) {
            const byte = data[(bit + i) >> 3] ?? 0;
            code |= ((byte >> ((bit + i) & 7)) & 1) << i;
        }

        bit += codeSize;
        return code;
    };

    while (bit + codeSize <= data.length * 8) {
        const code = read();

        if (code === clear) {
            reset();
            previous = null;
            continue;
        }

        if (code === end) {
            break;
        }

        let entry: number[];
        const known = dictionary[code];

        if (known) {
            entry = known;
        } else if (previous && code === dictionary.length) {
            entry = [...previous, previous[0] ?? 0];
        } else {
            throw new Error(`gif: bad code ${code} at ${dictionary.length}`);
        }

        for (const index of entry) {
            if (written < count) {
                out[written++] = index;
            }
        }

        if (previous && dictionary.length < 4096) {
            dictionary.push([...previous, entry[0] ?? 0]);

            if (dictionary.length === 1 << codeSize && codeSize < 12) {
                codeSize++;
            }
        }

        previous = entry;
    }

    if (written !== count) {
        throw new Error(`gif: ${written} pixels decoded, ${count} expected`);
    }

    return out;
}

export function decodeGif(bytes: Uint8Array): DecodedGif {
    let at = 0;
    const byte = (): number => bytes[at++] ?? 0;
    const word = (): number => byte() | (byte() << 8);
    const signature = String.fromCharCode(...bytes.subarray(0, 6));

    if (signature !== "GIF89a") {
        throw new Error(`gif: signature ${signature}`);
    }

    at = 6;
    const width = word();
    const height = word();
    const packed = byte();
    at += 2;
    let global: Uint8Array | null = null;

    if (packed & 0x80) {
        const size = 3 * (1 << ((packed & 7) + 1));
        global = bytes.slice(at, at + size);
        at += size;
    }

    const subBlocks = (): Uint8Array => {
        const parts: number[] = [];
        let size = byte();

        while (size > 0) {
            parts.push(...bytes.subarray(at, at + size));
            at += size;
            size = byte();
        }

        return new Uint8Array(parts);
    };

    let loop: number | null = null;
    let control = { delay: 0, disposal: 0, transparent: -1 };
    const frames: DecodedFrame[] = [];

    while (at < bytes.length) {
        const kind = byte();

        if (kind === 0x3b) {
            break;
        }

        if (kind === 0x21) {
            const label = byte();

            if (label === 0xf9) {
                byte();
                const flags = byte();
                const delay = word();
                const transparent = byte();
                byte();
                control = { delay, disposal: (flags >> 2) & 7, transparent: flags & 1 ? transparent : -1 };
            } else if (label === 0xff) {
                const name = String.fromCharCode(...bytes.subarray(at + 1, at + 12));
                at += 12;
                const data = subBlocks();

                if (name === "NETSCAPE2.0") {
                    loop = (data[1] ?? 0) | ((data[2] ?? 0) << 8);
                }
            } else {
                subBlocks();
            }

            continue;
        }

        if (kind !== 0x2c) {
            throw new Error(`gif: unknown block 0x${kind.toString(16)}`);
        }

        at += 4;
        const w = word();
        const h = word();
        const flags = byte();
        let palette = global;
        const local = (flags & 0x80) !== 0;

        if (local) {
            const size = 3 * (1 << ((flags & 7) + 1));
            palette = bytes.slice(at, at + size);
            at += size;
        }

        if (!palette) {
            throw new Error("gif: a frame without a palette");
        }

        const minCodeSize = byte();
        const indexes = lzwDecode(subBlocks(), minCodeSize, w * h);
        const pixels = new Uint8Array(w * h * 4);

        for (let i = 0; i < indexes.length; i++) {
            const index = indexes[i] ?? 0;

            if (index === control.transparent) {
                continue;
            }

            pixels[i * 4] = palette[index * 3] ?? 0;
            pixels[i * 4 + 1] = palette[index * 3 + 1] ?? 0;
            pixels[i * 4 + 2] = palette[index * 3 + 2] ?? 0;
            pixels[i * 4 + 3] = 255;
        }

        frames.push({ ...control, local, palette, indexes, pixels });
        control = { delay: 0, disposal: 0, transparent: -1 };
    }

    return { width, height, global, loop, frames };
}

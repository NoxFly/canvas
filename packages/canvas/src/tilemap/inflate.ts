/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** The bytes of a base64 text. */
export function fromBase64(text: string): Uint8Array {
    const binary = atob(text.replace(/\s+/g, ""));
    const bytes = new Uint8Array(binary.length);

    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }

    return bytes;
}

/** Decompresses with the browser's own `DecompressionStream`: `gzip`, or `zlib` (which the Web API calls `deflate`). */
export async function inflate(bytes: Uint8Array, format: "gzip" | "zlib"): Promise<Uint8Array> {
    if (typeof DecompressionStream === "undefined") {
        throw new Error(`a ${format}-compressed layer needs DecompressionStream, which this browser does not have`);
    }

    const stream = new Blob([bytes as BlobPart])
        .stream()
        .pipeThrough(new DecompressionStream(format === "zlib" ? "deflate" : "gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Unsigned 32-bit little-endian integers of a byte array (what Tiled writes tile ids as). */
export function toUint32(bytes: Uint8Array): Uint32Array {
    const count = Math.floor(bytes.length / 4);
    const out = new Uint32Array(count);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    for (let i = 0; i < count; i++) {
        out[i] = view.getUint32(i * 4, true);
    }

    return out;
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** A file of {@link zipFiles}. */
export interface ZipEntry {
    /** Its path in the archive: `"frames/0001.png"`. */
    readonly name: string;
    readonly data: Blob | Uint8Array | string;
}

/** Settings of {@link zipFiles}. */
export interface ZipOptions {
    /** The date of the files. Default: now. */
    date?: Date;
}

let crcTable: Uint32Array | null = null;

/** The CRC-32 of `bytes` (the one of ZIP and PNG), going on from `crc` for a file read in parts. @internal */
export function crc32(bytes: Uint8Array, crc = 0): number {
    let table = crcTable;

    if (table === null) {
        table = new Uint32Array(256);

        for (let n = 0; n < 256; n++) {
            let c = n;

            for (let k = 0; k < 8; k++) {
                c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            }

            table[n] = c >>> 0;
        }

        crcTable = table;
    }

    let c = ~crc;

    for (let i = 0; i < bytes.length; i++) {
        c = (table[(c ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
    }

    return ~c >>> 0;
}

/** A file in the archive, its data waiting in a Blob. */
interface Stored {
    readonly name: Uint8Array;
    readonly data: Blob;
    readonly crc: number;
    readonly offset: number;
}

/** Room taken by a local header before its name. */
const LOCAL_HEADER = 30;
/** Zip without its 64-bit extension: offsets and sizes on 32 bits, 65 535 files. */
const MAX_BYTES = 0xffff_ffff;
const MAX_FILES = 0xffff;

/**
 * Writes a zip archive file by file, without compression (stored): pictures already compressed (PNG) gain nothing
 * from it. The files stay in their Blobs until `finish()`. @internal
 */
export class ZipWriter {
    readonly #files: Stored[] = [];
    readonly #time: number;
    readonly #day: number;
    readonly #encoder = new TextEncoder();
    #offset = 0;

    public constructor(date: Date = new Date()) {
        // MS-DOS date and time, local, to the even second
        this.#time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
        this.#day = ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    }

    /** Files added so far. */
    public get fileCount(): number {
        return this.#files.length;
    }

    /** Adds a file: its bytes are read once, for their CRC. */
    public async add(name: string, data: Blob | Uint8Array | string): Promise<void> {
        const blob = data instanceof Blob ? data : new Blob([data as BlobPart]);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const encoded = this.#encoder.encode(name);

        if (
            this.#files.length >= MAX_FILES
            || this.#offset + LOCAL_HEADER + encoded.length + bytes.length > MAX_BYTES
        ) {
            throw new RangeError("zip: more than 65 535 files or 4 GB");
        }

        this.#files.push({ name: encoded, data: blob, crc: crc32(bytes), offset: this.#offset });
        this.#offset += LOCAL_HEADER + encoded.length + bytes.length;
    }

    /** The archive: each file after its local header, then the central directory. */
    public finish(): Blob {
        const parts: BlobPart[] = [];
        const central: Uint8Array<ArrayBuffer>[] = [];
        let centralSize = 0;

        for (const file of this.#files) {
            const local = this.#header(file, false);
            const entry = this.#header(file, true);
            parts.push(local, file.data);
            central.push(entry);
            centralSize += entry.length;
        }

        const end = new Uint8Array(22);
        const view = new DataView(end.buffer);
        view.setUint32(0, 0x06054b50, true);
        view.setUint16(8, this.#files.length, true);
        view.setUint16(10, this.#files.length, true);
        view.setUint32(12, centralSize, true);
        view.setUint32(16, this.#offset, true);
        return new Blob([...parts, ...central, end], { type: "application/zip" });
    }

    /** The local header of a file, or its entry in the central directory, its name included. */
    #header(file: Stored, central: boolean): Uint8Array<ArrayBuffer> {
        const fixed = central ? 46 : LOCAL_HEADER;
        const bytes = new Uint8Array(fixed + file.name.length);
        const view = new DataView(bytes.buffer);
        // from "version needed" on, the two headers hold the same fields, two bytes further in the central one
        const at = central ? 6 : 4;
        view.setUint32(0, central ? 0x02014b50 : 0x04034b50, true);

        if (central) {
            view.setUint16(4, 20, true);
            view.setUint32(42, file.offset, true);
        }

        view.setUint16(at, 20, true);
        // bit 11: the name is UTF-8
        view.setUint16(at + 2, 0x0800, true);
        view.setUint16(at + 6, this.#time, true);
        view.setUint16(at + 8, this.#day, true);
        view.setUint32(at + 10, file.crc, true);
        view.setUint32(at + 14, file.data.size, true);
        view.setUint32(at + 18, file.data.size, true);
        view.setUint16(at + 22, file.name.length, true);
        bytes.set(file.name, fixed);
        return bytes;
    }
}

/**
 * A zip archive of files, stored without compression (right for pictures that are compressed already, as PNG).
 * ```
 * const zip = await zipFiles([{ name: "a.png", data: blobA }, { name: "notes.txt", data: "hello" }]);
 * download(zip, "pictures.zip");
 * ```
 */
export async function zipFiles(files: readonly ZipEntry[], options: ZipOptions = {}): Promise<Blob> {
    const writer = new ZipWriter(options.date);

    for (const file of files) {
        await writer.add(file.name, file.data);
    }

    return writer.finish();
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { zipFiles } from "../../src/capture/index";
import { crc32 } from "../../src/capture/zip";

interface Read {
    name: string;
    data: Uint8Array;
    crc: number;
    method: number;
    time: number;
    day: number;
}

/** Reads a zip from its end: the central directory, then each local header it points at. */
function readZip(bytes: Uint8Array): Read[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = bytes.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    const count = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    expect(view.getUint32(end + 12, true)).toBe(end - at);
    const files: Read[] = [];
    const decoder = new TextDecoder();

    for (let i = 0; i < count; i++) {
        expect(view.getUint32(at, true)).toBe(0x02014b50);
        const nameLength = view.getUint16(at + 28, true);
        const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
        const offset = view.getUint32(at + 42, true);
        const size = view.getUint32(at + 20, true);
        const crc = view.getUint32(at + 16, true);
        // the local header says the same
        expect(view.getUint32(offset, true)).toBe(0x04034b50);
        expect(view.getUint32(offset + 14, true)).toBe(crc);
        expect(view.getUint32(offset + 18, true)).toBe(size);
        const start = offset + 30 + view.getUint16(offset + 26, true);
        files.push({
            name,
            data: bytes.slice(start, start + size),
            crc,
            method: view.getUint16(offset + 8, true),
            time: view.getUint16(offset + 10, true),
            day: view.getUint16(offset + 12, true),
        });
        at += 46 + nameLength;
    }

    return files;
}

describe("zip", () => {
    it("computes the CRC-32 of ZIP and PNG, in parts as well", () => {
        const text = new TextEncoder().encode("123456789");
        expect(crc32(text)).toBe(0xcbf43926);
        expect(crc32(text.subarray(4), crc32(text.subarray(0, 4)))).toBe(0xcbf43926);
        expect(crc32(new Uint8Array(0))).toBe(0);
    });

    it("stores files with their names, CRC and date, read back as they were", async () => {
        const date = new Date(2026, 11, 21, 14, 30, 42);
        const zip = await zipFiles(
            [
                { name: "frames/frame-0000.png", data: new Blob([new Uint8Array([137, 80, 78, 71])]) },
                { name: "notes-é.txt", data: "hello" },
                { name: "empty.bin", data: new Uint8Array(0) },
            ],
            { date },
        );
        expect(zip.type).toBe("application/zip");
        const files = readZip(new Uint8Array(await zip.arrayBuffer()));
        expect(files.map((f: Read) => f.name)).toEqual(["frames/frame-0000.png", "notes-é.txt", "empty.bin"]);
        expect(files.map((f: Read) => f.method)).toEqual([0, 0, 0]);
        expect(new TextDecoder().decode(files[1]?.data)).toBe("hello");
        expect(files[0]?.data).toEqual(new Uint8Array([137, 80, 78, 71]));

        for (const file of files) {
            expect(file.crc).toBe(crc32(file.data));
        }

        // MS-DOS date and time
        expect(files[0]?.day).toBe(((2026 - 1980) << 9) | (12 << 5) | 21);
        expect(files[0]?.time).toBe((14 << 11) | (30 << 5) | 21);
    });

    it("makes an empty archive", async () => {
        const zip = await zipFiles([]);
        expect(zip.size).toBe(22);
        expect(readZip(new Uint8Array(await zip.arrayBuffer()))).toEqual([]);
    });
});

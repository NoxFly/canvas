/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import type { BitmapFontData } from "../../src/text/index";
import { parseBmfont } from "../../src/text/index";
import { JSON_FONT, TEXT_FONT, XML_FONT } from "./bmfont-files";

/** What the three files say, the face aside. */
function withoutFace(data: BitmapFontData): Omit<BitmapFontData, "face"> {
    const { face: _face, ...rest } = data;
    return rest;
}

describe("parseBmfont", () => {
    it("reads the text format: metrics, pages, glyphs and kerning", () => {
        const data = parseBmfont(TEXT_FONT);
        expect(data.face).toBe("Tiny Test");
        // a negative size is the height of the characters
        expect(data.size).toBe(10);
        expect(data.lineHeight).toBe(12);
        expect(data.base).toBe(10);
        expect(data.smooth).toBe(false);
        expect(data.pages).toEqual(["tiny_0.png", "sub/tiny_1.png"]);
        expect(data.chars).toHaveLength(4);
        expect(data.chars[1]).toEqual({
            id: 65,
            x: 1,
            y: 1,
            width: 5,
            height: 7,
            xoffset: 0,
            yoffset: 3,
            xadvance: 6,
            page: 1,
        });
        expect(data.kernings).toEqual([{ first: 65, second: 86, amount: -2 }]);
    });

    it("reads the XML and the JSON formats into the same data", () => {
        const text = withoutFace(parseBmfont(TEXT_FONT));
        expect(withoutFace(parseBmfont(XML_FONT))).toEqual(text);
        expect(withoutFace(parseBmfont(JSON_FONT))).toEqual(text);
        expect(withoutFace(parseBmfont(JSON.stringify(JSON_FONT)))).toEqual(text);
    });

    it("unescapes the values of an XML file", () => {
        expect(parseBmfont(XML_FONT).face).toBe("Tiny & Test");
    });

    it("reads Windows line ends, and smooths the glyphs unless the file says otherwise", () => {
        const crlf = TEXT_FONT.replace(/\n/g, "\r\n").replace("smooth=0 ", "");
        const data = parseBmfont(crlf);
        expect(data.pages).toEqual(["tiny_0.png", "sub/tiny_1.png"]);
        expect(data.chars[3]?.xadvance).toBe(6);
        expect(data.smooth).toBe(true);
    });

    it("takes the line height as the size when the file gives none", () => {
        const data = parseBmfont("common lineHeight=9 base=7\nchar id=65 width=3");
        expect(data.size).toBe(9);
        expect(data.chars).toEqual([
            { id: 65, x: 0, y: 0, width: 3, height: 0, xoffset: 0, yoffset: 0, xadvance: 0, page: 0 },
        ]);
    });

    it("refuses a file that is not a BMFont", () => {
        expect(() => parseBmfont("hello")).toThrow(/not a BMFont/);
        expect(() => parseBmfont({ chars: [] })).toThrow(/not a BMFont JSON/);
    });
});

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { beforeEach, describe, expect, it } from "vitest";
import { type Graphics, Mat3, NineSlice, SpriteSheet } from "../../src/index";
import { createGraphics, record } from "../helpers/env";

function picture(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

const BORDERS = { left: 8, right: 8, top: 4, bottom: 4 };

describe("NineSlice.pieces", () => {
    const panel = new NineSlice(picture(24, 16), BORDERS);

    it("keeps the corners, stretches the edges and the middle", () => {
        const pieces = panel.pieces(100, 50);
        expect(pieces).toHaveLength(9);
        expect(pieces[0]).toEqual({ source: { x: 0, y: 0, width: 8, height: 4 }, x: 0, y: 0, width: 8, height: 4 });
        expect(pieces[1]).toEqual({ source: { x: 8, y: 0, width: 8, height: 4 }, x: 8, y: 0, width: 84, height: 4 });
        expect(pieces[4]).toEqual({ source: { x: 8, y: 4, width: 8, height: 8 }, x: 8, y: 4, width: 84, height: 42 });
        expect(pieces[8]).toEqual({ source: { x: 16, y: 12, width: 8, height: 4 }, x: 92, y: 46, width: 8, height: 4 });
    });

    it("scales the borders", () => {
        const pieces = panel.pieces(100, 50, 2);
        expect(pieces[0]).toMatchObject({ x: 0, y: 0, width: 16, height: 8 });
        expect(pieces[4]).toMatchObject({ x: 16, y: 8, width: 68, height: 34 });
    });

    it("shrinks the borders in a panel too small to hold them", () => {
        const pieces = panel.pieces(8, 4);
        // 16 wide of borders in 8: halved; the middle is gone
        expect(pieces).toHaveLength(4);
        expect(pieces[0]).toMatchObject({ x: 0, width: 4, height: 2 });
        expect(pieces[1]).toMatchObject({ x: 4, width: 4 });
    });

    it("leaves the middle out without `fillCenter`", () => {
        const frame = new NineSlice(picture(24, 16), BORDERS, { fillCenter: false });
        expect(frame.pieces(100, 50)).toHaveLength(8);
    });

    it("repeats the edges and the middle, the last tile cut", () => {
        const tiled = new NineSlice(picture(24, 16), BORDERS, { repeat: true });
        const pieces = tiled.pieces(40, 16);
        // 24 of room along x: three tiles of 8 on the top, the bottom and the middle row; no room along y
        const top = pieces.filter(piece => piece.y === 0 && piece.source.y === 0);
        expect(top.map(piece => piece.width)).toEqual([8, 8, 8, 8, 8]);
        const cut = new NineSlice(picture(24, 16), BORDERS, { repeat: true }).pieces(44, 16);
        const lastEdge = cut.filter(piece => piece.y === 0).slice(-2)[0];
        expect(lastEdge?.width).toBeCloseTo(4);
        expect(lastEdge?.source.width).toBeCloseTo(4);
    });

    it("cuts a region of the picture", () => {
        const region = new NineSlice(picture(64, 64), BORDERS, { region: { x: 32, y: 16, width: 24, height: 16 } });
        expect(region.pieces(24, 16)[0]?.source).toEqual({ x: 32, y: 16, width: 8, height: 4 });
    });

    it("reads the slice an Aseprite export names, or a frame with borders", () => {
        const sheet = SpriteSheet.atlas(picture(64, 64), {
            frames: { box: { frame: { x: 10, y: 20, w: 24, h: 16 } } },
            meta: {
                slices: [
                    {
                        name: "button",
                        keys: [{ frame: 0, bounds: { x: 2, y: 3, w: 24, h: 16 }, center: { x: 8, y: 4, w: 8, h: 8 } }],
                    },
                    { name: "plain", keys: [{ frame: 0, bounds: { x: 0, y: 0, w: 8, h: 8 } }] },
                ],
            },
        });
        const button = NineSlice.fromSlice(sheet, "button");
        expect(button.region).toMatchObject({ x: 12, y: 23, width: 24, height: 16 });
        expect(button.borders).toEqual({ left: 8, right: 8, top: 4, bottom: 4 });
        expect(() => NineSlice.fromSlice(sheet, "plain")).toThrow("no center");
        const box = NineSlice.fromFrame(sheet, "box", BORDERS);
        expect(box.region).toEqual({ x: 10, y: 20, width: 24, height: 16 });
    });
});

describe("Graphics.nineSlice", () => {
    let g: Graphics;
    const image = picture(24, 16);

    beforeEach(() => {
        g = createGraphics(200, 100, 1);
    });

    it("draws nine cropped images over the rectangle", () => {
        const calls = record(() => g.nineSlice(new NineSlice(image, BORDERS), 10, 20, 100, 50));
        const draws = calls.filter(call => call[0] === "drawImage");
        expect(draws).toHaveLength(9);
        expect(draws[0]).toEqual(["drawImage", image, 0, 0, 8, 4, 10, 20, 8, 4]);
        expect(draws[8]).toEqual(["drawImage", image, 16, 12, 8, 4, 102, 66, 8, 4]);
    });

    it("puts the top of the panel up in a Y-up space", () => {
        g.setBaseTransform(new Mat3(), true);
        const calls = record(() => g.nineSlice(new NineSlice(image, BORDERS), 10, 20, 100, 50));
        // each piece is flipped upright round its own bottom: the first (top-left corner) is the highest
        const moves = calls.filter(call => call[0] === "translate");
        expect(moves[0]).toEqual(["translate", 10, 70]);
        expect(moves[8]).toEqual(["translate", 102, 24]);
    });

    it("tints each piece, as sprites do", () => {
        const calls = record(() => g.nineSlice(new NineSlice(image, BORDERS), 0, 0, 100, 50, { tint: "#f00" }));
        expect(calls.some(call => call[0] === "fillRect")).toBe(true);
    });
});

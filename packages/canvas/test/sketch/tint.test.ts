/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { Color, createRenderTexture, type Graphics, SpriteSheet } from "../../src/index";
import { TINT_CACHE_SIZE, TintCache } from "../../src/render/tint";
import { createGraphics, record } from "../helpers/env";

function image(width = 32, height = 16): HTMLImageElement {
    const element = document.createElement("img");
    Object.defineProperty(element, "naturalWidth", { value: width });
    Object.defineProperty(element, "naturalHeight", { value: height });
    return element;
}

describe("2D tint", () => {
    let g: Graphics;
    let sheet: SpriteSheet;

    beforeEach(() => {
        g = createGraphics(200, 100, 1);
        g.alpha(1);
        sheet = SpriteSheet.grid(image(), { frameWidth: 16, frameHeight: 16 });
    });

    it("draws a tinted copy of the frame: the picture multiplied by the color, its transparency kept", () => {
        const calls = record(() => g.sprite(sheet, 1, 50, 40, { tint: "#ff8000" }));
        const names = calls.map(call => call[0]);
        // the copy is made on its own canvas ...
        expect(names.slice(0, 7)).toEqual([
            "globalCompositeOperation=",
            "clearRect",
            "drawImage",
            "globalCompositeOperation=",
            "fillStyle=",
            "fillRect",
            "globalCompositeOperation=",
        ]);
        expect(calls).toContainEqual(["globalCompositeOperation=", "multiply"]);
        expect(calls).toContainEqual(["globalCompositeOperation=", "destination-in"]);
        expect(calls).toContainEqual(["fillStyle=", "rgb(255 128 0)"]);
        // ... then drawn whole, in place of the frame
        const last = calls.filter(call => call[0] === "drawImage").at(-1) as unknown[];
        expect(last[1]).not.toBe(sheet.image);
        expect(last.slice(2)).toEqual([42, 32, 16, 16]);
    });

    it("multiplies the opacity by the alpha of the tint", () => {
        const calls = record(() => g.sprite(sheet, 0, 0, 0, { tint: Color.rgb(255, 0, 0, 0.5) }));
        expect(calls).toContainEqual(["globalAlpha=", 0.5]);
        expect(calls.at(-1)).toEqual(["globalAlpha=", 1]);
    });

    it("draws the frame as it is with a white tint", () => {
        const calls = record(() => g.sprite(sheet, 1, 50, 40, { tint: "#fff" }));
        expect(calls).toEqual([["drawImage", sheet.image, 16, 0, 16, 16, 42, 32, 16, 16]]);
    });

    it("makes the copy once for a still picture, color and part", () => {
        const make = vi.spyOn(document, "createElement");
        g.sprite(sheet, 0, 0, 0, { tint: "#f00" });
        g.sprite(sheet, 0, 5, 5, { tint: "#f00" });
        g.sprite(sheet, 0, 5, 5, { tint: "#ff0000" });
        const first = make.mock.calls.length;
        expect(first).toBe(1);
        g.sprite(sheet, 1, 0, 0, { tint: "#f00" });
        g.sprite(sheet, 0, 0, 0, { tint: "#0f0" });
        expect(make.mock.calls.length).toBe(3);
        make.mockRestore();
    });

    it("makes the copy again for a canvas, which could have changed", () => {
        const canvas = document.createElement("canvas");
        canvas.width = 16;
        canvas.height = 16;
        const make = vi.spyOn(document, "createElement");
        const cache = new TintCache();
        const tint = Color.parse("#f00");
        const first = cache.tinted(canvas, undefined, tint);
        const second = cache.tinted(canvas, undefined, tint);
        // the same scratch surface is reused, nothing is kept
        expect(second).toBe(first);
        expect(cache.size).toBe(0);
        expect(make.mock.calls.length).toBe(1);
        make.mockRestore();
    });

    it("keeps the copy of a render texture until it is drawn on again", () => {
        const texture = createRenderTexture(16, 16);
        const cache = new TintCache();
        const tint = Color.parse("#f00");
        const first = cache.tinted(texture.canvas, undefined, tint);
        expect(cache.tinted(texture.canvas, undefined, tint)).toBe(first);
        expect(cache.size).toBe(1);
        texture.invalidate();
        expect(cache.tinted(texture.canvas, undefined, tint)).not.toBe(first);
        expect(cache.size).toBe(2);
    });
});

describe("TintCache", () => {
    it("lets the oldest copy go beyond its size, and keeps the ones in use", () => {
        const cache = new TintCache();
        const picture = image();
        const first = cache.tinted(picture, undefined, Color.rgb(0, 0, 0));

        for (let i = 1; i < TINT_CACHE_SIZE; i++) {
            cache.tinted(picture, undefined, Color.rgb(i, 0, 0));
        }

        expect(cache.size).toBe(TINT_CACHE_SIZE);
        // used again: now the youngest
        expect(cache.tinted(picture, undefined, Color.rgb(0, 0, 0))).toBe(first);
        cache.tinted(picture, undefined, Color.rgb(0, 255, 0));
        expect(cache.size).toBe(TINT_CACHE_SIZE);
        expect(cache.tinted(picture, undefined, Color.rgb(0, 0, 0))).toBe(first);
        cache.clear();
        expect(cache.size).toBe(0);
    });
});

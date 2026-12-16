/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { createRenderTexture, Graphics, NineSlice, Rect, SpriteSheet } from "../../src/index";
import { imageOf, versionOf } from "../../src/render/image-source";
import type { Renderer } from "../../src/render/renderer";
import { createGraphics, ctxLog, record } from "../helpers/env";

describe("RenderTexture", () => {
    it("is a canvas of the size asked, times the pixel ratio", () => {
        const texture = createRenderTexture(40, 20, { pixelRatio: 2 });
        expect(texture.canvas.width).toBe(80);
        expect(texture.canvas.height).toBe(40);
        expect(texture.width).toBe(40);
        expect(() => createRenderTexture(0, 10)).toThrow(RangeError);
    });

    it("draws with Graphics, in its own space, and leaves its state clean", () => {
        const texture = createRenderTexture(40, 20, { pixelRatio: 2, origin: "center", yUp: true });
        const calls = record(() => {
            texture.draw(g => {
                expect(g.width).toBe(40);
                expect(g.yUp).toBe(true);
                g.rect(0, 0, 4, 4);
            });
        });
        expect(calls).toContainEqual(["setTransform", 2, 0, -0, -2, 40, 20]);
        expect(calls.at(-1)?.[0]).toBe("restore");
    });

    it("restores the state when the drawing throws, and still counts as changed", () => {
        const texture = createRenderTexture(8, 8);
        const before = texture.version;
        expect(() =>
            texture.draw(() => {
                throw new Error("boom");
            }),
        ).toThrow("boom");
        expect(texture.version).toBe(before + 1);
        expect(texture.draw(() => undefined).version).toBe(before + 2);
    });

    it("counts the changes: draw, clear and invalidate", () => {
        const texture = createRenderTexture(8, 8);
        expect(versionOf(texture.canvas)).toBe(1);

        texture.draw(g => {
            g.background("#fff");
        });

        texture.clear().invalidate();
        expect(texture.version).toBe(4);
        expect(versionOf(document.createElement("canvas"))).toBeUndefined();
    });

    it("is taken wherever an image is: image, pattern, sprite sheet, 9-slice", () => {
        const texture = createRenderTexture(32, 16);
        const g = createGraphics(100, 100, 1);
        expect(record(() => g.image(texture, 1, 2))).toEqual([["drawImage", texture.canvas, 1, 2, 32, 16]]);
        expect(g.pattern(texture).source).toBe(texture.canvas);
        expect(SpriteSheet.grid(texture, { frameWidth: 16, frameHeight: 16 }).image).toBe(texture.canvas);
        expect(new NineSlice(texture, { left: 4, right: 4, top: 4, bottom: 4 }).image).toBe(texture.canvas);
        expect(imageOf(texture.canvas)).toBe(texture.canvas);
    });

    it("keeps the drawing between two draw calls", () => {
        const texture = createRenderTexture(8, 8);
        ctxLog.length = 0;

        texture.draw(g => {
            g.rect(0, 0, 1, 1);
        });

        texture.draw(g => {
            g.rect(1, 1, 1, 1);
        });

        expect(ctxLog.filter(call => call[0] === "clearRect")).toHaveLength(0);
    });
});

/** A Graphics whose renderer only knows its current transform: the fake context does not track it. */
function withTransform(matrix: number[], width: number, height: number, ratio = 1): Graphics {
    const renderer = { getTransform: () => matrix } as unknown as Renderer;
    return new Graphics(renderer, width, height).setViewport(width, height, ratio);
}

describe("Graphics.visibleBounds", () => {
    it("is the surface in the space, from the transform it is drawn with", () => {
        const g = withTransform([2, 0, 0, 2, 0, 0], 200, 100, 2);
        expect(g.visibleBounds()).toEqual(new Rect(0, 0, 200, 100));
        const moved = withTransform([2, 0, 0, 2, 100, -60], 200, 100, 2).visibleBounds();
        expect([moved.x, moved.y, moved.width, moved.height]).toEqual([-50, 30, 200, 100]);
    });

    it("follows the scale and the Y axis", () => {
        const up = withTransform([1, 0, 0, -1, 100, 50], 200, 100).visibleBounds();
        expect([up.x, up.y, up.width, up.height]).toEqual([-100, -50, 200, 100]);
        const zoomed = withTransform([2, 0, 0, -2, 100, 50], 200, 100).visibleBounds();
        expect([zoomed.x, zoomed.y, zoomed.width, zoomed.height]).toEqual([-50, -25, 100, 50]);
    });

    it("is the bounding box of a surface that is turned", () => {
        const c = Math.cos(Math.PI / 4);
        const box = withTransform([c, c, -c, c, 0, 0], 100, 100).visibleBounds();
        expect(box.width).toBeCloseTo(100 * Math.SQRT2);
        expect(box.height).toBeCloseTo(100 * Math.SQRT2);
    });

    it("fills the rectangle given, and is empty when the transform cannot be undone", () => {
        const out = new Rect();
        expect(withTransform([1, 0, 0, 1, 0, 0], 10, 10).visibleBounds(out)).toBe(out);
        expect(withTransform([0, 0, 0, 0, 0, 0], 10, 10).visibleBounds()).toEqual(new Rect(0, 0, 0, 0));
    });
});

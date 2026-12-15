/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { Color, Gradient, Pattern } from "../../src/index";
import { Canvas2dRenderer } from "../../src/render/canvas2d-renderer";
import { paintOf } from "../../src/render/paint";
import { fakeCtx, record } from "../helpers/env";

describe("paintOf (fill, stroke, background…)", () => {
    it("keeps colors, strings, gradients and patterns, and reads p5-like numbers", () => {
        const color = Color.rgb(1, 2, 3);
        const gradient = new Gradient("linear", [0, 0, 1, 1], []);
        const pattern = new Pattern(document.createElement("canvas"));
        expect(paintOf(color)).toBe(color);
        expect(paintOf("red")).toBe("red");
        expect(paintOf(gradient)).toBe(gradient);
        expect(paintOf(pattern)).toBe(pattern);
        expect((paintOf(128) as Color).toCss()).toBe("#808080");
        expect((paintOf(128, 0.5) as Color).toCss()).toBe("rgba(128, 128, 128, 0.5)");
        expect((paintOf(255, 0, 0) as Color).toCss()).toBe("#ff0000");
        expect((paintOf(255, 0, 0, 0.25) as Color).toCss()).toBe("rgba(255, 0, 0, 0.25)");
    });

    it("falls back to black, warning once per distinct input", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(paintOf()).toBe("#000000");
        expect(paintOf(1, 2, 3, 4, 5)).toBe("#000000");
        expect(paintOf({})).toBe("#000000");
        expect(paintOf({})).toBe("#000000");
        expect(warn).toHaveBeenCalledTimes(3);
        warn.mockRestore();
    });

    it("refuses a native gradient or pattern, with one warning", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const native = new (globalThis as unknown as { CanvasGradient: new () => object }).CanvasGradient();
        expect(paintOf(native)).toBe("#000000");
        expect(paintOf(native)).toBe("#000000");
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0]?.[0]).toContain("g.linearGradient()");
        warn.mockRestore();
    });
});

describe("Canvas2dRenderer styles", () => {
    const renderer = new Canvas2dRenderer(document.createElement("canvas"));

    it("turns colors and strings into CSS, parsing each string once", () => {
        expect(record(() => renderer.setFill(Color.rgb(1, 2, 3)))).toEqual([["fillStyle=", "#010203"]]);
        expect(record(() => renderer.setFill("red"))).toEqual([["fillStyle=", "#ff0000"]]);
        expect(record(() => renderer.setStroke("red"))).toEqual([["strokeStyle=", "#ff0000"]]);
    });

    it("falls back to black on a string it cannot parse, warning once", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(record(() => renderer.setFill("not a color!"))).toEqual([["fillStyle=", "#000000"]]);
        renderer.setFill("not a color!");
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();
    });

    it("keeps the paint on a null fill, which only turns the fill off", () => {
        renderer.setFill("red");
        expect(record(() => renderer.setFill(null))).toEqual([]);
        expect((fakeCtx as Record<string, unknown>).fillStyle).toBe("#ff0000");
        expect(record(() => renderer.circle(0, 0, 1)).map(([name]) => name)).not.toContain("fill");
    });

    it("creates a gradient once, whatever the number of uses", () => {
        const gradient = new Gradient("linear", [0, 0, 1, 0], [[0, "red"]]);
        const first = record(() => renderer.setFill(gradient));
        const second = record(() => renderer.setStroke(gradient));
        expect(first.map(([name]) => name)).toEqual(["createLinearGradient", "fillStyle="]);
        expect(second.map(([name]) => name)).toEqual(["strokeStyle="]);
    });

    it("uses black when the context cannot make a pattern", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const ctx = fakeCtx as unknown as Record<string, unknown>;
        ctx.createPattern = (): null => null;
        expect(record(() => renderer.setFill(new Pattern(document.createElement("canvas"))))).toEqual([
            ["fillStyle=", "#000000"],
        ]);
        expect(warn).toHaveBeenCalledTimes(1);
        // the fake context records the call again once its own property is gone
        delete ctx.createPattern;
        warn.mockRestore();
    });
});

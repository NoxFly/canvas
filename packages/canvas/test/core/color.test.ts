/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { Color, hslToRgb, NAMED_COLORS, rgbToHsl } from "../../src/index";
import { toCanvasStyle } from "../../src/render/paint";

function rgba(c: Color): number[] {
    return [c.toRgb().r, c.toRgb().g, c.toRgb().b, c.a];
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe("Color", () => {
    it("stores clamped floats in [0, 1]", () => {
        const c = new Color(1, 0.5, 0);
        expect([c.r, c.g, c.b, c.a]).toEqual([1, 0.5, 0, 1]);
        expect([new Color().r, new Color().a]).toEqual([0, 1]);
        const clamped = new Color(2, -1, 0.5, 3);
        expect([clamped.r, clamped.g, clamped.b, clamped.a]).toEqual([1, 0, 0.5, 1]);
        c.r = -5;
        c.a = 0.25;
        expect([c.r, c.a]).toEqual([0, 0.25]);
    });

    it("factories", () => {
        expect(rgba(Color.rgb(255, 10, 0, 0.5))).toEqual([255, 10, 0, 0.5]);
        expect(Color.hsl(120, 1, 0.5).toHex()).toBe("#00ff00");
        expect(Color.hsl(480, 1, 0.5).toHex()).toBe("#00ff00");
        expect(Color.hsl(-240, 1, 0.5).toHex()).toBe("#00ff00");
        expect(Color.hsl(0, 0, 0.5).toHex()).toBe("#808080");
        expect(Color.hex("#f00").toHex()).toBe("#ff0000");
        expect(Color.hex("ff000080").toHex()).toBe("#ff000080");
        expect(Color.hex(0x00ff00).toHex()).toBe("#00ff00");
        expect(Color.hex(0).toHex()).toBe("#000000");
        expect(() => Color.hex("#12345")).toThrow(SyntaxError);
        expect(() => Color.hex(0x1000000)).toThrow(RangeError);
        expect(() => Color.hex(-1)).toThrow(RangeError);
        expect(() => Color.hex(1.5)).toThrow(RangeError);
    });

    it("set, copy, clone, withAlpha, equals", () => {
        const c = new Color(0.1, 0.2, 0.3, 0.4);
        expect(c.set(1, 1, 1)).toBe(c);
        expect(c.a).toBe(0.4);
        expect(c.set(0, 0, 0, 1).a).toBe(1);
        const d = c.clone();
        expect(d).not.toBe(c);
        expect(d.equals(c)).toBe(true);
        expect(new Color().copy(Color.rgb(1, 2, 3)).equals(Color.rgb(1, 2, 3))).toBe(true);
        const half = c.withAlpha(0.5);
        expect([half.a, c.a]).toEqual([0.5, 1]);
        expect(Color.rgb(1, 2, 3).equals(Color.rgb(1, 2, 4))).toBe(false);
    });

    it("lerp, lighten, darken mutate and chain", () => {
        const c = new Color(0, 0, 0, 0);
        expect(c.lerp(new Color(1, 1, 1, 1), 0.5)).toBe(c);
        expect([c.r, c.g, c.b, c.a]).toEqual([0.5, 0.5, 0.5, 0.5]);
        expect(Color.hsl(0, 1, 0.5).lighten(0.25).toHex()).toBe(Color.hsl(0, 1, 0.75).toHex());
        expect(Color.hsl(0, 1, 0.5).darken(0.25).toHex()).toBe(Color.hsl(0, 1, 0.25).toHex());
        expect(Color.hsl(200, 0.5, 0.9).lighten(0.5).toHex()).toBe("#ffffff");
        expect(new Color(1, 0, 0).darken(1).toHex()).toBe("#000000");
    });

    it("conversions", () => {
        const c = Color.rgb(200, 100, 50, 0.5);
        expect(c.toRgb()).toEqual({ r: 200, g: 100, b: 50, a: 0.5 });
        const hsl = c.toHsl();
        expect(hsl.h).toBeCloseTo(20, 9);
        expect(hsl.s).toBeCloseTo(0.6, 9);
        expect(hsl.l).toBeCloseTo(0.4902, 4);
        expect(hsl.a).toBe(0.5);
        expect(c.toHex()).toBe("#c8643280");
        expect(JSON.stringify(c)).toBe('{"r":200,"g":100,"b":50,"a":0.5}');
        expect(String(Color.rgb(1, 2, 3))).toBe("#010203");
    });

    it("toCss is hex when opaque, legacy rgba otherwise, and cached until a change", () => {
        const c = Color.rgb(255, 128, 0);
        expect(c.toCss()).toBe("#ff8000");
        expect(c.toCss()).toBe(c.toCss());
        c.a = 0.5;
        expect(c.toCss()).toBe("rgba(255, 128, 0, 0.5)");
        c.a = 1 / 3;
        expect(c.toCss()).toBe("rgba(255, 128, 0, 0.333)");
        c.set(0, 0, 1);
        expect(c.toCss()).toBe("rgba(0, 0, 255, 0.333)");
        c.copy(new Color(0, 1, 0));
        expect(c.toCss()).toBe("#00ff00");
    });

    it("round-trips every 8-bit RGB through HSL", () => {
        for (let r = 0; r < 256; r += 15) {
            for (let g = 0; g < 256; g += 15) {
                for (let b = 0; b < 256; b += 15) {
                    const { h, s, l } = Color.rgb(r, g, b).toHsl();
                    expect(Color.hsl(h, s, l).toRgb()).toEqual({ r, g, b, a: 1 });
                }
            }
        }
    });
});

describe("conversion helpers", () => {
    it("hslToRgb and rgbToHsl", () => {
        expect(hslToRgb(0, 1, 0.5)).toEqual([1, 0, 0]);
        expect(hslToRgb(240, 1, 0.5)).toEqual([0, 0, 1]);
        expect(rgbToHsl(0, 0, 1)).toEqual([240, 1, 0.5]);
        expect(rgbToHsl(0.5, 0.5, 0.5)).toEqual([0, 0, 0.5]);
        expect(rgbToHsl(1, 0, 0.5)[0]).toBeCloseTo(330, 9);
    });
});

describe("Color.parse", () => {
    const css = (s: string): string => Color.parse(s).toCss();

    it("hex", () => {
        expect(css("#abc")).toBe("#aabbcc");
        expect(css("#abcd")).toBe("rgba(170, 187, 204, 0.867)");
        expect(css("#AABBCC")).toBe("#aabbcc");
        expect(css("  #aabbcc80 ")).toBe("rgba(170, 187, 204, 0.502)");
    });

    it("rgb() and rgba(), legacy and modern syntax", () => {
        expect(css("rgb(255, 0, 0)")).toBe("#ff0000");
        expect(css("rgba(255,0,0,0.5)")).toBe("rgba(255, 0, 0, 0.5)");
        expect(css("rgb(255 0 0)")).toBe("#ff0000");
        expect(css("rgb(255 0 0 / 50%)")).toBe("rgba(255, 0, 0, 0.5)");
        expect(css("rgb(100% 50% 0%)")).toBe("#ff8000");
        expect(css("rgba(0 0 0 / .25)")).toBe("rgba(0, 0, 0, 0.25)");
        expect(css("RGB(300, -20, 12.4)")).toBe("#ff000c");
        expect(css("rgb(none 255 none)")).toBe("#00ff00");
        expect(css("rgb(1e2 0 0)")).toBe("#640000");
    });

    it("hsl() and hsla(), with hue units", () => {
        expect(css("hsl(120, 100%, 50%)")).toBe("#00ff00");
        expect(css("hsla(120, 100%, 50%, 0.5)")).toBe("rgba(0, 255, 0, 0.5)");
        expect(css("hsl(120 100% 50%)")).toBe("#00ff00");
        expect(css("hsl(120.5 100% 50% / 20%)")).toBe("rgba(0, 255, 2, 0.2)");
        expect(css("hsl(0.5turn 100% 50%)")).toBe("#00ffff");
        expect(css("hsl(3.14159265rad 100% 50%)")).toBe("#00ffff");
        expect(css("hsl(200grad 100% 50%)")).toBe("#00ffff");
        expect(css("hsl(180deg 100 50)")).toBe("#00ffff");
    });

    it("names and transparent", () => {
        expect(Object.keys(NAMED_COLORS).length).toBe(148);
        expect(css("rebeccapurple")).toBe("#663399");
        expect(css("RED")).toBe("#ff0000");
        expect(css("transparent")).toBe("rgba(0, 0, 0, 0)");
    });

    it("rejects what it does not understand", () => {
        for (const bad of [
            "",
            "nope",
            "#ab",
            "#abcde",
            "rgb(1, 2)",
            "rgb(1 2 3 4)",
            "rgb(1, 2, 3 / 0.5)",
            "rgb(1 2 3 /)",
            "rgb(1 2 3 / 0.5 / 1)",
            "rgb(a, b, c)",
            "hsl(10%, 50%, 50%)",
            "hsl(10foo 50% 50%)",
            "color(srgb 1 0 0)",
        ]) {
            expect([bad, Color.tryParse(bad)]).toEqual([bad, null]);
        }

        expect(() => Color.parse("nope")).toThrow(SyntaxError);
    });
});

describe("toCanvasStyle (fill, stroke, background…)", () => {
    it("colors, strings and p5-like numbers", () => {
        expect(toCanvasStyle(Color.rgb(1, 2, 3))).toBe("#010203");
        expect(toCanvasStyle("red")).toBe("#ff0000");
        expect(toCanvasStyle("red")).toBe("#ff0000");
        expect(toCanvasStyle(128)).toBe("#808080");
        expect(toCanvasStyle(128, 0.5)).toBe("rgba(128, 128, 128, 0.5)");
        expect(toCanvasStyle(255, 0, 0)).toBe("#ff0000");
        expect(toCanvasStyle(255, 0, 0, 0.25)).toBe("rgba(255, 0, 0, 0.25)");
    });

    it("passes gradients and patterns through", () => {
        const g = globalThis as Record<string, unknown>;
        g.CanvasGradient ??= class {};
        const gradient = new (g.CanvasGradient as new () => CanvasGradient)();
        expect(toCanvasStyle(gradient)).toBe(gradient);
    });

    it("falls back to black, warning once per distinct input", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(toCanvasStyle("not a color!")).toBe("#000000");
        expect(toCanvasStyle("not a color!")).toBe("#000000");
        expect(toCanvasStyle()).toBe("#000000");
        expect(toCanvasStyle(1, 2, 3, 4, 5)).toBe("#000000");
        expect(toCanvasStyle({})).toBe("#000000");
        expect(warn).toHaveBeenCalledTimes(4);
    });
});

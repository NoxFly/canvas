/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { hslToRgb, rgbToHsl } from "./convert.helper";
import { parseCssColor, parseHex } from "./parse.helper";

function clamp01(x: number): number {
    return Math.min(Math.max(x, 0), 1);
}

function byte(x: number): number {
    return Math.round(x * 255);
}

function hex2(x: number): string {
    return byte(x).toString(16).padStart(2, "0");
}

/** Alpha with at most 3 decimals, without trailing zeros. */
function alphaText(a: number): string {
    const rounded = Math.round(a * 1000) / 1000;
    return String(rounded);
}

export interface RgbaObject {
    /** 0–255 */
    r: number;
    /** 0–255 */
    g: number;
    /** 0–255 */
    b: number;
    /** 0–1 */
    a: number;
}

export interface HslaObject {
    /** Hue in degrees, in [0, 360). */
    h: number;
    /** 0–1 */
    s: number;
    /** 0–1 */
    l: number;
    /** 0–1 */
    a: number;
}

/**
 * Mutable sRGB color: channels and alpha are floats in [0, 1] (clamped). The CSS string is
 * cached until the next change. Methods mutate `this` and return it; `clone()` keeps the original.
 */
export class Color {
    #r: number;
    #g: number;
    #b: number;
    #a: number;
    #css: string | null = null;

    /** Channels in [0, 1]: `new Color(1, 0, 0)` is opaque red. */
    public constructor(r = 0, g = 0, b = 0, a = 1) {
        this.#r = clamp01(r);
        this.#g = clamp01(g);
        this.#b = clamp01(b);
        this.#a = clamp01(a);
    }

    /** Channels in 0–255 and alpha in 0–1, as in CSS `rgb()`. */
    public static rgb(r: number, g: number, b: number, a = 1): Color {
        return new Color(r / 255, g / 255, b / 255, a);
    }

    /** Hue in degrees; saturation, lightness and alpha in 0–1. */
    public static hsl(h: number, s: number, l: number, a = 1): Color {
        const [r, g, b] = hslToRgb(h, clamp01(s), clamp01(l));
        return new Color(r, g, b, a);
    }

    /** `'#f00'`, `'#ff000080'` (the `#` is optional), or a number `0xRRGGBB` (opaque). Throws when invalid. */
    public static hex(value: string | number): Color {
        if (typeof value === "number") {
            if (!Number.isInteger(value) || value < 0 || value > 0xffffff) {
                throw new RangeError(`Color.hex: ${value} is not a 0xRRGGBB number`);
            }

            const r = (value >>> 16) & 255;
            const g = (value >>> 8) & 255;
            const b = value & 255;
            return Color.rgb(r, g, b);
        }

        const rgba = parseHex(value);

        if (!rgba) {
            throw new SyntaxError(`Color.hex: invalid hexadecimal color "${value}"`);
        }

        return new Color(...rgba);
    }

    /**
     * Any CSS color: hex, `rgb()`/`rgba()`, `hsl()`/`hsla()` (legacy and modern syntax), names, `transparent`.
     * It follows the CSS syntax, so a hexadecimal color needs its `#` (`'#f00'`); `Color.hex` also takes
     * it without (`'f00'`). Throws when invalid.
     */
    public static parse(css: string): Color {
        const color = Color.tryParse(css);

        if (!color) {
            throw new SyntaxError(`Color.parse: unrecognized color "${css}"`);
        }

        return color;
    }

    /** Like `parse`, but returns null instead of throwing. */
    public static tryParse(css: string): Color | null {
        const rgba = parseCssColor(css);
        const color = rgba ? new Color(...rgba) : null;
        return color;
    }

    public get r(): number {
        return this.#r;
    }

    public set r(value: number) {
        this.#r = clamp01(value);
        this.#css = null;
    }

    public get g(): number {
        return this.#g;
    }

    public set g(value: number) {
        this.#g = clamp01(value);
        this.#css = null;
    }

    public get b(): number {
        return this.#b;
    }

    public set b(value: number) {
        this.#b = clamp01(value);
        this.#css = null;
    }

    public get a(): number {
        return this.#a;
    }

    public set a(value: number) {
        this.#a = clamp01(value);
        this.#css = null;
    }

    /** Channels in [0, 1], alpha unchanged when omitted. */
    public set(r: number, g: number, b: number, a?: number): this {
        this.#r = clamp01(r);
        this.#g = clamp01(g);
        this.#b = clamp01(b);

        if (a !== undefined) {
            this.#a = clamp01(a);
        }

        this.#css = null;
        return this;
    }

    public copy(other: Color): this {
        return this.set(other.r, other.g, other.b, other.a);
    }

    public clone(): Color {
        return new Color(this.#r, this.#g, this.#b, this.#a);
    }

    /** A copy with another alpha. */
    public withAlpha(a: number): Color {
        return new Color(this.#r, this.#g, this.#b, a);
    }

    public equals(other: Color): boolean {
        return this.#r === other.r && this.#g === other.g && this.#b === other.b && this.#a === other.a;
    }

    /** Interpolates every channel, alpha included, towards `other` (in sRGB). */
    public lerp(other: Color, t: number): this {
        const r = this.#r + (other.r - this.#r) * t;
        const g = this.#g + (other.g - this.#g) * t;
        const b = this.#b + (other.b - this.#b) * t;
        const a = this.#a + (other.a - this.#a) * t;
        return this.set(r, g, b, a);
    }

    /** Adds `amount` (0–1) to the HSL lightness. */
    public lighten(amount: number): this {
        const [h, s, l] = rgbToHsl(this.#r, this.#g, this.#b);
        const [r, g, b] = hslToRgb(h, s, clamp01(l + amount));
        return this.set(r, g, b);
    }

    /** Removes `amount` (0–1) from the HSL lightness. */
    public darken(amount: number): this {
        return this.lighten(-amount);
    }

    /** Channels in 0–255 (rounded) and alpha in 0–1. */
    public toRgb(): RgbaObject {
        return { r: byte(this.#r), g: byte(this.#g), b: byte(this.#b), a: this.#a };
    }

    public toHsl(): HslaObject {
        const [h, s, l] = rgbToHsl(this.#r, this.#g, this.#b);
        return { h, s, l, a: this.#a };
    }

    /** `#rrggbb`, or `#rrggbbaa` when not opaque. */
    public toHex(): string {
        const rgb = `#${hex2(this.#r)}${hex2(this.#g)}${hex2(this.#b)}`;
        const hex = this.#a === 1 ? rgb : rgb + hex2(this.#a);
        return hex;
    }

    /**
     * CSS string, cached: `#rrggbb` when opaque, else `rgba(r, g, b, a)`. Both forms are understood
     * by every canvas implementation, browsers and Node backends alike.
     */
    public toCss(): string {
        if (this.#css === null) {
            this.#css =
                this.#a === 1
                    ? this.toHex()
                    : `rgba(${byte(this.#r)}, ${byte(this.#g)}, ${byte(this.#b)}, ${alphaText(this.#a)})`;
        }

        return this.#css;
    }

    public toString(): string {
        return this.toCss();
    }

    public toJSON(): RgbaObject {
        return this.toRgb();
    }
}

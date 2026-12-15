/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { hslToRgb } from "./convert.helper";
import { NAMED_COLORS } from "./named-colors";

/** RGBA channels, each in [0, 1]. */
export type Rgba = [number, number, number, number];

function clamp01(x: number): number {
    return Math.min(Math.max(x, 0), 1);
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const HEX = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNCTIONAL = /^(rgba?|hsla?)\(\s*(.*?)\s*\)$/i;
const HUE_UNITS: Record<string, number> = { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 };

function toNumber(s: string): number | null {
    const value = NUMBER.test(s) ? Number(s) : null;
    return value;
}

/** `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa` (the `#` is optional). */
export function parseHex(hex: string): Rgba | null {
    const m = HEX.exec(hex.trim());

    if (!m) {
        return null;
    }

    let digits = m[1] as string;

    if (digits.length <= 4) {
        digits = digits.replace(/./g, "$&$&");
    }

    const n = Number.parseInt(digits, 16);

    if (digits.length === 6) {
        const r = ((n >>> 16) & 255) / 255;
        const g = ((n >>> 8) & 255) / 255;
        const b = (n & 255) / 255;
        return [r, g, b, 1];
    }

    const r = ((n >>> 24) & 255) / 255;
    const g = ((n >>> 16) & 255) / 255;
    const b = ((n >>> 8) & 255) / 255;
    const a = (n & 255) / 255;
    return [r, g, b, a];
}

/** A number, or a percentage of `percentOf`; `none` is 0. */
function component(token: string, percentOf: number): number | null {
    if (token.toLowerCase() === "none") {
        return 0;
    }

    if (token.endsWith("%")) {
        const p = toNumber(token.slice(0, -1));
        const value = p === null ? null : (p / 100) * percentOf;
        return value;
    }

    return toNumber(token);
}

function hue(token: string): number | null {
    const m = /^(.*?)(deg|grad|rad|turn)?$/i.exec(token);
    const value = m ? component(m[1] as string, Number.NaN) : null;

    if (value === null || Number.isNaN(value)) {
        return null;
    }

    const unit = (m?.[2] ?? "deg").toLowerCase();
    const degreesPerUnit = HUE_UNITS[unit] as number;
    return value * degreesPerUnit;
}

/** Splits the arguments of `rgb()`/`hsl()`: legacy `a, b, c[, alpha]` or modern `a b c [/ alpha]`. */
function splitArgs(args: string): string[] | null {
    if (args.includes(",")) {
        const parts = args.split(",").map(p => p.trim());
        const legacyArgs = parts.length === 3 || parts.length === 4 ? parts : null;
        return legacyArgs;
    }

    const [main, alpha, extra] = args.split("/").map(p => p.trim());

    if (extra !== undefined || main === undefined) {
        return null;
    }

    const parts = main.split(/\s+/);

    if (parts.length !== 3 || alpha === "") {
        return null;
    }

    const modernArgs = alpha === undefined ? parts : [...parts, alpha];
    return modernArgs;
}

function parseFunctional(css: string): Rgba | null {
    const m = FUNCTIONAL.exec(css);

    if (!m) {
        return null;
    }

    const args = splitArgs(m[2] as string);

    if (!args) {
        return null;
    }

    const alpha = args[3] === undefined ? 1 : component(args[3], 1);

    if (alpha === null) {
        return null;
    }

    if ((m[1] as string).toLowerCase().startsWith("rgb")) {
        const channels = args.slice(0, 3).map(t => component(t, 255));

        if (channels.some(c => c === null)) {
            return null;
        }

        const [r, g, b] = channels as [number, number, number];
        return [clamp01(r / 255), clamp01(g / 255), clamp01(b / 255), clamp01(alpha)];
    }

    const h = hue(args[0] as string);
    // saturation and lightness: percentages (a bare number counts as a percentage)
    const s = component(args[1] as string, 100);
    const l = component(args[2] as string, 100);

    if (h === null || s === null || l === null) {
        return null;
    }

    const saturation = clamp01(s / 100);
    const lightness = clamp01(l / 100);
    const [r, g, b] = hslToRgb(h, saturation, lightness);
    return [r, g, b, clamp01(alpha)];
}

/** Any CSS color this library understands, as RGBA in [0, 1]; null when not recognized. */
export function parseCssColor(css: string): Rgba | null {
    const s = css.trim();

    if (s.startsWith("#")) {
        return parseHex(s);
    }

    const lower = s.toLowerCase();

    if (lower === "transparent") {
        return [0, 0, 0, 0];
    }

    const named = NAMED_COLORS[lower];

    if (named !== undefined) {
        const r = ((named >>> 16) & 255) / 255;
        const g = ((named >>> 8) & 255) / 255;
        const b = (named & 255) / 255;
        return [r, g, b, 1];
    }

    return parseFunctional(s);
}

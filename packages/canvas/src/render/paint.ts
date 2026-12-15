/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";

/** What `fill`, `stroke`, `background`… accept: a Color, a CSS string, a gradient or a pattern. */
export type Paint = Color | string | CanvasGradient | CanvasPattern;

/** Values of a style argument: a Paint, or p5-like numbers (gray, alpha) / (r, g, b, alpha). */
export type PaintArgs = [Paint] | [gray: number, alpha?: number] | [r: number, g: number, b: number, alpha?: number];

/**
 * A style as one value, for options (`background`…): what `fill(...)` accepts, as a Paint, a gray
 * level (0–255, as `fill(gray)`), or its arguments in an array (`[30, 30, 40]`, `[0, 0.5]`).
 */
export type PaintValue = Paint | number | Readonly<PaintArgs>;

const BLACK = "#000000";
const CACHE_LIMIT = 512;

/** CSS strings already parsed: a sketch usually reuses a handful of them every frame. */
const cssCache = new Map<string, string>();
const warned = new Set<string>();

function warnOnce(input: string): void {
    if (warned.has(input)) {
        return;
    }

    warned.add(input);
    console.warn(`[canvas] unrecognized color ${input}: black is used instead.`);
}

function isNativePaint(value: unknown): value is CanvasGradient | CanvasPattern {
    const isGradient = typeof CanvasGradient !== "undefined" && value instanceof CanvasGradient;
    const isPattern = typeof CanvasPattern !== "undefined" && value instanceof CanvasPattern;
    return isGradient || isPattern;
}

function cssOf(input: string): string {
    let css = cssCache.get(input);

    if (css === undefined) {
        const color = Color.tryParse(input);

        if (!color) {
            warnOnce(JSON.stringify(input));
            return BLACK;
        }

        if (cssCache.size >= CACHE_LIMIT) {
            cssCache.clear();
        }

        css = color.toCss();
        cssCache.set(input, css);
    }

    return css;
}

/**
 * Canvas style for `fill(...)`-like arguments: a Paint, or numbers as in p5 (0–255 channels,
 * alpha 0–1): `(gray)`, `(gray, alpha)`, `(r, g, b)`, `(r, g, b, alpha)`. Anything else is
 * black, with a single warning per distinct input.
 */
export function toCanvasStyle(...args: unknown[]): string | CanvasGradient | CanvasPattern {
    const [first] = args;

    if (args.length === 1) {
        if (first instanceof Color) {
            return first.toCss();
        }

        if (typeof first === "string") {
            return cssOf(first);
        }

        if (isNativePaint(first)) {
            return first;
        }
    }

    if (args.length >= 1 && args.length <= 4 && args.every(a => typeof a === "number")) {
        const n = args as number[];
        let color: Color;

        if (n.length <= 2) {
            const gray = n[0] as number;
            color = Color.rgb(gray, gray, gray, n[1] ?? 1);
        } else {
            color = Color.rgb(n[0] as number, n[1] as number, n[2] as number, n[3] ?? 1);
        }

        return color.toCss();
    }

    const description = args.length === 0 ? "(no argument)" : String(args);
    warnOnce(description);
    return BLACK;
}

/** The arguments of `fill(...)` for a {@link PaintValue}. */
export function paintArgs(value: PaintValue): PaintArgs {
    if (Array.isArray(value)) {
        return [...value] as PaintArgs;
    }

    return [value as Paint | number] as PaintArgs;
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";
import { Gradient, Pattern } from "./gradient";
import { Shader } from "./shader";

/** What `fill`, `stroke`, `background`… accept: a Color, a CSS string, a gradient, a pattern or a shader. */
export type Paint = Color | string | Gradient | Pattern | Shader;

/** Values of a style argument: a Paint, or p5-like numbers (gray, alpha) / (r, g, b, alpha). */
export type PaintArgs = [Paint] | [gray: number, alpha?: number] | [r: number, g: number, b: number, alpha?: number];

/**
 * A style as one value, for options (`background`…): what `fill(...)` accepts, as a Paint, a gray
 * level (0–255, as `fill(gray)`), or its arguments in an array (`[30, 30, 40]`, `[0, 0.5]`).
 */
export type PaintValue = Paint | number | Readonly<PaintArgs>;

/** The color used instead of an unusable paint. */
export const FALLBACK_COLOR = "#000000";

const warned = new Set<string>();

/** Warns in the console once per `key`. */
export function warnOnce(key: string, message: string): void {
    if (warned.has(key)) {
        return;
    }

    warned.add(key);
    console.warn(`[canvas] ${message}`);
}

/** Warns once about a color that cannot be read; black is used instead. */
export function warnColor(input: string): void {
    warnOnce(input, `unrecognized color ${input}: black is used instead.`);
}

function isNativePaint(value: unknown): boolean {
    const isGradient = typeof CanvasGradient !== "undefined" && value instanceof CanvasGradient;
    const isPattern = typeof CanvasPattern !== "undefined" && value instanceof CanvasPattern;
    return isGradient || isPattern;
}

/**
 * The Paint for `fill(...)`-like arguments: a Paint as is, or numbers as in p5 (0–255 channels,
 * alpha 0–1): `(gray)`, `(gray, alpha)`, `(r, g, b)`, `(r, g, b, alpha)`. Anything else is
 * black, with a single warning per distinct input. A native `CanvasGradient` or `CanvasPattern`
 * is not a Paint: the renderers cannot all read it.
 */
export function paintOf(...args: unknown[]): Paint {
    const [first] = args;

    if (args.length === 1) {
        const isPaint =
            first instanceof Color
            || typeof first === "string"
            || first instanceof Gradient
            || first instanceof Pattern
            || first instanceof Shader;

        if (isPaint) {
            return first;
        }

        if (isNativePaint(first)) {
            warnOnce(
                "native-paint",
                "a CanvasGradient or CanvasPattern cannot be a paint: use g.linearGradient(), g.radialGradient(), g.conicGradient() or g.pattern(). Black is used instead.",
            );
            return FALLBACK_COLOR;
        }
    }

    if (args.length >= 1 && args.length <= 4 && args.every(a => typeof a === "number")) {
        const n = args as number[];

        if (n.length <= 2) {
            const gray = n[0] as number;
            return Color.rgb(gray, gray, gray, n[1] ?? 1);
        }

        return Color.rgb(n[0] as number, n[1] as number, n[2] as number, n[3] ?? 1);
    }

    const description = args.length === 0 ? "(no argument)" : String(args);
    warnColor(description);
    return FALLBACK_COLOR;
}

/** The arguments of `fill(...)` for a {@link PaintValue}. */
export function paintArgs(value: PaintValue): PaintArgs {
    if (Array.isArray(value)) {
        return [...value] as PaintArgs;
    }

    return [value as Paint | number] as PaintArgs;
}

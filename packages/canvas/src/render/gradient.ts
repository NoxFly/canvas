/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Color } from "../core/color/color";
import { type ImageSource, imageOf } from "./image-source";

/** One stop of a gradient: offset in [0, 1] and color. */
export type ColorStop = readonly [offset: number, color: Color | string];

export type GradientType = "linear" | "radial" | "conic";

/**
 * A gradient, as plain data: each renderer converts it to what it paints with (a `CanvasGradient`,
 * a color ramp texture). Create it with `g.linearGradient()`, `g.radialGradient()` or `g.conicGradient()`.
 */
export class Gradient {
    public readonly type: GradientType;
    /** Linear: `x1 y1 x2 y2`. Radial: `x0 y0 r0 x1 y1 r1`. Conic: `angle x y`. */
    public readonly coords: readonly number[];
    public readonly stops: readonly ColorStop[];

    public constructor(type: GradientType, coords: readonly number[], stops: readonly ColorStop[]) {
        this.type = type;
        this.coords = coords;
        this.stops = stops;
    }
}

export type PatternRepetition = "repeat" | "repeat-x" | "repeat-y" | "no-repeat";

/** An image repeated over the shape, like a `CanvasPattern`: create it with `g.pattern()`. */
export class Pattern {
    public readonly source: CanvasImageSource;
    public readonly repetition: PatternRepetition;

    public constructor(source: ImageSource, repetition: PatternRepetition = "repeat") {
        this.source = imageOf(source);
        this.repetition = repetition;
    }
}

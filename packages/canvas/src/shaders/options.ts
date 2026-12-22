/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";

/** A color in the options of an entry: a `Color`, a CSS string, or `[r, g, b]` from 0 to 1. */
export type ColorInput = Color | string | readonly number[];

/** Where a pattern is laid: `"world"` (continuous from a shape to the next) or `"uv"` (stretched over each shape). */
export type PatternSpace = "world" | "uv";

/**
 * A color as the value of a `vec3` uniform, `[r, g, b]` from 0 to 1, from a `Color`, a CSS string or numbers:
 * `shield.uniforms.uColor = colorUniform("#ff4c8a")`.
 */
export function colorUniform(value: ColorInput): number[] {
    if (typeof value === "string") {
        const color = Color.parse(value);
        return [color.r, color.g, color.b];
    }

    if (value instanceof Color) {
        return [value.r, value.g, value.b];
    }

    return [value[0] ?? 0, value[1] ?? 0, value[2] ?? 0];
}

/** The color of `index` of a list, or `fallback`, as a `vec3` uniform. @internal */
export function colorAt(colors: readonly ColorInput[] | undefined, index: number, fallback: ColorInput): number[] {
    return colorUniform(colors?.[index] ?? fallback);
}

/** The color of a `vec3` uniform, with `alpha`: a fallback for Canvas2D. @internal */
export function colorOf(rgb: readonly number[], alpha = 1): Color {
    return new Color(rgb[0], rgb[1], rgb[2], alpha);
}

/** Half way between two colors of uniforms: the fallback of a pattern of two colors. @internal */
export function mixOf(a: readonly number[], b: readonly number[]): Color {
    const middle = a.map((value: number, index: number): number => (value + (b[index] ?? 0)) / 2);
    return colorOf(middle);
}

/** The GLSL expression of the point a pattern is computed at, in `paint(uv, world)`. @internal */
export function pointOf(space: PatternSpace): string {
    return space === "uv" ? "uv" : "world";
}

/** Names an entry for saving, when called (not at import). @internal */
export { registerRef as enroll } from "../world/registry";

/**
 * Enrolls entries of the catalogue before any call, so that a save file that uses them can be loaded first:
 * `registerShaders(stripes, noiseField, dissolve)`. Each factory is called once with empty options (nothing is
 * compiled).
 */
export function registerShaders(...factories: readonly ((options: never) => unknown)[]): void {
    for (const factory of factories) {
        (factory as (options: object) => unknown)({});
    }
}

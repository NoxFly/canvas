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

/**
 * The one place where the entries of the catalogue are named for saving: the registry by name (`world/registry.ts`,
 * from the save PR 9a) is not merged yet, so this does nothing. When it is, the first call of each factory enrolls it
 * here (`"shaders/stripes"` → `stripes`), and `registerShaders(...factories)` is exported. @internal
 */
export function enroll(_name: string, _factory: (...args: never[]) => unknown): void {
    // plugged after the merge of save 9a
}

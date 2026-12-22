/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The color filters: each one only reads its own pixel, as a 4 × 5 matrix (the ones of the CSS filter functions, from
 * the Filter Effects specification). They cost no layer: the renderers change the colors as they draw.
 */
import { Color } from "../core/color/color";
import type { FilterSource } from "../render/filter";
import type { UniformValue } from "../render/shader";
import type { FilterData } from "../world/filter-data";
import { catalogued } from "./catalogue";

/** A filter of `@noxfly/canvas/filters`, with its uniforms typed: `filter.uniforms.uRadius = 2`. */
export interface Filter<U extends Record<string, UniformValue>> extends FilterSource {
    readonly uniforms: U;
    /** The filter as data (`{ name, uniforms }`, `enabled` when off): read back by `filterFromJSON`, written in saves. */
    toJSON(): FilterData;
}

/** A color filter of `@noxfly/canvas/filters`: it only reads its own pixel, and costs no layer. */
export interface ColorFilter<U extends Record<string, UniformValue>> extends Filter<U> {}

/** The uniforms of most color filters: how strong it is. */
export interface AmountUniforms {
    [name: string]: UniformValue;
    uAmount: number;
}

/** The uniforms of {@link hueRotate}. */
export interface AngleUniforms {
    [name: string]: UniformValue;
    /** Radians. */
    uAngle: number;
}

/** The uniforms of {@link tint}. */
export interface TintUniforms {
    [name: string]: UniformValue;
    /** Red, green and blue, from 0 to 1. */
    uColor: readonly number[];
    uAmount: number;
}

/** The uniforms of {@link colorMatrix}. */
export interface MatrixUniforms {
    [name: string]: UniformValue;
    /** 4 × 5, row by row, as `feColorMatrix`. */
    uMatrix: readonly number[];
}

type Matrix3 = readonly number[];

const IDENTITY: Matrix3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const IDENTITY_4X5: readonly number[] = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

/** Each color becomes its luminance (the weights of `grayscale` in the specification). */
const GRAY: Matrix3 = [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722];
const SEPIA: Matrix3 = [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131];
/** The luminance of `saturate` and `hue-rotate` in the specification. */
const LUMA: Matrix3 = [0.213, 0.715, 0.072, 0.213, 0.715, 0.072, 0.213, 0.715, 0.072];
/** What the cosine, then the sine, of the angle of `hue-rotate` add to {@link LUMA}. */
const HUE_COS: Matrix3 = [0.787, -0.715, -0.072, -0.213, 0.285, -0.072, -0.213, -0.715, 0.928];
const HUE_SIN: Matrix3 = [-0.213, -0.715, 0.928, 0.143, 0.14, -0.283, -0.787, 0.715, 0.072];

function clamp01(value: number): number {
    return Math.min(Math.max(value, 0), 1);
}

/** `a + (b - a) × t`, term by term. */
function mix(a: Matrix3, b: Matrix3, t: number): number[] {
    return a.map((value: number, i: number): number => value + ((b[i] as number) - value) * t);
}

/** Writes the 4 × 5 matrix of `rgb` (3 × 3, row by row) plus `offset` on each color; the alpha is kept. */
function write(out: Float32Array, rgb: Matrix3, offset = 0): void {
    out.fill(0);

    for (let row = 0; row < 3; row++) {
        for (let column = 0; column < 3; column++) {
            out[row * 5 + column] = rgb[row * 3 + column] as number;
        }

        out[row * 5 + 4] = offset;
    }

    out[18] = 1;
}

/** A color filter: `matrix` writes its matrix from its uniforms, `css` is its `ctx.filter` string, when it has one. */
function colorFilter<U extends Record<string, UniformValue>>(
    name: string,
    make: () => FilterSource,
    uniforms: U,
    matrix: (uniforms: U, out: Float32Array) => void,
    css?: (uniforms: U) => string,
): ColorFilter<U> {
    const filter: Omit<ColorFilter<U>, "toJSON"> = {
        name,
        enabled: true,
        uniforms,
        color(values: Readonly<Record<string, UniformValue>>, out: Float32Array): boolean {
            matrix(values as U, out);
            return true;
        },
    };

    if (css) {
        const canvas2d = { css: (values: Readonly<Record<string, UniformValue>>): string => css(values as U) };
        return catalogued<ColorFilter<U>>({ ...filter, canvas2d }, make);
    }

    return catalogued<ColorFilter<U>>(filter, make);
}

/** Gray: `amount` from 0 (unchanged) to 1 (all gray), as CSS `grayscale()`. */
export function grayscale(amount = 1): ColorFilter<AmountUniforms> {
    return colorFilter(
        "grayscale",
        (): FilterSource => grayscale(),
        { uAmount: amount },
        (u: AmountUniforms, out: Float32Array): void => write(out, mix(IDENTITY, GRAY, clamp01(u.uAmount))),
        (u: AmountUniforms): string => `grayscale(${clamp01(u.uAmount)})`,
    );
}

/** Old photograph browns: `amount` from 0 (unchanged) to 1, as CSS `sepia()`. */
export function sepia(amount = 1): ColorFilter<AmountUniforms> {
    return colorFilter(
        "sepia",
        (): FilterSource => sepia(),
        { uAmount: amount },
        (u: AmountUniforms, out: Float32Array): void => write(out, mix(IDENTITY, SEPIA, clamp01(u.uAmount))),
        (u: AmountUniforms): string => `sepia(${clamp01(u.uAmount)})`,
    );
}

/** Saturation: 0 gray, 1 unchanged, more than 1 more vivid, as CSS `saturate()`. */
export function saturate(amount: number): ColorFilter<AmountUniforms> {
    return colorFilter(
        "saturate",
        (): FilterSource => saturate(1),
        { uAmount: amount },
        (u: AmountUniforms, out: Float32Array): void => write(out, mix(LUMA, IDENTITY, Math.max(u.uAmount, 0))),
        (u: AmountUniforms): string => `saturate(${Math.max(u.uAmount, 0)})`,
    );
}

/** Turns the hues round the color wheel by `angle` (radians), as CSS `hue-rotate()`. */
export function hueRotate(angle: number): ColorFilter<AngleUniforms> {
    return colorFilter(
        "hueRotate",
        (): FilterSource => hueRotate(0),
        { uAngle: angle },
        (u: AngleUniforms, out: Float32Array): void => {
            const cos = Math.cos(u.uAngle);
            const sin = Math.sin(u.uAngle);
            const rgb = LUMA.map(
                (value: number, i: number): number =>
                    value + (HUE_COS[i] as number) * cos + (HUE_SIN[i] as number) * sin,
            );
            write(out, rgb);
        },
        (u: AngleUniforms): string => `hue-rotate(${u.uAngle}rad)`,
    );
}

/** The negative: `amount` from 0 (unchanged) to 1 (inverted), as CSS `invert()`. */
export function invert(amount = 1): ColorFilter<AmountUniforms> {
    return colorFilter(
        "invert",
        (): FilterSource => invert(),
        { uAmount: amount },
        (u: AmountUniforms, out: Float32Array): void => {
            const a = clamp01(u.uAmount);
            const scale = 1 - 2 * a;
            write(out, [scale, 0, 0, 0, scale, 0, 0, 0, scale], a);
        },
        (u: AmountUniforms): string => `invert(${clamp01(u.uAmount)})`,
    );
}

/** Multiplies the colors: 0 black, 1 unchanged, 2 twice as bright, as CSS `brightness()`. */
export function brightness(amount: number): ColorFilter<AmountUniforms> {
    return colorFilter(
        "brightness",
        (): FilterSource => brightness(1),
        { uAmount: amount },
        (u: AmountUniforms, out: Float32Array): void => {
            const b = Math.max(u.uAmount, 0);
            write(out, [b, 0, 0, 0, b, 0, 0, 0, b]);
        },
        (u: AmountUniforms): string => `brightness(${Math.max(u.uAmount, 0)})`,
    );
}

/** Spreads the colors from the middle gray: 0 all gray, 1 unchanged, more than 1 harder, as CSS `contrast()`. */
export function contrast(amount: number): ColorFilter<AmountUniforms> {
    return colorFilter(
        "contrast",
        (): FilterSource => contrast(1),
        { uAmount: amount },
        (u: AmountUniforms, out: Float32Array): void => {
            const c = Math.max(u.uAmount, 0);
            write(out, [c, 0, 0, 0, c, 0, 0, 0, c], 0.5 - 0.5 * c);
        },
        (u: AmountUniforms): string => `contrast(${Math.max(u.uAmount, 0)})`,
    );
}

/**
 * Multiplies the colors by `color` (its alpha is not read), as the `tint` of a sprite: white changes nothing. `amount`
 * from 0 (unchanged) to 1. Canvas2D has no CSS function for it: an image goes through a tinted copy.
 */
export function tint(color: Color | string, amount = 1): ColorFilter<TintUniforms> {
    const parsed = typeof color === "string" ? Color.parse(color) : color;
    return colorFilter(
        "tint",
        (): FilterSource => tint("#fff"),
        { uColor: [parsed.r, parsed.g, parsed.b], uAmount: amount },
        (u: TintUniforms, out: Float32Array): void => {
            const a = clamp01(u.uAmount);
            const [r = 1, g = 1, b = 1] = u.uColor;
            const rgb = mix(IDENTITY, [r, 0, 0, 0, g, 0, 0, 0, b], a);
            write(out, rgb);
        },
    );
}

/**
 * Any color matrix: 20 numbers, 4 rows of 5 (red, green, blue, alpha, offset), as SVG `feColorMatrix`, colors from 0
 * to 1. To need no layer, the alpha row must be `[0, 0, 0, s, 0]` and the colors must not read the alpha (their fourth
 * column is 0); otherwise the filter is skipped, with a warning. Canvas2D has no CSS function for it: an image goes
 * through a filtered copy.
 */
export function colorMatrix(matrix: readonly number[]): ColorFilter<MatrixUniforms> {
    if (matrix.length !== 20) {
        throw new RangeError(`colorMatrix: 20 numbers are needed (4 rows of 5), got ${matrix.length}`);
    }

    return colorFilter(
        "colorMatrix",
        (): FilterSource => colorMatrix(IDENTITY_4X5),
        { uMatrix: [...matrix] },
        (u: MatrixUniforms, out: Float32Array): void => {
            out.set(u.uMatrix);
        },
    );
}

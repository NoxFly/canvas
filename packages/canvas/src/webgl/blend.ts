/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** Names of the `gl` constants a blend function uses. */
export type BlendFactor =
    | "ZERO"
    | "ONE"
    | "SRC_COLOR"
    | "ONE_MINUS_SRC_COLOR"
    | "DST_COLOR"
    | "ONE_MINUS_DST_COLOR"
    | "SRC_ALPHA"
    | "ONE_MINUS_SRC_ALPHA"
    | "DST_ALPHA"
    | "ONE_MINUS_DST_ALPHA";

/**
 * `blendFuncSeparate` arguments, for a source in premultiplied alpha, and the equation of the colors: `MIN` and `MAX`
 * (`darken`, `lighten`) ignore the factors of the colors; the alpha is always added.
 */
export interface BlendFunc {
    readonly srcRgb: BlendFactor;
    readonly dstRgb: BlendFactor;
    readonly srcAlpha: BlendFactor;
    readonly dstAlpha: BlendFactor;
    readonly equation?: "MIN" | "MAX";
}

function both(source: BlendFactor, destination: BlendFactor): BlendFunc {
    return { srcRgb: source, dstRgb: destination, srcAlpha: source, dstAlpha: destination };
}

/** Normal drawing: the shape over what is there. */
export const SOURCE_OVER: BlendFunc = both("ONE", "ONE_MINUS_SRC_ALPHA");

/**
 * The composite operations that a blend function can do: they only change the pixels a shape covers,
 * like Canvas2D does. `source-in`, `destination-in`, `copy`… also clear what the shape does not
 * cover: not supported. `overlay`, `hue`… read the backdrop in a way a blend function cannot: the renderer draws them
 * through a layer (see `blend-modes.ts`).
 * `multiply` and `exclusion` are exact on an opaque backdrop; `darken` and `lighten` (the smallest and the largest
 * of the two colors) for an opaque shape, and close on its smooth edge. For `darken`, the shader paints white where
 * the shape is transparent (`uColorBias`), which the smallest color then leaves out.
 */
const BLEND_FUNCS: Readonly<Partial<Record<GlobalCompositeOperation, BlendFunc>>> = {
    "source-over": SOURCE_OVER,
    "source-atop": { srcRgb: "DST_ALPHA", dstRgb: "ONE_MINUS_SRC_ALPHA", srcAlpha: "ZERO", dstAlpha: "ONE" },
    "destination-over": both("ONE_MINUS_DST_ALPHA", "ONE"),
    "destination-out": both("ZERO", "ONE_MINUS_SRC_ALPHA"),
    xor: both("ONE_MINUS_DST_ALPHA", "ONE_MINUS_SRC_ALPHA"),
    lighter: both("ONE", "ONE"),
    multiply: { srcRgb: "DST_COLOR", dstRgb: "ONE_MINUS_SRC_ALPHA", srcAlpha: "ONE", dstAlpha: "ONE_MINUS_SRC_ALPHA" },
    screen: { srcRgb: "ONE", dstRgb: "ONE_MINUS_SRC_COLOR", srcAlpha: "ONE", dstAlpha: "ONE_MINUS_SRC_ALPHA" },
    exclusion: {
        srcRgb: "ONE_MINUS_DST_COLOR",
        dstRgb: "ONE_MINUS_SRC_COLOR",
        srcAlpha: "ONE",
        dstAlpha: "ONE_MINUS_SRC_ALPHA",
    },
    darken: { srcRgb: "ONE", dstRgb: "ONE", srcAlpha: "ONE", dstAlpha: "ONE_MINUS_SRC_ALPHA", equation: "MIN" },
    lighten: { srcRgb: "ONE", dstRgb: "ONE", srcAlpha: "ONE", dstAlpha: "ONE_MINUS_SRC_ALPHA", equation: "MAX" },
};

/** The blend function of a composite operation; `null` when WebGL cannot do it. */
export function blendFuncOf(mode: GlobalCompositeOperation): BlendFunc | null {
    return BLEND_FUNCS[mode] ?? null;
}

/** Replaces the pixels under a shape: what `putImageData` does. */
export const REPLACE: BlendFunc = both("ONE", "ZERO");

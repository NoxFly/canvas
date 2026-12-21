/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Context2D } from "../render/canvas-factory";
import type { FilterContext, FilterPass, FilterSource } from "../render/filter";
import type { UniformValue } from "../render/shader";
import { blurChain } from "../webgl/blur-passes";
import { catalogued } from "./catalogue";
import type { Filter } from "./color";
import { scratch } from "./scratch";

/** The uniforms of {@link blur}. */
export interface BlurUniforms {
    [name: string]: UniformValue;
    /** Standard deviation of the gaussian, in CSS pixels on the screen. */
    uRadius: number;
}

/**
 * Canvas2D without `ctx.filter`: the image made smaller by halves as many times as the blur is wide, then larger
 * again in one drawing, smoothed. Close to a gaussian, not equal.
 */
function shrinkBlur(
    target: Context2D,
    layer: CanvasImageSource,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
): void {
    const halvings = Math.max(1, Math.round(Math.log2(Math.max(radius, 1)) + 1));
    let source: CanvasImageSource = layer;
    let w = width;
    let h = height;

    for (let i = 0; i < halvings; i++) {
        const next = scratch(i % 2, Math.max(1, Math.ceil(w / 2)), Math.max(1, Math.ceil(h / 2)));
        const nextWidth = Math.max(1, Math.ceil(w / 2));
        const nextHeight = Math.max(1, Math.ceil(h / 2));
        next.imageSmoothingQuality = "high";
        next.drawImage(source, 0, 0, w, h, 0, 0, nextWidth, nextHeight);
        source = next.canvas;
        w = nextWidth;
        h = nextHeight;
    }

    target.imageSmoothingEnabled = true;
    target.imageSmoothingQuality = "high";
    target.drawImage(source, 0, 0, w, h, x, y, width, height);
}

/**
 * A gaussian blur of `radius` CSS pixels on the screen (its standard deviation), whatever the zoom. It reaches out of
 * the object by three times that. Uniform: `uRadius`. WebGL2: the image made smaller by halves as the radius grows,
 * then two passes; Canvas2D: `ctx.filter`, or without it, a close blur by halving the image.
 */
export function blur(radius = 4): Filter<BlurUniforms> {
    const uniforms: BlurUniforms = { uRadius: radius };

    return catalogued<Filter<BlurUniforms>>(
        {
            name: "blur",
            enabled: true,
            scope: "any",
            uniforms,
            passes: (context: FilterContext): readonly FilterPass[] => {
                const device = Math.max(uniforms.uRadius, 0) * context.pixelRatio;
                return blurChain(device, 1, "uRadius * uPixelRatio", 1);
            },
            margin: (values: Readonly<Record<string, UniformValue>>): number =>
                3 * Math.max(values.uRadius as number, 0),
            canvas2d: {
                css: (values: Readonly<Record<string, UniformValue>>, context: FilterContext): string => {
                    const device = Math.max(values.uRadius as number, 0) * context.pixelRatio;
                    return `blur(${device}px)`;
                },
                draw(
                    target: Context2D,
                    layer: CanvasImageSource,
                    x: number,
                    y: number,
                    width: number,
                    height: number,
                    values: Readonly<Record<string, UniformValue>>,
                    context: FilterContext,
                ): void {
                    const device = Math.max(values.uRadius as number, 0) * context.pixelRatio;
                    shrinkBlur(target, layer, x, y, width, height, device);
                },
            },
        },
        (): FilterSource => blur(),
    );
}

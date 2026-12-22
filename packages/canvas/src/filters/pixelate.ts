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
import { catalogued } from "./catalogue";
import type { Filter } from "./color";
import { scratch } from "./scratch";

/** The uniforms of {@link pixelate}. */
export interface PixelateUniforms {
    [name: string]: UniformValue;
    /** Side of a block, in CSS pixels on the screen. */
    uSize: number;
}

/**
 * Each block takes the pixel at its middle (of the four in the middle of an even block, the upper-left one, as Canvas2D
 * picks it); the blocks are aligned on the canvas (`uOrigin`), from its lower-left corner, not on the object.
 */
const PASS: FilterPass = {
    scale: 1,
    fragment: `
vec4 effect(vec2 uv) {
    float size = max(uSize * uPixelRatio, 1.0);
    vec2 pixel = uOrigin + uv * uResolution;
    vec2 start = floor(pixel / size) * size;
    vec2 middle = floor(start + size * 0.5 - vec2(0.5, 0.0)) - uOrigin;
    return texelFetch(uScene, ivec2(clamp(middle, vec2(0.0), uResolution - 1.0)), 0);
}`,
};

/**
 * Shows the object as big square pixels of `size` CSS pixels on the screen. The blocks are aligned on the canvas:
 * they stay in place when the object moves, and match those of its neighbours (from the lower-left corner of the canvas). Uniform: `uSize`. Canvas2D: the image
 * made smaller without smoothing, then larger.
 */
export function pixelate(size = 4): Filter<PixelateUniforms> {
    return catalogued<Filter<PixelateUniforms>>(
        {
            name: "pixelate",
            enabled: true,
            scope: "any",
            uniforms: { uSize: Math.max(1, size) },
            passes: [PASS],
            canvas2d: {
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
                    const block = Math.max((values.uSize as number) * context.pixelRatio, 1);
                    // the corner of the layer inside its block of the canvas: the rows start at its bottom, as on WebGL2
                    const bottom = y - target.canvas.height;
                    const offsetX = ((x % block) + block) % block;
                    const offsetY = ((bottom % block) + block) % block;
                    const columns = Math.ceil((width + offsetX) / block);
                    const rows = Math.ceil((height + offsetY) / block);
                    const small = scratch(0, columns, rows);
                    small.imageSmoothingEnabled = false;
                    small.drawImage(
                        layer,
                        0,
                        0,
                        width,
                        height,
                        offsetX / block,
                        offsetY / block,
                        width / block,
                        height / block,
                    );
                    target.imageSmoothingEnabled = false;
                    target.drawImage(
                        small.canvas,
                        0,
                        0,
                        columns,
                        rows,
                        x - offsetX,
                        y - offsetY,
                        columns * block,
                        rows * block,
                    );
                },
            },
        },
        (): FilterSource => pixelate(),
    );
}

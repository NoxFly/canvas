/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";
import type { Context2D } from "../render/canvas-factory";
import type { FilterContext, FilterPass, FilterSource } from "../render/filter";
import type { UniformValue } from "../render/shader";
import { catalogued } from "./catalogue";
import type { Filter } from "./color";
import { cssColor, scratch } from "./scratch";

/** The uniforms of {@link outline}. */
export interface OutlineUniforms {
    [name: string]: UniformValue;
    /** Width of the line, in CSS pixels on the screen, 8 at most. */
    uWidth: number;
    /** `[r, g, b, a]`, from 0 to 1. */
    uColor: readonly number[];
}

export interface OutlineOptions {
    /** CSS pixels, 8 at most. Default 2. */
    width?: number;
    /** Default white. */
    color?: Color | string;
}

/** The widest line: the samples on two circles leave no hole up to there. */
const MOST = 8;
/** Directions the silhouette is looked for in, on each of the two circles. */
const SAMPLES = 16;

/** The silhouette grown by the width, in the color of the line, under the object: 32 samples on two circles. */
const PASS: FilterPass = {
    scale: 1,
    fragment: `
vec4 effect(vec2 uv) {
    vec4 object = texture(uScene, uv);
    vec2 reach = min(uWidth, ${MOST.toFixed(1)}) * uPixelRatio * uTexel;
    float around = object.a;

    for (int i = 0; i < ${SAMPLES}; i++) {
        float angle = float(i) * ${((Math.PI * 2) / SAMPLES).toFixed(8)};
        vec2 direction = vec2(cos(angle), sin(angle)) * reach;
        around = max(around, texture(uScene, uv + direction).a);
        around = max(around, texture(uScene, uv + direction * 0.5).a);
    }

    vec4 line = vec4(uColor.rgb * uColor.a, uColor.a) * around;
    return object + line * (1.0 - object.a);
}`,
};

/**
 * A line of `width` CSS pixels (8 at most) around the whole object, outside it: a selection, a sticker. Uniforms:
 * `uWidth`, `uColor`. On an object only. Canvas2D: the silhouette drawn at 16 places round it, then the object.
 */
export function outline(options: OutlineOptions = {}): Filter<OutlineUniforms> {
    const parsed =
        typeof options.color === "string" ? Color.parse(options.color) : (options.color ?? new Color(1, 1, 1));

    return catalogued<Filter<OutlineUniforms>>(
        {
            name: "outline",
            enabled: true,
            scope: "object",
            uniforms: { uWidth: Math.max(0, options.width ?? 2), uColor: [parsed.r, parsed.g, parsed.b, parsed.a] },
            passes: [PASS],
            margin: (values: Readonly<Record<string, UniformValue>>): number => Math.min(values.uWidth as number, MOST),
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
                    const reach = Math.min(values.uWidth as number, MOST) * context.pixelRatio;
                    // the silhouette, in the color of the line
                    const silhouette = scratch(0, width, height);
                    silhouette.drawImage(layer, 0, 0, width, height, 0, 0, width, height);
                    silhouette.globalCompositeOperation = "source-in";
                    silhouette.fillStyle = cssColor(values.uColor as readonly number[]);
                    silhouette.fillRect(0, 0, width, height);
                    // drawn round, then the object: in a canvas of its own, so that the group is blended once
                    const whole = scratch(1, width, height);

                    for (let i = 0; i < 16; i++) {
                        const angle = (i / 16) * Math.PI * 2;
                        const dx = Math.cos(angle) * reach;
                        const dy = Math.sin(angle) * reach;
                        whole.drawImage(silhouette.canvas, 0, 0, width, height, dx, dy, width, height);
                    }

                    whole.drawImage(layer, 0, 0, width, height, 0, 0, width, height);
                    target.drawImage(whole.canvas, 0, 0, width, height, x, y, width, height);
                },
            },
        },
        (): FilterSource => outline(),
    );
}

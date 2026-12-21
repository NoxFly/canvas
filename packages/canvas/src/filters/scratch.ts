/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** What the Canvas2D forms of the filters share: canvases to draw a layer through, and the CSS of a color uniform. */
import { type AnyCanvas, type Context2D, create2d } from "../render/canvas-factory";
import type { UniformValue } from "../render/shader";

const canvases: { canvas: AnyCanvas; context: Context2D }[] = [];

/**
 * A blank canvas of at least `width` × `height`, with the identity transform, opacity 1 and normal blending: the
 * same one for the same `slot`, kept from one drawing to the next (a filter uses two at most at once). @internal
 */
export function scratch(slot: number, width: number, height: number): Context2D {
    let kept = canvases[slot];

    if (!kept || kept.canvas.width < width || kept.canvas.height < height) {
        const largest = {
            width: Math.max(width, kept?.canvas.width ?? 0),
            height: Math.max(height, kept?.canvas.height ?? 0),
        };
        kept = create2d(largest.width, largest.height);
        canvases[slot] = kept;
    }

    const context = kept.context;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
    context.imageSmoothingEnabled = true;
    context.shadowColor = "rgba(0, 0, 0, 0)";
    context.clearRect(0, 0, width, height);
    return context;
}

/** The `[r, g, b, a]` of a color uniform (0 to 1) as CSS. @internal */
export function cssColor(value: UniformValue): string {
    const [r = 1, g = 1, b = 1, a = 1] = Array.isArray(value) ? (value as readonly number[]) : [];
    const red = Math.round(r * 255);
    const green = Math.round(g * 255);
    const blue = Math.round(b * 255);
    return `rgba(${red}, ${green}, ${blue}, ${a})`;
}

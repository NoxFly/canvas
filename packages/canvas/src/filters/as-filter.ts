/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Canvas2dFilter, FilterContext, FilterMargin, FilterSource } from "../render/filter";
import type { UniformValue } from "../render/shader";

export interface AsFilterOptions {
    /** How far it reaches out of the object, in CSS pixels on the screen: a number, each side, or a function of its uniforms. */
    margin?:
        | number
        | FilterMargin
        | ((uniforms: Readonly<Record<string, UniformValue>>, context: FilterContext) => number | FilterMargin);
    /** What it is with Canvas2D. Without it (nor one of the effect), the filter is skipped with Canvas2D, with a warning. */
    canvas2d?: Canvas2dFilter;
}

/**
 * An effect (`effect({ fragment })` of `@noxfly/canvas/webgl`, an effect of `@noxfly/canvas/shaders`, any
 * `FilterSource`) as a filter of an object, with a margin and a Canvas2D form of your own. It shares the uniforms of
 * the effect and its `enabled`: changing one changes the other. An effect is already a filter: `asFilter` is only
 * needed to give it what it lacks (an effect that reaches out of the object is cut at its edge without a margin).
 */
export function asFilter(effect: FilterSource, options: AsFilterOptions = {}): FilterSource {
    const given = options.margin;
    let margin = effect.margin;

    if (typeof given === "function") {
        margin = given;
    } else if (given !== undefined) {
        margin = (): number | FilterMargin => given;
    }

    const canvas2d = options.canvas2d ?? effect.canvas2d;

    return {
        name: effect.name ?? "effect",
        get enabled(): boolean {
            return effect.enabled;
        },
        set enabled(value: boolean) {
            effect.enabled = value;
        },
        scope: effect.scope ?? "any",
        uniforms: effect.uniforms,
        ...(effect.arrays ? { arrays: effect.arrays } : {}),
        ...(effect.passes ? { passes: effect.passes } : {}),
        ...(effect.color ? { color: effect.color } : {}),
        ...(margin ? { margin } : {}),
        ...(canvas2d ? { canvas2d } : {}),
    };
}

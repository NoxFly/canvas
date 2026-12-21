/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The GLSL of the gaussian blur, shared by the `blur()` effect of `@noxfly/canvas/webgl`, its `bloom()`, and the
 * filters of `@noxfly/canvas/filters` (`blur`, `dropShadow`, `glow`): two makers, one code. No WebGL call here.
 * @internal
 */
import type { FilterPass } from "../render/filter";

/** How far one pair of passes spreads an image without holes, in its own pixels. */
const REACH = 1.64;

/** A pass that only passes the image on, at `scale`: made smaller or larger, it is a bilinear resampling. */
export function copyPass(scale: number): FilterPass {
    return { scale, fragment: "vec4 effect(vec2 uv) { return texture(uScene, uv); }" };
}

/**
 * A gaussian blur along one axis: 5 taps placed between pixels. `radius` is a GLSL expression of the standard
 * deviation, in pixels of the filtered image: the image it reads can be smaller (`textureSize`), the reach is scaled
 * to it, so that the same code serves every reduction and every radius.
 */
function blurPass(direction: string, radius: string, scale: number): FilterPass {
    return {
        scale,
        fragment: `
vec4 effect(vec2 uv) {
    float shrink = float(textureSize(uScene, 0).x) / uResolution.x;
    vec2 step = ${direction} * uTexel * max(${radius}, 0.0) * shrink / ${REACH};
    vec4 sum = texture(uScene, uv) * 0.2270270270;
    sum += texture(uScene, uv + step * 1.3846153846) * 0.3162162162;
    sum += texture(uScene, uv - step * 1.3846153846) * 0.3162162162;
    sum += texture(uScene, uv + step * 3.2307692308) * 0.0702702703;
    sum += texture(uScene, uv - step * 3.2307692308) * 0.0702702703;
    return sum;
}`,
    };
}

/** The chains already made, by their GLSL radius, size and number of reductions. */
const chains = new Map<string, FilterPass[]>();

/**
 * The passes of a gaussian blur whose standard deviation is `radius` pixels of the filtered image, for an image
 * that is `from` times its size; `expression` is that radius in GLSL (a uniform, or the number). A larger blur is made
 * on a smaller image (halved as many times as it takes: ⌈log₂(radius / 1.64)⌉ reductions), which is also cheaper.
 * The vertical pass gives its result at `end` (by default, the reduced size). The same lists are given again for the
 * same settings.
 */
export function blurChain(radius: number, from: number, expression = radius.toFixed(4), end?: number): FilterPass[] {
    let scale = from;
    let reductions = 0;

    while (radius * scale > REACH && scale > 1 / 32) {
        scale /= 2;
        reductions++;
    }

    const last = end ?? scale;
    const key = `${expression}|${from}|${reductions}|${last}`;
    let passes = chains.get(key);

    if (!passes) {
        passes = [];

        for (let i = 1; i <= reductions; i++) {
            passes.push(copyPass(from / 2 ** i));
        }

        passes.push(blurPass("vec2(1.0, 0.0)", expression, scale), blurPass("vec2(0.0, 1.0)", expression, last));
        chains.set(key, passes);
    }

    return passes;
}

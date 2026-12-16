/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Color } from "../core/color/color";

/**
 * A value a shader reads: a number (`float`), a boolean, 2 to 4 numbers (`vec2`, `vec3`, `vec4`), or an
 * image (`sampler2D`). Its type is the one of the value the uniform was declared with.
 */
export type UniformValue = number | boolean | readonly number[] | CanvasImageSource;

export interface ShaderOptions {
    /**
     * GLSL ES 3.00 code that defines `vec4 paint(vec2 uv, vec2 world)`: the color (not multiplied by its alpha) of
     * the pixel at `uv` in the shape (0 to 1 across it) and `world` in the space the shape is drawn in. It can read
     * `uTime` (seconds), `uResolution` (the canvas in device pixels) and its own `uniforms`.
     */
    fragment: string;
    /** The uniforms of the shader, with their first value: `{ uSpeed: 2, uTint: [1, 0.5, 0], uNoise: image }`. */
    uniforms?: Readonly<Record<string, UniformValue>>;
    /** The color used where the shader cannot run: with Canvas2D, or when its code does not compile. Default: transparent grey. */
    fallback?: Color | string;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = /^(uTime|uResolution|uViewport|uPaint|uPattern|uTexture|uRamp|gl_)/;

/**
 * A paint made by a fragment shader, like a gradient: `g.fill(shader)` paints with it every shape, whatever its
 * kind, with its edges, transform, clip, opacity and blend mode. Only the WebGL renderer runs it; the others
 * paint with the `fallback`. Change a uniform by assigning `shader.uniforms.uSpeed = 3`: shapes drawn after it
 * see the new value. Create it with {@link shader}.
 */
export class Shader {
    public readonly fragment: string;
    /** The values of the uniforms; the names and the types are the ones given at creation. */
    public readonly uniforms: Record<string, UniformValue>;
    public readonly fallback: Color | string;

    public constructor(options: ShaderOptions) {
        if (!/vec4\s+paint\s*\(\s*vec2\s+\w+\s*,\s*vec2\s+\w+\s*\)/.test(options.fragment)) {
            throw new Error("shader: the fragment must define vec4 paint(vec2 uv, vec2 world)");
        }

        const uniforms = { ...options.uniforms };

        for (const name of Object.keys(uniforms)) {
            if (!NAME.test(name) || RESERVED.test(name)) {
                throw new Error(`shader: "${name}" cannot be the name of a uniform`);
            }

            const value = uniforms[name] as UniformValue;
            const isVector = Array.isArray(value) && value.length >= 2 && value.length <= 4;

            if (Array.isArray(value) && !isVector) {
                throw new Error(`shader: uniform "${name}" must have 2, 3 or 4 numbers`);
            }
        }

        this.fragment = options.fragment;
        this.uniforms = uniforms;
        this.fallback = options.fallback ?? "rgba(128, 128, 128, 0.5)";
    }
}

/**
 * Makes a shader paint (see {@link Shader}):
 * ```
 * const water = shader({
 *     fragment: `vec4 paint(vec2 uv, vec2 world) {
 *         return vec4(0.1, 0.4 + 0.1 * sin(world.x * 0.05 + uTime), 0.8, 1.0);
 *     }`,
 *     fallback: "#1a66cc",
 * });
 * g.fill(water).rect(-200, -100, 400, 100);
 * ```
 */
export function shader(options: ShaderOptions): Shader {
    return new Shader(options);
}

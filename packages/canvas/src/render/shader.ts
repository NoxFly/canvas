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

/**
 * What the uniforms of a shader or of an effect can be: an object whose every value is a {@link UniformValue}. Its
 * keys and types are the ones given at creation: `shader({ uniforms: { uSpeed: 2 } }).uniforms.uSpeed` is a number,
 * and a misspelled name does not compile.
 */
export type Uniforms<U> = { [K in keyof U]: UniformValue };

/**
 * The uniforms `U` as an object type: what `shader.uniforms` is. An interface has no index signature, its copy does,
 * so that a `Shader<StripesUniforms>` is a `Shader` too; and a number given as `2` can then be 3.
 */
export type UniformsOf<U> = {
    [K in keyof U]: U[K] extends number ? number : U[K] extends boolean ? boolean : U[K];
};

export interface ShaderOptions<U extends Uniforms<U> = Record<string, UniformValue>> {
    /**
     * GLSL ES 3.00 code that defines `vec4 paint(vec2 uv, vec2 world)`: the color (not multiplied by its alpha) of
     * the pixel at `uv` in the shape (0 to 1 across it) and `world` in the space the shape is drawn in. It can read
     * `uTime` (seconds), `uResolution` (the canvas in device pixels) and its own `uniforms`.
     */
    fragment: string;
    /** The uniforms of the shader, with their first value: `{ uSpeed: 2, uTint: [1, 0.5, 0], uNoise: image }`. */
    uniforms?: Readonly<U>;
    /**
     * The color used where the shader cannot run: with Canvas2D, while WebGL compiles it (a few frames, see the
     * guide of the shaders), or when its code does not compile. Default: transparent grey.
     */
    fallback?: Color | string;
    /** A name for warnings, galleries and saving. The paints of `@noxfly/canvas/shaders` are `"shaders/<entry>"`. Default `"shader"`. */
    name?: string;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = /^(uTime|uResolution|uViewport|uPaint|uPattern|uTexture|uRamp|gl_)/;
const INCLUDE_LINE = /^[ \t]*#[ \t]*include\b.*$/m;

/** Told of each shader paint made, while a sketch runs its `setup`: see {@link collectShaders}. */
let collector: ((shader: Shader) => void) | null = null;

/**
 * Hands `collect` every shader paint made until the returned function is called: a sketch hands those its `setup`
 * makes to its renderer, which starts compiling them at once (`precompile`) instead of at their first frame. @internal
 */
export function collectShaders(collect: (shader: Shader) => void): () => void {
    const previous = collector;
    collector = collect;

    return (): void => {
        collector = previous;
    };
}

/**
 * Throws on an `#include` the code still has: the files are included by `loadAssets()` of `@noxfly/canvas/assets`,
 * the chunks by `resolveIncludes()` of `@noxfly/canvas/shaders`. @internal
 */
export function refuseIncludes(fragment: string, label: string): void {
    const include = INCLUDE_LINE.exec(fragment);

    if (include) {
        throw new Error(
            `${label}: "${include[0].trim()}" is not resolved: files by loadAssets() (@noxfly/canvas/assets), chunks by resolveIncludes() (@noxfly/canvas/shaders)`,
        );
    }
}

/**
 * A paint made by a fragment shader, like a gradient: `g.fill(shader)` paints with it every shape, whatever its
 * kind, with its edges, transform, clip, opacity and blend mode. Only the WebGL renderer runs it; the others
 * paint with the `fallback`. Change a uniform by assigning `shader.uniforms.uSpeed = 3`: shapes drawn after it
 * see the new value. Create it with {@link shader}.
 */
export class Shader<U extends Uniforms<U> = Record<string, UniformValue>> {
    public readonly fragment: string;
    /** The values of the uniforms; the names and the types are the ones given at creation. */
    public readonly uniforms: UniformsOf<U>;
    public readonly fallback: Color | string;
    /** A name for warnings, galleries and saving: `"shaders/stripes"` for a paint of `@noxfly/canvas/shaders`. */
    public readonly name: string;

    public constructor(options: ShaderOptions<U>) {
        if (!/vec4\s+paint\s*\(\s*vec2\s+\w+\s*,\s*vec2\s+\w+\s*\)/.test(options.fragment)) {
            throw new Error("shader: the fragment must define vec4 paint(vec2 uv, vec2 world)");
        }

        refuseIncludes(options.fragment, "shader");
        const uniforms = { ...options.uniforms } as UniformsOf<U>;

        for (const [name, value] of Object.entries<UniformValue>(uniforms)) {
            if (!NAME.test(name) || RESERVED.test(name)) {
                throw new Error(`shader: "${name}" cannot be the name of a uniform`);
            }

            const isVector = Array.isArray(value) && value.length >= 2 && value.length <= 4;

            if (Array.isArray(value) && !isVector) {
                throw new Error(`shader: uniform "${name}" must have 2, 3 or 4 numbers`);
            }
        }

        this.fragment = options.fragment;
        this.uniforms = uniforms;
        this.fallback = options.fallback ?? "rgba(128, 128, 128, 0.5)";
        this.name = options.name ?? "shader";
        collector?.(this as Shader);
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
 * water.uniforms.uSpeed = 2; // typed: a misspelled name does not compile
 * ```
 */
export function shader<U extends Uniforms<U> = Record<string, UniformValue>>(options: ShaderOptions<U>): Shader<U> {
    return new Shader(options);
}

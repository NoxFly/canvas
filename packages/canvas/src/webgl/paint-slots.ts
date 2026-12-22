/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Gradient, Pattern } from "../render/gradient";
import { Shader } from "../render/shader";
import type { CompiledShader, CustomShaders } from "./custom-shader";
import { PaintBinding, PaintKind, sourceSize } from "./paints";
import type { RampAtlas } from "./ramps";
import { type Locations, PATTERN_UNIT, RAMP_UNIT } from "./shaders";
import type { TextureCache } from "./textures";

/** A paint that is not a plain color: it is evaluated by the shader, where each pixel is. */
export type PaintSource = Gradient | Pattern | Shader;

/** The shader of the user that the batch being built is drawn with, and the values of its uniforms. */
export interface ShaderUse {
    readonly compiled: CompiledShader;
    readonly snapshot: unknown[];
}

/** The fill is the slot 0, the stroke the slot 1: the bits of a mask. */
export const FILL_SLOT = 1;
export const STROKE_SLOT = 2;

/** What `want()` answers when a paint cannot be drawn with: a flat transform, an image not loaded yet. */
export const NOTHING = -1;

/**
 * The two paint slots (fill and stroke) of the batch being built. A shape that is painted with a
 * gradient or a pattern needs the slot to hold that paint: when it holds another one, the batch
 * is sent first. Shapes painted with colors do not use the slots, and never wait for them. @internal
 */
export class PaintSlots {
    readonly #gl: WebGL2RenderingContext;
    readonly #textures: TextureCache;
    readonly #ramps: RampAtlas;
    readonly #shaders: CustomShaders;
    /** The shader of the batch being built, and of the shape wanted. */
    #use: ShaderUse | null = null;
    #wantedShader: CompiledShader | null = null;
    readonly #wantedSnapshot: unknown[] = [];
    readonly #bound = [new PaintBinding(), new PaintBinding()];
    readonly #wanted = [new PaintBinding(), new PaintBinding()];
    readonly #kinds = new Int32Array(2);
    readonly #values = [new Float32Array(8), new Float32Array(8), new Float32Array(8), new Float32Array(8)];
    #mask = 0;

    public constructor(gl: WebGL2RenderingContext, textures: TextureCache, ramps: RampAtlas, shaders: CustomShaders) {
        this.#gl = gl;
        this.#textures = textures;
        this.#ramps = ramps;
        this.#shaders = shaders;
    }

    /** The shader the batch being built is drawn with, with its uniforms: `null` for the usual programs. */
    public get shaderUse(): ShaderUse | null {
        return this.#use;
    }

    /** Slots the batch being built uses. */
    public get mask(): number {
        return this.#mask;
    }

    /** The paint of `paint` when it is a gradient or a pattern, `null` for a color. */
    public static sourceOf(paint: unknown): PaintSource | null {
        return paint instanceof Gradient || paint instanceof Pattern || paint instanceof Shader ? paint : null;
    }

    /**
     * Prepares the slots for a shape painted with `fill` and `stroke`, seen through `matrix`. Returns
     * the slots it uses (a mask of {@link FILL_SLOT} and {@link STROKE_SLOT}), or {@link NOTHING}.
     * `flush` sends the batch when its ramps are about to be replaced. `box` is the extent of the shape in the space
     * of `matrix`, for the shaders of the user.
     */
    public want(
        fill: PaintSource | null,
        stroke: PaintSource | null,
        matrix: ArrayLike<number>,
        frame: number,
        smoothing: boolean,
        flush: () => void,
        box: readonly number[] | null = null,
    ): number {
        let mask = 0;
        this.#wantedShader = null;

        // a second gradient can empty the atlas, which makes the row of the first one wrong: do it again
        for (let attempt = 0; attempt < 2; attempt++) {
            const generation = this.#ramps.generation;
            mask = 0;

            for (let slot = 0; slot < 2; slot++) {
                const paint = slot === 0 ? fill : stroke;

                if (paint === null) {
                    continue;
                }

                const binding = this.#wanted[slot] as PaintBinding;
                let ok: boolean;

                if (paint instanceof Shader) {
                    ok = this.#bindShader(binding, paint, matrix, frame, box);
                } else if (paint instanceof Gradient) {
                    ok = binding.setGradient(paint, matrix, this.#ramps.rowOf(paint, flush));
                } else {
                    ok = this.#bindPattern(binding, paint, matrix, frame, smoothing, flush);
                }

                if (!ok) {
                    return NOTHING;
                }

                mask |= 1 << slot;
            }

            if (generation === this.#ramps.generation) {
                break;
            }
        }

        return mask;
    }

    /** Whether the slots of `mask` hold other paints than the ones wanted, or the batch another shader. */
    public conflicts(mask: number): boolean {
        const wanted = this.#wantedShader;

        if (wanted && this.#use) {
            const other = this.#use.compiled !== wanted;

            if (other || !this.#shaders.same(wanted, this.#use.snapshot, this.#wantedSnapshot)) {
                return true;
            }
        }

        for (let slot = 0; slot < 2; slot++) {
            const bit = 1 << slot;

            if (
                mask & this.#mask & bit
                && !(this.#bound[slot] as PaintBinding).equals(this.#wanted[slot] as PaintBinding)
            ) {
                return true;
            }
        }

        return false;
    }

    /** Keeps the wanted paints of `mask` as the ones of the batch. */
    public adopt(mask: number): void {
        for (let slot = 0; slot < 2; slot++) {
            if (mask & (1 << slot)) {
                (this.#bound[slot] as PaintBinding).copyFrom(this.#wanted[slot] as PaintBinding);
            }
        }

        this.#mask |= mask;

        if (this.#wantedShader && mask !== 0) {
            const snapshot = this.#use?.compiled === this.#wantedShader ? this.#use.snapshot : [];
            this.#use = { compiled: this.#wantedShader, snapshot };
            snapshot.length = 0;
            snapshot.push(...this.#wantedSnapshot.slice(0, this.#wantedShader.size));
        }
    }

    /** The batch was sent: the slots are free. */
    public release(): void {
        this.#mask = 0;
        this.#use = null;
    }

    /** Sets the uniforms of the program in use and binds the textures of the paints, for the batch about to be sent. */
    public upload(locations: Locations): void {
        if (this.#mask === 0) {
            return;
        }

        const gl = this.#gl;
        const [a, b, p, q] = this.#values as [Float32Array, Float32Array, Float32Array, Float32Array];
        const kinds = this.#kinds;
        let ramps = false;

        for (let slot = 0; slot < 2; slot++) {
            const binding = this.#bound[slot] as PaintBinding;
            const used = (this.#mask & (1 << slot)) !== 0;
            const v = binding.values;
            kinds[slot] = used ? binding.kind : PaintKind.Solid;

            for (let i = 0; i < 4; i++) {
                a[slot * 4 + i] = used ? (v[i] as number) : 0;
                b[slot * 4 + i] = used ? (v[4 + i] as number) : 0;
                p[slot * 4 + i] = used ? (v[8 + i] as number) : 0;
                q[slot * 4 + i] = used ? (v[12 + i] as number) : 0;
            }

            if (used && binding.kind === PaintKind.Pattern && binding.texture) {
                gl.activeTexture(gl.TEXTURE0 + PATTERN_UNIT + slot);
                gl.bindTexture(gl.TEXTURE_2D, binding.texture.texture);
            } else if (used && binding.kind !== PaintKind.Solid) {
                ramps = true;
            }
        }

        if (ramps) {
            gl.activeTexture(gl.TEXTURE0 + RAMP_UNIT);
            gl.bindTexture(gl.TEXTURE_2D, this.#ramps.texture);
        }

        gl.uniform1iv(locations.kind, kinds);
        gl.uniform4fv(locations.a, a);
        gl.uniform4fv(locations.b, b);
        gl.uniform4fv(locations.p, p);
        gl.uniform4fv(locations.q, q);
    }

    #bindShader(
        binding: PaintBinding,
        shader: Shader,
        matrix: ArrayLike<number>,
        frame: number,
        box: readonly number[] | null,
    ): boolean {
        const compiled = this.#shaders.get(shader);

        // a shape cannot have two shaders: the batch is drawn with one program
        if (!this.#shaders.ready(compiled) || (this.#wantedShader && this.#wantedShader !== compiled)) {
            return false;
        }

        this.#wantedShader = compiled;
        this.#shaders.snapshot(compiled, this.#wantedSnapshot, source => this.#textures.acquire(source, frame, true));
        return binding.setShader(shader, matrix, box);
    }

    #bindPattern(
        binding: PaintBinding,
        pattern: Pattern,
        matrix: ArrayLike<number>,
        frame: number,
        smoothing: boolean,
        flush: () => void,
    ): boolean {
        const entry = this.#textures.acquire(pattern.source, frame, smoothing);

        if (!entry) {
            return false;
        }

        if (entry.linear !== smoothing) {
            // the filter belongs to the texture: what waits must be drawn with the old one first
            flush();
            this.#textures.setFilter(entry, smoothing);
        }

        const { width, height } = sourceSize(pattern.source);
        return binding.setPattern(pattern.repetition, matrix, entry, width, height);
    }
}

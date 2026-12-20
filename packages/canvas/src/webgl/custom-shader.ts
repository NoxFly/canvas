/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { notePaintNormal } from "../render/normal-map";
import { warnOnce } from "../render/paint";
import type { Shader } from "../render/shader";
import { TEXTURE_UNITS } from "./instance-batch";
import {
    type CustomGlsl,
    createMeshProgram,
    createShapeProgram,
    type Locations,
    locate,
    paintHasNormal,
    UNITS,
} from "./shaders";
import type { TextureEntry } from "./textures";

/** The texture units of the images a shader reads: after the ones of the paints and of the uploads. */
export const SHADER_UNIT: number = UNITS.shaderImages.first;
/** Images a shader can read. */
export const SHADER_SAMPLERS: number = UNITS.shaderImages.count;

export type UniformType = "float" | "bool" | "vec2" | "vec3" | "vec4" | "sampler2D";

export interface UniformEntry {
    readonly name: string;
    readonly type: UniformType;
    /** Where its values start in a snapshot. */
    readonly offset: number;
    /** Which of the images, for a sampler. */
    readonly sampler: number;
}

/** A program (the shapes and the triangles) and where its uniforms are. */
export interface Variant {
    readonly program: WebGLProgram;
    /** Whether it writes the normals of the G-buffer. */
    readonly normals: boolean;
    readonly locations: Locations;
    readonly uniforms: (WebGLUniformLocation | null)[];
    readonly time: WebGLUniformLocation | null;
    readonly resolution: WebGLUniformLocation | null;
}

/** The two programs built from one source (code and declarations of the uniforms), shared by its shaders. */
interface Programs {
    readonly failed: boolean;
    readonly instance: Variant | null;
    readonly mesh: Variant | null;
    readonly glsl: CustomGlsl | null;
    readonly layout: readonly UniformEntry[];
    /** Their variants that write normals, made the first time the G-buffer is on. */
    readonly normals: { instance?: Variant; mesh?: Variant };
}

/** A shader of the user, with the layout of its uniforms and the two programs of its source. @internal */
export interface CompiledShader {
    readonly shader: Shader;
    readonly layout: readonly UniformEntry[];
    /** Values of a snapshot of its uniforms. */
    readonly size: number;
    readonly failed: boolean;
    readonly instance: Variant | null;
    readonly mesh: Variant | null;
    readonly programs: Programs;
}

const FAILED: Programs = { failed: true, instance: null, mesh: null, glsl: null, layout: [], normals: {} };

export function typeOf(value: unknown): UniformType {
    if (typeof value === "number") {
        return "float";
    }

    if (typeof value === "boolean") {
        return "bool";
    }

    if (Array.isArray(value)) {
        return `vec${value.length}` as UniformType;
    }

    return "sampler2D";
}

export const SIZES: Record<UniformType, number> = { float: 1, bool: 1, vec2: 2, vec3: 3, vec4: 4, sampler2D: 1 };

/** What the uniforms of a user declare: where each one is, the GLSL that declares them, and the values of a snapshot. */
export function layoutOf(uniforms: Readonly<Record<string, unknown>>): {
    layout: UniformEntry[];
    declarations: string;
    size: number;
} {
    const layout: UniformEntry[] = [];
    const declarations: string[] = [];
    let size = 0;
    let samplers = 0;

    for (const [name, value] of Object.entries(uniforms)) {
        const type = typeOf(value);

        if (type === "sampler2D" && samplers >= SHADER_SAMPLERS) {
            throw new Error(`shader: at most ${SHADER_SAMPLERS} images can be read (uniform "${name}")`);
        }

        layout.push({ name, type, offset: size, sampler: type === "sampler2D" ? samplers++ : 0 });
        declarations.push(`uniform ${type} ${name};`);
        size += SIZES[type];
    }

    return { layout, declarations: declarations.join("\n"), size };
}

/** Writes the current values of the uniforms into `out`. `acquire` makes the texture of an image. */
export function snapshotUniforms(
    layout: readonly UniformEntry[],
    values: Readonly<Record<string, unknown>>,
    out: unknown[],
    acquire: (source: CanvasImageSource) => TextureEntry | null,
): void {
    for (const entry of layout) {
        const value = values[entry.name];
        const o = entry.offset;

        if (entry.type === "sampler2D") {
            out[o] =
                value === undefined || typeof value === "number" || typeof value === "boolean" || Array.isArray(value)
                    ? null
                    : acquire(value as CanvasImageSource);
        } else if (entry.type === "float") {
            out[o] = typeof value === "number" ? value : 0;
        } else if (entry.type === "bool") {
            out[o] = value ? 1 : 0;
        } else {
            for (let i = 0; i < SIZES[entry.type]; i++) {
                out[o + i] = Array.isArray(value) ? ((value[i] as number | undefined) ?? 0) : 0;
            }
        }
    }
}

/** Sets the uniforms of the program in use, and binds the images, from a snapshot. */
export function uploadUniforms(
    gl: WebGL2RenderingContext,
    layout: readonly UniformEntry[],
    locations: readonly (WebGLUniformLocation | null)[],
    snapshot: readonly unknown[],
): void {
    layout.forEach((entry, index) => {
        const location = locations[index] ?? null;
        const o = entry.offset;
        const v = (i: number): number => snapshot[o + i] as number;

        if (entry.type === "float") {
            gl.uniform1f(location, v(0));
        } else if (entry.type === "bool") {
            gl.uniform1i(location, v(0));
        } else if (entry.type === "vec2") {
            gl.uniform2f(location, v(0), v(1));
        } else if (entry.type === "vec3") {
            gl.uniform3f(location, v(0), v(1), v(2));
        } else if (entry.type === "vec4") {
            gl.uniform4f(location, v(0), v(1), v(2), v(3));
        } else {
            const texture = snapshot[o] as TextureEntry | null;
            gl.activeTexture(gl.TEXTURE0 + SHADER_UNIT + entry.sampler);

            if (texture) {
                gl.bindTexture(gl.TEXTURE_2D, texture.texture);
            }

            gl.uniform1i(location, SHADER_UNIT + entry.sampler);
        }
    });
}

/**
 * The shaders of the users that were drawn with: built into programs the first time, with the values of their
 * uniforms kept as snapshots, so that shapes with the same ones share a batch. The programs are shared by source:
 * ten `fire()` paints with the same code and uniforms are compiled once. @internal
 */
export class CustomShaders {
    readonly #gl: WebGL2RenderingContext;
    #compiled = new WeakMap<Shader, CompiledShader>();
    /** The programs of each source, deleted once each. */
    readonly #programs = new Map<string, Programs>();

    public constructor(gl: WebGL2RenderingContext) {
        this.#gl = gl;
    }

    /** The shader built into programs, made the first time; `failed` when its code does not compile. */
    public get(shader: Shader): CompiledShader {
        let compiled = this.#compiled.get(shader);

        if (!compiled) {
            let layout: UniformEntry[] = [];
            let size = 0;
            let programs: Programs = FAILED;

            try {
                const made = layoutOf(shader.uniforms);
                layout = made.layout;
                size = made.size;
                programs = this.#programsOf({ declarations: made.declarations, code: shader.fragment }, layout);
            } catch (error) {
                this.#warn(error);
            }

            const { failed, instance, mesh } = programs;
            compiled = { shader, layout, size, failed, instance, mesh, programs };
            this.#compiled.set(shader, compiled);
        }

        return compiled;
    }

    /**
     * The program of the shader for the instances or for the triangles. With `normals`, its variant that writes the
     * normals of the G-buffer, built the first time; when it does not build, the plain one (it writes no normal).
     */
    public variant(compiled: CompiledShader, mesh: boolean, normals: boolean): Variant | null {
        const plain = mesh ? compiled.mesh : compiled.instance;
        const programs = compiled.programs;

        if (!normals || !plain || !programs.glsl) {
            return plain;
        }

        const key = mesh ? "mesh" : "instance";
        let variant = programs.normals[key];

        if (!variant) {
            try {
                const program = mesh
                    ? createMeshProgram(this.#gl, programs.glsl, true)
                    : createShapeProgram(this.#gl, programs.glsl, true);
                variant = this.#variant(program, programs.layout, !mesh, true);
            } catch (error) {
                this.#warn(error);
                variant = plain;
            }

            programs.normals[key] = variant;
        }

        return variant;
    }

    /** Whether the shader can run: false when its code did not compile. */
    public usable(shader: Shader): boolean {
        return !this.get(shader).failed;
    }

    /** Writes the current values of the uniforms of the shader into `out`. `acquire` makes the texture of an image. */
    public snapshot(
        compiled: CompiledShader,
        out: unknown[],
        acquire: (source: CanvasImageSource) => TextureEntry | null,
    ): void {
        snapshotUniforms(compiled.layout, compiled.shader.uniforms, out, acquire);
    }

    /** Whether two snapshots of the same shader hold the same values. */
    public same(compiled: CompiledShader, a: readonly unknown[], b: readonly unknown[]): boolean {
        for (let i = 0; i < compiled.size; i++) {
            if (a[i] !== b[i]) {
                return false;
            }
        }

        return true;
    }

    /** Sets the uniforms of the program in use, and binds the images, from a snapshot. */
    public upload(
        compiled: CompiledShader,
        variant: Variant,
        snapshot: readonly unknown[],
        time: number,
        width: number,
        height: number,
    ): void {
        const gl = this.#gl;
        gl.uniform1f(variant.time, time);
        gl.uniform2f(variant.resolution, width, height);

        uploadUniforms(gl, compiled.layout, variant.uniforms, snapshot);
    }

    /** Forgets every program: they died with the context. */
    public reset(): void {
        this.#compiled = new WeakMap();
        this.#programs.clear();
    }

    /** Deletes the programs, each once whatever the number of shaders that share it. */
    public dispose(): void {
        for (const programs of this.#programs.values()) {
            const { instance, mesh, normals } = programs;
            const variants = new Set([instance, mesh, normals.instance, normals.mesh]);

            for (const variant of variants) {
                if (variant) {
                    this.#gl.deleteProgram(variant.program);
                }
            }
        }

        this.reset();
    }

    /** The programs of a source, built the first time it is met; a source that does not compile warns once. */
    #programsOf(glsl: CustomGlsl, layout: readonly UniformEntry[]): Programs {
        const key = `${glsl.declarations}\n${glsl.code}`;
        let programs = this.#programs.get(key);

        if (!programs) {
            try {
                const instance = this.#variant(createShapeProgram(this.#gl, glsl), layout, true, false);
                const mesh = this.#variant(createMeshProgram(this.#gl, glsl), layout, false, false);
                programs = { failed: false, instance, mesh, glsl, layout, normals: {} };

                // its normal() asks for the G-buffer of the lighting from the next frame
                if (paintHasNormal(glsl.code)) {
                    notePaintNormal();
                }
            } catch (error) {
                this.#warn(error);
                programs = FAILED;
            }

            this.#programs.set(key, programs);
        }

        return programs;
    }

    #warn(error: unknown): void {
        const message = error instanceof Error ? error.message : String(error);
        warnOnce(
            `webgl-shader-${this.#programs.size}`,
            `WebGL: a shader cannot be used, its fallback color is used.\n${message}`,
        );
    }

    #variant(program: WebGLProgram, layout: readonly UniformEntry[], shapes: boolean, normals: boolean): Variant {
        const gl = this.#gl;
        gl.useProgram(program);
        const locations = locate(gl, program);

        if (shapes) {
            for (let unit = 0; unit < TEXTURE_UNITS; unit++) {
                gl.uniform1i(gl.getUniformLocation(program, `uTexture${unit}`), unit);
            }
        }

        return {
            program,
            normals,
            locations,
            uniforms: layout.map(entry => gl.getUniformLocation(program, entry.name)),
            time: gl.getUniformLocation(program, "uTime"),
            resolution: gl.getUniformLocation(program, "uResolution"),
        };
    }
}

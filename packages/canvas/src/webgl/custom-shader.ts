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
    type Locations,
    locate,
    meshSources,
    ProgramBuild,
    type ProgramCompiler,
    paintHasNormal,
    shapeSources,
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

/** The two programs of a source, while the driver compiles them. */
interface Builds {
    readonly instance: ProgramBuild;
    readonly mesh: ProgramBuild;
}

/**
 * The two programs built from one source (code and declarations of the uniforms), shared by its shaders. While the
 * driver compiles them (`builds`), the shader cannot run: its shapes are drawn with its `fallback` color.
 */
interface Programs {
    builds: Builds | null;
    failed: boolean;
    instance: Variant | null;
    mesh: Variant | null;
    readonly glsl: CustomGlsl | null;
    readonly layout: readonly UniformEntry[];
    /** Their variants that write normals, started the first time the G-buffer is on; the plain one until built. */
    readonly normals: { instance?: Variant | ProgramBuild; mesh?: Variant | ProgramBuild };
}

/** A shader of the user, with the layout of its uniforms and the two programs of its source. @internal */
export interface CompiledShader {
    readonly shader: Shader;
    readonly layout: readonly UniformEntry[];
    /** Values of a snapshot of its uniforms. */
    readonly size: number;
    readonly programs: Programs;
}

/** The programs of a source that does not compile. */
function failedPrograms(): Programs {
    return { builds: null, failed: true, instance: null, mesh: null, glsl: null, layout: [], normals: {} };
}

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
 * The shaders of the users that were drawn with: built into programs the first time (or as soon as they are made,
 * see `precompile` of the renderer), with the values of their uniforms kept as snapshots, so that shapes with the
 * same ones share a batch. The programs are shared by source: ten `fire()` paints with the same code and uniforms
 * are compiled once. While the driver compiles them, a shader is not {@link ready}. @internal
 */
export class CustomShaders {
    readonly #gl: WebGL2RenderingContext;
    readonly #compiler: ProgramCompiler;
    #compiled = new WeakMap<Shader, CompiledShader>();
    /** The programs of each source, deleted once each. */
    readonly #programs = new Map<string, Programs>();
    #failures = 0;

    public constructor(gl: WebGL2RenderingContext, compiler: ProgramCompiler) {
        this.#gl = gl;
        this.#compiler = compiler;
    }

    /** The shader with its programs, started the first time: see {@link ready}. */
    public get(shader: Shader): CompiledShader {
        let compiled = this.#compiled.get(shader);

        if (!compiled) {
            let layout: UniformEntry[] = [];
            let size = 0;
            let programs: Programs = failedPrograms();

            try {
                const made = layoutOf(shader.uniforms);
                layout = made.layout;
                size = made.size;
                programs = this.#programsOf({ declarations: made.declarations, code: shader.fragment }, layout);
            } catch (error) {
                this.#warn(error);
            }

            compiled = { shader, layout, size, programs };
            this.#compiled.set(shader, compiled);
        }

        return compiled;
    }

    /**
     * Whether the programs of the shader are built: false while the driver compiles them, and for good when its code
     * does not compile (warned once, the moment it is known).
     */
    public ready(compiled: CompiledShader): boolean {
        const programs = compiled.programs;

        if (programs.builds) {
            this.#settle(programs);
        }

        return !programs.failed && programs.builds === null;
    }

    /**
     * The program of the shader for the instances or for the triangles. With `normals`, its variant that writes the
     * normals of the G-buffer, built the first time; when it does not build, the plain one (it writes no normal).
     */
    public variant(compiled: CompiledShader, mesh: boolean, normals: boolean): Variant | null {
        const programs = compiled.programs;

        if (!this.ready(compiled)) {
            return null;
        }

        const plain = mesh ? programs.mesh : programs.instance;

        if (!normals || !plain || !programs.glsl) {
            return plain;
        }

        const key = mesh ? "mesh" : "instance";
        let variant = programs.normals[key];

        if (!variant) {
            try {
                const glsl = programs.glsl;
                const [vertex, fragment] = mesh ? meshSources(glsl, true) : shapeSources(glsl, true);
                variant = this.#compiler.start(vertex, fragment, glsl);
            } catch (error) {
                this.#warn(error);
                variant = plain;
            }

            programs.normals[key] = variant;
        }

        if (variant instanceof ProgramBuild) {
            // drawn without its relief until it is built
            if (variant.compiling) {
                return plain;
            }

            const build = variant;

            try {
                variant = this.#variant(build.result() as WebGLProgram, programs.layout, !mesh, true);
            } catch (error) {
                this.#warn(error);
                variant = plain;
            }

            programs.normals[key] = variant;
        }

        return variant;
    }

    /** Whether the shader can run now: false while it compiles, and when its code did not compile. */
    public usable(shader: Shader): boolean {
        return this.ready(this.get(shader));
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

    /** Deletes the programs, each once whatever the number of shaders that share it, built or not. */
    public dispose(): void {
        for (const programs of this.#programs.values()) {
            const { builds, instance, mesh, normals } = programs;
            const variants = new Set([builds?.instance, builds?.mesh, instance, mesh, normals.instance, normals.mesh]);

            for (const variant of variants) {
                if (variant instanceof ProgramBuild) {
                    variant.dispose();
                } else if (variant) {
                    this.#gl.deleteProgram(variant.program);
                }
            }
        }

        this.reset();
    }

    /** The programs of a source, started the first time it is met: see {@link ready}. */
    #programsOf(glsl: CustomGlsl, layout: readonly UniformEntry[]): Programs {
        const key = `${glsl.declarations}\n${glsl.code}`;
        let programs = this.#programs.get(key);

        if (!programs) {
            let instance: ProgramBuild | null = null;

            try {
                const [shapeVertex, shapeFragment] = shapeSources(glsl);
                instance = this.#compiler.start(shapeVertex, shapeFragment, glsl);
                const [meshVertex, meshFragment] = meshSources(glsl);
                const mesh = this.#compiler.start(meshVertex, meshFragment, glsl);
                programs = {
                    builds: { instance, mesh },
                    failed: false,
                    instance: null,
                    mesh: null,
                    glsl,
                    layout,
                    normals: {},
                };
                // without the parallel compile, the result is known now
                this.#settle(programs);
            } catch (error) {
                instance?.dispose();
                this.#warn(error);
                programs = failedPrograms();
            }

            this.#programs.set(key, programs);
        }

        return programs;
    }

    /** Once the driver is done with both programs, finds their uniforms, or warns that the code does not compile. */
    #settle(programs: Programs): void {
        const builds = programs.builds;

        if (!builds || builds.instance.compiling || builds.mesh.compiling) {
            return;
        }

        programs.builds = null;
        const glsl = programs.glsl as CustomGlsl;

        try {
            const instance = builds.instance.result() as WebGLProgram;
            const mesh = builds.mesh.result() as WebGLProgram;
            programs.instance = this.#variant(instance, programs.layout, true, false);
            programs.mesh = this.#variant(mesh, programs.layout, false, false);

            // its normal() asks for the G-buffer of the lighting from the next frame
            if (paintHasNormal(glsl.code)) {
                notePaintNormal();
            }
        } catch (error) {
            builds.instance.dispose();
            builds.mesh.dispose();
            this.#warn(error);
            programs.failed = true;
            programs.instance = null;
            programs.mesh = null;
        }
    }

    #warn(error: unknown): void {
        const message = error instanceof Error ? error.message : String(error);
        warnOnce(
            `webgl-shader-${this.#failures++}`,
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

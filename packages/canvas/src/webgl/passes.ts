/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The passes of the filters and of the effects: the images drawn off the screen, kept in a pool, the programs of the
 * passes, and the run of a chain of filters over an image, its last pass drawn where it goes (the canvas for the
 * effects, the target under a layer for a filter). Shared by `PostProcess` and the layers of the renderer. @internal
 */
import {
    composeMatrices,
    type FilterContext,
    type FilterSource,
    type FilterStage,
    type RenderStats,
} from "../render/filter";
import { warnOnce } from "../render/paint";
import type { BlendFunc } from "./blend";
import { blendGlsl } from "./blend-modes";
import { copyPass } from "./blur-passes";
import { layoutOf, snapshotUniforms, type UniformEntry, uploadUniforms } from "./custom-shader";
import {
    COLOR_FILTER,
    NORMAL_OUTPUT,
    ProgramBuild,
    type ProgramCompiler,
    SCRATCH_UNIT,
    USER_MARK,
    withNormals,
} from "./shaders";
import type { TextureCache } from "./textures";

/** An image drawn into off the screen: the world, a layer, a pass of the filters, to be read by the next pass. @internal */
export interface Target {
    readonly framebuffer: WebGLFramebuffer;
    readonly texture: WebGLTexture;
    readonly stencil: WebGLRenderbuffer | null;
    /** The normals of what is drawn into it (the G-buffer of the lighting), as its second attachment. */
    readonly normals: WebGLTexture | null;
    readonly width: number;
    readonly height: number;
    busy: boolean;
    /** The last frame it was taken from the pool in. */
    used: number;
}

/** What an image drawn off the screen holds besides its colors. @internal */
export interface TargetOptions {
    /** A stencil, for the outlines that cross themselves. */
    stencil?: boolean;
    /** A second attachment for the normals of the G-buffer: then both are drawn into. */
    normals?: boolean;
}

/**
 * A texture of `width` × `height` RGBA8, read linearly, clamped at its edges. Filled on the scratch unit and left
 * unbound: bound on the active unit, an image of the batches would read it while the world is drawn into it.
 */
function makeTexture(gl: WebGL2RenderingContext, width: number, height: number): WebGLTexture | null {
    const texture = gl.createTexture();

    if (texture) {
        gl.activeTexture(gl.TEXTURE0 + SCRATCH_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D, null);
    }

    return texture;
}

/** Deletes what a target holds. @internal */
export function deleteTarget(gl: WebGL2RenderingContext, target: Target): void {
    gl.deleteTexture(target.texture);
    gl.deleteTexture(target.normals);
    gl.deleteFramebuffer(target.framebuffer);
    gl.deleteRenderbuffer(target.stencil);
}

/**
 * The one maker of the images drawn off the screen (the world for the effects, their passes, the layers): an RGBA8
 * texture, with a stencil and a second attachment for the normals if asked. `null` when the GPU cannot make it.
 * Leaves no framebuffer nor texture bound.
 *
 * Its completeness is not asked: `checkFramebufferStatus` is a round trip to the GPU process that waits for all it
 * has to do, the shaders compiling side by side included (hundreds of milliseconds on ANGLE / D3D11 while they do).
 * RGBA8 color textures (one, or two of the same size for the normals), with or without a DEPTH24_STENCIL8 renderbuffer
 * of their size on the depth-stencil attachment, are complete on every WebGL2 implementation (a STENCIL_INDEX8 alone
 * is not in that guaranteed list, hence the unused depth). Another format (float, half float) would have to be
 * checked, once per format and context, and the answer kept. @internal
 */
export function createTarget(
    gl: WebGL2RenderingContext,
    width: number,
    height: number,
    options: TargetOptions = {},
): Target | null {
    const texture = makeTexture(gl, width, height);
    const normals = options.normals ? makeTexture(gl, width, height) : null;
    const framebuffer = gl.createFramebuffer();
    const stencil = options.stencil ? gl.createRenderbuffer() : null;
    const made = { framebuffer, texture, stencil, normals, width, height, busy: false, used: 0 };

    if (!texture || !framebuffer || (options.stencil && !stencil) || (options.normals && !normals)) {
        deleteTarget(gl, made as Target);
        return null;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);

    if (normals) {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, normals, 0);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    }

    if (stencil) {
        // the outlines that cross themselves are filled with the stencil
        gl.bindRenderbuffer(gl.RENDERBUFFER, stencil);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, width, height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, stencil);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return made as Target;
}

/** Where and how the last pass of a chain is drawn. @internal */
export interface Finish {
    /** `null`: the canvas. */
    readonly framebuffer: WebGLFramebuffer | null;
    /** The viewport of that framebuffer: x, y, width, height. */
    readonly viewport: readonly [number, number, number, number];
    /** Its lower-left and upper-right corners, in clip space. */
    readonly quad: readonly [number, number, number, number];
    /** The blending of the GPU; `null`: what is there is replaced. */
    readonly blend: BlendFunc | null;
    /** Opacity of the result. */
    readonly alpha: number;
    /** x, y, width, height in the framebuffer; `null`: none. */
    readonly scissor: readonly [number, number, number, number] | null;
    /** The code of an advanced blend mode (see `advancedMode`), 0 for none; then `backdrop` is the copy to read. */
    readonly advanced: number;
    /** A copy of what is under the result, and where its lower-left corner is in the framebuffer. */
    readonly backdrop: { readonly texture: WebGLTexture; readonly x: number; readonly y: number } | null;
    /** Writes a flat normal where it covers (a framebuffer with a G-buffer). */
    readonly normals: boolean;
}

/** A chain of filters run over an image. @internal */
export interface ChainRun {
    readonly stages: readonly FilterStage[];
    /** The image filtered: `context.width` × `context.height`. */
    readonly input: Target;
    readonly context: FilterContext;
    /** The lower-left corner of the image in the canvas, in device pixels: `uOrigin`. */
    readonly origin: readonly [number, number];
    readonly time: number;
    readonly frame: number;
    /** The normals of the scene, for an effect that reads them (`uNormals`). */
    readonly normals: WebGLTexture | null;
    readonly finish: Finish;
}

/** A pass built into a program: shared by every pass with the same fragment, uniforms and variant. */
interface CompiledPass {
    readonly program: WebGLProgram;
    readonly locations: Readonly<Record<(typeof NAMES)[number], WebGLUniformLocation | null>>;
    readonly uniforms: (WebGLUniformLocation | null)[];
    /** The arrays of the filter, in the order of its `arrays`. */
    readonly arrays: (WebGLUniformLocation | null)[];
}

/**
 * The programs of the passes of the filters that declare the same uniforms: by fragment, then by variant. A variant
 * is a build while the driver compiles it, `null` when it does not build.
 */
type Programs = Map<string, (CompiledPass | ProgramBuild | null | undefined)[]>;

/** The uniforms of a filter, laid out once. */
interface CompiledSource {
    readonly layout: readonly UniformEntry[];
    readonly declarations: string;
    readonly arrays: readonly string[];
    /** Shared by the filters with the same declarations: ten vignettes are built once. */
    readonly programs: Programs;
}

/** One pass to draw: of a filter, with the color matrix of the color filters that come after it. */
interface Job {
    readonly source: FilterSource;
    readonly compiled: CompiledSource;
    readonly fragment: string;
    readonly scale: number;
    /** The first pass of its filter: `uSource` is the image so far, and the uniforms are read. */
    readonly first: boolean;
    matrix: Float32Array | null;
}

/** The uniforms every pass has. */
const NAMES = [
    "uScene",
    "uSource",
    "uNormals",
    "uHasNormals",
    "uTime",
    "uResolution",
    "uTexel",
    "uOrigin",
    "uPixelRatio",
    "uLayerAlpha",
    "uQuad",
    "uColorMatrix",
    "uColorOffset",
    "uColorBias",
    "uBackdrop",
    "uBackdropOrigin",
] as const;

/** The texture units of the passes (their own programs): the image so far, the image filtered, the normals, the backdrop. */
const SCENE_UNIT = 0;
const SOURCE_UNIT = 1;
const NORMALS_UNIT = 2;
const BACKDROP_UNIT = 3;
const FULL: readonly [number, number, number, number] = [-1, -1, 1, 1];
/** A target of the pool unused for this many frames is deleted. */
const POOL_FRAMES = 60;
const IDENTITY: readonly number[] = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

/** What a layer without filter is drawn with: its image as it is. */
const COPY: FilterSource = { name: "copy", enabled: true, uniforms: {}, passes: [copyPass(1)] };

const VERTEX = `#version 300 es
uniform vec4 uQuad;
out vec2 vUv;

void main() {
    // the corners of a rectangle, as a triangle strip
    vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
    vUv = corner;
    gl_Position = vec4(mix(uQuad.xy, uQuad.zw, corner), 0.0, 1.0);
}
`;

/**
 * The program of a pass: its code defines `vec4 effect(vec2 uv)`; its result goes through the color matrix of the
 * color filters after it and the opacity of the layer, then the blend mode that reads the backdrop. It follows the
 * contract of the programs that draw into the scene (`NORMAL_OUTPUT`, `COLOR_FILTER`, one write to `outColor`).
 */
function fragmentOf(declarations: string, code: string, advanced: number): string {
    const blend = advanced > 0 ? "    color = blendBackdrop(color);\n" : "";

    return `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uScene;
uniform sampler2D uSource;
uniform float uTime;
uniform vec2 uResolution;
uniform vec2 uTexel;
uniform float uPixelRatio;
uniform float uLayerAlpha;
${declarations}
in vec2 vUv;
layout(location = 0) out vec4 outColor;
${NORMAL_OUTPUT}
${COLOR_FILTER}
${advanced > 0 ? blendGlsl(advanced) : ""}
${USER_MARK}
${code}
// ---- end of the code of the shader ----

void main() {
    vec4 color = colorFilter(effect(vUv) * uLayerAlpha);
${blend}    outColor = color;
#ifdef NOX_NORMALS
    outNormal = flatNormal(color.a);
#endif
}
`;
}

/** The passes of a filter for this context: its list, or what its function gives. */
function passesOf(source: FilterSource, context: FilterContext): readonly { fragment: string; scale: number }[] {
    const passes = source.passes;

    if (typeof passes === "function") {
        return passes(context);
    }

    return passes ?? [];
}

/** Runs chains of filters: see the top of this file. @internal */
export class Passes {
    readonly #gl: WebGL2RenderingContext;
    readonly #textures: TextureCache;
    readonly #stats: RenderStats;
    readonly #compiler: ProgramCompiler;
    #sources = new WeakMap<FilterSource, CompiledSource | null>();
    /** The programs, by declarations of the uniforms; `null` for one that does not build (warned once). */
    readonly #programs = new Map<string, Programs>();
    #failures = 0;
    #pool: Target[] = [];
    #vao: WebGLVertexArrayObject | null = null;
    readonly #snapshot: unknown[] = [];
    readonly #colorMatrix = new Float32Array(9);
    readonly #colorOffset = new Float32Array(4);

    public constructor(
        gl: WebGL2RenderingContext,
        textures: TextureCache,
        stats: RenderStats,
        compiler: ProgramCompiler,
    ) {
        this.#gl = gl;
        this.#textures = textures;
        this.#stats = stats;
        this.#compiler = compiler;
    }

    /** An image of exactly this size that nothing reads, made when none is free; `null` when the GPU cannot. */
    public acquire(width: number, height: number, frame: number, stencil = false): Target | null {
        let target = this.#pool.find(
            (t: Target): boolean =>
                !t.busy && t.width === width && t.height === height && (t.stencil !== null) === stencil,
        );

        if (!target) {
            const made = createTarget(this.#gl, width, height, { stencil });

            if (!made) {
                warnOnce("webgl-pass-target", "WebGL: an image for a filter cannot be made: the filter is skipped.");
                return null;
            }

            target = made;
            this.#pool.push(target);
        }

        target.busy = true;
        target.used = frame;
        return target;
    }

    /** Gives an image back to the pool. */
    public release(target: Target | null): void {
        if (target) {
            target.busy = false;
        }
    }

    /** Deletes the images of the pool that were not used for a while. */
    public age(frame: number): void {
        this.#pool = this.#pool.filter((target: Target): boolean => {
            const old = !target.busy && frame - target.used > POOL_FRAMES;

            if (old) {
                deleteTarget(this.#gl, target);
            }

            return !old;
        });
    }

    /** Deletes the images of the pool: the size of the canvas changed. */
    public clearPool(): void {
        for (const target of this.#pool) {
            deleteTarget(this.#gl, target);
        }

        this.#pool = [];
    }

    /** Forgets everything: it died with the context. */
    public reset(): void {
        this.#sources = new WeakMap();
        this.#programs.clear();
        this.#pool = [];
        this.#vao = null;
    }

    public dispose(): void {
        const gl = this.#gl;
        this.clearPool();

        for (const family of this.#programs.values()) {
            for (const variants of family.values()) {
                for (const pass of variants) {
                    if (pass instanceof ProgramBuild) {
                        pass.dispose();
                    } else if (pass) {
                        gl.deleteProgram(pass.program);
                    }
                }
            }
        }

        gl.deleteVertexArray(this.#vao);
        this.reset();
    }

    /**
     * Whether the programs of a stage are built (started now if they were not): one that does not build is skipped,
     * with a warning; one the driver still compiles is skipped until it is built.
     */
    public compiles(stage: FilterStage, context: FilterContext): boolean {
        if (stage.matrix !== null) {
            return true;
        }

        const compiled = this.#compile(stage.source);
        return compiled !== null && this.#builds(compiled, passesOf(stage.source, context));
    }

    /**
     * Starts the programs of a filter now, without waiting for them: they compile while the page goes on. A color
     * filter starts the copy it goes through on the whole screen. Does nothing when the programs cannot compile side
     * by side: they are then built the first time they are drawn, as before.
     */
    public precompile(source: FilterSource, context: FilterContext): void {
        if (!this.#compiler.parallel) {
            return;
        }

        const color = source.color !== undefined && source.passes === undefined;
        const started = color ? COPY : source;
        const compiled = this.#compile(started);

        if (compiled !== null) {
            this.#builds(compiled, passesOf(started, context));
        }
    }

    /**
     * Runs the stages over the image, the last pass drawn as `finish` says. Leaves the blending, the scissor and the
     * framebuffer in any state: the caller sets them again.
     */
    public run(run: ChainRun): void {
        const gl = this.#gl;
        const jobs = this.#plan(run.stages, run.context);
        const input = run.input;
        gl.disable(gl.STENCIL_TEST);
        gl.disable(gl.DEPTH_TEST);
        gl.colorMask(true, true, true, true);
        this.#vao ??= gl.createVertexArray();
        gl.bindVertexArray(this.#vao);
        let previous = input;
        let source = input;
        const last = jobs.length - 1;

        for (let index = 0; index <= last; index++) {
            const job = jobs[index] as Job;
            const final = index === last;

            if (job.first) {
                if (source !== input && source !== previous) {
                    this.release(source);
                }

                source = previous;
                snapshotUniforms(job.compiled.layout, job.source.uniforms, this.#snapshot, image =>
                    this.#textures.acquire(image, run.frame, true),
                );
            }

            const width = Math.max(1, Math.round(run.context.width * job.scale));
            const height = Math.max(1, Math.round(run.context.height * job.scale));
            const out = final ? null : this.acquire(width, height, run.frame);

            if (!final && out === null) {
                break;
            }

            this.#draw(job, previous, source, out, run, final);

            if (previous !== input && previous !== source) {
                this.release(previous);
            }

            if (out) {
                previous = out;
            }
        }

        for (const held of [previous, source]) {
            if (held !== input) {
                this.release(held);
            }
        }

        // the images stay bound to their units otherwise, and the next frame, drawn into one of them, would read what it writes
        for (const unit of [SCENE_UNIT, SOURCE_UNIT, NORMALS_UNIT, BACKDROP_UNIT]) {
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, null);
        }

        gl.activeTexture(gl.TEXTURE0);
    }

    /** The passes to draw: those of each filter, the color filters folded into the pass before them. */
    #plan(stages: readonly FilterStage[], context: FilterContext): Job[] {
        const jobs: Job[] = [];

        for (const stage of stages) {
            const matrix = stage.matrix;

            if (matrix !== null && jobs.length > 0) {
                const before = jobs.at(-1) as Job;
                const folded = new Float32Array(20);
                composeMatrices(matrix, before.matrix ?? new Float32Array(IDENTITY), folded);
                before.matrix = folded;
                continue;
            }

            const source = matrix === null ? stage.source : COPY;
            const compiled = this.#compile(source);
            const passes = compiled === null ? [] : passesOf(source, context);

            if (compiled === null || passes.length === 0 || !this.#builds(compiled, passes, source === COPY)) {
                continue;
            }

            passes.forEach((pass: { fragment: string; scale: number }, i: number): void => {
                const first = i === 0;
                jobs.push({ source, compiled, fragment: pass.fragment, scale: pass.scale, first, matrix: null });
            });

            if (matrix !== null) {
                (jobs.at(-1) as Job).matrix = new Float32Array(matrix);
            }
        }

        if (jobs.length === 0) {
            const compiled = this.#compile(COPY) as CompiledSource;
            jobs.push({ source: COPY, compiled, fragment: copyPass(1).fragment, scale: 1, first: true, matrix: null });
        }

        return jobs;
    }

    /**
     * Whether every pass of a filter is built: all of them are started, so that they compile side by side. One that
     * does not build is skipped, warned once. With `wait`, those the driver still compiles are waited for.
     */
    #builds(compiled: CompiledSource, passes: readonly { fragment: string }[], wait = false): boolean {
        const built = passes.map((pass: { fragment: string }): CompiledPass | null =>
            this.#program(compiled, pass.fragment, 0, false, wait),
        );
        return built.every((pass: CompiledPass | null): boolean => pass !== null);
    }

    #compile(source: FilterSource): CompiledSource | null {
        if (this.#sources.has(source)) {
            return this.#sources.get(source) ?? null;
        }

        let compiled: CompiledSource | null = null;

        try {
            const { layout, declarations: scalars } = layoutOf(source.uniforms);
            const arrays = Object.entries(source.arrays ?? {});
            const declarations = [
                scalars,
                ...arrays.map(([name, values]: [string, Float32Array]): string => {
                    const size = values.length / 4;
                    return `uniform vec4 ${name}[${size}];`;
                }),
            ].join("\n");
            const programs = this.#programs.get(declarations) ?? new Map();
            this.#programs.set(declarations, programs);
            const names = arrays.map(([name]: [string, Float32Array]): string => name);
            compiled = { layout, declarations, arrays: names, programs };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            warnOnce(
                `webgl-filter-${source.name ?? "effect"}`,
                `WebGL: "${source.name ?? "effect"}" cannot be used, it is skipped.\n${message}`,
            );
        }

        this.#sources.set(source, compiled);
        return compiled;
    }

    /**
     * The program of a pass in a variant (advanced blend mode, normals), started the first time; `null` while the
     * driver compiles it (unless `wait`: then it is waited for) and when it does not build.
     */
    #program(
        compiled: CompiledSource,
        fragment: string,
        advanced: number,
        normals: boolean,
        wait = false,
    ): CompiledPass | null {
        const variant = advanced * 2 + (normals ? 1 : 0);
        const variants = compiled.programs.get(fragment) ?? [];
        compiled.programs.set(fragment, variants);
        let known = variants[variant];

        if (known === undefined) {
            try {
                const custom = { declarations: compiled.declarations, code: fragment };
                const code = fragmentOf(compiled.declarations, fragment, advanced);
                known = this.#compiler.start(VERTEX, normals ? withNormals(code) : code, custom);
            } catch (error) {
                known = null;
                this.#warn(error);
            }

            variants[variant] = known;
        }

        if (!(known instanceof ProgramBuild)) {
            return known;
        }

        if (wait) {
            known.finish();
        }

        if (known.compiling) {
            return null;
        }

        const pass = this.#locate(compiled, known);
        variants[variant] = pass;
        return pass;
    }

    /** Where the uniforms of a pass the driver is done with are; `null`, warned once, when it did not build. */
    #locate(compiled: CompiledSource, build: ProgramBuild): CompiledPass | null {
        const gl = this.#gl;
        let pass: CompiledPass | null = null;

        try {
            const program = build.result() as WebGLProgram;
            const locations = {} as Record<(typeof NAMES)[number], WebGLUniformLocation | null>;

            for (const name of NAMES) {
                locations[name] = gl.getUniformLocation(program, name);
            }

            pass = {
                program,
                locations,
                uniforms: compiled.layout.map((entry: UniformEntry) => gl.getUniformLocation(program, entry.name)),
                arrays: compiled.arrays.map((name: string) => gl.getUniformLocation(program, name)),
            };
        } catch (error) {
            this.#warn(error);
        }

        return pass;
    }

    #warn(error: unknown): void {
        const message = error instanceof Error ? error.message : String(error);
        const failure = this.#failures++;
        warnOnce(`webgl-pass-${failure}`, `WebGL: a filter or an effect cannot be used, it is skipped.\n${message}`);
    }

    #draw(job: Job, previous: Target, source: Target, out: Target | null, run: ChainRun, final: boolean): void {
        const gl = this.#gl;
        const finish = run.finish;
        const advanced = final ? finish.advanced : 0;
        const normals = final && finish.normals;
        // the variants build like the plain program, whose build was checked: a failure falls back to it, and so
        // does a variant still compiling. The copy is small and a layer cannot go without it: it is waited for
        const wait = job.source === COPY;
        const pass =
            this.#program(job.compiled, job.fragment, advanced, normals, wait)
            ?? (this.#program(job.compiled, job.fragment, 0, false, wait) as CompiledPass);
        const at = pass.locations;

        if (out) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, out.framebuffer);
            gl.viewport(0, 0, out.width, out.height);
            gl.disable(gl.BLEND);
            gl.disable(gl.SCISSOR_TEST);
        } else {
            this.#prepareFinish(finish);
        }

        gl.useProgram(pass.program);
        gl.activeTexture(gl.TEXTURE0 + SCENE_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, previous.texture);
        gl.activeTexture(gl.TEXTURE0 + SOURCE_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, source.texture);
        gl.uniform1i(at.uScene, SCENE_UNIT);
        gl.uniform1i(at.uSource, SOURCE_UNIT);

        if (at.uNormals) {
            gl.activeTexture(gl.TEXTURE0 + NORMALS_UNIT);
            gl.bindTexture(gl.TEXTURE_2D, run.normals);
            gl.uniform1i(at.uNormals, NORMALS_UNIT);
            gl.uniform1f(at.uHasNormals, run.normals ? 1 : 0);
        }

        if (advanced > 0 && finish.backdrop) {
            gl.activeTexture(gl.TEXTURE0 + BACKDROP_UNIT);
            gl.bindTexture(gl.TEXTURE_2D, finish.backdrop.texture);
            gl.uniform1i(at.uBackdrop, BACKDROP_UNIT);
            gl.uniform2f(at.uBackdropOrigin, finish.backdrop.x, finish.backdrop.y);
        }

        const quad = out ? FULL : finish.quad;
        gl.uniform4f(at.uQuad, quad[0], quad[1], quad[2], quad[3]);
        gl.uniform1f(at.uTime, run.time);
        gl.uniform2f(at.uResolution, run.context.width, run.context.height);
        gl.uniform2f(at.uTexel, 1 / previous.width, 1 / previous.height);
        gl.uniform2f(at.uOrigin, run.origin[0], run.origin[1]);
        gl.uniform1f(at.uPixelRatio, run.context.pixelRatio);
        gl.uniform1f(at.uLayerAlpha, final ? finish.alpha : 1);
        this.#uploadMatrix(at, job.matrix, final && finish.blend?.equation === "MIN");
        uploadUniforms(gl, job.compiled.layout, pass.uniforms, this.#snapshot);
        const arrays = job.source.arrays ?? {};

        job.compiled.arrays.forEach((name: string, slot: number): void => {
            const values = arrays[name];

            if (values) {
                gl.uniform4fv(pass.arrays[slot] ?? null, values);
            }
        });

        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        this.#stats.passes++;
    }

    /** The framebuffer, viewport, blending and scissor of the last pass. */
    #prepareFinish(finish: Finish): void {
        const gl = this.#gl;
        const [x, y, width, height] = finish.viewport;
        gl.bindFramebuffer(gl.FRAMEBUFFER, finish.framebuffer);
        gl.viewport(x, y, width, height);
        const blend = finish.blend;

        if (blend) {
            gl.enable(gl.BLEND);
            gl.blendFuncSeparate(gl[blend.srcRgb], gl[blend.dstRgb], gl[blend.srcAlpha], gl[blend.dstAlpha]);
            gl.blendEquationSeparate(gl[blend.equation ?? "FUNC_ADD"], gl.FUNC_ADD);
        } else {
            gl.disable(gl.BLEND);
        }

        const scissor = finish.scissor;

        if (scissor) {
            gl.enable(gl.SCISSOR_TEST);
            gl.scissor(scissor[0], scissor[1], scissor[2], scissor[3]);
        } else {
            gl.disable(gl.SCISSOR_TEST);
        }
    }

    /** The color matrix of a pass (`COLOR_FILTER`), and the white of what is transparent for the `MIN` of `darken`. */
    #uploadMatrix(at: CompiledPass["locations"], matrix: Float32Array | null, darken: boolean): void {
        const gl = this.#gl;
        const bias = darken ? 1 : 0;

        if (matrix !== null) {
            for (let row = 0; row < 3; row++) {
                for (let column = 0; column < 3; column++) {
                    // GL reads a matrix column by column
                    this.#colorMatrix[column * 3 + row] = matrix[row * 5 + column] as number;
                }

                this.#colorOffset[row] = matrix[row * 5 + 4] as number;
            }

            this.#colorOffset[3] = matrix[18] as number;
            gl.uniformMatrix3fv(at.uColorMatrix, false, this.#colorMatrix);
            gl.uniform4fv(at.uColorOffset, this.#colorOffset);
        }

        gl.uniform4f(at.uColorBias, bias, bias, bias, matrix === null ? 0 : 1);
    }
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { warnOnce } from "../render/paint";
import { layoutOf, snapshotUniforms, type UniformEntry, uploadUniforms } from "./custom-shader";
import type { Effect } from "./effect";
import { createProgram, USER_MARK } from "./shaders";
import type { TextureCache } from "./textures";

/** An image the effects draw into, to be read by the next pass. */
interface Target {
    readonly framebuffer: WebGLFramebuffer;
    readonly texture: WebGLTexture;
    readonly stencil: WebGLRenderbuffer | null;
    readonly width: number;
    readonly height: number;
    busy: boolean;
}

/** A pass built into a program: shared by every pass with the same fragment and the same uniforms. */
interface CompiledPass {
    readonly program: WebGLProgram;
    readonly scene: WebGLUniformLocation | null;
    readonly source: WebGLUniformLocation | null;
    readonly time: WebGLUniformLocation | null;
    readonly resolution: WebGLUniformLocation | null;
    readonly texel: WebGLUniformLocation | null;
    readonly origin: WebGLUniformLocation | null;
    readonly pixelRatio: WebGLUniformLocation | null;
    readonly uniforms: (WebGLUniformLocation | null)[];
    /** The arrays of the effect, in the order of its `arrays`. */
    readonly arrays: (WebGLUniformLocation | null)[];
}

interface CompiledEffect {
    readonly effect: Effect;
    readonly layout: readonly UniformEntry[];
    readonly passes: readonly CompiledPass[];
    /** The size of the result of each pass, as a share of the canvas. */
    readonly scales: readonly number[];
    readonly failed: boolean;
}

const VERTEX = `#version 300 es
out vec2 vUv;

void main() {
    // one triangle that covers the screen
    vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
    vUv = p;
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

function fragmentOf(declarations: string, code: string): string {
    return `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uScene;
uniform sampler2D uSource;
uniform float uTime;
uniform vec2 uResolution;
uniform vec2 uTexel;
uniform vec2 uOrigin;
uniform float uPixelRatio;
${declarations}
in vec2 vUv;
out vec4 outColor;

${USER_MARK}
${code}
// ---- end of the code of the shader ----

void main() {
    outColor = effect(vUv);
}
`;
}

/** Device pixels per CSS pixel of a canvas `width` device pixels wide: 1 when its size on the page is not known. */
function pixelRatioOf(canvas: HTMLCanvasElement | OffscreenCanvas, width: number): number {
    const css = "clientWidth" in canvas ? canvas.clientWidth : 0;
    return css > 0 ? width / css : 1;
}

/** The texture units of the two images every pass reads. */
const SCENE_UNIT = 0;
const SOURCE_UNIT = 1;

/**
 * The effects of the renderer: the world is drawn into an image, then each effect turns it into another one
 * (an effect can take several passes), the last pass drawing on the canvas. @internal
 */
export class PostProcess {
    readonly #gl: WebGL2RenderingContext;
    readonly #textures: TextureCache;
    readonly #effects: Effect[];
    #compiled = new Map<Effect, CompiledEffect>();
    /** The programs of the passes, by source: deleted once each. */
    readonly #programs = new Map<string, CompiledPass>();
    /** Device pixels per CSS pixel of the canvas, read when the size of the images changes. */
    #pixelRatio = 1;
    #scene: Target | null = null;
    #pool: Target[] = [];
    #vao: WebGLVertexArrayObject | null = null;
    #broken = false;
    #plan: CompiledEffect[] = [];
    readonly #snapshot: unknown[] = [];

    public constructor(gl: WebGL2RenderingContext, textures: TextureCache, effects: readonly Effect[]) {
        this.#gl = gl;
        this.#textures = textures;
        this.#effects = [...effects];
    }

    /** Adds an effect, after the others or before them. */
    public add(effect: Effect, first = false): void {
        if (!this.#effects.includes(effect)) {
            if (first) {
                this.#effects.unshift(effect);
            } else {
                this.#effects.push(effect);
            }
        }
    }

    public remove(effect: Effect): void {
        const index = this.#effects.indexOf(effect);

        if (index >= 0) {
            this.#effects.splice(index, 1);
        }
    }

    /** Whether there is anything to apply. Compiles the effects it meets the first time. */
    public prepare(): boolean {
        this.#plan = [];

        if (this.#broken) {
            return false;
        }

        for (const effect of this.#effects) {
            if (!effect.enabled) {
                continue;
            }

            const compiled = this.#compile(effect);

            if (!compiled.failed) {
                this.#plan.push(compiled);
            }
        }

        return this.#plan.length > 0;
    }

    /** Makes the image of the world the target of the drawing. False when it cannot be made: the world is drawn on the canvas. */
    public bind(width: number, height: number): boolean {
        const gl = this.#gl;

        if (!this.#scene || this.#scene.width !== width || this.#scene.height !== height) {
            this.#disposeTargets();
            this.#scene = this.#make(width, height, true);
            this.#pixelRatio = pixelRatioOf(gl.canvas, width);

            if (!this.#scene) {
                this.#broken = true;
                warnOnce("webgl-effects-target", "WebGL: the image for the effects cannot be made: they are ignored.");
                return false;
            }
        }

        gl.bindFramebuffer(gl.FRAMEBUFFER, this.#scene.framebuffer);
        gl.viewport(0, 0, width, height);
        return true;
    }

    /** Applies the effects to the image of the world, the last pass drawing on the canvas. */
    public run(width: number, height: number, time: number, frame: number): void {
        const gl = this.#gl;
        const scene = this.#scene;

        if (!scene || this.#plan.length === 0) {
            return;
        }

        gl.disable(gl.BLEND);
        gl.disable(gl.SCISSOR_TEST);
        gl.disable(gl.STENCIL_TEST);
        gl.disable(gl.DEPTH_TEST);
        gl.colorMask(true, true, true, true);
        this.#vao ??= gl.createVertexArray();
        gl.bindVertexArray(this.#vao);

        let input: Target = scene;
        const last = this.#plan.length - 1;

        for (let index = 0; index <= last; index++) {
            const compiled = this.#plan[index] as CompiledEffect;
            const source = input;
            let previous = input;
            snapshotUniforms(compiled.layout, compiled.effect.uniforms, this.#snapshot, image =>
                this.#textures.acquire(image, frame, true),
            );

            compiled.passes.forEach((pass, p) => {
                const final = index === last && p === compiled.passes.length - 1;
                const size = p === compiled.passes.length - 1 ? 1 : (compiled.scales[p] as number);
                const out = final
                    ? null
                    : this.#acquire(Math.max(1, Math.round(width * size)), Math.max(1, Math.round(height * size)));
                this.#draw(compiled, pass, previous, source, out, width, height, time);

                if (previous !== source) {
                    previous.busy = false;
                }

                if (out) {
                    previous = out;
                }
            });

            if (source !== scene) {
                source.busy = false;
            }

            input = previous;
        }

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, width, height);

        // the images stay bound to their units otherwise, and the next frame, drawn into one of them, would read what it writes
        for (const unit of [SCENE_UNIT, SOURCE_UNIT]) {
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, null);
        }

        gl.activeTexture(gl.TEXTURE0);
        gl.enable(gl.BLEND);
    }

    /** Forgets everything: it died with the context. */
    public reset(): void {
        this.#compiled.clear();
        this.#programs.clear();
        this.#scene = null;
        this.#pool = [];
        this.#vao = null;
        this.#broken = false;
        this.#plan = [];
    }

    /** Lets go of the images, which have the size of a canvas that changed. */
    public resize(): void {
        this.#disposeTargets();
    }

    public dispose(): void {
        const gl = this.#gl;
        this.#disposeTargets();

        for (const pass of this.#programs.values()) {
            gl.deleteProgram(pass.program);
        }

        gl.deleteVertexArray(this.#vao);
        this.reset();
    }

    #draw(
        compiled: CompiledEffect,
        pass: CompiledPass,
        previous: Target,
        source: Target,
        out: Target | null,
        width: number,
        height: number,
        time: number,
    ): void {
        const gl = this.#gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.framebuffer : null);
        gl.viewport(0, 0, out ? out.width : width, out ? out.height : height);
        gl.useProgram(pass.program);
        gl.activeTexture(gl.TEXTURE0 + SCENE_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, previous.texture);
        gl.activeTexture(gl.TEXTURE0 + SOURCE_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, source.texture);
        gl.uniform1i(pass.scene, SCENE_UNIT);
        gl.uniform1i(pass.source, SOURCE_UNIT);
        gl.uniform1f(pass.time, time);
        gl.uniform2f(pass.resolution, width, height);
        gl.uniform2f(pass.texel, 1 / previous.width, 1 / previous.height);
        // the whole canvas: its lower-left corner is the origin of the canvas
        gl.uniform2f(pass.origin, 0, 0);
        gl.uniform1f(pass.pixelRatio, this.#pixelRatio);
        uploadUniforms(gl, compiled.layout, pass.uniforms, this.#snapshot);
        let slot = 0;

        for (const values of Object.values(compiled.effect.arrays)) {
            gl.uniform4fv(pass.arrays[slot++] ?? null, values);
        }

        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    #compile(effect: Effect): CompiledEffect {
        let compiled = this.#compiled.get(effect);

        if (!compiled) {
            try {
                compiled = this.#build(effect);
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                warnOnce(
                    `webgl-effect-${this.#compiled.size}`,
                    `WebGL: an effect cannot be used, it is skipped.\n${message}`,
                );
                compiled = { effect, layout: [], passes: [], scales: [], failed: true };
            }

            this.#compiled.set(effect, compiled);
        }

        return compiled;
    }

    #build(effect: Effect): CompiledEffect {
        const gl = this.#gl;
        const { layout, declarations: scalars } = layoutOf(effect.uniforms);
        const arrays = Object.entries(effect.arrays).map(([name, values]) => ({ name, size: values.length / 4 }));
        const declarations = [scalars, ...arrays.map(array => `uniform vec4 ${array.name}[${array.size}];`)].join("\n");
        const passes: CompiledPass[] = [];

        for (const pass of effect.passes) {
            const key = `${declarations}\n${pass.fragment}`;
            let compiled = this.#programs.get(key);

            if (!compiled) {
                const custom = { declarations, code: pass.fragment };
                const program = createProgram(gl, VERTEX, fragmentOf(declarations, pass.fragment), custom);
                compiled = {
                    program,
                    scene: gl.getUniformLocation(program, "uScene"),
                    source: gl.getUniformLocation(program, "uSource"),
                    time: gl.getUniformLocation(program, "uTime"),
                    resolution: gl.getUniformLocation(program, "uResolution"),
                    texel: gl.getUniformLocation(program, "uTexel"),
                    origin: gl.getUniformLocation(program, "uOrigin"),
                    pixelRatio: gl.getUniformLocation(program, "uPixelRatio"),
                    uniforms: layout.map(entry => gl.getUniformLocation(program, entry.name)),
                    arrays: arrays.map(array => gl.getUniformLocation(program, array.name)),
                };
                this.#programs.set(key, compiled);
            }

            passes.push(compiled);
        }

        const scales = effect.passes.map(pass => pass.scale);
        return { effect, layout, passes, scales, failed: false };
    }

    /** An image of this size that nothing reads, made when none is free. */
    #acquire(width: number, height: number): Target {
        let target = this.#pool.find(t => !t.busy && t.width === width && t.height === height);

        if (!target) {
            const made = this.#make(width, height, false);

            if (!made) {
                throw new Error("WebGL: cannot make an image for the effects");
            }

            target = made;
            this.#pool.push(target);
        }

        target.busy = true;
        return target;
    }

    #make(width: number, height: number, stencil: boolean): Target | null {
        const gl = this.#gl;
        const texture = gl.createTexture();
        const framebuffer = gl.createFramebuffer();
        const renderbuffer = stencil ? gl.createRenderbuffer() : null;

        if (!texture || !framebuffer || (stencil && !renderbuffer)) {
            return null;
        }

        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);

        if (renderbuffer) {
            // the outlines that cross themselves are filled with the stencil
            gl.bindRenderbuffer(gl.RENDERBUFFER, renderbuffer);
            gl.renderbufferStorage(gl.RENDERBUFFER, gl.STENCIL_INDEX8, width, height);
            gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.STENCIL_ATTACHMENT, gl.RENDERBUFFER, renderbuffer);
        }

        const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);

        if (!complete) {
            gl.deleteTexture(texture);
            gl.deleteFramebuffer(framebuffer);
            gl.deleteRenderbuffer(renderbuffer);
            return null;
        }

        return { framebuffer, texture, stencil: renderbuffer, width, height, busy: false };
    }

    #disposeTargets(): void {
        const gl = this.#gl;

        for (const target of [this.#scene, ...this.#pool]) {
            if (target) {
                gl.deleteTexture(target.texture);
                gl.deleteFramebuffer(target.framebuffer);
                gl.deleteRenderbuffer(target.stencil);
            }
        }

        this.#scene = null;
        this.#pool = [];
    }
}

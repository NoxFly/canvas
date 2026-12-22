/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { type FilterSource, type FilterStage, pixelRatioOf } from "../render/filter";
import { warnOnce } from "../render/paint";
import { createTarget, deleteTarget, type Finish, type Passes, type Target } from "./passes";

export { createTarget, deleteTarget, type Target, type TargetOptions } from "./passes";

/** What the renderer is given as an effect: an `Effect`, or any filter (`/filters`, `/shaders`). @internal */
export type EffectSource = FilterSource & { normals?: boolean | (() => boolean) };

/** The last pass of the effects: on the canvas, as it is. */
function canvasFinish(width: number, height: number): Finish {
    return {
        framebuffer: null,
        viewport: [0, 0, width, height],
        quad: [-1, -1, 1, 1],
        blend: null,
        alpha: 1,
        scissor: null,
        advanced: 0,
        backdrop: null,
        normals: false,
    };
}

/** Whether an effect reads the normals of the scene this frame. */
function wantsNormals(effect: EffectSource): boolean {
    const normals = effect.normals ?? false;
    return typeof normals === "function" ? normals() : normals;
}

/** A filter without passes but with a color matrix: on the whole screen, a copy through that matrix. */
function stageOf(effect: EffectSource, matrices: WeakMap<EffectSource, Float32Array>): FilterStage {
    if (effect.passes !== undefined || effect.color === undefined) {
        return { source: effect, matrix: null };
    }

    const matrix = matrices.get(effect) ?? new Float32Array(20);
    matrices.set(effect, matrix);
    matrix.set([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]);
    effect.color(effect.uniforms, matrix);
    return { source: effect, matrix };
}

/**
 * The effects of the renderer: the world is drawn into an image, then each effect turns it into another one
 * (an effect can take several passes, see `Passes`), the last pass drawing on the canvas. @internal
 */
export class PostProcess {
    readonly #gl: WebGL2RenderingContext;
    readonly #passes: Passes;
    readonly #effects: EffectSource[];
    /** Device pixels per CSS pixel of the canvas, read when the size of the images changes. */
    #pixelRatio = 1;
    #scene: Target | null = null;
    #broken = false;
    #plan: FilterStage[] = [];
    readonly #matrices = new WeakMap<EffectSource, Float32Array>();
    /** Whether an effect of the plan reads the normals of the scene: the world is then drawn with its G-buffer. */
    #normals = false;
    /** The GPU could not make the image of the normals once: it is not asked again. */
    #normalsBroken = false;

    public constructor(gl: WebGL2RenderingContext, passes: Passes, effects: readonly EffectSource[]) {
        this.#gl = gl;
        this.#passes = passes;
        this.#effects = [...effects];
    }

    /** Adds an effect, after the others or before them; its programs start compiling now. */
    public add(effect: EffectSource, first = false): void {
        if (!this.#effects.includes(effect)) {
            if (first) {
                this.#effects.unshift(effect);
            } else {
                this.#effects.push(effect);
            }

            this.#precompile(effect);
        }
    }

    /**
     * Starts the programs of the effects now, side by side, instead of at the first frame: by then they may be
     * built. Without the parallel compile, it does nothing: they are built at the first frame, as before.
     */
    public precompile(): void {
        for (const effect of this.#effects) {
            this.#precompile(effect);
        }
    }

    public remove(effect: EffectSource): void {
        const index = this.#effects.indexOf(effect);

        if (index >= 0) {
            this.#effects.splice(index, 1);
        }
    }

    /**
     * Whether there is anything to apply. Starts the programs of the effects it meets the first time: one the driver
     * still compiles is skipped this frame (the frame is drawn without it), one that does not build is skipped for good.
     */
    public prepare(): boolean {
        const { width, height } = this.#gl.canvas;
        const context = { pixelRatio: this.#pixelRatio, yUp: false, width, height };

        this.#plan = [];
        this.#normals = false;

        if (this.#broken) {
            return false;
        }

        for (const effect of this.#effects) {
            if (!effect.enabled) {
                continue;
            }

            if (effect.scope === "object") {
                const name = effect.name ?? "effect";
                warnOnce(`effect-object-${name}`, `WebGL: "${name}" only applies to an object: it is skipped.`);
                continue;
            }

            const stage = stageOf(effect, this.#matrices);

            if (!this.#passes.compiles(stage, context)) {
                continue;
            }

            this.#plan.push(stage);
            this.#normals ||= !this.#normalsBroken && wantsNormals(effect);
        }

        return this.#plan.length > 0;
    }

    /** Whether the image of the world being drawn into has its normals: the renderer then writes them. */
    public get normals(): boolean {
        return this.#normals && (this.#scene?.normals ?? null) !== null;
    }

    /** The framebuffer of the image of the world, while it is drawn into. */
    public get framebuffer(): WebGLFramebuffer | null {
        return this.#scene?.framebuffer ?? null;
    }

    /** Makes the image of the world the target of the drawing. False when it cannot be made: the world is drawn on the canvas. */
    public bind(width: number, height: number): boolean {
        const gl = this.#gl;
        let scene = this.#scene;

        // the normals come and go with the lights that want them: the image is made again, without or with them
        if (!scene || scene.width !== width || scene.height !== height || (scene.normals !== null) !== this.#normals) {
            this.#disposeScene();
            scene = createTarget(gl, width, height, { stencil: true, normals: this.#normals });
            this.#pixelRatio = pixelRatioOf(gl.canvas);

            if (!scene && this.#normals) {
                this.#normalsBroken = true;
                this.#normals = false;
                warnOnce("webgl-normals-target", "WebGL: the normals of the scene cannot be kept: the relief is flat.");
                scene = createTarget(gl, width, height, { stencil: true });
            }

            this.#scene = scene;

            if (!scene) {
                this.#broken = true;
                warnOnce("webgl-effects-target", "WebGL: the image for the effects cannot be made: they are ignored.");
                return false;
            }
        }

        gl.bindFramebuffer(gl.FRAMEBUFFER, scene.framebuffer);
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

        this.#passes.run({
            stages: this.#plan,
            input: scene,
            context: { pixelRatio: this.#pixelRatio, yUp: false, width, height },
            origin: [0, 0],
            time,
            frame,
            normals: scene.normals,
            finish: canvasFinish(width, height),
        });
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, width, height);
        gl.disable(gl.SCISSOR_TEST);
        gl.enable(gl.BLEND);
    }

    /** Forgets everything: it died with the context. */
    public reset(): void {
        this.#scene = null;
        this.#broken = false;
        this.#normalsBroken = false;
        this.#plan = [];
    }

    /** Lets go of the image of the world, which has the size of a canvas that changed. */
    public resize(): void {
        this.#disposeScene();
    }

    public dispose(): void {
        this.#disposeScene();
        this.reset();
    }

    #precompile(effect: EffectSource): void {
        if (effect.scope === "object") {
            return;
        }

        const { width, height } = this.#gl.canvas;
        this.#passes.precompile(effect, { pixelRatio: pixelRatioOf(this.#gl.canvas), yUp: false, width, height });
    }

    #disposeScene(): void {
        if (this.#scene) {
            deleteTarget(this.#gl, this.#scene);
        }

        this.#scene = null;
    }
}

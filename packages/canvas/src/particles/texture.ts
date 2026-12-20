/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { type AnyCanvas, type Context2D, createCanvas } from "../render/canvas-factory";
import type { ParticleRun } from "../render/renderer";
import { sourceSize } from "../render/source-size";
import type { SpriteFrame, SpriteSheet } from "../render/sprite";
import type { Compiled, ParticleTexture } from "./config";
import { SAMPLES } from "./curves";

/** Colors of the gradient that get a tinted copy each, in Canvas2D: the steps of the baked table, two by two. */
const COLOR_STEPS: number = SAMPLES / 2;
const WHITE = 0xffffff;

function isSheet(texture: ParticleTexture): texture is SpriteSheet {
    return typeof (texture as SpriteSheet).frame === "function" && "image" in texture;
}

/**
 * The frames of the texture of an emitter, as a run reads them: four numbers each (x, y, width, height in the pixels
 * of the picture). A whole picture is measured again until it is loaded. @internal
 */
export class FrameSet {
    public readonly image: CanvasImageSource;
    public readonly rects: Float32Array;
    public readonly count: number;
    readonly #whole: boolean;

    public constructor(texture: ParticleTexture, frames: readonly SpriteFrame[] | null) {
        this.#whole = frames === null;
        this.image = isSheet(texture) ? texture.image : texture;
        const list = frames ?? [{ x: 0, y: 0, width: 0, height: 0 }];
        this.count = list.length;
        this.rects = new Float32Array(this.count * 4);

        list.forEach((frame: SpriteFrame, i: number): void => {
            this.rects.set([frame.x, frame.y, frame.width, frame.height], i * 4);
        });
    }

    /** Whether the picture can be drawn: loaded, with a size. */
    public get ready(): boolean {
        const [width, height] = sourceSize(this.image);
        return width > 0 && height > 0;
    }

    /** The frames, a whole picture measured now. */
    public refresh(): Float32Array {
        if (this.#whole) {
            const [width, height] = sourceSize(this.image);
            this.rects[2] = width;
            this.rects[3] = height;
        }

        return this.rects;
    }
}

/** The frames that `texture` names, among `textures`; `null` without a texture. @internal */
export function frameSet(
    c: Compiled,
    textures: Readonly<Record<string, ParticleTexture>> | undefined,
): FrameSet | null {
    const key = c.texture;

    if (key === null) {
        return null;
    }

    const texture = textures?.[key];

    if (!texture) {
        throw new Error(
            `particles: no texture "${key}" (give it in the textures of the emitter or of createParticles)`,
        );
    }

    if (!isSheet(texture)) {
        if (c.frames !== null) {
            throw new Error(`particles: the texture "${key}" is a picture, not a sprite sheet: it has no frames`);
        }

        return new FrameSet(texture, null);
    }

    const refs = c.frames ?? Array.from({ length: texture.count }, (_unused: unknown, i: number): number => i);

    if (refs.length === 0) {
        throw new Error(`particles: the texture "${key}" has no frames`);
    }

    const frames = refs.map((ref: string | number): SpriteFrame => {
        const frame = texture.frame(ref);

        if (frame.rotated === true) {
            throw new Error(`particles: the frame ${JSON.stringify(ref)} of "${key}" is rotated in its atlas`);
        }

        return frame;
    });
    return new FrameSet(texture, frames);
}

/**
 * The particles of a textured emitter in Canvas2D: each frame of the picture multiplied by each step of the gradient
 * of the emitter, made once when first drawn, then one `drawImage` per particle, its opacity in `globalAlpha`. A white
 * emitter draws the picture itself.
 */
export class TextureSprites {
    readonly #c: Compiled;
    readonly #frames: FrameSet;
    /** Tinted copies, by frame × {@link COLOR_STEPS} + step. */
    readonly #copies = new Map<number, AnyCanvas>();

    public constructor(c: Compiled, frames: FrameSet) {
        this.#c = c;
        this.#frames = frames;
    }

    /** Draws a run with the 2D context, whose transform is the space of the particles. */
    public draw(ctx: Context2D, run: ParticleRun, steps: Uint8Array): void {
        const set = this.#frames;
        const frames = run.frames;

        if (!frames || !set.ready) {
            return;
        }

        const rects = set.refresh();
        const m = ctx.getTransform();
        const { a, b, c, d, e, f } = m;
        const flip = run.upright === true ? -1 : 1;
        const color = this.#c.color;
        const plain = color.flat && color.rgb[0] === WHITE;
        const base = ctx.globalAlpha;
        const { xs, ys, cos: coses, sin: sines, sizes, colors } = run;

        for (let i = 0; i < run.count; i++) {
            const frame = frames[i] as number;
            const o = frame * 4;
            const width = rects[o + 2] as number;
            const height = rects[o + 3] as number;
            const longest = Math.max(width, height);

            if (!(longest > 0)) {
                continue;
            }

            const scale = (sizes[i] as number) / longest;
            const halfWidth = (width * scale) / 2;
            const halfHeight = (height * scale) / 2;
            const x = xs[i] as number;
            const y = ys[i] as number;
            const cos = coses[i] as number;
            const sin = sines[i] as number;
            ctx.globalAlpha = (base * ((colors[i] as number) >>> 24)) / 255;
            // the Y axis of the picture goes down: in a Y-up space, it is turned over
            ctx.setTransform(
                a * cos + c * sin,
                b * cos + d * sin,
                flip * (c * cos - a * sin),
                flip * (d * cos - b * sin),
                a * x + c * y + e,
                b * x + d * y + f,
            );

            if (plain) {
                const sx = rects[o] as number;
                const sy = rects[o + 1] as number;
                ctx.drawImage(set.image, sx, sy, width, height, -halfWidth, -halfHeight, halfWidth * 2, halfHeight * 2);
            } else {
                const step = color.flat ? 0 : (steps[i] as number);
                const copy = this.#copy(frame, step, rects);
                ctx.drawImage(copy, -halfWidth, -halfHeight, halfWidth * 2, halfHeight * 2);
            }
        }

        ctx.setTransform(m);
        ctx.globalAlpha = base;
    }

    /** A frame multiplied by a step of the gradient, its transparency kept. */
    #copy(frame: number, step: number, rects: Float32Array): AnyCanvas {
        const key = frame * COLOR_STEPS + step;
        const kept = this.#copies.get(key);

        if (kept) {
            return kept;
        }

        const o = frame * 4;
        const sx = rects[o] as number;
        const sy = rects[o + 1] as number;
        const sw = rects[o + 2] as number;
        const sh = rects[o + 3] as number;
        const width = Math.max(1, Math.round(sw));
        const height = Math.max(1, Math.round(sh));
        const canvas = createCanvas(width, height);
        const ctx = canvas.getContext("2d") as Context2D;
        const color = this.#c.color.rgb[step * 2] as number;
        const image = this.#frames.image;
        ctx.drawImage(image, sx, sy, sw, sh, 0, 0, width, height);
        ctx.globalCompositeOperation = "multiply";
        ctx.fillStyle = `rgb(${color & 255} ${(color >>> 8) & 255} ${(color >>> 16) & 255})`;
        ctx.fillRect(0, 0, width, height);
        // multiply paints the transparent pixels too: only the ones of the frame are kept
        ctx.globalCompositeOperation = "destination-in";
        ctx.drawImage(image, sx, sy, sw, sh, 0, 0, width, height);
        this.#copies.set(key, canvas);
        return canvas;
    }
}

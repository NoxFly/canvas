/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// through the entry of the core, not its module: see emitter.ts
import { Color } from "../index";
import { type AnyCanvas, type Context2D, create2d } from "../render/canvas-factory";
import type { Graphics } from "../render/graphics";
import type { ParticleRun, Renderer } from "../render/renderer";
import type { Compiled } from "./config";
import { SAMPLES } from "./curves";

/** Colors of the gradient that get a sprite each, in Canvas2D: the steps of the baked table, two by two. */
const COLOR_STEPS: number = SAMPLES / 2;
/** Sizes of a sprite, in pixels: the smallest, the largest. */
const MIN_SPRITE = 8;
const MAX_SPRITE = 128;
/** The logistic curve that looks like a Gaussian edge: the one of the WebGL renderer. */
const EDGE = 3.404;

/**
 * Where a soft particle fades: its shape is `1 - softness / 2` of its radius, and its edge is blurred over
 * `0.6 × softness` of its radius, as `WebglRenderer.particles` draws it. Returns the opacity at the distance `d`
 * (in radii) from that shape, a pixel being `pixel` radii.
 */
function coverage(d: number, softness: number, pixel: number): number {
    const blur = 0.6 * softness;

    if (blur > pixel) {
        return 1 / (1 + Math.exp((EDGE * d) / blur));
    }

    return Math.min(Math.max(0.5 - d / pixel, 0), 1);
}

/** What draws the particles of an emitter in Canvas2D: {@link ParticleSprites}, or the frames of its texture. */
export interface SpriteDrawer {
    draw(ctx: Context2D, run: ParticleRun, steps: Uint8Array): void;
}

/**
 * The sprites of the particles of an emitter in Canvas2D, in one image: a disc (or a square) per step of its
 * gradient, opaque and of the color of that step; the opacity of each particle goes into `globalAlpha`.
 */
export class ParticleSprites implements SpriteDrawer {
    readonly #c: Compiled;
    #canvas: AnyCanvas | null = null;
    /** The side of a sprite, in pixels: grows with the particles on the screen, never shrinks. */
    #size = 0;

    public constructor(c: Compiled) {
        this.#c = c;
    }

    /** How far a sprite reaches, in radii of its particle: its soft edge, or one pixel more for a sharp one. */
    public get reach(): number {
        const softness = this.#c.softness;
        return softness > 0 ? 1 + 0.4 * softness : this.#size / (this.#size - 2);
    }

    /** Draws a run with the 2D context, whose transform is the space of the particles. */
    public draw(ctx: Context2D, run: ParticleRun, steps: Uint8Array): void {
        const m = ctx.getTransform();
        const { a, b, c, d, e, f } = m;
        const scale = Math.sqrt(Math.abs(a * d - b * c));
        const atlas = this.#atlas(this.#c.size.max * scale * 1.4);
        const size = this.#size;
        const half = size / 2;
        const stride = size + 2;
        const flat = this.#c.color.flat;
        const reach = this.reach;
        const base = ctx.globalAlpha;
        const spark = run.shape === "spark";
        const turns = run.shape !== "circle";
        const { xs, ys, cos: coses, sin: sines, sizes, stretches, colors } = run;
        let turned = false;

        for (let i = 0; i < run.count; i++) {
            const x = xs[i] as number;
            const y = ys[i] as number;
            const radius = (sizes[i] as number) / 2;
            const extent = radius * reach;
            const cos = turns ? (coses[i] as number) : 1;
            const sin = turns ? (sines[i] as number) : 0;
            const cell = flat ? 0 : (steps[i] as number);
            const sx = cell * stride + 1;
            const opacity = ((colors[i] as number) >>> 24) / 255;
            ctx.globalAlpha = base * opacity;

            if (cos === 1 && sin === 0 && !spark) {
                if (turned) {
                    ctx.setTransform(m);
                    turned = false;
                }

                ctx.drawImage(atlas, sx, 1, size, size, x - extent, y - extent, extent * 2, extent * 2);
                continue;
            }

            ctx.setTransform(
                a * cos + c * sin,
                b * cos + d * sin,
                c * cos - a * sin,
                d * cos - b * sin,
                a * x + c * y + e,
                b * x + d * y + f,
            );
            turned = true;
            const reachOut = spark ? Math.max(0, (stretches[i] as number) / 2 - radius) : 0;

            if (reachOut > 0) {
                // a streak: the two halves of the disc at its ends, its middle column stretched between them
                ctx.drawImage(atlas, sx, 1, half, size, -reachOut - extent, -extent, extent, extent * 2);
                ctx.drawImage(atlas, sx + half - 0.5, 1, 1, size, -reachOut, -extent, reachOut * 2, extent * 2);
                ctx.drawImage(atlas, sx + half, 1, half, size, reachOut, -extent, extent, extent * 2);
            } else {
                ctx.drawImage(atlas, sx, 1, size, size, -extent, -extent, extent * 2, extent * 2);
            }
        }

        if (turned) {
            ctx.setTransform(m);
        }

        ctx.globalAlpha = base;
    }

    /** The image of the sprites, made again when a particle shows larger than its sprites (`needed` pixels). */
    #atlas(needed: number): AnyCanvas {
        const wanted = 2 ** Math.ceil(Math.log2(Math.max(needed, 1)));
        const size = Math.min(Math.max(wanted, MIN_SPRITE), MAX_SPRITE);

        if (this.#canvas && size <= this.#size) {
            return this.#canvas;
        }

        this.#size = size;
        const c = this.#c;
        const cells = c.color.flat ? 1 : COLOR_STEPS;
        const stride = size + 2;
        const { canvas, context } = create2d(cells * stride, stride);
        const image = context.createImageData(cells * stride, stride);
        const data = image.data;
        const reach = this.reach;
        const pixel = (2 * reach) / size;
        const inner = 1 - c.softness / 2;
        const square = c.shape === "square";

        for (let py = 0; py < size; py++) {
            for (let px = 0; px < size; px++) {
                // the center of the pixel, in radii of the particle
                const u = Math.abs(((px + 0.5) / size) * 2 - 1) * reach;
                const v = Math.abs(((py + 0.5) / size) * 2 - 1) * reach;
                let d = Math.hypot(u, v) - inner;

                if (square) {
                    const qx = u - inner;
                    const qy = v - inner;
                    d = Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
                }

                const alpha = Math.round(coverage(d, c.softness, pixel) * 255);

                for (let cell = 0; cell < cells; cell++) {
                    const color = c.color.rgb[cell * 2] as number;
                    const o = ((py + 1) * cells * stride + cell * stride + px + 1) * 4;
                    data[o] = color & 255;
                    data[o + 1] = (color >>> 8) & 255;
                    data[o + 2] = (color >>> 16) & 255;
                    data[o + 3] = alpha;
                }
            }
        }

        context.putImageData(image, 0, 0);
        this.#canvas = canvas;
        return canvas;
    }
}

/** Draws a run with the renderer of `g`: in one go when it can, by sprites in Canvas2D, else shape by shape. */
export function drawRun(g: Graphics, run: ParticleRun, steps: Uint8Array, sprites: SpriteDrawer): void {
    const renderer = g.renderer;

    if (renderer.particles) {
        renderer.particles(run);
    } else if (renderer.kind === "2d") {
        sprites.draw(g.context, run, steps);
    } else {
        drawShapes(renderer, run);
    }
}

/** Any other renderer (a future SVG one): circles, squares, round segments and images, one by one. Slow, but right. */
function drawShapes(renderer: Renderer, run: ParticleRun): void {
    if (run.shape === "sprite") {
        drawImages(renderer, run);
        return;
    }

    const base = renderer.alpha;

    for (let i = 0; i < run.count; i++) {
        const color = run.colors[i] as number;
        const css = `rgb(${color & 255} ${(color >>> 8) & 255} ${(color >>> 16) & 255})`;
        const x = run.xs[i] as number;
        const y = run.ys[i] as number;
        const size = run.sizes[i] as number;
        const cos = run.cos[i] as number;
        const sin = run.sin[i] as number;
        const opacity = (color >>> 24) / 255;
        renderer.setAlpha(base * opacity);

        if (run.shape === "spark") {
            const reach = Math.max(0, (run.stretches[i] as number) - size) / 2;
            const dx = cos * reach;
            const dy = sin * reach;
            renderer.setFill(null);
            renderer.setStroke(css);
            renderer.setLineWidth(size);
            renderer.setLineCap("round");
            renderer.line(x - dx, y - dy, x + dx, y + dy);
        } else if (run.shape === "square") {
            renderer.setFill(css);
            renderer.setStroke(null);
            renderer.save();
            renderer.translate(x, y);
            renderer.rotate(Math.atan2(sin, cos));
            renderer.rect(-size / 2, -size / 2, size, size);
            renderer.restore();
        } else {
            renderer.setFill(css);
            renderer.setStroke(null);
            renderer.circle(x, y, size / 2);
        }
    }

    renderer.setAlpha(base);
}

/** The frames of a textured run, one `image()` each, tinted by the color of its particle. */
function drawImages(renderer: Renderer, run: ParticleRun): void {
    const { image, rects, frames } = run;

    if (!image || !rects || !frames) {
        return;
    }

    const base = renderer.alpha;
    const upright = run.upright === true;

    for (let i = 0; i < run.count; i++) {
        const o = (frames[i] as number) * 4;
        const crop = {
            x: rects[o] as number,
            y: rects[o + 1] as number,
            width: rects[o + 2] as number,
            height: rects[o + 3] as number,
        };
        const longest = Math.max(crop.width, crop.height);

        if (!(longest > 0)) {
            continue;
        }

        const scale = (run.sizes[i] as number) / longest;
        const width = crop.width * scale;
        const height = crop.height * scale;
        const color = run.colors[i] as number;
        const tint = new Color((color & 255) / 255, ((color >>> 8) & 255) / 255, ((color >>> 16) & 255) / 255);
        const turn = Math.atan2(run.sin[i] as number, run.cos[i] as number);
        renderer.setAlpha((base * (color >>> 24)) / 255);
        renderer.save();
        renderer.translate(run.xs[i] as number, run.ys[i] as number);
        renderer.rotate(turn);
        renderer.image(image, -width / 2, -height / 2, width, height, upright, crop, tint);
        renderer.restore();
    }

    renderer.setAlpha(base);
}

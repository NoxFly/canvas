/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";
import { warnOnce } from "./paint";
import type { UniformValue } from "./shader";

/**
 * A filter of an object or an effect of the whole screen: both have this shape (types only). The `Effect` of
 * `@noxfly/canvas/webgl` and the effects of `@noxfly/canvas/shaders` satisfy it.
 */
export interface FilterSource {
    /** Stable name: warnings, galleries, saving. `"blur"`, `"shaders/sobel"`. Default: `"effect"`. */
    readonly name?: string;
    /** Turns the filter off without removing it, between two frames. */
    enabled: boolean;
    /**
     * Where it can be used. `"any"` (default): on the whole screen and on an object. `"screen"`: on the whole
     * screen only (vignette, CRT, chromatic aberration: they mean something at the scale of the screen); put on
     * an object, it is skipped with a single warning. `"object"`: on an object only (outline, drop shadow); in
     * `webgl({ effects })`, it is skipped with a warning.
     */
    readonly scope?: "any" | "screen" | "object";
    /** Values of the uniforms, which can change while it runs; the type of each is the one of its first value. */
    readonly uniforms: Record<string, UniformValue>;
    /** Arrays of `vec4` (`uniform vec4 name[n]`). */
    readonly arrays?: Readonly<Record<string, Float32Array>>;

    /**
     * A pure color filter (it only reads its own pixel): writes the matrix of the moment into `out` (4 × 5, row by
     * row, colors not multiplied by their alpha, from 0 to 1, as `feColorMatrix`) and returns `true`. `passes` is
     * then only a fallback, and the filter needs no layer. The alpha row must be `[0, 0, 0, s, 0]` and the color rows
     * must not read the alpha; otherwise return `false` (the filter goes through a layer).
     */
    color?(uniforms: Readonly<Record<string, UniformValue>>, out: Float32Array): boolean;

    /**
     * GLSL ES 3.00 passes, or a function of the context (a blur picks its number of reductions from its radius of
     * the moment; the fragments must stay the same strings, so that the compiled programs are reused).
     */
    readonly passes?: readonly FilterPass[] | ((context: FilterContext) => readonly FilterPass[]);

    /** How far it reaches out of the object, in CSS pixels on the screen (Y down). Absent: 0, it stays inside. */
    margin?(uniforms: Readonly<Record<string, UniformValue>>, context: FilterContext): number | FilterMargin;

    /** What it is with Canvas2D. Absent: the filter is skipped with Canvas2D, with a single warning. */
    readonly canvas2d?: Canvas2dFilter;
}

/** One drawing of the filtered image by a fragment shader. */
export interface FilterPass {
    /**
     * Defines `vec4 effect(vec2 uv)`: the color (multiplied by its alpha) of the pixel at `uv`, from 0 to 1 across
     * the filtered image, `(0, 0)` at its lower-left corner. It reads `uScene` (the result of the previous pass),
     * `uSource` (the image the filter was given), `uTexel` (the size of a pixel of `uScene`, in uv), `uResolution`
     * (the size of the filtered image in device pixels: the layer, or the canvas on the whole screen), `uOrigin`
     * (the lower-left corner of that image in the canvas, in device pixels: `(0, 0)` on the whole screen),
     * `uPixelRatio`, `uTime` and its uniforms.
     */
    readonly fragment: string;
    /** Size of its result, as a share of the filtered image (1: same size, 0.5: half). The last pass is at 1. */
    readonly scale: number;
}

/** Where a filter is applied. */
export interface FilterContext {
    /** Device pixels per CSS pixel. */
    readonly pixelRatio: number;
    /** Whether the Y axis of the space the filter is put in goes up (the direction of the `y` of a shadow). */
    readonly yUp: boolean;
    /** Size of the filtered image, in device pixels. */
    readonly width: number;
    readonly height: number;
}

/** How far a filter reaches out of the object on each side, in CSS pixels on the screen. */
export interface FilterMargin {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
}

/** What a filter is with Canvas2D. */
export interface Canvas2dFilter {
    /** A `ctx.filter` string (`"blur(4px)"`), used when the browser knows it. */
    css?(uniforms: Readonly<Record<string, UniformValue>>, context: FilterContext): string;
    /**
     * Draws the layer `layer` on `target` in the rectangle `x, y, width, height` (device pixels, identity transform,
     * alpha and blend mode of the composition already set). Used without `css`, or when `ctx.filter` is missing.
     */
    draw?(
        target: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
        layer: HTMLCanvasElement | OffscreenCanvas,
        x: number,
        y: number,
        width: number,
        height: number,
        uniforms: Readonly<Record<string, UniformValue>>,
        context: FilterContext,
    ): void;
}

/** The names of `globalCompositeOperation`, with `"normal"` (`source-over`) and `"add"` (`lighter`). */
export type BlendMode = GlobalCompositeOperation | "normal" | "add";

/** The `globalCompositeOperation` of a blend mode: `"normal"` is `source-over`, `"add"` is `lighter`. @internal */
export function compositeOf(mode: BlendMode): GlobalCompositeOperation {
    if (mode === "normal") {
        return "source-over";
    }

    if (mode === "add") {
        return "lighter";
    }

    return mode;
}

/** What `g.filter()` takes: filters, and lists of filters, applied in order. */
export type FilterInput = FilterSource | readonly FilterSource[];

const IDENTITY: readonly number[] = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

/** The color filters do not depend on where they are applied. */
const COLOR_CONTEXT: FilterContext = { pixelRatio: 1, yUp: false, width: 0, height: 0 };

/** Whether a 4 × 5 matrix only scales the alpha, and its colors do not read it: then it needs no layer. */
function isColorOnly(m: Float32Array): boolean {
    return m[3] === 0 && m[8] === 0 && m[13] === 0 && m[15] === 0 && m[16] === 0 && m[17] === 0 && m[19] === 0;
}

/** `after` applied to the result of `before`, into `out` (4 × 5 matrices, row by row; `out` is neither of them). */
function compose(after: Float32Array, before: Float32Array, out: Float32Array): void {
    for (let i = 0; i < 20; i++) {
        const row = i - (i % 5);
        const column = i % 5;
        // the offsets also get the offset of after
        let sum = column === 4 ? (after[row + 4] as number) : 0;

        for (let k = 0; k < 4; k++) {
            sum += (after[row + k] as number) * (before[k * 5 + column] as number);
        }

        out[i] = sum;
    }
}

/** `(r, g, b, a)` through the 4 × 5 matrix `m` (row by row), into `out`, from `at`. @internal */
export function transformColor(
    m: ArrayLike<number>,
    r: number,
    g: number,
    b: number,
    a: number,
    out: { [index: number]: number },
    at = 0,
): void {
    for (let row = 0; row < 4; row++) {
        const i = row * 5;
        out[at + row] =
            (m[i] as number) * r
            + (m[i + 1] as number) * g
            + (m[i + 2] as number) * b
            + (m[i + 3] as number) * a
            + (m[i + 4] as number);
    }
}

/**
 * Filters as a renderer reads them: the color matrix they make together, and the `ctx.filter` string of Canvas2D.
 * Made once by list of filters ({@link filterChain}); each renderer that is given it reads the uniforms again. @internal
 */
export class FilterChain {
    /** The filters, in order; those of the whole screen only are left out. */
    public readonly entries: readonly FilterSource[];
    /** Their color matrix, composed: 4 × 5, row by row, colors not multiplied by their alpha. */
    public readonly matrix: Float32Array = new Float32Array(IDENTITY);
    /** Counts the changes of `matrix`: what a renderer made from it is good until it changes. */
    public version = 0;
    /** The matrix changes nothing: drawn as without filter. */
    public identity = true;
    /** The `ctx.filter` string, or `""` when a filter has none (Canvas2D then filters a copy of an image). */
    public css = "";
    readonly #next = new Float32Array(20);
    readonly #entry = new Float32Array(20);
    readonly #product = new Float32Array(20);

    public constructor(entries: readonly FilterSource[]) {
        this.entries = entries.filter((entry: FilterSource): boolean => {
            const screen = entry.scope === "screen";

            if (screen) {
                const name = entry.name ?? "effect";
                warnOnce(
                    `filter-screen-${name}`,
                    `filters: "${name}" only applies to the whole screen: it is skipped.`,
                );
            }

            return !screen;
        });
        this.refresh();
    }

    /** Reads the uniforms of the filters again; `version` changes when the matrix does. */
    public refresh(): void {
        const next = this.#next;
        const one = this.#entry;
        const css: (string | undefined)[] = [];
        next.set(IDENTITY);

        for (const entry of this.entries) {
            one.set(IDENTITY);

            if (!entry.enabled) {
                continue;
            }

            if (entry.color?.(entry.uniforms, one) !== true || !isColorOnly(one)) {
                const name = entry.name ?? "effect";
                warnOnce(
                    `filter-layer-${name}`,
                    `filters: "${name}" is not a color filter, it is skipped (no layers yet).`,
                );
                continue;
            }

            compose(one, next, this.#product);
            next.set(this.#product);
            css.push(entry.canvas2d?.css?.(entry.uniforms, COLOR_CONTEXT));
        }

        if (next.some((value: number, i: number): boolean => value !== this.matrix[i])) {
            this.matrix.set(next);
            this.version++;
        }

        this.identity = next.every(
            (value: number, i: number): boolean => Math.abs(value - (IDENTITY[i] as number)) < 1e-6,
        );
        this.css = css.includes(undefined) ? "" : css.join(" ");
    }

    /** `color` through the matrix, clamped. */
    public apply(color: Color): Color {
        const out = [0, 0, 0, 0];
        transformColor(this.matrix, color.r, color.g, color.b, color.a, out);
        return new Color(out[0], out[1], out[2], out[3]);
    }
}

/** The chains already made, by the filter or the list they were made from, with the filters they were made of. */
const chains = new WeakMap<object, { sources: readonly FilterSource[]; chain: FilterChain }>();

/**
 * The chain of `filters` (filters, or lists of them), or `null` for none. Made once for the same filter or the same
 * list: what a renderer keeps by chain (a batch, a gradient) is kept from one frame to the next. @internal
 */
export function filterChain(filters: readonly FilterInput[]): FilterChain | null {
    const entries = filters.flat() as FilterSource[];
    const key = filters[0];

    if (key === undefined || entries.length === 0) {
        return null;
    }

    const kept = chains.get(key);
    const same =
        kept !== undefined
        && kept.sources.length === entries.length
        && entries.every((entry: FilterSource, i: number): boolean => kept.sources[i] === entry);

    if (kept && same) {
        return kept.chain;
    }

    const chain = new FilterChain(entries);
    chains.set(key, { sources: entries, chain });
    return chain;
}

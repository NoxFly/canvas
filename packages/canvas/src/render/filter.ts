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

/** A rectangle in the units of the space it is given in: `x`, `y` its lowest corner, as `g.rect()` takes it. */
export interface LayerBounds {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** What `g.layer()` takes besides what it draws. */
export interface LayerOptions {
    /** Filters of the group, applied in order to what it draws as a whole, before those of the state. */
    filter?: FilterInput | readonly FilterInput[] | null;
    /** How the group mixes with what is under it. Default: the blend mode of the state. */
    blend?: BlendMode;
    /** Opacity of the group as a whole, times the one of the state. Default 1. */
    alpha?: number;
    /**
     * A rectangle of the current space that holds what the group draws: its layer is no larger (plus what its
     * filters reach out). Without it, the layer is the whole canvas with Canvas2D, and the rectangle that holds what
     * was drawn with WebGL2.
     */
    bounds?: LayerBounds;
}

/** A rectangle in device pixels, from the top-left of the canvas: `x0 y0` included, `x1 y1` excluded. @internal */
export interface PixelBox {
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
}

/** What a renderer is given to open a layer (`beginLayer`): see {@link LayerOptions}. @internal */
export interface LayerSpec {
    /** The filters of the group; those of the state are added after them by the renderer. */
    readonly filter: FilterChain | null;
    /** `null`: the blend mode of the state. */
    readonly blend: BlendMode | null;
    /** Opacity of the group, times the one of the state. */
    readonly alpha: number;
    /** What the group draws is inside, in device pixels; `null`: not known. */
    readonly bounds: PixelBox | null;
}

/** How many layers and passes a renderer made since the start of its frame (`renderer.stats`). */
export interface RenderStats {
    /** Layers opened: groups, filters that read their neighbours, advanced blend modes on WebGL2. */
    layers: number;
    /** Passes of the filters and of the effects (the composition of a layer included); `drawImage` in Canvas2D. */
    passes: number;
    /** Copies of rectangles of pixels (the backdrop of an advanced blend mode on WebGL2). */
    copies: number;
}

/**
 * A step of a chain from its first filter that needs a layer on: a filter that reads its neighbours, or a color
 * filter after one (its matrix of the moment). @internal
 */
export interface FilterStage {
    readonly source: FilterSource;
    /** 4 × 5, row by row, as `color()` writes it; `null` for a filter that reads its neighbours. */
    readonly matrix: Float32Array | null;
}

const IDENTITY: readonly number[] = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

/** The color filters do not depend on where they are applied. */
const COLOR_CONTEXT: FilterContext = { pixelRatio: 1, yUp: false, width: 0, height: 0 };

/** Whether a 4 × 5 matrix only scales the alpha, and its colors do not read it: then it needs no layer. */
function isColorOnly(m: Float32Array): boolean {
    return m[3] === 0 && m[8] === 0 && m[13] === 0 && m[15] === 0 && m[16] === 0 && m[17] === 0 && m[19] === 0;
}

/** `after` applied to the result of `before`, into `out` (4 × 5 matrices, row by row; `out` is neither of them). @internal */
export function composeMatrices(after: Float32Array, before: Float32Array, out: Float32Array): void {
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

/** The margin of a filter on each side, whatever it gave: a number for all of them, or each side. */
function sidesOf(margin: number | FilterMargin): FilterMargin {
    if (typeof margin === "number") {
        return { left: margin, right: margin, top: margin, bottom: margin };
    }

    return margin;
}

/**
 * Filters as a renderer reads them: the color filters before the first one that needs a layer (`matrix`, the
 * `ctx.filter` string of Canvas2D), then what needs a layer (`stages`). Made once by list of filters
 * ({@link filterChain}); each renderer that is given it reads the uniforms again. @internal
 */
export class FilterChain {
    /** The filters, in order; those of the whole screen only are left out. */
    public readonly entries: readonly FilterSource[];
    /**
     * The color matrix of the color filters before the first stage, composed: 4 × 5, row by row, colors not
     * multiplied by their alpha. The shapes are drawn through it, inside the layer when there is one.
     */
    public readonly matrix: Float32Array = new Float32Array(IDENTITY);
    /** Counts the changes of `matrix`: what a renderer made from it is good until it changes. */
    public version = 0;
    /** The matrix changes nothing: the shapes are drawn as without filter. */
    public identity = true;
    /** The `ctx.filter` string of the matrix, or `""` when a filter has none (Canvas2D then filters a copy of an image). */
    public css = "";
    /** What needs a layer, in order: empty when nothing does (a chain of color filters). */
    public readonly stages: FilterStage[] = [];
    readonly #next = new Float32Array(20);
    readonly #entry = new Float32Array(20);
    readonly #product = new Float32Array(20);
    /** The matrices of the color stages, one per entry, kept from one refresh to the next. */
    readonly #matrices: Float32Array[] = [];
    /** The color filters before the first stage as one stage: a group (`g.layer()`) applies them to its layer. */
    readonly #head: FilterStage;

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
        const head: FilterSource = {
            name: "color",
            enabled: true,
            uniforms: {},
            color: (_uniforms: Readonly<Record<string, UniformValue>>, out: Float32Array): boolean => {
                out.set(this.matrix);
                return true;
            },
            canvas2d: { css: (): string => this.css },
        };
        this.#head = { source: head, matrix: this.matrix };
        this.refresh();
    }

    /**
     * What is applied to a layer when it is put down: the stages, after the color filters before them for a group
     * (its drawings are not drawn through them, unlike those of a layer the filters of the state open).
     */
    public layerStages(group: boolean): readonly FilterStage[] {
        if (!group || this.identity) {
            return this.stages;
        }

        return [this.#head, ...this.stages];
    }

    /** Whether something of the chain needs a layer: a filter that reads its neighbours. */
    public get layered(): boolean {
        return this.stages.length > 0;
    }

    /** Reads the uniforms of the filters again; `version` changes when the matrix does. */
    public refresh(): void {
        const next = this.#next;
        const one = this.#entry;
        const css: (string | undefined)[] = [];
        const stages = this.stages;
        next.set(IDENTITY);
        stages.length = 0;

        this.entries.forEach((entry: FilterSource, index: number): void => {
            if (!entry.enabled) {
                return;
            }

            one.set(IDENTITY);
            const written = entry.color?.(entry.uniforms, one) === true;
            const color = written && isColorOnly(one);

            if (color && stages.length === 0) {
                composeMatrices(one, next, this.#product);
                next.set(this.#product);
                css.push(entry.canvas2d?.css?.(entry.uniforms, COLOR_CONTEXT));
                return;
            }

            if (color) {
                const matrix = this.#matrices[index] ?? new Float32Array(20);
                this.#matrices[index] = matrix;
                matrix.set(one);
                stages.push({ source: entry, matrix });
                return;
            }

            if (entry.passes === undefined && entry.canvas2d === undefined) {
                const name = entry.name ?? "effect";
                warnOnce(`filter-empty-${name}`, `filters: "${name}" has neither passes nor a Canvas2D form: skipped.`);
                return;
            }

            stages.push({ source: entry, matrix: null });
        });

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

    /** How far the stages reach out of what is drawn, in device pixels on the screen (Y down), added up. */
    public margin(context: FilterContext): FilterMargin {
        let left = 0;
        let right = 0;
        let top = 0;
        let bottom = 0;

        for (const { source } of this.stages) {
            const reach = source.margin?.(source.uniforms, context);

            if (reach !== undefined) {
                const sides = sidesOf(reach);
                left += sides.left;
                right += sides.right;
                top += sides.top;
                bottom += sides.bottom;
            }
        }

        const ratio = context.pixelRatio;
        return { left: left * ratio, right: right * ratio, top: top * ratio, bottom: bottom * ratio };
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

/** The filters of `first`, then those of `then`: a layer filtered by its own, then by those of the state. @internal */
export function joinChains(first: FilterChain | null, then: FilterChain | null): FilterChain | null {
    if (first === null || then === null) {
        return first ?? then;
    }

    return filterChain([first.entries, then.entries]);
}

/** Device pixels per CSS pixel of a canvas: 1 when its size on the page is not known (off the page). @internal */
export function pixelRatioOf(canvas: { readonly width: number }): number {
    const css = "clientWidth" in canvas ? (canvas.clientWidth as number) : 0;
    return css > 0 ? canvas.width / css : 1;
}

/**
 * The rectangle of a layer, in device pixels: what is drawn (`bounds`, or the whole canvas), as far as it can show
 * through the filters (what a filter moves right shows from further left: the canvas grown by the margin of the other
 * side), grown by that margin for what they spread. `null` when nothing of it can show. @internal
 */
export function layerBox(
    bounds: PixelBox | null,
    margin: FilterMargin,
    width: number,
    height: number,
): PixelBox | null {
    const left = -margin.right;
    const top = -margin.bottom;
    const right = width + margin.left;
    const bottom = height + margin.top;
    const x0 = Math.max(bounds?.x0 ?? left, left);
    const y0 = Math.max(bounds?.y0 ?? top, top);
    const x1 = Math.min(bounds?.x1 ?? right, right);
    const y1 = Math.min(bounds?.y1 ?? bottom, bottom);

    if (x1 <= x0 || y1 <= y0) {
        return null;
    }

    return {
        x0: Math.floor(Math.max(x0 - margin.left, left)),
        y0: Math.floor(Math.max(y0 - margin.top, top)),
        x1: Math.ceil(Math.min(x1 + margin.right, right)),
        y1: Math.ceil(Math.min(y1 + margin.bottom, bottom)),
    };
}

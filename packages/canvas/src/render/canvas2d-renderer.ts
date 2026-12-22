/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";
import type { Vec2Like } from "../core/geometry/vec-like";
import { type AnyCanvas, type Context2D, create2d } from "./canvas-factory";
import {
    type BlendMode,
    compositeOf,
    type FilterChain,
    type FilterContext,
    type FilterMargin,
    type FilterStage,
    filterChain,
    joinChains,
    type LayerSpec,
    layerBox,
    type PixelBox,
    pixelRatioOf,
    type RenderStats,
} from "./filter";
import { Gradient, Pattern } from "./gradient";
import { MESH_SLOW_TRIANGLES, type MeshData, meshTriangles } from "./mesh";
import { FALLBACK_COLOR, type Paint, warnColor, warnOnce } from "./paint";
import { Path } from "./path";
import { svgPath2D } from "./path2d";
import {
    type ArcMode,
    type ImageCrop,
    type Points,
    type Renderer,
    type RendererFactory,
    type RendererKind,
    ShapeKind,
    type ShapeRun,
    turnsBackwards,
} from "./renderer";
import { Shader } from "./shader";
import { sourceSize } from "./source-size";
import { TintCache } from "./tint";

const TAU: number = Math.PI * 2;
const CACHE_LIMIT = 512;

/**
 * Values kept by `save()` besides the context state: fill on, stroke on, font size, family, style, leading, the
 * filter and its version, the paints of the fill, the stroke and the shadow as they were given (before the filter),
 * and the chain that needs a layer.
 */
const STACK_STRIDE = 12;

/** A layer canvas unused for this many frames is let go. */
const LAYER_FRAMES = 60;
/** The sides of a layer are rounded up to this many pixels: a moving object keeps the same canvas. */
const LAYER_STEP = 8;
const NO_MARGIN: FilterMargin = { left: 0, right: 0, top: 0, bottom: 0 };

/** Context properties that a backing store resize resets, restored right after it. */
const KEPT_PROPS = [
    "fillStyle",
    "strokeStyle",
    "lineWidth",
    "lineCap",
    "lineJoin",
    "miterLimit",
    "lineDashOffset",
    "globalAlpha",
    "globalCompositeOperation",
    "font",
    "textAlign",
    "textBaseline",
    "direction",
    "shadowColor",
    "shadowBlur",
    "shadowOffsetX",
    "shadowOffsetY",
    "imageSmoothingEnabled",
    "imageSmoothingQuality",
] as const;

/** CSS strings already parsed: a sketch usually reuses a handful of them every frame. */
const cssCache = new Map<string, string>();

function cssOf(input: string): string {
    let css = cssCache.get(input);

    if (css === undefined) {
        const color = Color.tryParse(input);

        if (!color) {
            warnColor(JSON.stringify(input));
            return FALLBACK_COLOR;
        }

        if (cssCache.size >= CACHE_LIMIT) {
            cssCache.clear();
        }

        css = color.toCss();
        cssCache.set(input, css);
    }

    return css;
}

function colorCss(color: Color | string): string {
    return typeof color === "string" ? cssOf(color) : color.toCss();
}

/** A native gradient or pattern, and the filter it was made through. */
interface Native {
    readonly chain: FilterChain | null;
    readonly version: number;
    readonly native: CanvasGradient | CanvasPattern;
}

/** A canvas of the pool of the layers. */
interface Pooled {
    readonly canvas: AnyCanvas;
    readonly context: Context2D;
    busy: boolean;
    /** The last frame it was used in. */
    frame: number;
}

/** A layer being drawn into: its canvas, where it goes, and how. */
interface Layer2d {
    readonly pooled: Pooled;
    /** Its top-left corner on the canvas, in device pixels, and its size. */
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    /** Nothing of it can show: it is drawn into, then dropped. */
    readonly empty: boolean;
    readonly chain: FilterChain | null;
    readonly mode: GlobalCompositeOperation;
    readonly alpha: number;
    /** The depth of the state stack it was opened at: a `restore()` under it closes it. */
    readonly depth: number;
    /** Opened by a drawing under filters that read their neighbours, not by `beginLayer()`. */
    readonly implicit: boolean;
    readonly context: FilterContext;
}

/** A tint that changes nothing. */
function isWhite(tint: Color): boolean {
    return tint.r === 1 && tint.g === 1 && tint.b === 1;
}

/** Renders onto a `CanvasRenderingContext2D`: each method is the context call(s) it is named after. */
export class Canvas2dRenderer implements Renderer {
    public readonly kind: RendererKind = "2d";
    public readonly canvas: AnyCanvas;
    public onRestore: (() => void) | null = null;
    /** The context drawn into: the canvas's, or the one of the layer open. */
    #ctx: Context2D;
    readonly #main: Context2D;
    readonly #layers: Layer2d[] = [];
    readonly #pool: Pooled[] = [];
    /** Where the context drawn into is on the canvas: the top-left corner of the layer open, in device pixels. */
    #offsetX = 0;
    #offsetY = 0;
    #frame = 0;
    readonly #stats: RenderStats = { layers: 0, passes: 0, copies: 0 };
    readonly #natives = new WeakMap<Gradient | Pattern, Native>();
    readonly #tints = new TintCache();
    #fill = true;
    #stroke = true;
    #fontSize = 14;
    #fontFamily = "sans-serif";
    #fontStyle = "normal";
    #leading: number | null = null;
    #stack: unknown[] = [];
    /** The color filters of the state, `null` without (or when they change nothing), and the version it was set at. */
    #filter: FilterChain | null = null;
    #filterVersion = 0;
    /** The chain of the state when it needs a layer: what is drawn under it goes into one. */
    #chain: FilterChain | null = null;
    /** The paints as they were given: the styles of the context are made from them again when the filter changes. */
    #fillPaint: Paint = "#ffffff";
    #strokePaint: Paint = "#000000";
    #shadowPaint: Color | string | null = null;
    /** CSS of the color strings through the filter, made for `#filteredBy` at `#filteredAt`. */
    readonly #filtered = new Map<string, string>();
    #filteredBy: FilterChain | null = null;
    #filteredAt = 0;
    /** Whether `ctx.filter` works; `undefined`: not tried yet. */
    #cssFilters: boolean | undefined;

    public constructor(canvas: AnyCanvas) {
        const context = canvas.getContext("2d") as Context2D | null;

        if (!context) {
            throw new Error("Canvas2dRenderer: the 2D context is not available");
        }

        this.canvas = canvas;
        this.#ctx = context;
        this.#main = context;
        context.fillStyle = "#ffffff";
        context.strokeStyle = "#000000";
        context.lineWidth = 1;
        this.#applyFont();
    }

    /** The size of what is drawn into: the canvas, or the layer open. */
    get #width(): number {
        return this.#layers.at(-1)?.width ?? this.canvas.width;
    }

    get #height(): number {
        return this.#layers.at(-1)?.height ?? this.canvas.height;
    }

    // ── surface ──────────────────────────────────────────────────────────

    /** The context drawn into, with the current transform and styles: the canvas's, or the one of the layer open. */
    public get context(): Context2D {
        return this.#ctx;
    }

    /** Layers and passes since the start of the frame. */
    public get stats(): RenderStats {
        return this.#stats;
    }

    public resize(pixelWidth: number, pixelHeight: number): void {
        const ctx = this.#main as unknown as Record<string, unknown>;
        const kept = KEPT_PROPS.map(key => ctx[key]);
        const dash = this.#main.getLineDash();

        // resizing the backing store resets the whole context state
        this.canvas.width = pixelWidth;
        this.canvas.height = pixelHeight;

        KEPT_PROPS.forEach((key, i) => {
            ctx[key] = kept[i];
        });

        this.#main.setLineDash(dash);
    }

    public beginFrame(): boolean {
        this.#frame++;
        this.#stats.layers = 0;
        this.#stats.passes = 0;
        this.#stats.copies = 0;
        return true;
    }

    /** The scene is drawn: the layer of the filters of the state, if open, is put on the canvas. */
    public endScene(): void {
        this.#closeImplicit();
    }

    public endFrame(): void {
        while (this.#layers.length > 0) {
            this.#close();
        }

        // the canvases no layer used for a while are let go
        const frame = this.#frame;

        for (let i = this.#pool.length - 1; i >= 0; i--) {
            const pooled = this.#pool[i] as Pooled;

            if (frame - pooled.frame > LAYER_FRAMES) {
                this.#pool.splice(i, 1);
            }
        }
    }

    public clear(): void {
        this.#closeImplicit();
        const ctx = this.#ctx;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.#width, this.#height);
        ctx.restore();
    }

    public background(paint: Paint): void {
        this.#closeImplicit();
        const ctx = this.#ctx;
        // the background is not filtered
        const filter = this.#filter;
        this.#filter = null;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
        ctx.fillStyle = this.#style(paint);
        ctx.fillRect(0, 0, this.#width, this.#height);
        ctx.restore();
        this.#filter = filter;
    }

    public destroy(): void {
        this.#stack.length = 0;
        this.#layers.length = 0;
        this.#pool.length = 0;
    }

    // ── state stack ──────────────────────────────────────────────────────

    public get depth(): number {
        return this.#stack.length / STACK_STRIDE;
    }

    public save(): void {
        this.#stack.push(this.#fill, this.#stroke, this.#fontSize, this.#fontFamily, this.#fontStyle, this.#leading);
        this.#stack.push(this.#filter, this.#filterVersion, this.#fillPaint, this.#strokePaint, this.#shadowPaint);
        this.#stack.push(this.#chain);
        this.#ctx.save();
    }

    public restore(): void {
        if (this.#stack.length === 0) {
            return;
        }

        // a layer opened at this depth ends here: its context has no state to restore
        while (this.#layers.length > 0 && this.depth <= (this.#layers.at(-1) as Layer2d).depth) {
            this.#close();
        }

        const s = this.#stack;
        this.#chain = s.pop() as FilterChain | null;
        this.#shadowPaint = s.pop() as Color | string | null;
        this.#strokePaint = s.pop() as Paint;
        this.#fillPaint = s.pop() as Paint;
        this.#filterVersion = s.pop() as number;
        this.#filter = s.pop() as FilterChain | null;
        this.#leading = s.pop() as number | null;
        this.#fontStyle = s.pop() as string;
        this.#fontFamily = s.pop() as string;
        this.#fontSize = s.pop() as number;
        this.#stroke = s.pop() as boolean;
        this.#fill = s.pop() as boolean;
        this.#ctx.restore();
    }

    public restoreTo(depth: number): void {
        while (this.depth > depth) {
            this.restore();
        }
    }

    // ── layers ───────────────────────────────────────────────────────────

    public beginLayer(spec: LayerSpec): void {
        this.#closeImplicit();
        const ctx = this.#ctx;
        // the state applies to the group as to any drawing: its filters after the group's, its opacity, its blend mode
        const chain = joinChains(spec.filter, this.#chain ?? this.#filter);
        chain?.refresh();
        const mode = spec.blend === null ? ctx.globalCompositeOperation : compositeOf(spec.blend);
        const alpha = spec.alpha * ctx.globalAlpha;
        this.save();
        this.#open(chain, mode, alpha, spec.bounds, false);
        // inside: opacity 1, normal blend, no shadow nor filter
        const inner = this.#ctx;
        inner.globalAlpha = 1;
        this.#filter = null;
        this.#filterVersion = 0;
        this.#chain = null;
        this.clearShadow();
        inner.fillStyle = this.#style(this.#fillPaint);
        inner.strokeStyle = this.#style(this.#strokePaint);
    }

    public endLayer(): void {
        this.#closeImplicit();
        const top = this.#layers.at(-1);

        if (top === undefined) {
            return;
        }

        this.restoreTo(top.depth);
        // the restore of the save of beginLayer closes the layer first
        this.restore();
    }

    /** Opens a layer for what follows: a canvas of the pool, set as the context drawn into. */
    #open(
        chain: FilterChain | null,
        mode: GlobalCompositeOperation,
        alpha: number,
        bounds: PixelBox | null,
        implicit: boolean,
    ): void {
        const parent = this.#ctx;
        const m = parent.getTransform();
        const { width, height } = this.canvas;
        const yUp = m.a * m.d - m.b * m.c < 0;
        const context = { pixelRatio: pixelRatioOf(this.canvas), yUp, width, height };
        const margin = chain === null ? NO_MARGIN : chain.margin(context);
        const box = layerBox(bounds, margin, width, height);
        const x = box === null ? 0 : box.x0;
        const y = box === null ? 0 : box.y0;
        const layerWidth = box === null ? 1 : Math.ceil((box.x1 - x) / LAYER_STEP) * LAYER_STEP;
        const layerHeight = box === null ? 1 : Math.ceil((box.y1 - y) / LAYER_STEP) * LAYER_STEP;
        const pooled = this.#acquire(layerWidth, layerHeight);
        const inner = pooled.context;
        const kept = parent as unknown as Record<string, unknown>;
        const target = inner as unknown as Record<string, unknown>;
        inner.setTransform(1, 0, 0, 1, 0, 0);
        inner.globalAlpha = 1;
        inner.globalCompositeOperation = "source-over";
        inner.clearRect(0, 0, layerWidth, layerHeight);

        for (const key of KEPT_PROPS) {
            target[key] = kept[key];
        }

        inner.setLineDash(parent.getLineDash());
        inner.globalCompositeOperation = "source-over";
        inner.setTransform(m.a, m.b, m.c, m.d, m.e + this.#offsetX - x, m.f + this.#offsetY - y);
        this.#layers.push({
            pooled,
            x,
            y,
            width: layerWidth,
            height: layerHeight,
            empty: box === null,
            chain,
            mode,
            alpha,
            depth: this.depth,
            implicit,
            context: { ...context, width: layerWidth, height: layerHeight },
        });
        this.#ctx = inner;
        this.#offsetX = x;
        this.#offsetY = y;
        this.#stats.layers++;
    }

    /** Closes the last layer: back to the context under it, onto which the layer is drawn. */
    #close(): void {
        const layer = this.#layers.pop() as Layer2d;
        const inner = this.#ctx;
        const below = this.#layers.at(-1);
        const parent = below === undefined ? this.#main : below.pooled.context;
        this.#offsetX = below === undefined ? 0 : below.x;
        this.#offsetY = below === undefined ? 0 : below.y;

        if (layer.implicit) {
            // the state changed inside it at the same depth: the context under it takes it back
            const kept = inner as unknown as Record<string, unknown>;
            const target = parent as unknown as Record<string, unknown>;

            for (const key of KEPT_PROPS) {
                if (key !== "globalCompositeOperation") {
                    target[key] = kept[key];
                }
            }

            const m = inner.getTransform();
            parent.setLineDash(inner.getLineDash());
            parent.setTransform(m.a, m.b, m.c, m.d, m.e + layer.x - this.#offsetX, m.f + layer.y - this.#offsetY);
        }

        this.#ctx = parent;

        if (!layer.empty) {
            this.#compose(layer);
        }

        layer.pooled.busy = false;
    }

    /** Closes the layer the filters of the state opened, if it is open. */
    #closeImplicit(): void {
        if (this.#layers.at(-1)?.implicit === true) {
            this.#close();
        }
    }

    /** Before a drawing: under filters that read their neighbours, the drawings that follow one another share a layer. */
    #enter(): void {
        const chain = this.#chain;
        const top = this.#layers.at(-1);

        if (top?.implicit === true) {
            if (top.chain === chain) {
                return;
            }

            this.#close();
        }

        if (chain !== null) {
            this.#open(chain, this.#ctx.globalCompositeOperation, 1, null, true);
        }
    }

    /** Draws a closed layer onto the context under it: its filters, its opacity and its blend mode. */
    #compose(layer: Layer2d): void {
        const ctx = this.#ctx;
        const x = layer.x - this.#offsetX;
        const y = layer.y - this.#offsetY;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = layer.alpha;
        ctx.globalCompositeOperation = layer.mode;
        ctx.shadowColor = "rgba(0, 0, 0, 0)";
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        const stages = this.#usable(layer.chain, !layer.implicit);
        const css = stages.map((stage: FilterStage): string | undefined => {
            const text = stage.source.canvas2d?.css?.(stage.source.uniforms, layer.context);
            // "": the filter has no CSS form there
            return text === "" ? undefined : text;
        });
        let image: AnyCanvas = layer.pooled.canvas;
        const { width, height } = layer;

        if (stages.length === 0 || (this.#cssSupported() && !css.includes(undefined))) {
            // one drawing: ctx.filter does the whole chain
            if (stages.length > 0) {
                ctx.filter = css.join(" ");
            }

            ctx.drawImage(image, 0, 0, width, height, x, y, width, height);
            this.#stats.passes++;
            ctx.restore();
            return;
        }

        const scratch: Pooled[] = [];

        stages.forEach((stage: FilterStage, i: number): void => {
            const last = i === stages.length - 1;
            let target = ctx;
            let at = { x, y };

            if (!last) {
                const pooled = this.#acquire(width, height);
                scratch.push(pooled);
                target = pooled.context;
                at = { x: 0, y: 0 };
                target.setTransform(1, 0, 0, 1, 0, 0);
                target.globalAlpha = 1;
                target.globalCompositeOperation = "source-over";
                target.clearRect(0, 0, width, height);
            }

            this.#stage(target, stage, image, at.x, at.y, layer, css[i]);
            image = target.canvas;
            this.#stats.passes++;
        });

        for (const pooled of scratch) {
            pooled.busy = false;
        }

        ctx.restore();
    }

    /** One stage of the filters of a layer: by \`ctx.filter\`, by the drawing of the filter, or a filtered copy. */
    #stage(
        target: Context2D,
        stage: FilterStage,
        image: AnyCanvas,
        x: number,
        y: number,
        layer: Layer2d,
        css: string | undefined,
    ): void {
        const { width, height } = layer;
        const source = stage.source;
        const draw = source.canvas2d?.draw;

        if (css !== undefined && this.#cssSupported()) {
            target.filter = css;
            target.drawImage(image, 0, 0, width, height, x, y, width, height);
            target.filter = "none";
        } else if (draw) {
            draw(target, image, x, y, width, height, source.uniforms, layer.context);
        } else {
            // a color filter without CSS: a filtered copy of the image so far
            const chain = filterChain([source]);
            chain?.refresh();
            const copy = this.#tints.colored(image, undefined, undefined, chain);
            target.drawImage(copy, 0, 0, width, height, x, y, width, height);
        }
    }

    /** The stages of a chain that Canvas2D can do; the others are skipped, with a warning each. */
    #usable(chain: FilterChain | null, group: boolean): FilterStage[] {
        if (chain === null) {
            return [];
        }

        return chain.layerStages(group).filter((stage: FilterStage): boolean => {
            const usable = stage.matrix !== null || stage.source.canvas2d !== undefined;

            if (!usable) {
                const name = stage.source.name ?? "effect";
                warnOnce(`canvas2d-filter-${name}`, `Canvas2D: "${name}" has no Canvas2D form: it is skipped.`);
            }

            return usable;
        });
    }

    /** A canvas of the pool of exactly this size, made when none is free. */
    #acquire(width: number, height: number): Pooled {
        let pooled = this.#pool.find(
            (p: Pooled): boolean => !p.busy && p.canvas.width === width && p.canvas.height === height,
        );

        if (!pooled) {
            const made = create2d(width, height);
            pooled = { canvas: made.canvas, context: made.context, busy: false, frame: 0 };
            this.#pool.push(pooled);
        }

        pooled.busy = true;
        pooled.frame = this.#frame;
        return pooled;
    }

    /** Whether \`ctx.filter\` works: tried once (Safari had none until recently; what it does not know, it does not keep). */
    #cssSupported(): boolean {
        if (this.#cssFilters === undefined) {
            const ctx = this.#main;
            const before = ctx.filter;
            ctx.filter = "grayscale(1)";
            this.#cssFilters = ctx.filter === "grayscale(1)";
            ctx.filter = before;
        }

        return this.#cssFilters;
    }

    // ── transform ────────────────────────────────────────────────────────

    public setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
        this.#ctx.setTransform(a, b, c, d, e - this.#offsetX, f - this.#offsetY);
    }

    public getTransform(): readonly [number, number, number, number, number, number] {
        const m = this.#ctx.getTransform();
        return [m.a, m.b, m.c, m.d, m.e + this.#offsetX, m.f + this.#offsetY];
    }

    public transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
        this.#ctx.transform(a, b, c, d, e, f);
    }

    public translate(x: number, y: number): void {
        this.#ctx.translate(x, y);
    }

    public rotate(angle: number): void {
        this.#ctx.rotate(angle);
    }

    public scale(x: number, y: number): void {
        this.#ctx.scale(x, y);
    }

    public clipRect(x: number, y: number, width: number, height: number): void {
        const ctx = this.#ctx;
        ctx.beginPath();
        ctx.rect(x, y, width, height);
        ctx.clip();
    }

    // ── styles ───────────────────────────────────────────────────────────

    public setFill(paint: Paint | null): void {
        if (paint === null) {
            this.#fill = false;
            return;
        }

        this.#ctx.fillStyle = this.#style(paint);
        this.#fillPaint = paint;
        this.#fill = true;
    }

    public setStroke(paint: Paint | null): void {
        if (paint === null) {
            this.#stroke = false;
            return;
        }

        this.#ctx.strokeStyle = this.#style(paint);
        this.#strokePaint = paint;
        this.#stroke = true;
    }

    public setLineWidth(width: number): void {
        this.#ctx.lineWidth = width;
    }

    public setLineCap(cap: CanvasLineCap): void {
        this.#ctx.lineCap = cap;
    }

    public setLineJoin(join: CanvasLineJoin): void {
        this.#ctx.lineJoin = join;
    }

    public setLineDash(segments: readonly number[], offset: number): void {
        this.#ctx.setLineDash(segments as number[]);
        this.#ctx.lineDashOffset = offset;
    }

    public get alpha(): number {
        return this.#ctx.globalAlpha;
    }

    public setAlpha(alpha: number): void {
        this.#ctx.globalAlpha = alpha;
    }

    public setBlendMode(mode: BlendMode): void {
        const operation = compositeOf(mode);
        const top = this.#layers.at(-1);

        if (top?.implicit === true) {
            // the layer of the filters is drawn normally inside, and blended as a whole
            if (operation === top.mode) {
                return;
            }

            this.#close();
        }

        this.#ctx.globalCompositeOperation = operation;
    }

    public setFilter(chain: FilterChain | null): void {
        chain?.refresh();
        const active = chain === null || chain.identity ? null : chain;
        const version = active === null ? 0 : active.version;
        const layered = chain?.layered ? chain : null;

        if (layered !== this.#chain) {
            this.#closeImplicit();
            this.#chain = layered;
        }

        if (active === this.#filter && version === this.#filterVersion) {
            return;
        }

        this.#filter = active;
        this.#filterVersion = version;
        // the colors of the state are made again through the new filter
        const ctx = this.#ctx;
        ctx.fillStyle = this.#style(this.#fillPaint);
        ctx.strokeStyle = this.#style(this.#strokePaint);

        if (this.#shadowPaint !== null) {
            ctx.shadowColor = this.#colorCss(this.#shadowPaint);
        }
    }

    public setShadow(color: Color | string, blur: number, offsetX: number, offsetY: number): void {
        const ctx = this.#ctx;
        this.#shadowPaint = color;
        ctx.shadowColor = this.#colorCss(color);
        ctx.shadowBlur = blur;
        ctx.shadowOffsetX = offsetX;
        ctx.shadowOffsetY = offsetY;
    }

    public clearShadow(): void {
        const ctx = this.#ctx;
        this.#shadowPaint = null;
        ctx.shadowColor = "rgba(0, 0, 0, 0)";
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
    }

    public setSmoothing(enabled: boolean): void {
        this.#ctx.imageSmoothingEnabled = enabled;
    }

    public setFontSize(size: number): void {
        this.#fontSize = size;
        this.#applyFont();
    }

    public setFontFamily(family: string): void {
        this.#fontFamily = family;
        this.#applyFont();
    }

    public setFontStyle(style: string): void {
        this.#fontStyle = style;
        this.#applyFont();
    }

    public setTextAlign(horizontal: CanvasTextAlign, vertical?: CanvasTextBaseline): void {
        this.#ctx.textAlign = horizontal;

        if (vertical) {
            this.#ctx.textBaseline = vertical;
        }
    }

    public setLeading(leading: number | null): void {
        this.#leading = leading;
    }

    // ── shapes ───────────────────────────────────────────────────────────

    public point(x: number, y: number): void {
        this.#enter();

        if (!this.#stroke) {
            return;
        }

        const ctx = this.#ctx;
        const fill = ctx.fillStyle;
        ctx.fillStyle = ctx.strokeStyle;
        ctx.beginPath();
        ctx.arc(x, y, ctx.lineWidth / 2, 0, TAU);
        ctx.fill();
        ctx.fillStyle = fill;
    }

    public line(x1: number, y1: number, x2: number, y2: number): void {
        this.#enter();

        if (!this.#stroke) {
            return;
        }

        const ctx = this.#ctx;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
    }

    public rect(x: number, y: number, width: number, height: number, radii?: number | readonly number[]): void {
        this.#enter();
        const ctx = this.#ctx;
        ctx.beginPath();

        if (radii === undefined) {
            ctx.rect(x, y, width, height);
        } else {
            ctx.roundRect(x, y, width, height, radii as number | number[]);
        }

        this.#paint();
    }

    public circle(x: number, y: number, radius: number): void {
        this.#enter();
        const ctx = this.#ctx;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, TAU);
        this.#paint();
    }

    public ellipse(x: number, y: number, radiusX: number, radiusY: number, rotation: number): void {
        this.#enter();
        const ctx = this.#ctx;
        ctx.beginPath();
        ctx.ellipse(x, y, radiusX, radiusY, rotation, 0, TAU);
        this.#paint();
    }

    public arc(x: number, y: number, radius: number, start: number, end: number, mode: ArcMode): void {
        this.#enter();
        const ctx = this.#ctx;
        ctx.beginPath();

        if (mode === "pie") {
            ctx.moveTo(x, y);
        }

        ctx.arc(x, y, radius, start, end);

        if (mode !== "open") {
            ctx.closePath();
        }

        this.#paint();
    }

    public triangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void {
        this.#enter();
        const ctx = this.#ctx;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.lineTo(x3, y3);
        ctx.closePath();
        this.#paint();
    }

    public polygon(points: Points): void {
        this.#enter();

        if (this.#trace(points, true)) {
            this.#paint();
        }
    }

    public polyline(points: Points): void {
        this.#enter();

        if (this.#trace(points, false) && this.#stroke) {
            this.#ctx.stroke();
        }
    }

    public path(path: string | Path | Path2D): void {
        this.#enter();
        let p: Path2D;

        if (typeof path === "string") {
            p = svgPath2D(path);
        } else if (path instanceof Path) {
            p = path.toPath2D();
        } else {
            p = path;
        }

        if (this.#fill) {
            this.#ctx.fill(p);
        }

        if (this.#stroke) {
            this.#ctx.stroke(p);
        }
    }

    /**
     * One path, one fill, one stroke for consecutive entities with the same style. In a batch, strokes
     * go over all the fills.
     */
    public shapes(run: ShapeRun): void {
        this.#enter();
        const ctx = this.#ctx;
        const { entities, xs, ys, angles, baseAlpha, shapes: s } = run;
        let open = false;
        let fill: Paint | undefined;
        let stroke: Paint | undefined;
        let lineWidth = 1;
        let opacity = 1;

        const flush = (): void => {
            if (!open) {
                return;
            }

            open = false;
            ctx.globalAlpha = baseAlpha * opacity;

            if (fill !== undefined) {
                ctx.fillStyle = this.#style(fill);
                ctx.fill();
            }

            if (stroke !== undefined) {
                ctx.lineWidth = lineWidth;
                ctx.strokeStyle = this.#style(stroke);
                ctx.stroke();
            }
        };

        for (let k = run.start; k < run.end; k++) {
            const e = entities[k] as number;
            const x = xs[k] as number;
            const y = ys[k] as number;
            const angle = angles[k] as number;
            const kind = s.kind[e] as number;
            const f = s.fill[e];
            const st = s.stroke[e];

            if (kind === ShapeKind.None || (f === undefined && st === undefined)) {
                continue;
            }

            const w = s.lineWidth[e] as number;
            const a = s.alpha[e] as number;

            if (open && (f !== fill || st !== stroke || a !== opacity || (st !== undefined && w !== lineWidth))) {
                flush();
            }

            if (!open) {
                open = true;
                fill = f;
                stroke = st;
                lineWidth = w;
                opacity = a;
                ctx.beginPath();
            }

            if (kind === ShapeKind.Circle) {
                const r = s.radius[e] as number;
                ctx.moveTo(x + r, y);
                ctx.arc(x, y, r, 0, TAU);
            } else if (kind === ShapeKind.Rect) {
                const hw = (s.width[e] as number) / 2;
                const hh = (s.height[e] as number) / 2;

                if (angle === 0) {
                    ctx.rect(x - hw, y - hh, hw * 2, hh * 2);
                } else {
                    const c = Math.cos(angle);
                    const sn = Math.sin(angle);
                    // corners in the entity's space, rotated then moved to its position
                    const bottomLeftX = x + -hw * c - -hh * sn;
                    const bottomLeftY = y + -hw * sn + -hh * c;
                    const bottomRightX = x + hw * c - -hh * sn;
                    const bottomRightY = y + hw * sn + -hh * c;
                    const topRightX = x + hw * c - hh * sn;
                    const topRightY = y + hw * sn + hh * c;
                    const topLeftX = x + -hw * c - hh * sn;
                    const topLeftY = y + -hw * sn + hh * c;
                    ctx.moveTo(bottomLeftX, bottomLeftY);
                    ctx.lineTo(bottomRightX, bottomRightY);
                    ctx.lineTo(topRightX, topRightY);
                    ctx.lineTo(topLeftX, topLeftY);
                    ctx.closePath();
                }
            } else if (kind === ShapeKind.Polygon) {
                const points = s.points[e];

                if (points && points.length >= 4) {
                    const c = Math.cos(angle);
                    const sn = Math.sin(angle);
                    // the shapes of a batch share one path filled by the nonzero rule: each one turns the way arcs
                    // and rectangles do, or where it overlaps them the winding cancels out and a hole shows
                    const backwards = turnsBackwards(points);
                    const last = points.length - 2;

                    for (let p = 0; p < points.length; p += 2) {
                        const at = backwards ? last - p : p;
                        const px = points[at] as number;
                        const py = points[at + 1] as number;
                        const wx = x + px * c - py * sn;
                        const wy = y + px * sn + py * c;

                        if (p === 0) {
                            ctx.moveTo(wx, wy);
                        } else {
                            ctx.lineTo(wx, wy);
                        }
                    }

                    ctx.closePath();
                }
            }
        }

        flush();
    }

    // ── text, images, pixels ─────────────────────────────────────────────

    public text(value: string, x: number, y: number, upright: boolean): void {
        this.#enter();

        if (this.#fill) {
            this.#lines(value, x, y, upright, true);
        }
    }

    public strokeText(value: string, x: number, y: number, upright: boolean): void {
        this.#enter();

        if (this.#stroke) {
            this.#lines(value, x, y, upright, false);
        }
    }

    /** Fills or strokes each line of `value`, upright around (x, y) when asked. */
    #lines(value: string, x: number, y: number, upright: boolean, fill: boolean): void {
        const ctx = this.#ctx;

        if (upright) {
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(1, -1);
            x = 0;
            y = 0;
        }

        // a single line, the usual case, needs no array
        const lines = value.includes("\n") ? value.split("\n") : null;
        const count = lines ? lines.length : 1;
        const leading = this.#leading ?? this.#fontSize * 1.2;

        for (let i = 0; i < count; i++) {
            const line = lines ? (lines[i] as string) : value;
            const lineY = y + i * leading;

            if (fill) {
                ctx.fillText(line, x, lineY);
            } else {
                ctx.strokeText(line, x, lineY);
            }
        }

        if (upright) {
            ctx.restore();
        }
    }

    public measureText(value: string): TextMetrics {
        return this.#ctx.measureText(value);
    }

    public image(
        source: CanvasImageSource,
        x: number,
        y: number,
        width: number,
        height: number,
        upright: boolean,
        crop?: ImageCrop,
        tint?: Color,
    ): void {
        this.#enter();
        const ctx = this.#ctx;
        const dx = upright ? 0 : x;
        const dy = upright ? 0 : y;
        const tinted = tint !== undefined && !isWhite(tint);
        const css = this.#cssFilter();
        // without ctx.filter, the filter is applied to a copy of the picture
        const copied = this.#filter !== null && css === "";
        const filterBefore = css === "" ? "" : ctx.filter;

        if (upright) {
            ctx.save();
            ctx.translate(x, y + height);
            ctx.scale(1, -1);
        }

        if (css !== "") {
            ctx.filter = css;
        }

        if (tinted || copied) {
            const copy = this.#tints.colored(source, crop, tinted ? tint : undefined, copied ? this.#filter : null);
            const alpha = ctx.globalAlpha;
            ctx.globalAlpha = tinted ? alpha * tint.a : alpha;
            ctx.drawImage(copy as CanvasImageSource, dx, dy, width, height);
            ctx.globalAlpha = alpha;
        } else if (crop) {
            ctx.drawImage(source, crop.x, crop.y, crop.width, crop.height, dx, dy, width, height);
        } else {
            ctx.drawImage(source, dx, dy, width, height);
        }

        if (css !== "") {
            ctx.filter = filterBefore;
        }

        if (upright) {
            ctx.restore();
        }
    }

    /** The `ctx.filter` string of the filter of the state, for a picture; `""` without, or when it is not usable. */
    #cssFilter(): string {
        const chain = this.#filter;

        if (chain === null || chain.css === "") {
            return "";
        }

        return this.#cssSupported() ? chain.css : "";
    }

    public mesh(mesh: MeshData, image?: CanvasImageSource): void {
        this.#enter();
        const triangles = meshTriangles(mesh, image !== undefined);

        if (triangles === 0) {
            return;
        }

        if (triangles > MESH_SLOW_TRIANGLES) {
            warnOnce(
                "canvas2d-mesh-slow",
                `Canvas2D: a mesh of ${triangles} triangles is slow (each one is clipped and drawn alone). Use the WebGL renderer, or fewer triangles.`,
            );
        }

        if (image) {
            this.#texturedMesh(mesh, triangles, image);
            return;
        }

        const ctx = this.#ctx;

        if (mesh.colors) {
            this.#coloredMesh(mesh, triangles);
        } else if (this.#fill) {
            ctx.beginPath();

            for (let t = 0; t < triangles; t++) {
                this.#triangleOf(mesh, t, true);
            }

            ctx.fill();
        }
    }

    /** Adds the triangle `t` of the mesh to the path; `upright` turns it the same way as the others, so that they never cancel each other. */
    #triangleOf(mesh: MeshData, t: number, upright: boolean): void {
        const ctx = this.#ctx;
        const v = mesh.vertices;
        const i = mesh.indices;
        let a = i ? (i[t * 3] as number) : t * 3;
        let b = i ? (i[t * 3 + 1] as number) : t * 3 + 1;
        const c = i ? (i[t * 3 + 2] as number) : t * 3 + 2;
        const x0 = v[a * 2] as number;
        const y0 = v[a * 2 + 1] as number;

        if (upright) {
            const area =
                ((v[b * 2] as number) - x0) * ((v[c * 2 + 1] as number) - y0)
                - ((v[c * 2] as number) - x0) * ((v[b * 2 + 1] as number) - y0);

            if (area < 0) {
                const swap = a;
                a = b;
                b = swap;
            }
        }

        ctx.moveTo(v[a * 2] as number, v[a * 2 + 1] as number);
        ctx.lineTo(v[b * 2] as number, v[b * 2 + 1] as number);
        ctx.lineTo(v[c * 2] as number, v[c * 2 + 1] as number);
        ctx.closePath();
    }

    #coloredMesh(mesh: MeshData, triangles: number): void {
        const ctx = this.#ctx;
        const colors = mesh.colors as ArrayLike<number>;
        const indices = mesh.indices;
        const before = ctx.fillStyle;

        for (let t = 0; t < triangles; t++) {
            let r = 0;
            let g = 0;
            let b = 0;
            let a = 0;

            for (let k = 0; k < 3; k++) {
                const vertex = indices ? (indices[t * 3 + k] as number) : t * 3 + k;
                r += colors[vertex * 4] as number;
                g += colors[vertex * 4 + 1] as number;
                b += colors[vertex * 4 + 2] as number;
                a += colors[vertex * 4 + 3] as number;
            }

            const css = `rgba(${Math.round(r / 3)}, ${Math.round(g / 3)}, ${Math.round(b / 3)}, ${a / 765})`;
            ctx.fillStyle = this.#filter === null ? css : this.#colorCss(css);
            ctx.beginPath();
            this.#triangleOf(mesh, t, true);
            ctx.fill();
        }

        ctx.fillStyle = before;
    }

    /** Each triangle shows the part of the image its uvs point at: the picture is drawn through the affine map that sends them onto the corners, inside a clip. */
    #texturedMesh(mesh: MeshData, triangles: number, image: CanvasImageSource): void {
        const [width, height] = sourceSize(image);

        if (width === 0 || height === 0) {
            return;
        }

        if (mesh.colors) {
            warnOnce("canvas2d-mesh-colors", "Canvas2D: the colors of the vertices do not tint a textured mesh.");
        }

        const ctx = this.#ctx;
        const css = this.#cssFilter();
        const filterBefore = css === "" ? "" : ctx.filter;
        let picture = image;

        if (css !== "") {
            ctx.filter = css;
        } else if (this.#filter !== null) {
            picture = this.#tints.colored(image, undefined, undefined, this.#filter) as CanvasImageSource;
        }

        const v = mesh.vertices;
        const uvs = mesh.uvs as ArrayLike<number>;
        const indices = mesh.indices;
        const m = ctx.getTransform();
        const scale = Math.max(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d), 1e-9);
        // the clip is a little wider than the triangle: antialiasing would leave hairlines between neighbors
        const pad = 0.5 / scale;

        for (let t = 0; t < triangles; t++) {
            const a = indices ? (indices[t * 3] as number) : t * 3;
            const b = indices ? (indices[t * 3 + 1] as number) : t * 3 + 1;
            const c = indices ? (indices[t * 3 + 2] as number) : t * 3 + 2;
            const x0 = v[a * 2] as number;
            const y0 = v[a * 2 + 1] as number;
            const x1 = v[b * 2] as number;
            const y1 = v[b * 2 + 1] as number;
            const x2 = v[c * 2] as number;
            const y2 = v[c * 2 + 1] as number;
            const s0 = (uvs[a * 2] as number) * width;
            const t0 = (uvs[a * 2 + 1] as number) * height;
            const s1 = (uvs[b * 2] as number) * width;
            const t1 = (uvs[b * 2 + 1] as number) * height;
            const s2 = (uvs[c * 2] as number) * width;
            const t2 = (uvs[c * 2 + 1] as number) * height;
            const det = (s1 - s0) * (t2 - t0) - (s2 - s0) * (t1 - t0);

            if (Math.abs(det) < 1e-9) {
                continue;
            }

            const ma = ((x1 - x0) * (t2 - t0) - (x2 - x0) * (t1 - t0)) / det;
            const mc = ((x2 - x0) * (s1 - s0) - (x1 - x0) * (s2 - s0)) / det;
            const mb = ((y1 - y0) * (t2 - t0) - (y2 - y0) * (t1 - t0)) / det;
            const md = ((y2 - y0) * (s1 - s0) - (y1 - y0) * (s2 - s0)) / det;
            const cx = (x0 + x1 + x2) / 3;
            const cy = (y0 + y1 + y2) / 3;

            ctx.save();
            ctx.beginPath();
            ctx.moveTo(...grow(x0, y0, cx, cy, pad));
            ctx.lineTo(...grow(x1, y1, cx, cy, pad));
            ctx.lineTo(...grow(x2, y2, cx, cy, pad));
            ctx.closePath();
            ctx.clip();
            ctx.transform(ma, mb, mc, md, x0 - ma * s0 - mc * t0, y0 - mb * s0 - md * t0);
            ctx.drawImage(picture, 0, 0);
            ctx.restore();
        }

        if (css !== "") {
            ctx.filter = filterBefore;
        }
    }

    public loadPixels(): ImageData {
        this.#closeImplicit();
        return this.#main.getImageData(0, 0, this.canvas.width, this.canvas.height);
    }

    public updatePixels(pixels: ImageData, x: number, y: number): void {
        this.#closeImplicit();
        this.#ctx.putImageData(pixels, x - this.#offsetX, y - this.#offsetY);
    }

    public createImageData(width: number, height: number): ImageData {
        return this.#ctx.createImageData(width, height);
    }

    // ── internals ────────────────────────────────────────────────────────

    #paint(): void {
        if (this.#fill) {
            this.#ctx.fill();
        }

        if (this.#stroke) {
            this.#ctx.stroke();
        }
    }

    #trace(points: Points, close: boolean): boolean {
        const ctx = this.#ctx;
        const n = points.length;
        ctx.beginPath();

        if (n === 0) {
            return false;
        }

        if (typeof points[0] === "number") {
            const flat = points as ArrayLike<number>;
            ctx.moveTo(flat[0] as number, flat[1] as number);

            for (let i = 2; i < n; i += 2) {
                ctx.lineTo(flat[i] as number, flat[i + 1] as number);
            }
        } else {
            const list = points as readonly Vec2Like[];
            const first = list[0] as Vec2Like;
            ctx.moveTo(first.x, first.y);

            for (let i = 1; i < n; i++) {
                const p = list[i] as Vec2Like;
                ctx.lineTo(p.x, p.y);
            }
        }

        if (close) {
            ctx.closePath();
        }

        return true;
    }

    /** The CSS of a color, through the filter of the state. */
    #colorCss(color: Color | string): string {
        const chain = this.#filter;

        if (chain === null) {
            return colorCss(color);
        }

        if (color instanceof Color) {
            return chain.apply(color).toCss();
        }

        if (this.#filteredBy !== chain || this.#filteredAt !== chain.version) {
            this.#filtered.clear();
            this.#filteredBy = chain;
            this.#filteredAt = chain.version;
        }

        let css = this.#filtered.get(color);

        if (css === undefined) {
            const parsed = Color.tryParse(color);
            css = parsed ? chain.apply(parsed).toCss() : cssOf(color);

            if (this.#filtered.size >= CACHE_LIMIT) {
                this.#filtered.clear();
            }

            this.#filtered.set(color, css);
        }

        return css;
    }

    /** The canvas style of a paint, through the filter of the state: a gradient or pattern is created once, then reused. */
    #style(paint: Paint): string | CanvasGradient | CanvasPattern {
        if (paint instanceof Color || typeof paint === "string") {
            return this.#colorCss(paint);
        }

        if (paint instanceof Gradient || paint instanceof Pattern) {
            return this.#native(paint);
        }

        if (paint instanceof Shader) {
            // only the WebGL renderer runs a shader
            return this.#colorCss(paint.fallback);
        }

        warnOnce("unknown-paint", `unusable paint ${String(paint)}: black is used instead.`);
        return FALLBACK_COLOR;
    }

    /** The native style of a gradient or a pattern, made once for the filter of the state. */
    #native(paint: Gradient | Pattern): CanvasGradient | CanvasPattern | string {
        const chain = this.#filter;
        const version = chain === null ? 0 : chain.version;
        const kept = this.#natives.get(paint);

        if (kept && kept.chain === chain && kept.version === version) {
            return kept.native;
        }

        const native = paint instanceof Gradient ? this.#gradient(paint) : this.#pattern(paint);

        if (typeof native !== "string") {
            this.#natives.set(paint, { chain, version, native });
        }

        return native;
    }

    /** A native gradient, its stops through the filter of the state. */
    #gradient(gradient: Gradient): CanvasGradient {
        let native: CanvasGradient;
        const c = gradient.coords as [number, number, number, number, number, number];

        if (gradient.type === "linear") {
            native = this.#ctx.createLinearGradient(c[0], c[1], c[2], c[3]);
        } else if (gradient.type === "radial") {
            native = this.#ctx.createRadialGradient(c[0], c[1], c[2], c[3], c[4], c[5]);
        } else {
            native = this.#ctx.createConicGradient(c[0], c[1], c[2]);
        }

        for (const [offset, color] of gradient.stops) {
            native.addColorStop(offset, this.#colorCss(color));
        }

        return native;
    }

    /** A native pattern; through a filter, of a filtered copy of its picture (`ctx.filter` would filter the shape). */
    #pattern(pattern: Pattern): CanvasPattern | string {
        const chain = this.#filter;
        const source = chain
            ? (this.#tints.colored(pattern.source, undefined, undefined, chain) as CanvasImageSource)
            : pattern.source;
        const native = this.#ctx.createPattern(source, pattern.repetition);

        if (!native) {
            warnOnce("pattern-source", "a Pattern could not be created from its source: black is used instead.");
            return FALLBACK_COLOR;
        }

        return native;
    }

    #applyFont(): void {
        this.#ctx.font = `${this.#fontStyle} ${this.#fontSize}px ${this.#fontFamily}`;
    }
}

/** The default renderer: a `CanvasRenderingContext2D`. */
/** The point (x, y) pushed `by` away from (cx, cy). */
function grow(x: number, y: number, cx: number, cy: number, by: number): [number, number] {
    const dx = x - cx;
    const dy = y - cy;
    const length = Math.hypot(dx, dy);
    return length < 1e-12 ? [x, y] : [x + (dx / length) * by, y + (dy / length) * by];
}

export function canvas2d(): RendererFactory {
    return (canvas: AnyCanvas): Renderer => new Canvas2dRenderer(canvas);
}

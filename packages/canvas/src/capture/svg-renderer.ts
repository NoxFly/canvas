/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import { Color, Gradient, Path, Pattern, Shader } from "../index";
import { type AnyCanvas, createCanvas, measureContext } from "../render/canvas-factory";
import { type BlendMode, compositeOf, type FilterChain } from "../render/filter";
import type { MeshData } from "../render/mesh";
import { type Paint, warnOnce } from "../render/paint";
import {
    type ArcMode,
    type ImageCrop,
    type Points,
    type Renderer,
    type RendererKind,
    ShapeKind,
    type ShapeRun,
    turnsBackwards,
} from "../render/renderer";
import { sourceSize } from "../render/source-size";

const TAU: number = Math.PI * 2;
/** Tile side of a pattern that does not repeat along an axis: one tile covers any drawing. */
const NO_REPEAT = 1e6;

type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** Settings of {@link SvgRenderer}. */
export interface SvgRendererOptions {
    /**
     * Put before every `id` of the document (gradients, clips, images): two SVG documents inlined in one page must not
     * share ids. Default: `"s1-"`, `"s2-"`… one per renderer.
     */
    idPrefix?: string;
    /** A color painted under everything (the sketch's own background, or a transparent one). */
    background?: Color | string | null;
}

/** The drawing state that `save()` keeps. */
interface SvgState {
    transform: Matrix;
    fill: Paint | null;
    stroke: Paint | null;
    lineWidth: number;
    lineCap: CanvasLineCap;
    lineJoin: CanvasLineJoin;
    dash: readonly number[];
    dashOffset: number;
    alpha: number;
    blend: string | null;
    shadow: { color: Color; blur: number; x: number; y: number } | null;
    /** The color filters, `null` without (or when they change nothing). */
    filter: FilterChain | null;
    smoothing: boolean;
    fontSize: number;
    fontFamily: string;
    fontStyle: string;
    align: CanvasTextAlign;
    baseline: CanvasTextBaseline;
    leading: number | null;
    /** Id of the clip path, or null. */
    clip: string | null;
}

/** An image of the document, written once in `<defs>`. */
interface SvgImage {
    readonly id: string;
    readonly width: number;
    readonly height: number;
}

/** `mix-blend-mode` values: a blend mode of the canvas with the same name, `lighter` aside. */
const BLEND_MODES = new Set([
    "multiply",
    "screen",
    "overlay",
    "darken",
    "lighten",
    "color-dodge",
    "color-burn",
    "hard-light",
    "soft-light",
    "difference",
    "exclusion",
    "hue",
    "saturation",
    "color",
    "luminosity",
]);

const ANCHORS: Partial<Record<CanvasTextAlign, string>> = { center: "middle", right: "end", end: "end" };

const BASELINES: Partial<Record<CanvasTextBaseline, string>> = {
    top: "text-before-edge",
    hanging: "hanging",
    middle: "central",
    bottom: "text-after-edge",
    ideographic: "ideographic",
};

let instances = 0;

/** A coordinate, to the hundredth. */
function num(value: number): string {
    const rounded = Math.round(value * 100) / 100;
    return String(rounded + 0);
}

/** A factor of a matrix: a rounding to the hundredth would turn a rotation of 1° into 0°. */
function factor(value: number): string {
    const rounded = Math.round(value * 1e5) / 1e5;
    return String(rounded + 0);
}

/** Escapes a text or an attribute value. */
function escapeXml(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** `m × n`: `n` applied first, as `CanvasRenderingContext2D.transform` composes. */
function multiply(m: Matrix, a: number, b: number, c: number, d: number, e: number, f: number): Matrix {
    return [
        m[0] * a + m[2] * b,
        m[1] * a + m[3] * b,
        m[0] * c + m[2] * d,
        m[1] * c + m[3] * d,
        m[0] * e + m[2] * f + m[4],
        m[1] * e + m[3] * f + m[5],
    ];
}

function transformAttr(m: Matrix): string {
    const [a, b, c, d, e, f] = m;

    if (a === 1 && b === 0 && c === 0 && d === 1 && e === 0 && f === 0) {
        return "";
    }

    return ` transform="matrix(${factor(a)} ${factor(b)} ${factor(c)} ${factor(d)} ${num(e)} ${num(f)})"`;
}

/** `M … A …`: the arc of `CanvasRenderingContext2D.arc` (clockwise from `start`), two halves for a whole circle. */
function arcPath(x: number, y: number, radius: number, start: number, end: number, mode: ArcMode): string {
    let sweep = end - start;
    const whole = sweep >= TAU;

    if (!whole) {
        sweep = ((sweep % TAU) + TAU) % TAU;
    }

    const sx = x + Math.cos(start) * radius;
    const sy = y + Math.sin(start) * radius;
    const r = num(radius);
    let d = mode === "pie" ? `M${num(x)} ${num(y)}L${num(sx)} ${num(sy)}` : `M${num(sx)} ${num(sy)}`;

    if (whole) {
        const mx = x - Math.cos(start) * radius;
        const my = y - Math.sin(start) * radius;
        d += `A${r} ${r} 0 1 1 ${num(mx)} ${num(my)}A${r} ${r} 0 1 1 ${num(sx)} ${num(sy)}`;
    } else if (sweep > 0) {
        const ex = x + Math.cos(start + sweep) * radius;
        const ey = y + Math.sin(start + sweep) * radius;
        const large = sweep > Math.PI ? 1 : 0;
        d += `A${r} ${r} 0 ${large} 1 ${num(ex)} ${num(ey)}`;
    }

    if (mode !== "open") {
        d += "Z";
    }

    return d;
}

/** The radii of `roundRect` (top-left, top-right, bottom-right, bottom-left), scaled down when they overlap. */
function cornerRadii(width: number, height: number, radii: readonly number[]): [number, number, number, number] {
    const [first = 0, second = first, third = first, fourth = second] = radii.map(r => Math.max(0, r));
    const corners: [number, number, number, number] =
        radii.length === 3 ? [first, second, third, second] : [first, second, third, fourth];
    const [tl, tr, br, bl] = corners;
    const scale = Math.min(
        1,
        width / (tl + tr || 1),
        width / (bl + br || 1),
        height / (tl + bl || 1),
        height / (tr + br || 1),
    );
    return [tl * scale, tr * scale, br * scale, bl * scale];
}

/** The points of a polygon or polyline as `x,y x,y`. */
function pointList(points: Points): string {
    const parts: string[] = [];

    if (typeof points[0] === "number") {
        const flat = points as ArrayLike<number>;

        for (let i = 0; i + 1 < flat.length; i += 2) {
            parts.push(`${num(flat[i] as number)},${num(flat[i + 1] as number)}`);
        }
    } else {
        for (const p of points as readonly Vec2Like[]) {
            parts.push(`${num(p.x)},${num(p.y)}`);
        }
    }

    return parts.join(" ");
}

/**
 * Renders into an SVG document, as `Canvas2dRenderer` renders onto a canvas: `sketch.renderTo(new SvgRenderer())`,
 * then `toString()`. Vector shapes, paths, gradients, patterns, text, images (embedded once as `data:` PNG), clips,
 * opacity, blend modes and shadows. A shader paints its `fallback` color; a conic gradient, a native `Path2D`, a
 * textured mesh and the pixels (`loadPixels`) are left out, with one warning each. Coordinates are in the pixels
 * given to `resize()` (CSS pixels from `capture().svg()`), rounded to the hundredth.
 */
export class SvgRenderer implements Renderer {
    public readonly kind: RendererKind = "svg";
    public onRestore: (() => void) | null = null;
    readonly #prefix: string;
    readonly #background: string;
    #width = 1;
    #height = 1;
    #state: SvgState = {
        transform: [...IDENTITY],
        fill: "#ffffff",
        stroke: "#000000",
        lineWidth: 1,
        lineCap: "butt",
        lineJoin: "miter",
        dash: [],
        dashOffset: 0,
        alpha: 1,
        blend: null,
        shadow: null,
        filter: null,
        smoothing: true,
        fontSize: 14,
        fontFamily: "sans-serif",
        fontStyle: "normal",
        align: "start",
        baseline: "alphabetic",
        leading: null,
        clip: null,
    };
    readonly #stack: SvgState[] = [];
    #defs: string[] = [];
    #body: string[] = [];
    /** The clip of the `<g>` the body is writing into, or null outside of any. */
    #group: string | null = null;
    #ids = 0;
    readonly #paints = new Map<Gradient | Pattern, string>();
    readonly #images = new Map<CanvasImageSource, SvgImage | null>();
    readonly #filters = new Map<string, string>();

    public constructor(options: SvgRendererOptions = {}) {
        instances++;
        this.#prefix = options.idPrefix ?? `s${instances}-`;
        const background = options.background ?? null;
        this.#background = background === null ? "" : this.#underlay(background);
    }

    /** A canvas to measure text with: this renderer has none of its own. */
    public get canvas(): AnyCanvas {
        return measureContext().canvas;
    }

    public get width(): number {
        return this.#width;
    }

    public get height(): number {
        return this.#height;
    }

    /** The SVG document of what was drawn since `beginFrame()`. */
    public toString(): string {
        const w = num(this.#width);
        const h = num(this.#height);
        const close = this.#group === null ? "" : "</g>";
        const defs = this.#defs.length > 0 ? `<defs>${this.#defs.join("")}</defs>` : "";
        const body = this.#background + this.#body.join("");
        const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" stroke-miterlimit="10" xml:space="preserve">`;
        return `${open}${defs}${body}${close}</svg>`;
    }

    // ── surface ──────────────────────────────────────────────────────────

    public resize(pixelWidth: number, pixelHeight: number): void {
        this.#width = pixelWidth;
        this.#height = pixelHeight;
    }

    /** Starts a new document: what was drawn before is forgotten, the state is kept. */
    public beginFrame(): boolean {
        this.#reset();
        this.#defs = [];
        this.#paints.clear();
        this.#images.clear();
        this.#filters.clear();
        this.#ids = 0;
        return true;
    }

    public endFrame(): void {}

    public clear(): void {
        this.#reset();
    }

    public background(paint: Paint): void {
        const style = this.#paint(paint);
        const opacity = style.alpha < 1 ? ` fill-opacity="${factor(style.alpha)}"` : "";
        const w = num(this.#width);
        const h = num(this.#height);
        this.#emit(`<rect width="${w}" height="${h}" fill="${style.value}"${opacity}/>`);
    }

    public destroy(): void {
        this.#reset();
        this.#defs = [];
        this.#stack.length = 0;
    }

    // ── state stack ──────────────────────────────────────────────────────

    public get depth(): number {
        return this.#stack.length;
    }

    public save(): void {
        const state = this.#state;
        this.#stack.push({ ...state, transform: [...state.transform] });
    }

    public restore(): void {
        const state = this.#stack.pop();

        if (state) {
            this.#state = state;
        }
    }

    public restoreTo(depth: number): void {
        while (this.#stack.length > depth) {
            this.restore();
        }
    }

    // ── transform ────────────────────────────────────────────────────────

    public setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
        this.#state.transform = [a, b, c, d, e, f];
    }

    public getTransform(): readonly [number, number, number, number, number, number] {
        return this.#state.transform;
    }

    public transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
        this.#state.transform = multiply(this.#state.transform, a, b, c, d, e, f);
    }

    public translate(x: number, y: number): void {
        this.transform(1, 0, 0, 1, x, y);
    }

    public rotate(angle: number): void {
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        this.transform(cos, sin, -sin, cos, 0, 0);
    }

    public scale(x: number, y: number): void {
        this.transform(x, 0, 0, y, 0, 0);
    }

    public clipRect(x: number, y: number, width: number, height: number): void {
        const state = this.#state;
        const id = this.#id();
        const parent = state.clip === null ? "" : ` clip-path="url(#${state.clip})"`;
        const rect = `<rect x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(height)}"${transformAttr(state.transform)}/>`;
        this.#defs.push(`<clipPath id="${id}"${parent}>${rect}</clipPath>`);
        state.clip = id;
    }

    // ── styles ───────────────────────────────────────────────────────────

    public setFill(paint: Paint | null): void {
        this.#state.fill = paint;
    }

    public setStroke(paint: Paint | null): void {
        this.#state.stroke = paint;
    }

    public setLineWidth(width: number): void {
        this.#state.lineWidth = width;
    }

    public setLineCap(cap: CanvasLineCap): void {
        this.#state.lineCap = cap;
    }

    public setLineJoin(join: CanvasLineJoin): void {
        this.#state.lineJoin = join;
    }

    public setLineDash(segments: readonly number[], offset: number): void {
        this.#state.dash = [...segments];
        this.#state.dashOffset = offset;
    }

    public get alpha(): number {
        return this.#state.alpha;
    }

    public setAlpha(alpha: number): void {
        this.#state.alpha = alpha;
    }

    public setBlendMode(blendMode: BlendMode): void {
        const mode = compositeOf(blendMode);

        if (mode === "source-over") {
            this.#state.blend = null;
        } else if (mode === "lighter") {
            this.#state.blend = "plus-lighter";
        } else if (BLEND_MODES.has(mode)) {
            this.#state.blend = mode;
        } else {
            warnOnce(`svg-composite-${mode}`, `SVG export: the composite operation "${mode}" is left out.`);
            this.#state.blend = null;
        }
    }

    public setFilter(chain: FilterChain | null): void {
        chain?.refresh();
        this.#state.filter = chain === null || chain.identity ? null : chain;

        if (chain?.layered === true) {
            warnOnce(
                "svg-filter-layer",
                "SVG export: the filters that read their neighbours (blur, shadow…) are left out.",
            );
        }
    }

    public setShadow(color: Color | string, blur: number, offsetX: number, offsetY: number): void {
        const parsed = typeof color === "string" ? Color.tryParse(color) : color;
        const visible = parsed !== null && parsed.a > 0 && (blur > 0 || offsetX !== 0 || offsetY !== 0);
        this.#state.shadow = visible ? { color: parsed, blur, x: offsetX, y: offsetY } : null;
    }

    public clearShadow(): void {
        this.#state.shadow = null;
    }

    public setSmoothing(enabled: boolean): void {
        this.#state.smoothing = enabled;
    }

    public setFontSize(size: number): void {
        this.#state.fontSize = size;
    }

    public setFontFamily(family: string): void {
        this.#state.fontFamily = family;
    }

    public setFontStyle(style: string): void {
        this.#state.fontStyle = style;
    }

    public setTextAlign(horizontal: CanvasTextAlign, vertical?: CanvasTextBaseline): void {
        this.#state.align = horizontal;

        if (vertical) {
            this.#state.baseline = vertical;
        }
    }

    public setLeading(leading: number | null): void {
        this.#state.leading = leading;
    }

    // ── shapes ───────────────────────────────────────────────────────────

    public point(x: number, y: number): void {
        const { stroke, lineWidth, alpha, transform } = this.#state;

        if (stroke === null) {
            return;
        }

        const fill = this.#fillAttrs(stroke, alpha);
        const r = num(lineWidth / 2);
        this.#emit(
            `<circle cx="${num(x)}" cy="${num(y)}" r="${r}"${fill}${transformAttr(transform)}${this.#effects()}/>`,
        );
    }

    public line(x1: number, y1: number, x2: number, y2: number): void {
        if (this.#state.stroke === null) {
            return;
        }

        const ends = `x1="${num(x1)}" y1="${num(y1)}" x2="${num(x2)}" y2="${num(y2)}"`;
        this.#shape(`<line ${ends}`, false);
    }

    public rect(x: number, y: number, width: number, height: number, radii?: number | readonly number[]): void {
        // the canvas draws a rectangle of negative size from its other corner
        const left = width < 0 ? x + width : x;
        const top = height < 0 ? y + height : y;
        const w = Math.abs(width);
        const h = Math.abs(height);

        if (radii === undefined || radii === 0) {
            this.#shape(`<rect x="${num(left)}" y="${num(top)}" width="${num(w)}" height="${num(h)}"`, true);
            return;
        }

        if (typeof radii === "number") {
            const r = num(Math.min(Math.max(radii, 0), w / 2, h / 2));
            const box = `x="${num(left)}" y="${num(top)}" width="${num(w)}" height="${num(h)}"`;
            this.#shape(`<rect ${box} rx="${r}" ry="${r}"`, true);
            return;
        }

        const [tl, tr, br, bl] = cornerRadii(w, h, radii);
        const right = left + w;
        const bottom = top + h;
        const d =
            `M${num(left + tl)} ${num(top)}H${num(right - tr)}`
            + `A${num(tr)} ${num(tr)} 0 0 1 ${num(right)} ${num(top + tr)}V${num(bottom - br)}`
            + `A${num(br)} ${num(br)} 0 0 1 ${num(right - br)} ${num(bottom)}H${num(left + bl)}`
            + `A${num(bl)} ${num(bl)} 0 0 1 ${num(left)} ${num(bottom - bl)}V${num(top + tl)}`
            + `A${num(tl)} ${num(tl)} 0 0 1 ${num(left + tl)} ${num(top)}Z`;
        this.#shape(`<path d="${d}"`, true);
    }

    public circle(x: number, y: number, radius: number): void {
        this.#shape(`<circle cx="${num(x)}" cy="${num(y)}" r="${num(radius)}"`, true);
    }

    public ellipse(x: number, y: number, radiusX: number, radiusY: number, rotation: number): void {
        const cos = Math.cos(rotation);
        const sin = Math.sin(rotation);
        const transform = multiply(this.#state.transform, cos, sin, -sin, cos, x, y);
        this.#shape(`<ellipse rx="${num(radiusX)}" ry="${num(radiusY)}"`, true, transform);
    }

    public arc(x: number, y: number, radius: number, start: number, end: number, mode: ArcMode): void {
        const d = arcPath(x, y, radius, start, end, mode);
        this.#shape(`<path d="${d}"`, true);
    }

    public triangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void {
        this.#shape(`<polygon points="${pointList([x1, y1, x2, y2, x3, y3])}"`, true);
    }

    public polygon(points: Points): void {
        if (points.length > 0) {
            this.#shape(`<polygon points="${pointList(points)}"`, true);
        }
    }

    public polyline(points: Points): void {
        if (points.length > 0 && this.#state.stroke !== null) {
            this.#shape(`<polyline points="${pointList(points)}"`, false);
        }
    }

    public path(path: string | Path | Path2D): void {
        if (typeof path === "string") {
            this.#shape(`<path d="${escapeXml(path)}"`, true);
        } else if (path instanceof Path) {
            this.#shape(`<path d="${path.toString()}"`, true);
        } else {
            warnOnce("svg-path2d", "SVG export: a native Path2D cannot be read back: it is left out. Use a Path.");
        }
    }

    /** One `<path>` for consecutive shapes of the same style, as the 2D renderer fills them. */
    public shapes(run: ShapeRun): void {
        const { entities, xs, ys, angles, baseAlpha, shapes: s } = run;
        let d = "";
        let fill: Paint | undefined;
        let stroke: Paint | undefined;
        let lineWidth = 1;
        let opacity = 1;

        const flush = (): void => {
            if (d === "") {
                return;
            }

            const alpha = baseAlpha * opacity;
            const fillAttrs = this.#fillAttrs(fill ?? null, alpha);
            const strokeAttrs = this.#strokeAttrs(stroke ?? null, alpha, lineWidth);
            const transform = transformAttr(this.#state.transform);
            this.#emit(`<path d="${d}"${fillAttrs}${strokeAttrs}${transform}${this.#effects()}/>`);
            d = "";
        };

        for (let k = run.start; k < run.end; k++) {
            const e = entities[k] as number;
            const kind = s.kind[e] as number;
            const f = s.fill[e];
            const st = s.stroke[e];

            if (kind === ShapeKind.None || kind === ShapeKind.Sprite || (f === undefined && st === undefined)) {
                continue;
            }

            const w = s.lineWidth[e] as number;
            const a = s.alpha[e] as number;
            const changed = f !== fill || st !== stroke || a !== opacity || (st !== undefined && w !== lineWidth);

            if (d !== "" && changed) {
                flush();
            }

            fill = f;
            stroke = st;
            lineWidth = w;
            opacity = a;
            d += this.#entityPath(s, e, xs[k] as number, ys[k] as number, angles[k] as number);
        }

        flush();
    }

    // ── text, images, pixels ─────────────────────────────────────────────

    public text(value: string, x: number, y: number, upright: boolean): void {
        if (this.#state.fill !== null) {
            this.#lines(value, x, y, upright, true);
        }
    }

    public strokeText(value: string, x: number, y: number, upright: boolean): void {
        if (this.#state.stroke !== null) {
            this.#lines(value, x, y, upright, false);
        }
    }

    public measureText(value: string): TextMetrics {
        const context = measureContext();
        context.font = this.#font();
        return context.measureText(value);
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
        const image = this.#image(source);

        if (!image) {
            return;
        }

        const state = this.#state;
        const left = width < 0 ? x + width : x;
        const top = height < 0 ? y + height : y;
        const w = Math.abs(width);
        const h = Math.abs(height);
        const transform = upright ? multiply(state.transform, 1, 0, 0, -1, left, top + h) : state.transform;
        const at = upright
            ? `width="${num(w)}" height="${num(h)}"`
            : `x="${num(left)}" y="${num(top)}" width="${num(w)}" height="${num(h)}"`;
        const view = crop ?? { x: 0, y: 0, width: image.width, height: image.height };
        const viewBox = `${num(view.x)} ${num(view.y)} ${num(view.width)} ${num(view.height)}`;
        const tinted = tint !== undefined && !(tint.r === 1 && tint.g === 1 && tint.b === 1);
        const filter = tinted ? ` filter="url(#${this.#tint(tint)})"` : "";
        const opacity = state.alpha * (tint?.a ?? 1);
        const opacityAttr = opacity < 1 ? ` opacity="${factor(opacity)}"` : "";
        const rendering = state.smoothing ? "" : ` image-rendering="pixelated"`;
        const use = `<use href="#${image.id}"${filter}/>`;
        const frame = `<svg ${at} viewBox="${viewBox}" preserveAspectRatio="none">${use}</svg>`;
        this.#emit(`<g${transformAttr(transform)}${opacityAttr}${rendering}${this.#effects()}>${frame}</g>`);
    }

    /** Triangles filled with the fill, or with the average color of their vertices; a textured mesh is left out. */
    public mesh(mesh: MeshData, image?: CanvasImageSource): void {
        if (image) {
            warnOnce("svg-mesh-image", "SVG export: a textured mesh is left out.");
            return;
        }

        const v = mesh.vertices;
        const indices = mesh.indices;
        const triangles = indices ? Math.floor(indices.length / 3) : Math.floor(v.length / 6);
        const colors = mesh.colors;
        let d = "";

        for (let t = 0; t < triangles; t++) {
            const a = indices ? (indices[t * 3] as number) : t * 3;
            let b = indices ? (indices[t * 3 + 1] as number) : t * 3 + 1;
            let c = indices ? (indices[t * 3 + 2] as number) : t * 3 + 2;
            const x0 = v[a * 2] as number;
            const y0 = v[a * 2 + 1] as number;
            const area =
                ((v[b * 2] as number) - x0) * ((v[c * 2 + 1] as number) - y0)
                - ((v[c * 2] as number) - x0) * ((v[b * 2 + 1] as number) - y0);

            // every triangle turns the same way: neighbors add up instead of cancelling each other (nonzero rule)
            if (area < 0) {
                const swap = b;
                b = c;
                c = swap;
            }

            const triangle = `M${num(x0)} ${num(y0)}L${num(v[b * 2] as number)} ${num(v[b * 2 + 1] as number)}L${num(v[c * 2] as number)} ${num(v[c * 2 + 1] as number)}Z`;

            if (colors) {
                this.#coloredTriangle(triangle, colors, a, b, c);
            } else {
                d += triangle;
            }
        }

        if (d !== "" && this.#state.fill !== null) {
            const fill = this.#fillAttrs(this.#state.fill, this.#state.alpha);
            this.#emit(`<path d="${d}"${fill}${transformAttr(this.#state.transform)}${this.#effects()}/>`);
        }
    }

    /** The pixels are not exported: a transparent image. */
    public loadPixels(): ImageData {
        warnOnce("svg-pixels", "SVG export: the pixels (loadPixels / updatePixels) are left out.");
        return this.createImageData(Math.round(this.#width), Math.round(this.#height));
    }

    public updatePixels(_pixels: ImageData, _x: number, _y: number): void {
        warnOnce("svg-pixels", "SVG export: the pixels (loadPixels / updatePixels) are left out.");
    }

    public createImageData(width: number, height: number): ImageData {
        return measureContext().createImageData(Math.max(1, width), Math.max(1, height));
    }

    // ── internals ────────────────────────────────────────────────────────

    #underlay(background: Color | string): string {
        const style = this.#paint(background);
        const opacity = style.alpha < 1 ? ` fill-opacity="${factor(style.alpha)}"` : "";
        return `<rect width="100%" height="100%" fill="${style.value}"${opacity}/>`;
    }

    #reset(): void {
        this.#body = [];
        this.#group = null;
    }

    #id(): string {
        this.#ids++;
        return `${this.#prefix}${this.#ids}`;
    }

    /** Appends an element, inside a group clipped as the state is. */
    #emit(element: string): void {
        const clip = this.#state.clip;

        if (clip !== this.#group) {
            if (this.#group !== null) {
                this.#body.push("</g>");
            }

            if (clip !== null) {
                this.#body.push(`<g clip-path="url(#${clip})">`);
            }

            this.#group = clip;
        }

        this.#body.push(element);
    }

    /** A shape painted with the fill (when `filled`) and the stroke of the state, in its transform (or `transform`). */
    #shape(start: string, filled: boolean, transform: Matrix = this.#state.transform): void {
        const { fill, stroke, alpha, lineWidth } = this.#state;

        if ((!filled || fill === null) && stroke === null) {
            return;
        }

        const fillAttrs = filled ? this.#fillAttrs(fill, alpha) : ` fill="none"`;
        const strokeAttrs = this.#strokeAttrs(stroke, alpha, lineWidth);
        this.#emit(`${start}${fillAttrs}${strokeAttrs}${transformAttr(transform)}${this.#effects()}/>`);
    }

    #fillAttrs(paint: Paint | null, alpha: number): string {
        if (paint === null) {
            return ` fill="none"`;
        }

        const style = this.#paint(paint);
        const opacity = alpha * style.alpha;
        const opacityAttr = opacity < 1 ? ` fill-opacity="${factor(opacity)}"` : "";
        return ` fill="${style.value}"${opacityAttr}`;
    }

    #strokeAttrs(paint: Paint | null, alpha: number, lineWidth: number): string {
        if (paint === null) {
            return "";
        }

        const { lineCap, lineJoin, dash, dashOffset } = this.#state;
        const style = this.#paint(paint);
        const opacity = alpha * style.alpha;
        let attrs = ` stroke="${style.value}"`;

        if (opacity < 1) {
            attrs += ` stroke-opacity="${factor(opacity)}"`;
        }

        if (lineWidth !== 1) {
            attrs += ` stroke-width="${num(lineWidth)}"`;
        }

        if (lineCap !== "butt") {
            attrs += ` stroke-linecap="${lineCap}"`;
        }

        if (lineJoin !== "miter") {
            attrs += ` stroke-linejoin="${lineJoin}"`;
        }

        if (dash.length > 0) {
            attrs += ` stroke-dasharray="${dash.map(num).join(" ")}"`;

            if (dashOffset !== 0) {
                attrs += ` stroke-dashoffset="${num(dashOffset)}"`;
            }
        }

        return attrs;
    }

    /** The blend mode, the shadow and the color filters of the state. */
    #effects(): string {
        const { blend, shadow, filter } = this.#state;
        let attrs = blend === null ? "" : ` style="mix-blend-mode:${blend}"`;

        if (shadow !== null || filter !== null) {
            attrs += ` filter="url(#${this.#filter(shadow, filter)})"`;
        }

        return attrs;
    }

    /** A CSS paint value and its own alpha; gradients and patterns are written once in `<defs>`. */
    #paint(paint: Paint): { value: string; alpha: number } {
        let color: Color | null = null;

        if (paint instanceof Color) {
            color = paint;
        } else if (typeof paint === "string") {
            color = Color.tryParse(paint);

            if (!color) {
                warnOnce(
                    `svg-color-${paint}`,
                    `SVG export: unrecognized color ${JSON.stringify(paint)}: black is used.`,
                );
            }
        } else if (paint instanceof Shader) {
            const fallback = paint.fallback;
            color = typeof fallback === "string" ? Color.tryParse(fallback) : fallback;
        } else if (paint instanceof Gradient && paint.type === "conic") {
            warnOnce("svg-conic", "SVG export: a conic gradient is painted with its first color.");
            const first = paint.stops[0]?.[1] ?? "#000";
            color = typeof first === "string" ? Color.tryParse(first) : first;
        } else if (paint instanceof Gradient || paint instanceof Pattern) {
            return { value: `url(#${this.#paintId(paint)})`, alpha: 1 };
        }

        if (!color) {
            return { value: "#000000", alpha: 1 };
        }

        return { value: color.withAlpha(1).toHex(), alpha: color.a };
    }

    #paintId(paint: Gradient | Pattern): string {
        let id = this.#paints.get(paint);

        if (id !== undefined) {
            return id;
        }

        id = this.#id();
        this.#paints.set(paint, id);

        if (paint instanceof Pattern) {
            this.#pattern(id, paint);
            return id;
        }

        const c = paint.coords;
        const stops = paint.stops
            .map(([offset, value]: readonly [number, Color | string]) => {
                const style = this.#paint(value);
                const opacity = style.alpha < 1 ? ` stop-opacity="${factor(style.alpha)}"` : "";
                return `<stop offset="${factor(offset)}" stop-color="${style.value}"${opacity}/>`;
            })
            .join("");
        const units = `gradientUnits="userSpaceOnUse"`;

        if (paint.type === "linear") {
            const ends = `x1="${num(c[0] ?? 0)}" y1="${num(c[1] ?? 0)}" x2="${num(c[2] ?? 0)}" y2="${num(c[3] ?? 0)}"`;
            this.#defs.push(`<linearGradient id="${id}" ${units} ${ends}>${stops}</linearGradient>`);
        } else {
            // the canvas goes from the circle (x0, y0, r0) to (x1, y1, r1): the focal circle, then the end circle
            const focal = `fx="${num(c[0] ?? 0)}" fy="${num(c[1] ?? 0)}" fr="${num(c[2] ?? 0)}"`;
            const end = `cx="${num(c[3] ?? 0)}" cy="${num(c[4] ?? 0)}" r="${num(c[5] ?? 0)}"`;
            this.#defs.push(`<radialGradient id="${id}" ${units} ${focal} ${end}>${stops}</radialGradient>`);
        }

        return id;
    }

    #pattern(id: string, pattern: Pattern): void {
        const image = this.#image(pattern.source);

        if (!image) {
            this.#defs.push(`<pattern id="${id}" width="1" height="1"/>`);
            return;
        }

        const repeatX = pattern.repetition === "repeat" || pattern.repetition === "repeat-x";
        const repeatY = pattern.repetition === "repeat" || pattern.repetition === "repeat-y";
        const width = repeatX ? image.width : NO_REPEAT;
        const height = repeatY ? image.height : NO_REPEAT;
        const tile = `patternUnits="userSpaceOnUse" width="${num(width)}" height="${num(height)}"`;
        this.#defs.push(`<pattern id="${id}" ${tile}><use href="#${image.id}"/></pattern>`);
    }

    /** The image of `source` in `<defs>`, as a PNG `data:` URL; null for an empty one. */
    #image(source: CanvasImageSource): SvgImage | null {
        const known = this.#images.get(source);

        if (known !== undefined) {
            return known;
        }

        const [width, height] = sourceSize(source);
        let image: SvgImage | null = null;

        if (width > 0 && height > 0) {
            const href = imageHref(source, width, height);

            if (href !== null) {
                image = { id: this.#id(), width, height };
                const size = `width="${num(width)}" height="${num(height)}"`;
                const source = `href="${escapeXml(href)}"`;
                this.#defs.push(`<image id="${image.id}" ${size} preserveAspectRatio="none" ${source}/>`);
            }
        }

        this.#images.set(source, image);
        return image;
    }

    /** A filter that multiplies the colors by `tint` (its alpha goes in the opacity). */
    #tint(tint: Color): string {
        const key = `t${tint.r},${tint.g},${tint.b}`;
        let id = this.#filters.get(key);

        if (id === undefined) {
            id = this.#id();
            const values = `${factor(tint.r)} 0 0 0 0 0 ${factor(tint.g)} 0 0 0 0 0 ${factor(tint.b)} 0 0 0 0 0 1 0`;
            const matrix = `<feColorMatrix type="matrix" values="${values}"/>`;
            this.#defs.push(`<filter id="${id}" color-interpolation-filters="sRGB">${matrix}</filter>`);
            this.#filters.set(key, id);
        }

        return id;
    }

    /**
     * A drop shadow. The canvas measures its blur and offsets in device pixels whatever the transform: they are taken
     * back into the space of the element.
     */
    /** The id of the `<filter>` of a shadow, then of a color matrix over it and the shape. */
    #filter(shadow: SvgState["shadow"], chain: FilterChain | null): string {
        let key = "";
        let drop = "";
        let region = "";

        if (shadow !== null) {
            const [a, b, c, d] = this.#state.transform;
            const det = a * d - b * c || 1;
            const dx = (d * shadow.x - c * shadow.y) / det;
            const dy = (a * shadow.y - b * shadow.x) / det;
            const deviation = shadow.blur / 2 / Math.sqrt(Math.abs(det));
            const color = shadow.color;
            key = `s${color.toCss()},${num(deviation)},${num(dx)},${num(dy)}`;
            const flood = `flood-color="${color.withAlpha(1).toHex()}" flood-opacity="${factor(color.a)}"`;
            drop = `<feDropShadow dx="${num(dx)}" dy="${num(dy)}" stdDeviation="${num(deviation)}" ${flood}/>`;
            region = ` x="-100%" y="-100%" width="300%" height="300%"`;
        }

        if (chain !== null) {
            const values = Array.from(chain.matrix, factor).join(" ");
            key += `m${values}`;
            drop += `<feColorMatrix type="matrix" values="${values}"/>`;
        }

        let id = this.#filters.get(key);

        if (id === undefined) {
            id = this.#id();
            this.#defs.push(`<filter id="${id}"${region} color-interpolation-filters="sRGB">${drop}</filter>`);
            this.#filters.set(key, id);
        }

        return id;
    }

    #font(): string {
        const { fontStyle, fontSize, fontFamily } = this.#state;
        return `${fontStyle} ${fontSize}px ${fontFamily}`;
    }

    /** Each line of `value` as a `<text>`, upright around (x, y) when asked, as the 2D renderer writes them. */
    #lines(value: string, x: number, y: number, upright: boolean, fill: boolean): void {
        const state = this.#state;
        const transform = upright ? multiply(state.transform, 1, 0, 0, -1, x, y) : state.transform;
        const originX = upright ? 0 : x;
        const originY = upright ? 0 : y;
        const leading = state.leading ?? state.fontSize * 1.2;
        const anchor = ANCHORS[state.align];
        const baseline = BASELINES[state.baseline];
        let attrs = ` style="font:${escapeXml(this.#font())}"`;

        if (anchor !== undefined) {
            attrs += ` text-anchor="${anchor}"`;
        }

        if (baseline !== undefined) {
            attrs += ` dominant-baseline="${baseline}"`;
        }

        attrs += fill
            ? this.#fillAttrs(state.fill, state.alpha)
            : ` fill="none"${this.#strokeAttrs(state.stroke, state.alpha, state.lineWidth)}`;
        attrs += transformAttr(transform) + this.#effects();
        const lines = value.split("\n");

        lines.forEach((line: string, i: number) => {
            const lineY = originY + i * leading;
            this.#emit(`<text x="${num(originX)}" y="${num(lineY)}"${attrs}>${escapeXml(line)}</text>`);
        });
    }

    /** The outline of one shape of the World, as path commands. */
    #entityPath(s: ShapeRun["shapes"], e: number, x: number, y: number, angle: number): string {
        const kind = s.kind[e] as number;

        if (kind === ShapeKind.Circle) {
            const r = s.radius[e] as number;
            const radius = num(r);
            const half = `A${radius} ${radius} 0 1 1`;
            return `M${num(x + r)} ${num(y)}${half} ${num(x - r)} ${num(y)}${half} ${num(x + r)} ${num(y)}Z`;
        }

        let points: ArrayLike<number> | undefined;

        if (kind === ShapeKind.Rect) {
            const hw = (s.width[e] as number) / 2;
            const hh = (s.height[e] as number) / 2;
            points = [-hw, -hh, hw, -hh, hw, hh, -hw, hh];
        } else if (kind === ShapeKind.Polygon) {
            points = s.points[e];
        }

        if (!points || points.length < 4) {
            return "";
        }

        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        // one path for the shapes of a batch, filled by the nonzero rule: every one turns the way of the arcs
        const backwards = turnsBackwards(points);
        const last = points.length - 2;
        let d = "";

        for (let p = 0; p + 1 < points.length; p += 2) {
            const at = backwards ? last - p : p;
            const px = points[at] as number;
            const py = points[at + 1] as number;
            const wx = x + px * cos - py * sin;
            const wy = y + px * sin + py * cos;
            d += `${p === 0 ? "M" : "L"}${num(wx)} ${num(wy)}`;
        }

        return `${d}Z`;
    }

    /** A triangle of a mesh painted with the average color of its vertices, as Canvas2D does. */
    #coloredTriangle(d: string, colors: ArrayLike<number>, a: number, b: number, c: number): void {
        const channel = (k: number): number => {
            const sum = (colors[a * 4 + k] as number) + (colors[b * 4 + k] as number) + (colors[c * 4 + k] as number);
            return sum / 3 / 255;
        };

        const color = new Color(channel(0), channel(1), channel(2), channel(3));
        const fill = this.#fillAttrs(color, this.#state.alpha);
        this.#emit(`<path d="${d}"${fill}${transformAttr(this.#state.transform)}${this.#effects()}/>`);
    }
}

/** A `data:` URL of the picture (PNG), or its own URL when it cannot be read back (another origin); null without. */
function imageHref(source: CanvasImageSource, width: number, height: number): string | null {
    const url = "src" in source && typeof source.src === "string" ? source.src : null;

    if (url?.startsWith("data:")) {
        return url;
    }

    try {
        const canvas = createCanvas(width, height);

        if (!("toDataURL" in canvas)) {
            throw new Error("no toDataURL off the page");
        }

        canvas.getContext("2d")?.drawImage(source, 0, 0);
        return canvas.toDataURL("image/png");
    } catch {
        warnOnce("svg-image", "SVG export: a picture cannot be read back (another origin?): it is linked by its URL.");
        return url;
    }
}

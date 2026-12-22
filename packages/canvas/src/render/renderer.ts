/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Color } from "../core/color/color";
import type { Vec2Like } from "../core/geometry/vec-like";
import type { AnyCanvas } from "./canvas-factory";
import type { BlendMode, FilterChain, FilterSource, LayerSpec, RenderStats } from "./filter";
import type { MeshData } from "./mesh";
import type { Paint } from "./paint";
import type { Path } from "./path";
import type { Shader } from "./shader";

/** Points as objects (`[{x, y}, …]`) or as flat coordinates (`[x0, y0, x1, y1, …]`). */
export type Points = readonly Vec2Like[] | ArrayLike<number>;

/** `'open'`: the arc alone; `'chord'`: closed by a segment; `'pie'`: closed through the center. */
export type ArcMode = "open" | "chord" | "pie";

/** Values of `Shape.kind`. */
export const ShapeKind = {
    /** Nothing drawn but the `draw` callback. */
    None: 0,
    Circle: 1,
    Rect: 2,
    Polygon: 3,
    /** Drawn by the world from the entity's `Sprite`: renderers skip it. */
    Sprite: 4,
} as const;

export type ShapeKind = (typeof ShapeKind)[keyof typeof ShapeKind];

/**
 * Whether the points (x, y pairs) of a polygon turn from +y towards +x (negative signed area): the other way from
 * `arc()` and `rect()`, which turn from +x towards +y. The shapes of a batch share one path filled by
 * the nonzero rule: a polygon turned the other way would cancel their winding where it overlaps them (a hole).
 * @internal
 */
export function turnsBackwards(points: ArrayLike<number>): boolean {
    const n = points.length;
    let area = 0;

    for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
        area += (points[j] as number) * (points[i + 1] as number) - (points[i] as number) * (points[j + 1] as number);
    }

    return area < 0;
}

/** A rectangle of an image, in its own pixels from the top-left. */
export interface ImageCrop {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export type RendererKind = "2d" | "webgl" | "svg";

/** Creates the renderer of a canvas: called once by the `Surface`, before its first resize. */
export type RendererFactory = (canvas: AnyCanvas) => Renderer;

/** The columns of the world's `Shape` component that a renderer reads, indexed by entity. */
export interface ShapeColumns {
    readonly kind: ArrayLike<number>;
    readonly width: ArrayLike<number>;
    readonly height: ArrayLike<number>;
    readonly radius: ArrayLike<number>;
    readonly lineWidth: ArrayLike<number>;
    readonly alpha: ArrayLike<number>;
    /** Polygon points relative to the position, flat `[x0, y0, x1, y1…]`. */
    readonly points: ArrayLike<Float64Array | undefined>;
    readonly fill: ArrayLike<Paint | undefined>;
    readonly stroke: ArrayLike<Paint | undefined>;
}

/** A series of consecutive shapes of the world, in drawing order: `start` to `end` (excluded). */
export interface ShapeRun {
    /** Entities in drawing order, with their position and angle already interpolated. */
    readonly entities: Uint32Array;
    readonly xs: Float64Array;
    readonly ys: Float64Array;
    readonly angles: Float64Array;
    readonly start: number;
    readonly end: number;
    /** Opacity of the space the world is drawn in: each shape's own `alpha` multiplies it. */
    readonly baseAlpha: number;
    readonly shapes: ShapeColumns;
}

/**
 * What `particles()` draws for each particle: `spark` is a segment with round ends, along the angle; `sprite` a
 * frame of `image`, multiplied by the color of the particle.
 */
export type ParticleShape = "circle" | "square" | "spark" | "sprite";

/**
 * Many small shapes from typed columns, indexed from 0 to `count - 1`, in drawing order: the particles of an
 * emitter (`@noxfly/canvas/particles`). Positions, angles and sizes are in the space of the transform; each
 * shape is painted with its own color, times the opacity of the state, in the blend mode and clip of the state.
 */
export interface ParticleRun {
    readonly count: number;
    /** Centers. */
    readonly xs: Float32Array;
    readonly ys: Float32Array;
    /** The turn of a square, the direction of a spark, as its cosine and sine (no trigonometry left to do). */
    readonly cos: Float32Array;
    readonly sin: Float32Array;
    /** Diameters, or the width of a spark. */
    readonly sizes: Float32Array;
    /** Length of a spark, its round ends included (never less than its width); unread for the other shapes. */
    readonly stretches: Float32Array;
    /** Colors as `(r | g << 8 | b << 16 | a << 24) >>> 0`, channels from 0 to 255, alpha included. */
    readonly colors: Uint32Array;
    readonly shape: ParticleShape;
    /**
     * 0: a sharp edge. Up to 1: the edge fades out over the size of the shape (smoke, glow): at 1, the shape is
     * half opaque at half its radius and nearly transparent at its radius.
     */
    readonly softness: number;
    /** `sprite`: the picture the frames are cut from. */
    readonly image?: CanvasImageSource;
    /**
     * `sprite`: the frames, four numbers each (x, y, width and height, in the pixels of `image` from its top-left).
     * The longest side of a frame is drawn as long as the size of its particle, the other one in proportion.
     */
    readonly rects?: Float32Array;
    /** `sprite`: the frame of each particle, an index into `rects`. */
    readonly frames?: Uint16Array;
    /** `sprite`: the space has its Y axis up: the top of the picture goes to the highest y. */
    readonly upright?: boolean;
}

/**
 * Glyphs cut from the pages of a bitmap font, in one color: what `@noxfly/canvas/text` draws for a run of a text
 * block. Glyph `i` is the part `crops[4i]`, `crops[4i + 1]`, `crops[4i + 2]`, `crops[4i + 3]` (x, y, width, height in
 * the pixels of the page `pages[pageOf[i]]`, from its top-left) drawn over the box `boxes[4i…4i + 3]` (x, y, width,
 * height in the space of the transform). The top of a glyph is at the lowest y of its box: the block turns a Y-up
 * space over before it draws.
 */
export interface GlyphRun {
    readonly count: number;
    readonly pages: readonly CanvasImageSource[];
    readonly pageOf: ArrayLike<number>;
    readonly boxes: ArrayLike<number>;
    readonly crops: ArrayLike<number>;
    /** Multiplies the colors of the pages; `null`: the fill of the state, as for `text()`. */
    readonly color: Color | null;
    /** The pages hold distance fields (SDF, MSDF), not pictures: the glyphs are cut out of them at their edge. */
    readonly field?: GlyphField | null;
}

/**
 * How the pages of a {@link GlyphRun} hold their distance field. A texel of value 0.5 is on the edge of a glyph, 1 is
 * `range / 2` texels inside it, 0 as far outside.
 */
export interface GlyphField {
    /** 1: the distance is in the red channel (SDF); 3: the median of red, green and blue (MSDF, MTSDF). */
    readonly channels: 1 | 3;
    /** Width of the distances the pages hold, in their texels (`distanceRange` of msdf-atlas-gen). */
    readonly range: number;
    /** Texels the edge is moved out (a bold, an outline), less than `range / 2`. */
    readonly dilate: number;
}

/**
 * What draws: a state machine like a 2D context (state stack, transform, styles, shapes) that
 * `Graphics` drives after normalizing its arguments. `Canvas2dRenderer` maps it onto a
 * `CanvasRenderingContext2D`, the `/webgl` entry onto WebGL2. Not stable yet: implement it at your own risk.
 *
 * Fill and stroke follow `setFill()` / `setStroke()`: a shape is filled, then stroked, unless
 * the paint is `null`. Transforms are in device pixels, as `setTransform` takes them. @internal
 */
export interface Renderer {
    readonly kind: RendererKind;
    readonly canvas: AnyCanvas;
    /** Called after a lost context came back: what was drawn is gone, so the sketch draws again. */
    onRestore: (() => void) | null;

    // ── surface ──────────────────────────────────────────────────────────

    /** Size of the drawing buffer in device pixels; the state survives it. */
    resize(pixelWidth: number, pixelHeight: number): void;
    /** Before the first drawing of a frame; `false` when it cannot draw (lost WebGL context): the frame is skipped. */
    beginFrame(): boolean;
    /** After the drawing of the world, before the HUD: a renderer with effects applies them here. */
    endScene?(): void;
    /** After the last drawing of a frame: a batching renderer sends what it has kept. */
    endFrame(): void;
    /** Erases the whole surface, whatever the transform. */
    clear(): void;
    /** Paints the whole surface, whatever the transform, alpha or blend mode. */
    background(paint: Paint): void;
    destroy(): void;

    // ── state stack: transform, styles, font, clip ───────────────────────

    /** Number of `save()` not yet restored. */
    readonly depth: number;
    save(): void;
    /** Does nothing on an empty stack. */
    restore(): void;
    restoreTo(depth: number): void;

    // ── transform ────────────────────────────────────────────────────────

    setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
    /** The current transform, as `setTransform` takes it: space to device pixels. */
    getTransform(): readonly [number, number, number, number, number, number];
    transform(a: number, b: number, c: number, d: number, e: number, f: number): void;
    translate(x: number, y: number): void;
    rotate(angle: number): void;
    scale(x: number, y: number): void;
    /** Restricts the drawing to the rectangle, until the matching `restore()`. */
    clipRect(x: number, y: number, width: number, height: number): void;

    // ── styles ───────────────────────────────────────────────────────────

    /** `null`: no fill. */
    setFill(paint: Paint | null): void;
    /** `null`: no stroke. */
    setStroke(paint: Paint | null): void;
    setLineWidth(width: number): void;
    setLineCap(cap: CanvasLineCap): void;
    setLineJoin(join: CanvasLineJoin): void;
    setLineDash(segments: readonly number[], offset: number): void;
    readonly alpha: number;
    /** In [0, 1]. */
    setAlpha(alpha: number): void;
    /** A name of `globalCompositeOperation`, or one of its aliases `"normal"` and `"add"`. */
    setBlendMode(mode: BlendMode): void;
    /**
     * The filters of the next drawings, kept by `save()` and `restore()`; `null`: none. It reads the uniforms of the
     * chain again (`chain.refresh()`). The background and `updatePixels` are not filtered. A chain with filters that
     * read their neighbours (a blur) draws the drawings that follow one another under it into one layer (when the
     * renderer has `beginLayer`), closed when the filters change, at the `restore()` under the depth it was opened
     * at, at `clear()`, `background()`, `loadPixels()` and at the end of the scene.
     */
    setFilter(chain: FilterChain | null): void;
    /** Blur and offsets in device pixels, Y down, whatever the transform. */
    setShadow(color: Color | string, blur: number, offsetX: number, offsetY: number): void;
    clearShadow(): void;
    setSmoothing(enabled: boolean): void;
    setFontSize(size: number): void;
    setFontFamily(family: string): void;
    setFontStyle(style: string): void;
    setTextAlign(horizontal: CanvasTextAlign, vertical?: CanvasTextBaseline): void;
    /** Distance between two lines; `null`: 1.2 × the font size. */
    setLeading(leading: number | null): void;

    // ── shapes ───────────────────────────────────────────────────────────

    /** A dot of the stroke paint, as wide as the line width. */
    point(x: number, y: number): void;
    /** Stroked only. */
    line(x1: number, y1: number, x2: number, y2: number): void;
    rect(x: number, y: number, width: number, height: number, radii?: number | readonly number[]): void;
    circle(x: number, y: number, radius: number): void;
    ellipse(x: number, y: number, radiusX: number, radiusY: number, rotation: number): void;
    arc(x: number, y: number, radius: number, start: number, end: number, mode: ArcMode): void;
    triangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void;
    /** Closed, filled and stroked; points of even length when flat. */
    polygon(points: Points): void;
    /** Open, stroked only. */
    polyline(points: Points): void;
    /** A native `Path2D` only works in 2D. */
    path(path: string | Path | Path2D): void;
    /** A series of the world's shapes: see {@link ShapeRun}. */
    shapes(run: ShapeRun): void;

    // ── text, images, pixels ─────────────────────────────────────────────

    /** Filled text at (x, y); `\n` starts a line below the previous one on screen, `upright` keeps the glyphs from being flipped by a Y-up transform. */
    text(value: string, x: number, y: number, upright: boolean): void;
    /** Outline of a text, as `text()` places it, with the stroke paint and the line width. */
    strokeText(value: string, x: number, y: number, upright: boolean): void;
    measureText(value: string): TextMetrics;
    /**
     * `source` (or its `crop`, in its own pixels) over the rectangle from (x, y) to (x + width, y + height).
     * `tint` multiplies its colors (the 2D renderer draws a tinted copy, kept for still pictures).
     */
    image(
        source: CanvasImageSource,
        x: number,
        y: number,
        width: number,
        height: number,
        upright: boolean,
        crop?: ImageCrop,
        tint?: Color,
    ): void;
    /**
     * Triangles in the space of the transform: with an `image`, each one shows the part of it its `uvs` point at;
     * without, it takes the `colors` of the vertices, or else the fill (a color, a gradient, a shader).
     */
    mesh(mesh: MeshData, image?: CanvasImageSource): void;
    /** The whole surface, in device pixels, from the top-left. */
    loadPixels(): ImageData;
    updatePixels(pixels: ImageData, x: number, y: number): void;
    createImageData(width: number, height: number): ImageData;

    // ── optional members: a renderer without them gets the shapes one by one ─────

    /**
     * Opens a layer: what is drawn until the matching `endLayer()` is drawn apart, then filtered, blended and made
     * transparent as a whole onto what is under it (a group). It saves the state; inside, the opacity is 1, the blend
     * mode normal, with no shadow nor filter; the transform, the clip and the styles are kept. Without it, a group is
     * drawn as its drawings, with its opacity on each one.
     */
    beginLayer?(spec: LayerSpec): void;
    /** Closes the last layer opened by `beginLayer()`: the state goes back to where it was before it. */
    endLayer?(): void;
    /** Layers and passes since the start of the frame. */
    readonly stats?: RenderStats;

    /** A run of particles, in one go: see {@link ParticleRun}. */
    particles?(run: ParticleRun): void;
    /**
     * The glyphs of a bitmap font, in one go: see {@link GlyphRun}. Without it, `@noxfly/canvas/text` draws each glyph
     * with `image()` from a page tinted once for each color.
     */
    glyphs?(run: GlyphRun): void;
    /**
     * Whether the next pictures, laid edge to edge (the tiles of a map), have sharp edges: each one covers whole the
     * pixels whose center it holds, with no smooth border that would show as a seam between two of them. Kept by
     * `save()` and `restore()`. Without it, the pictures keep the edges the renderer gives them.
     */
    setSharpEdges?(sharp: boolean): void;
    /**
     * Where the time of the frame comes from, in seconds: `uTime` of the shaders and of the effects, read once at
     * `beginFrame`. A sketch gives its simulated time (it stops with `pause()`, and an offline capture steps it);
     * `null` gives back the real time since the renderer was made.
     */
    setClock?(clock: (() => number) | null): void;
    /**
     * Starts compiling the programs of a shader paint, or of a filter or an effect, now, without waiting for them:
     * they are built by the time they are drawn, or sooner. A sketch hands its renderer the shader paints its `setup`
     * makes. Without it, or without the parallel compile of the browser, a program is built the first time it is
     * drawn.
     */
    precompile?(source: Shader | FilterSource): void;
    /**
     * Resolves once no shader program is compiling (see {@link precompile}). Without it, the programs are built when
     * they are drawn, at once: as resolved.
     */
    whenCompiled?(): Promise<void>;
    /** The shader programs still compiling: what the last frame went without. A paused sketch draws again once none is. */
    readonly compiling?: number;
}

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
import type { MeshData } from "./mesh";
import type { Paint } from "./paint";
import type { Path } from "./path";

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

/** A rectangle of an image, in its own pixels from the top-left. */
export interface ImageCrop {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export type RendererKind = "2d" | "webgl";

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
    setBlendMode(mode: GlobalCompositeOperation): void;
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
}

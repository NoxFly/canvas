/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";
import { Mat3 } from "../core/geometry/mat3";
import { Rect } from "../core/geometry/rect";
import type { Context2D } from "./canvas-factory";
import { Canvas2dRenderer } from "./canvas2d-renderer";
import {
    type BlendMode,
    type FilterChain,
    type FilterInput,
    filterChain,
    type LayerBounds,
    type LayerOptions,
    type PixelBox,
} from "./filter";
import { type ColorStop, Gradient, Pattern, type PatternRepetition } from "./gradient";
import { type ImageSource, imageOf } from "./image-source";
import type { MeshData } from "./mesh";
import type { NineSlice } from "./nine-slice";
import { type PaintArgs, paintOf } from "./paint";
import type { Path } from "./path";
import type { ArcMode, Points, Renderer } from "./renderer";
import { sourceSize } from "./source-size";
import { type FrameRef, frameSize, type SpriteFrame, type SpriteSheet } from "./sprite";

/** What `g.sprite()` takes besides the frame and the position. */
export interface SpriteOptions {
    /** Size in the units of the space; default: the frame's size times `scale`. */
    width?: number;
    height?: number;
    scale?: number;
    /** Where the frame is held, from 0 to 1 across the picture, from its top-left. Default 0.5: the middle. */
    anchorX?: number;
    anchorY?: number;
    /** Radians, round the anchor. */
    rotation?: number;
    flipX?: boolean;
    flipY?: boolean;
    /** Multiplies the colors of the frame; in 2D, through a tinted copy of it kept for each color. */
    tint?: Color | string;
}

/**
 * What `g.text()` draws besides a string: an object that draws itself with its anchor on (x, y), such as a
 * `TextBlock` of `@noxfly/canvas/text`. The core never imports it.
 */
export interface TextDrawable {
    draw(g: Graphics, x: number, y: number): void;
}

/** Flat points come in pairs. */
function assertPoints(points: Points): void {
    if (points.length > 0 && typeof points[0] === "number" && points.length % 2 !== 0) {
        throw new RangeError(`Graphics: flat points need an even length, got ${points.length}`);
    }
}

/**
 * Chainable drawing API: `g.fill('tomato').noStroke().circle(0, 0, 20)`. It normalizes its arguments
 * and hands them to a {@link Renderer} (a 2D context by default), which holds the drawing state.
 *
 * - Shapes are filled, then stroked, according to `fill()` / `noFill()` and `stroke()` / `noStroke()`.
 * - `push()` / `pop()` save the renderer state (transform, styles, font).
 * - Angles are in radians. In a Y-up space (`yUp`), positive angles turn anticlockwise and the
 *   text and images are drawn upright.
 * - `resetTransform()` goes back to the base transform of the current space (world or HUD),
 *   which the runtime sets with `setBaseTransform()`.
 */
export class Graphics {
    public readonly renderer: Renderer;
    #base: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
    #yUp = false;
    #width: number;
    #height: number;
    #pixelRatio = 1;

    public constructor(renderer: Renderer, width = 0, height = 0) {
        this.renderer = renderer;
        this.#width = width;
        this.#height = height;
    }

    /**
     * The native 2D context (`CanvasRenderingContext2D`, or `OffscreenCanvasRenderingContext2D` for a canvas off the
     * page), with the current transform and styles already set.
     * Only the 2D renderer has one: with another, use `sketch.renderer`.
     */
    public get context(): Context2D {
        if (this.renderer instanceof Canvas2dRenderer) {
            return this.renderer.context;
        }

        throw new Error(
            `Graphics.context: the "${this.renderer.kind}" renderer has no 2D context. Use sketch.renderer for its native API.`,
        );
    }

    /** Width of the drawing surface, in CSS pixels. */
    public get width(): number {
        return this.#width;
    }

    /** Height of the drawing surface, in CSS pixels. */
    public get height(): number {
        return this.#height;
    }

    public get pixelRatio(): number {
        return this.#pixelRatio;
    }

    /** True when the current space has its Y axis pointing up. */
    public get yUp(): boolean {
        return this.#yUp;
    }

    /** Number of `push()` not yet popped. */
    public get stackDepth(): number {
        return this.renderer.depth;
    }

    // ── runtime ──────────────────────────────────────────────────────────

    /** Size of the surface (CSS pixels) and its pixel ratio: used by `width`/`height` and the shadows. */
    public setViewport(width: number, height: number, pixelRatio = 1): this {
        this.#width = width;
        this.#height = height;
        this.#pixelRatio = pixelRatio;
        return this;
    }

    /** Sets the transform of the current space (device pixels) and applies it; `yUp` keeps text and images upright. */
    public setBaseTransform(matrix: Mat3, yUp = false): this {
        this.#base = matrix.toCanvasTransform();
        this.#yUp = yUp;
        this.renderer.setTransform(...this.#base);
        return this;
    }

    /** Pops until `stackDepth` is `depth`: rebalances the stack after an exception or a missing `pop()`. */
    public popTo(depth = 0): this {
        this.renderer.restoreTo(depth);
        return this;
    }

    // ── state ────────────────────────────────────────────────────────────

    public push(): this {
        this.renderer.save();
        return this;
    }

    /** Restores the state of the matching `push()`; does nothing on an empty stack. */
    public pop(): this {
        this.renderer.restore();
        return this;
    }

    // ── surface ──────────────────────────────────────────────────────────

    /** Erases the whole surface, whatever the transform. */
    public clear(): this {
        this.renderer.clear();
        return this;
    }

    /** Paints the whole surface, whatever the transform, alpha or blend mode. */
    public background(...color: PaintArgs): this {
        this.renderer.background(paintOf(...color));
        return this;
    }

    // ── styles ───────────────────────────────────────────────────────────

    public fill(...color: PaintArgs): this {
        this.renderer.setFill(paintOf(...color));
        return this;
    }

    public noFill(): this {
        this.renderer.setFill(null);
        return this;
    }

    public stroke(...color: PaintArgs): this {
        this.renderer.setStroke(paintOf(...color));
        return this;
    }

    public noStroke(): this {
        this.renderer.setStroke(null);
        return this;
    }

    /** Line width, in the units of the current transform. */
    public strokeWeight(weight: number): this {
        this.renderer.setLineWidth(weight);
        return this;
    }

    public lineCap(cap: CanvasLineCap): this {
        this.renderer.setLineCap(cap);
        return this;
    }

    public lineJoin(join: CanvasLineJoin): this {
        this.renderer.setLineJoin(join);
        return this;
    }

    /** Dash pattern (`[]` for a solid line) and its offset. */
    public lineDash(segments: readonly number[], offset = 0): this {
        this.renderer.setLineDash(segments, offset);
        return this;
    }

    /** Global opacity, in [0, 1]. */
    public alpha(alpha: number): this {
        this.renderer.setAlpha(Math.min(Math.max(alpha, 0), 1));
        return this;
    }

    /**
     * How the next drawings mix with what is under them: a name of `globalCompositeOperation` (`"multiply"`,
     * `"screen"`…), or `"normal"` (`"source-over"`) and `"add"` (`"lighter"`).
     */
    public blendMode(mode: BlendMode): this {
        this.renderer.setBlendMode(mode);
        return this;
    }

    /**
     * Filters the colors of the next drawings, until `pop()` or `noFilter()`: the filters of
     * `@noxfly/canvas/filters` (`grayscale()`, `hueRotate(angle)`…), or lists of them, applied in order. It replaces
     * the filters set before; without argument, it removes them. A color filter costs no layer: the colors are changed
     * as they are drawn (on the CPU in Canvas2D, an image through `ctx.filter` or a filtered copy; in the shader on
     * WebGL). The uniforms of the filters are read here: after a change, call `filter()` again (each frame, in `draw`).
     * The background is not filtered.
     */
    public filter(...filters: FilterInput[]): this {
        this.renderer.setFilter(filterChain(filters));
        return this;
    }

    /** Removes the filters set by `filter()`. */
    public noFilter(): this {
        this.renderer.setFilter(null);
        return this;
    }

    /**
     * Draws what `draw` draws as a group: apart, then onto what is under it as a whole. `filter`, `blend` and `alpha`
     * apply to the group, not to each drawing: two overlapping shapes of a group at 50 % do not show through each
     * other, a blur blurs them together. Inside, the opacity is 1, the blend mode normal, with no shadow nor filter;
     * the transform, the clip and the styles are kept, and the state is back as it was after. The alpha, the blend
     * mode and the filters of the state apply to the group too, after its own. `bounds`, a rectangle of the current
     * space that holds what is drawn, keeps the layer small. Layers nest.
     *
     * ```js
     * g.layer({ alpha: 0.5, filter: dropShadow() }, () => {
     *     g.fill("#4fc3f7").rect(-60, -40, 120, 80, 12);
     *     g.fill("#0b3d5c").circle(0, 0, 24);
     * });
     * ```
     */
    public layer(options: LayerOptions, draw: () => void): this {
        const renderer = this.renderer;
        const filters = options.filter;
        const alpha = Math.min(Math.max(options.alpha ?? 1, 0), 1);
        let chain: FilterChain | null = null;

        if (Array.isArray(filters)) {
            chain = filterChain(filters as readonly FilterInput[]);
        } else if (filters) {
            chain = filterChain([filters as FilterInput]);
        }

        if (!renderer.beginLayer || !renderer.endLayer) {
            // a renderer without layers draws the group as its drawings
            const depth = renderer.depth;
            renderer.save();
            renderer.setAlpha(renderer.alpha * alpha);

            if (options.blend) {
                renderer.setBlendMode(options.blend);
            }

            try {
                draw();
            } finally {
                renderer.restoreTo(depth);
            }

            return this;
        }

        const bounds = options.bounds ? this.#pixelBox(options.bounds) : null;
        renderer.beginLayer({ filter: chain, blend: options.blend ?? null, alpha, bounds });

        try {
            draw();
        } finally {
            renderer.endLayer();
        }

        return this;
    }

    /** The box in device pixels of a rectangle of the current space. */
    #pixelBox(rect: LayerBounds): PixelBox {
        const [a, b, c, d, e, f] = this.renderer.getTransform();
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;

        for (let corner = 0; corner < 4; corner++) {
            const x = rect.x + (corner & 1 ? rect.width : 0);
            const y = rect.y + (corner & 2 ? rect.height : 0);
            const px = a * x + c * y + e;
            const py = b * x + d * y + f;
            x0 = Math.min(x0, px);
            y0 = Math.min(y0, py);
            x1 = Math.max(x1, px);
            y1 = Math.max(y1, py);
        }

        return { x0, y0, x1, y1 };
    }

    /**
     * Shadow of the next shapes. Blur and offsets are in CSS pixels on screen, whatever the transform
     * (camera zoom and rotation included). `offsetY` follows the Y axis of the space `shadow()` is
     * called in: in a Y-up space (the world, by default) a positive `offsetY` moves the shadow up, in
     * a Y-down space (the HUD) down.
     */
    public shadow(color: Color | string, blur: number, offsetX = 0, offsetY = 0): this {
        const ratio = this.#pixelRatio;
        // the renderer takes device pixels, Y down
        const screenOffsetY = this.#yUp ? -offsetY : offsetY;
        this.renderer.setShadow(color, blur * ratio, offsetX * ratio, screenOffsetY * ratio);
        return this;
    }

    public noShadow(): this {
        this.renderer.clearShadow();
        return this;
    }

    /** Image smoothing: `false` keeps pixel art sharp. */
    public smoothing(enabled: boolean): this {
        this.renderer.setSmoothing(enabled);
        return this;
    }

    public linearGradient(x1: number, y1: number, x2: number, y2: number, stops: readonly ColorStop[]): Gradient {
        return new Gradient("linear", [x1, y1, x2, y2], stops);
    }

    /** Gradient between the circles (x0, y0, r0) and (x1, y1, r1). */
    public radialGradient(
        x0: number,
        y0: number,
        r0: number,
        x1: number,
        y1: number,
        r1: number,
        stops: readonly ColorStop[],
    ): Gradient {
        return new Gradient("radial", [x0, y0, r0, x1, y1, r1], stops);
    }

    public conicGradient(startAngle: number, x: number, y: number, stops: readonly ColorStop[]): Gradient {
        return new Gradient("conic", [startAngle, x, y], stops);
    }

    /** `image` repeated over the shapes it fills: `fill(g.pattern(image))`. */
    public pattern(image: ImageSource, repetition: PatternRepetition = "repeat"): Pattern {
        return new Pattern(image, repetition);
    }

    // ── transforms ───────────────────────────────────────────────────────

    /**
     * The area of the current space that shows on the surface (its bounding box when the transform turns):
     * what is worth drawing, whatever the camera. Empty when the transform cannot be undone.
     */
    public visibleBounds(out: Rect = new Rect()): Rect {
        const inverse = Mat3.fromCanvasTransform(...this.renderer.getTransform()).invert();

        if (!inverse) {
            return out.set(0, 0, 0, 0);
        }

        const w = this.#width * this.#pixelRatio;
        const h = this.#height * this.#pixelRatio;
        const e = inverse.elements;
        const at = (x: number, y: number): { x: number; y: number } => ({
            x: (e[0] as number) * x + (e[3] as number) * y + (e[6] as number),
            y: (e[1] as number) * x + (e[4] as number) * y + (e[7] as number),
        });
        const box = Rect.fromPoints([at(0, 0), at(w, 0), at(0, h), at(w, h)]);
        return out.set(box.x, box.y, box.width, box.height);
    }

    public translate(x: number, y: number): this {
        this.renderer.translate(x, y);
        return this;
    }

    /** Rotation in radians: anticlockwise in a Y-up space, clockwise in a Y-down one. */
    public rotate(angle: number): this {
        this.renderer.rotate(angle);
        return this;
    }

    public scale(x: number, y = x): this {
        this.renderer.scale(x, y);
        return this;
    }

    /** Multiplies the current transform by `matrix`. */
    public transform(matrix: Mat3): this {
        this.renderer.transform(...matrix.toCanvasTransform());
        return this;
    }

    /** Back to the base transform of the current space. */
    public resetTransform(): this {
        this.renderer.setTransform(...this.#base);
        return this;
    }

    // ── shapes ───────────────────────────────────────────────────────────

    /** A dot of the stroke color, as wide as the stroke weight. */
    public point(x: number, y: number): this {
        this.renderer.point(x, y);
        return this;
    }

    public line(x1: number, y1: number, x2: number, y2: number): this {
        this.renderer.line(x1, y1, x2, y2);
        return this;
    }

    /** Rectangle from (x, y) to (x + width, y + height), with optional rounded corners. */
    public rect(x: number, y: number, width: number, height: number, radii?: number | readonly number[]): this {
        this.renderer.rect(x, y, width, height, radii);
        return this;
    }

    public circle(x: number, y: number, radius: number): this {
        this.renderer.circle(x, y, Math.abs(radius));
        return this;
    }

    public ellipse(x: number, y: number, radiusX: number, radiusY: number, rotation = 0): this {
        this.renderer.ellipse(x, y, Math.abs(radiusX), Math.abs(radiusY), rotation);
        return this;
    }

    /** Arc from `start` to `end` (radians, increasing angles). */
    public arc(x: number, y: number, radius: number, start: number, end: number, mode: ArcMode = "open"): this {
        this.renderer.arc(x, y, Math.abs(radius), start, end, mode);
        return this;
    }

    public triangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): this {
        this.renderer.triangle(x1, y1, x2, y2, x3, y3);
        return this;
    }

    /** Closed shape through `points`: filled and stroked. */
    public polygon(points: Points): this {
        assertPoints(points);
        this.renderer.polygon(points);
        return this;
    }

    /** Open line through `points`: stroked only. */
    public polyline(points: Points): this {
        assertPoints(points);
        this.renderer.polyline(points);
        return this;
    }

    /**
     * An SVG path string, a `Path` or, in 2D only, a `Path2D`. Throws a `SyntaxError` on an invalid
     * string.
     */
    public path(path: string | Path | Path2D): this {
        this.renderer.path(path);
        return this;
    }

    // ── text ─────────────────────────────────────────────────────────────

    /** Font size in pixels (units of the current transform). */
    public textSize(size: number): this {
        this.renderer.setFontSize(size);
        return this;
    }

    public textFont(family: string): this {
        this.renderer.setFontFamily(family);
        return this;
    }

    /** CSS font style and weight, e.g. `'bold'`, `'italic'`, `'italic 300'`. */
    public textStyle(style: string): this {
        this.renderer.setFontStyle(style);
        return this;
    }

    public textAlign(horizontal: CanvasTextAlign, vertical?: CanvasTextBaseline): this {
        this.renderer.setTextAlign(horizontal, vertical);
        return this;
    }

    /** Distance between two lines of a multi-line text; `null`: 1.2 × the font size. */
    public textLeading(leading: number | null): this {
        this.renderer.setLeading(leading);
        return this;
    }

    /**
     * Filled text at (x, y); `\n` starts a new line, below the previous one on screen. A {@link TextDrawable}
     * (a `TextBlock` of `@noxfly/canvas/text`) draws itself there, with its anchor on (x, y).
     */
    public text(value: string | number | TextDrawable, x: number, y: number): this {
        if (typeof value === "object") {
            value.draw(this, x, y);
            return this;
        }

        this.renderer.text(String(value), x, y, this.#yUp);
        return this;
    }

    /** Outline of a text at (x, y), with the stroke paint and the stroke weight: draw it before the filled text. */
    public strokeText(value: string | number, x: number, y: number): this {
        this.renderer.strokeText(String(value), x, y, this.#yUp);
        return this;
    }

    public measureText(value: string | number): TextMetrics {
        return this.renderer.measureText(String(value));
    }

    /** Width of the widest line of `value`. */
    public textWidth(value: string | number): number {
        let width = 0;

        for (const line of String(value).split("\n")) {
            const lineWidth = this.renderer.measureText(line).width;
            width = Math.max(width, lineWidth);
        }

        return width;
    }

    // ── images ───────────────────────────────────────────────────────────

    /**
     * Draws `image` over the rectangle from (x, y) to (x + width, y + height), upright in a Y-up
     * space. The size defaults to the image's own.
     */
    public image(source: ImageSource, x: number, y: number, width?: number, height?: number): this {
        const image = imageOf(source);

        if (width === undefined || height === undefined) {
            const [w, h] = sourceSize(image);
            width ??= w;
            height ??= h;
        }

        this.renderer.image(image, x, y, width, height, this.#yUp);
        return this;
    }

    /**
     * Draws triangles: deformed sprites (flags, water, a wobbling slime), terrains, ribbons, SVG shapes
     * cut into pieces. With an `image`, each triangle shows what its `uvs` point at (`v` goes down the image,
     * and the picture is not flipped for a Y-up space: say where its top goes). Without, it takes the per-vertex
     * `colors`, or else the current fill. The transform, the clip, the opacity and the blend mode apply as usual.
     *
     * In Canvas2D each triangle is clipped and drawn alone: past 2000 of them it gets slow (it warns once).
     */
    public mesh(mesh: MeshData & { image?: ImageSource }): this {
        const { image, ...data } = mesh;
        this.renderer.mesh(data, image === undefined ? undefined : imageOf(image));
        return this;
    }

    /**
     * Draws a vector picture imported with `importSvg()` (from `@noxfly/canvas/assets`) with its middle on (x, y),
     * `scale` times its size. The picture is Y up: in a Y-down space, import it with `{ flipY: false }`.
     */
    public svg(svg: { draw(g: Graphics, x: number, y: number, scale: number): void }, x = 0, y = 0, scale = 1): this {
        svg.draw(this, x, y, scale);
        return this;
    }

    /**
     * Draws a frame of a sprite sheet, upright, with its `anchor` on (x, y): the pivot the atlas gives, or the middle
     * of the frame, unless `anchorX` and `anchorY` (0 to 1, from the top-left of the picture) say otherwise. The size
     * defaults to the frame's own, times `scale`. `rotation` turns it round the anchor, in the direction of the
     * transform. `tint` multiplies its colors (in 2D, a tinted copy of the frame is made once and kept; a tint that changes each frame makes a copy each frame).
     *
     * A frame an atlas trimmed keeps its whole picture: the anchor and the size refer to it, and the trimmed
     * pixels are drawn where they belong in it.
     */
    public sprite(sheet: SpriteSheet, frame: FrameRef, x: number, y: number, options: SpriteOptions = {}): this {
        const part = sheet.frame(frame);
        const [sourceWidth, sourceHeight] = frameSize(part);
        const scale = options.scale ?? 1;
        const width = options.width ?? sourceWidth * scale;
        const height = options.height ?? sourceHeight * scale;
        const anchorX = options.anchorX ?? part.pivotX ?? 0.5;
        const anchorY = options.anchorY ?? part.pivotY ?? 0.5;
        const rotation = options.rotation ?? 0;
        const flipX = options.flipX === true;
        const flipY = options.flipY === true;
        const turned = rotation !== 0 || flipX || flipY;
        // the lowest corner of the picture: the top of the picture is up on the screen, whatever the axis
        const left = -width * anchorX;
        const bottom = this.#yUp ? -height * (1 - anchorY) : -height * anchorY;
        const tint = typeof options.tint === "string" ? Color.parse(options.tint) : options.tint;
        const plain = part.sourceWidth === undefined && part.rotated !== true;

        if (turned) {
            this.renderer.save();
            this.renderer.translate(x, y);
            this.renderer.rotate(rotation);
            this.renderer.scale(flipX ? -1 : 1, flipY ? -1 : 1);
        }

        const originX = turned ? left : x + left;
        const originY = turned ? bottom : y + bottom;

        if (plain) {
            this.renderer.image(sheet.image, originX, originY, width, height, this.#yUp, part, tint);
        } else {
            const box = { x: originX, y: originY, width, height };
            this.#drawTrimmed(sheet, part, box, tint);
        }

        if (turned) {
            this.renderer.restore();
        }

        return this;
    }

    /**
     * Draws a {@link NineSlice} over the rectangle from (x, y) to (x + width, y + height), like `image()`: the corners
     * keep their size (times `scale`), the edges and the middle fill the rest. A panel smaller than its borders
     * shrinks them. `tint` multiplies the colors.
     */
    public nineSlice(
        panel: NineSlice,
        x: number,
        y: number,
        width: number,
        height: number,
        options: { scale?: number; tint?: Color | string } = {},
    ): this {
        const tint = typeof options.tint === "string" ? Color.parse(options.tint) : options.tint;

        for (const piece of panel.pieces(width, height, options.scale ?? 1)) {
            // the pieces are placed from the top of the panel, which is its highest side in a Y-up space
            const pieceY = this.#yUp ? y + height - piece.y - piece.height : y + piece.y;
            this.renderer.image(
                panel.image,
                x + piece.x,
                pieceY,
                piece.width,
                piece.height,
                this.#yUp,
                piece.source,
                tint,
            );
        }

        return this;
    }

    /** Draws the pixels of a trimmed or rotated frame in the box its whole picture would fill. */
    #drawTrimmed(
        sheet: SpriteSheet,
        part: SpriteFrame,
        box: { x: number; y: number; width: number; height: number },
        tint: Color | undefined,
    ): void {
        const [sourceWidth, sourceHeight] = frameSize(part);
        const stretchX = box.width / sourceWidth;
        const stretchY = box.height / sourceHeight;
        const offsetX = part.offsetX ?? 0;
        const offsetY = part.offsetY ?? 0;
        const innerWidth = part.width * stretchX;
        const innerHeight = part.height * stretchY;
        // the offset is from the top of the picture, which is its highest side in a Y-up space
        const innerX = box.x + offsetX * stretchX;
        const innerY = this.#yUp
            ? box.y + (sourceHeight - offsetY - part.height) * stretchY
            : box.y + offsetY * stretchY;

        if (part.rotated !== true) {
            this.renderer.image(sheet.image, innerX, innerY, innerWidth, innerHeight, this.#yUp, part, tint);
            return;
        }

        // stored turned 90° clockwise: stand it up by turning it back round its center
        const stored = { x: part.x, y: part.y, width: part.height, height: part.width };
        const turn = this.#yUp ? Math.PI / 2 : -Math.PI / 2;
        this.renderer.save();
        this.renderer.translate(innerX + innerWidth / 2, innerY + innerHeight / 2);
        this.renderer.rotate(turn);
        this.renderer.image(
            sheet.image,
            -innerHeight / 2,
            -innerWidth / 2,
            innerHeight,
            innerWidth,
            this.#yUp,
            stored,
            tint,
        );
        this.renderer.restore();
    }

    // ── pixels ───────────────────────────────────────────────────────────

    /**
     * The pixels of the whole canvas: device pixels (`width × pixelRatio` wide), from the top-left,
     * RGBA bytes, whatever the transform or the axis.
     */
    public loadPixels(): ImageData {
        return this.renderer.loadPixels();
    }

    /** Writes `pixels` at (x, y), in device pixels from the top-left, whatever the transform. */
    public updatePixels(pixels: ImageData, x = 0, y = 0): this {
        this.renderer.updatePixels(pixels, x, y);
        return this;
    }

    /** Blank (transparent) pixels, to fill and then draw with `updatePixels` or `image`. */
    public createImageData(width: number, height: number): ImageData {
        const pixelWidth = Math.max(1, Math.round(width));
        const pixelHeight = Math.max(1, Math.round(height));
        return this.renderer.createImageData(pixelWidth, pixelHeight);
    }
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Color } from "../core/color/color";
import type { Mat3 } from "../core/geometry/mat3";
import type { Vec2Like } from "../core/geometry/vec-like";
import { type PaintArgs, toCanvasStyle } from "./paint";
import { Path } from "./path";
import { svgPath2D } from "./path2d";

const TAU: number = Math.PI * 2;

/** Points as objects (`[{x, y}, …]`) or as flat coordinates (`[x0, y0, x1, y1, …]`). */
export type Points = readonly Vec2Like[] | ArrayLike<number>;

/** `'open'`: the arc alone; `'chord'`: closed by a segment; `'pie'`: closed through the center. */
export type ArcMode = "open" | "chord" | "pie";

/** One stop of a gradient: offset in [0, 1] and color. */
export type ColorStop = readonly [offset: number, color: Color | string];

/** Values kept by `push()` besides the context state: fill on, stroke on, font size, family, style, leading. */
const STACK_STRIDE = 6;

interface SizedSource {
    width: number | { baseVal: { value: number } };
    height: number | { baseVal: { value: number } };
}

function sourceSize(image: CanvasImageSource): [number, number] {
    if ("naturalWidth" in image) {
        return [image.naturalWidth, image.naturalHeight];
    }

    if ("videoWidth" in image) {
        return [image.videoWidth, image.videoHeight];
    }

    if ("displayWidth" in image) {
        return [image.displayWidth, image.displayHeight];
    }

    const { width, height } = image as SizedSource;
    const sourceWidth = typeof width === "number" ? width : width.baseVal.value;
    const sourceHeight = typeof height === "number" ? height : height.baseVal.value;
    return [sourceWidth, sourceHeight];
}

/**
 * Chainable drawing API over a 2D context: `g.fill('tomato').noStroke().circle(0, 0, 20)`.
 *
 * - Shapes are filled, then stroked, according to `fill()` / `noFill()` and `stroke()` / `noStroke()`.
 * - `push()` / `pop()` save the context state and the Graphics state (fill and stroke on/off, font).
 * - Angles are in radians. In a Y-up space (`yUp`), positive angles turn anticlockwise and the
 *   text and images are drawn upright.
 * - `resetTransform()` goes back to the base transform of the current space (world or HUD),
 *   which the runtime sets with `setBaseTransform()`.
 */
export class Graphics {
    public readonly context: CanvasRenderingContext2D;
    #fill = true;
    #stroke = true;
    #fontSize = 14;
    #fontFamily = "sans-serif";
    #fontStyle = "normal";
    #leading: number | null = null;
    #stack: (boolean | number | string | null)[] = [];
    #base: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
    #yUp = false;
    #width: number;
    #height: number;
    #pixelRatio = 1;

    public constructor(context: CanvasRenderingContext2D, width = 0, height = 0) {
        this.context = context;
        this.#width = width;
        this.#height = height;
        context.fillStyle = "#ffffff";
        context.strokeStyle = "#000000";
        context.lineWidth = 1;
        this.#applyFont();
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
        return this.#stack.length / STACK_STRIDE;
    }

    // ── runtime ──────────────────────────────────────────────────────────

    /** Size of the surface (CSS pixels) and its pixel ratio: used by `clear()`, `background()` and `width`/`height`. */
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
        this.context.setTransform(...this.#base);
        return this;
    }

    /** Pops until `stackDepth` is `depth`: rebalances the stack after an exception or a missing `pop()`. */
    public popTo(depth = 0): this {
        while (this.stackDepth > depth) {
            this.pop();
        }

        return this;
    }

    // ── state ────────────────────────────────────────────────────────────

    public push(): this {
        this.#stack.push(this.#fill, this.#stroke, this.#fontSize, this.#fontFamily, this.#fontStyle, this.#leading);
        this.context.save();
        return this;
    }

    /** Restores the state of the matching `push()`; does nothing on an empty stack. */
    public pop(): this {
        if (this.#stack.length === 0) {
            return this;
        }

        const s = this.#stack;
        this.#leading = s.pop() as number | null;
        this.#fontStyle = s.pop() as string;
        this.#fontFamily = s.pop() as string;
        this.#fontSize = s.pop() as number;
        this.#stroke = s.pop() as boolean;
        this.#fill = s.pop() as boolean;
        this.context.restore();
        return this;
    }

    // ── surface ──────────────────────────────────────────────────────────

    /** Erases the whole surface, whatever the transform. */
    public clear(): this {
        const ctx = this.context;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.#deviceWidth(), this.#deviceHeight());
        ctx.restore();
        return this;
    }

    /** Paints the whole surface, whatever the transform, alpha or blend mode. */
    public background(...color: PaintArgs): this {
        const ctx = this.context;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
        ctx.fillStyle = toCanvasStyle(...color);
        ctx.fillRect(0, 0, this.#deviceWidth(), this.#deviceHeight());
        ctx.restore();
        return this;
    }

    // ── styles ───────────────────────────────────────────────────────────

    public fill(...color: PaintArgs): this {
        this.context.fillStyle = toCanvasStyle(...color);
        this.#fill = true;
        return this;
    }

    public noFill(): this {
        this.#fill = false;
        return this;
    }

    public stroke(...color: PaintArgs): this {
        this.context.strokeStyle = toCanvasStyle(...color);
        this.#stroke = true;
        return this;
    }

    public noStroke(): this {
        this.#stroke = false;
        return this;
    }

    /** Line width, in the units of the current transform. */
    public strokeWeight(weight: number): this {
        this.context.lineWidth = weight;
        return this;
    }

    public lineCap(cap: CanvasLineCap): this {
        this.context.lineCap = cap;
        return this;
    }

    public lineJoin(join: CanvasLineJoin): this {
        this.context.lineJoin = join;
        return this;
    }

    /** Dash pattern (`[]` for a solid line) and its offset. */
    public lineDash(segments: readonly number[], offset = 0): this {
        this.context.setLineDash(segments as number[]);
        this.context.lineDashOffset = offset;
        return this;
    }

    /** Global opacity, in [0, 1]. */
    public alpha(alpha: number): this {
        this.context.globalAlpha = Math.min(Math.max(alpha, 0), 1);
        return this;
    }

    public blendMode(mode: GlobalCompositeOperation): this {
        this.context.globalCompositeOperation = mode;
        return this;
    }

    /**
     * Shadow of the next shapes. Blur and offsets are in CSS pixels on screen, whatever the transform
     * (camera zoom and rotation included). `offsetY` follows the Y axis of the space `shadow()` is
     * called in: in a Y-up space (the world, by default) a positive `offsetY` moves the shadow up, in
     * a Y-down space (the HUD) down.
     */
    public shadow(color: Color | string, blur: number, offsetX = 0, offsetY = 0): this {
        const ctx = this.context;
        // the canvas shadow offsets are in device pixels, Y down
        const screenOffsetY = this.#yUp ? -offsetY : offsetY;
        ctx.shadowColor = toCanvasStyle(color) as string;
        ctx.shadowBlur = blur * this.#pixelRatio;
        ctx.shadowOffsetX = offsetX * this.#pixelRatio;
        ctx.shadowOffsetY = screenOffsetY * this.#pixelRatio;
        return this;
    }

    public noShadow(): this {
        const ctx = this.context;
        ctx.shadowColor = "rgba(0, 0, 0, 0)";
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        return this;
    }

    /** Image smoothing: `false` keeps pixel art sharp. */
    public smoothing(enabled: boolean): this {
        this.context.imageSmoothingEnabled = enabled;
        return this;
    }

    public linearGradient(x1: number, y1: number, x2: number, y2: number, stops: readonly ColorStop[]): CanvasGradient {
        const gradient = this.context.createLinearGradient(x1, y1, x2, y2);
        return this.#stops(gradient, stops);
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
    ): CanvasGradient {
        const gradient = this.context.createRadialGradient(x0, y0, r0, x1, y1, r1);
        return this.#stops(gradient, stops);
    }

    public conicGradient(startAngle: number, x: number, y: number, stops: readonly ColorStop[]): CanvasGradient {
        const gradient = this.context.createConicGradient(startAngle, x, y);
        return this.#stops(gradient, stops);
    }

    // ── transforms ───────────────────────────────────────────────────────

    public translate(x: number, y: number): this {
        this.context.translate(x, y);
        return this;
    }

    /** Rotation in radians: anticlockwise in a Y-up space, clockwise in a Y-down one. */
    public rotate(angle: number): this {
        this.context.rotate(angle);
        return this;
    }

    public scale(x: number, y = x): this {
        this.context.scale(x, y);
        return this;
    }

    /** Multiplies the current transform by `matrix`. */
    public transform(matrix: Mat3): this {
        this.context.transform(...matrix.toCanvasTransform());
        return this;
    }

    /** Back to the base transform of the current space. */
    public resetTransform(): this {
        this.context.setTransform(...this.#base);
        return this;
    }

    // ── shapes ───────────────────────────────────────────────────────────

    /** A dot of the stroke color, as wide as the stroke weight. */
    public point(x: number, y: number): this {
        if (!this.#stroke) {
            return this;
        }

        const ctx = this.context;
        const fill = ctx.fillStyle;
        ctx.fillStyle = ctx.strokeStyle;
        ctx.beginPath();
        ctx.arc(x, y, ctx.lineWidth / 2, 0, TAU);
        ctx.fill();
        ctx.fillStyle = fill;
        return this;
    }

    public line(x1: number, y1: number, x2: number, y2: number): this {
        if (!this.#stroke) {
            return this;
        }

        const ctx = this.context;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        return this;
    }

    /** Rectangle from (x, y) to (x + width, y + height), with optional rounded corners. */
    public rect(x: number, y: number, width: number, height: number, radii?: number | readonly number[]): this {
        const ctx = this.context;
        ctx.beginPath();

        if (radii === undefined) {
            ctx.rect(x, y, width, height);
        } else {
            ctx.roundRect(x, y, width, height, radii as number | number[]);
        }

        return this.#paint();
    }

    public circle(x: number, y: number, radius: number): this {
        const ctx = this.context;
        ctx.beginPath();
        ctx.arc(x, y, Math.abs(radius), 0, TAU);
        return this.#paint();
    }

    public ellipse(x: number, y: number, radiusX: number, radiusY: number, rotation = 0): this {
        const ctx = this.context;
        ctx.beginPath();
        ctx.ellipse(x, y, Math.abs(radiusX), Math.abs(radiusY), rotation, 0, TAU);
        return this.#paint();
    }

    /** Arc from `start` to `end` (radians, increasing angles). */
    public arc(x: number, y: number, radius: number, start: number, end: number, mode: ArcMode = "open"): this {
        const ctx = this.context;
        ctx.beginPath();

        if (mode === "pie") {
            ctx.moveTo(x, y);
        }

        ctx.arc(x, y, Math.abs(radius), start, end);

        if (mode !== "open") {
            ctx.closePath();
        }

        return this.#paint();
    }

    public triangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): this {
        const ctx = this.context;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.lineTo(x3, y3);
        ctx.closePath();
        return this.#paint();
    }

    /** Closed shape through `points`: filled and stroked. */
    public polygon(points: Points): this {
        const traced = this.#trace(points, true);

        if (traced) {
            this.#paint();
        }

        return this;
    }

    /** Open line through `points`: stroked only. */
    public polyline(points: Points): this {
        if (this.#trace(points, false) && this.#stroke) {
            this.context.stroke();
        }

        return this;
    }

    /** An SVG path string, a `Path` or a `Path2D`. Throws a `SyntaxError` on an invalid string. */
    public path(path: string | Path | Path2D): this {
        let p: Path2D;

        if (typeof path === "string") {
            p = svgPath2D(path);
        } else if (path instanceof Path) {
            p = path.toPath2D();
        } else {
            p = path;
        }

        if (this.#fill) {
            this.context.fill(p);
        }

        if (this.#stroke) {
            this.context.stroke(p);
        }

        return this;
    }

    // ── text ─────────────────────────────────────────────────────────────

    /** Font size in pixels (units of the current transform). */
    public textSize(size: number): this {
        this.#fontSize = size;
        return this.#applyFont();
    }

    public textFont(family: string): this {
        this.#fontFamily = family;
        return this.#applyFont();
    }

    /** CSS font style and weight, e.g. `'bold'`, `'italic'`, `'italic 300'`. */
    public textStyle(style: string): this {
        this.#fontStyle = style;
        return this.#applyFont();
    }

    public textAlign(horizontal: CanvasTextAlign, vertical?: CanvasTextBaseline): this {
        this.context.textAlign = horizontal;

        if (vertical) {
            this.context.textBaseline = vertical;
        }

        return this;
    }

    /** Distance between two lines of a multi-line text; `null`: 1.2 × the font size. */
    public textLeading(leading: number | null): this {
        this.#leading = leading;
        return this;
    }

    /** Filled text at (x, y); `\n` starts a new line, below the previous one on screen. */
    public text(value: string | number, x: number, y: number): this {
        if (!this.#fill) {
            return this;
        }

        const ctx = this.context;
        const str = String(value);

        if (this.#yUp) {
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(1, -1);
            x = 0;
            y = 0;
        }

        if (str.includes("\n")) {
            const leading = this.#leading ?? this.#fontSize * 1.2;
            const lines = str.split("\n");

            for (let i = 0; i < lines.length; i++) {
                ctx.fillText(lines[i] as string, x, y + i * leading);
            }
        } else {
            ctx.fillText(str, x, y);
        }

        if (this.#yUp) {
            ctx.restore();
        }

        return this;
    }

    public measureText(value: string | number): TextMetrics {
        return this.context.measureText(String(value));
    }

    /** Width of the widest line of `value`. */
    public textWidth(value: string | number): number {
        let width = 0;

        for (const line of String(value).split("\n")) {
            const lineWidth = this.context.measureText(line).width;
            width = Math.max(width, lineWidth);
        }

        return width;
    }

    // ── images ───────────────────────────────────────────────────────────

    /**
     * Draws `image` over the rectangle from (x, y) to (x + width, y + height), upright in a Y-up
     * space. The size defaults to the image's own.
     */
    public image(image: CanvasImageSource, x: number, y: number, width?: number, height?: number): this {
        const ctx = this.context;

        if (width === undefined || height === undefined) {
            const [w, h] = sourceSize(image);
            width ??= w;
            height ??= h;
        }

        if (this.#yUp) {
            ctx.save();
            ctx.translate(x, y + height);
            ctx.scale(1, -1);
            ctx.drawImage(image, 0, 0, width, height);
            ctx.restore();
        } else {
            ctx.drawImage(image, x, y, width, height);
        }

        return this;
    }

    // ── pixels ───────────────────────────────────────────────────────────

    /**
     * The pixels of the whole canvas: device pixels (`width × pixelRatio` wide), from the top-left,
     * RGBA bytes, whatever the transform or the axis.
     */
    public loadPixels(): ImageData {
        return this.context.getImageData(0, 0, this.#deviceWidth(), this.#deviceHeight());
    }

    /** Writes `pixels` at (x, y), in device pixels from the top-left, whatever the transform. */
    public updatePixels(pixels: ImageData, x = 0, y = 0): this {
        this.context.putImageData(pixels, x, y);
        return this;
    }

    /** Blank (transparent) pixels, to fill and then draw with `updatePixels` or `image`. */
    public createImageData(width: number, height: number): ImageData {
        const pixelWidth = Math.max(1, Math.round(width));
        const pixelHeight = Math.max(1, Math.round(height));
        return this.context.createImageData(pixelWidth, pixelHeight);
    }

    // ── internals ────────────────────────────────────────────────────────

    #paint(): this {
        if (this.#fill) {
            this.context.fill();
        }

        if (this.#stroke) {
            this.context.stroke();
        }

        return this;
    }

    #trace(points: Points, close: boolean): boolean {
        const ctx = this.context;
        const n = points.length;
        ctx.beginPath();

        if (n === 0) {
            return false;
        }

        if (typeof points[0] === "number") {
            const flat = points as ArrayLike<number>;

            if (n % 2 !== 0) {
                throw new RangeError(`Graphics: flat points need an even length, got ${n}`);
            }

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

    #stops(gradient: CanvasGradient, stops: readonly ColorStop[]): CanvasGradient {
        for (const [offset, color] of stops) {
            gradient.addColorStop(offset, toCanvasStyle(color) as string);
        }

        return gradient;
    }

    #applyFont(): this {
        this.context.font = `${this.#fontStyle} ${this.#fontSize}px ${this.#fontFamily}`;
        return this;
    }

    #deviceWidth(): number {
        return Math.round(this.#width * this.#pixelRatio);
    }

    #deviceHeight(): number {
        return Math.round(this.#height * this.#pixelRatio);
    }
}

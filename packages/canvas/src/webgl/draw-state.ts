/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { FilterChain } from "../render/filter";
import type { Shader } from "../render/shader";
import { type BlendFunc, SOURCE_OVER } from "./blend";
import type { PaintSource } from "./paint-slots";

/** A rectangle in device pixels, from the top-left: x0 y0 (included) to x1 y1 (excluded). */
export interface ClipBox {
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
}

/** What `save()` and `restore()` keep: everything a drawing call reads. @internal */
export class DrawState {
    /** Shape space to device pixels: `a b c d e f`, as `setTransform` takes them. */
    public readonly matrix = new Float64Array([1, 0, 0, 1, 0, 0]);
    /** Colors as `packRgba` makes them, or `null` for no fill / no stroke. */
    public fill: number | null = 0xffffffff;
    public stroke: number | null = 0xff000000;
    /** A gradient or a pattern, which the color above stands for (white): the shader evaluates it. */
    public fillPaint: PaintSource | null = null;
    public strokePaint: PaintSource | null = null;
    /**
     * The shader paints the fill and the stroke are, kept while they compile (drawn with their fallback color): once
     * built, the colors and paints above are made again from them.
     */
    public fillShader: Shader | null = null;
    public strokeShader: Shader | null = null;
    public lineWidth = 1;
    public lineCap: CanvasLineCap = "butt";
    public lineJoin: CanvasLineJoin = "miter";
    /** Lengths of the dashes and the gaps, `null` for a solid line. */
    public dash: readonly number[] | null = null;
    public dashOffset = 0;
    public alpha = 1;
    public blendMode: GlobalCompositeOperation = "source-over";
    public blend: BlendFunc = SOURCE_OVER;
    /** The code of an advanced blend mode (see `advancedMode`): drawn through a layer; 0 for none. */
    public advanced = 0;
    /** The color filters, `null` without (or when they change nothing): a matrix in the shader of the batch. */
    public filter: FilterChain | null = null;
    public clip: ClipBox | null = null;
    public smoothing = true;
    /** Pictures laid edge to edge (tiles): their edges are sharp, not smooth (two half-covered edges show as a seam). */
    public sharpEdges = false;
    public fontSize = 14;
    public fontFamily = "sans-serif";
    public fontStyle = "normal";
    public textAlign: CanvasTextAlign = "start";
    public textBaseline: CanvasTextBaseline = "alphabetic";
    /** Distance between two lines of text; `null`: 1.2 × the font size. */
    public leading: number | null = null;
    /** The shadow: its color as `packRgba` makes it (`null` for none), its blur and its offset, in device pixels. */
    public shadowColor: number | null = null;
    public shadowBlur = 0;
    public shadowX = 0;
    public shadowY = 0;

    public copyFrom(other: DrawState): this {
        this.matrix.set(other.matrix);
        this.fill = other.fill;
        this.stroke = other.stroke;
        this.fillPaint = other.fillPaint;
        this.strokePaint = other.strokePaint;
        this.fillShader = other.fillShader;
        this.strokeShader = other.strokeShader;
        this.lineWidth = other.lineWidth;
        this.lineCap = other.lineCap;
        this.lineJoin = other.lineJoin;
        this.dash = other.dash;
        this.dashOffset = other.dashOffset;
        this.alpha = other.alpha;
        this.blendMode = other.blendMode;
        this.blend = other.blend;
        this.advanced = other.advanced;
        this.filter = other.filter;
        this.clip = other.clip;
        this.smoothing = other.smoothing;
        this.sharpEdges = other.sharpEdges;
        this.fontSize = other.fontSize;
        this.fontFamily = other.fontFamily;
        this.fontStyle = other.fontStyle;
        this.textAlign = other.textAlign;
        this.textBaseline = other.textBaseline;
        this.leading = other.leading;
        this.shadowColor = other.shadowColor;
        this.shadowBlur = other.shadowBlur;
        this.shadowX = other.shadowX;
        this.shadowY = other.shadowY;
        return this;
    }

    /** Multiplies the transform by a translation, as `ctx.translate` does. */
    public translate(x: number, y: number): void {
        const m = this.matrix;
        m[4] = (m[0] as number) * x + (m[2] as number) * y + (m[4] as number);
        m[5] = (m[1] as number) * x + (m[3] as number) * y + (m[5] as number);
    }

    public rotate(angle: number): void {
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const m = this.matrix;
        const a = m[0] as number;
        const b = m[1] as number;
        const c = m[2] as number;
        const d = m[3] as number;
        m[0] = a * cos + c * sin;
        m[1] = b * cos + d * sin;
        m[2] = c * cos - a * sin;
        m[3] = d * cos - b * sin;
    }

    public scale(x: number, y: number): void {
        const m = this.matrix;
        m[0] = (m[0] as number) * x;
        m[1] = (m[1] as number) * x;
        m[2] = (m[2] as number) * y;
        m[3] = (m[3] as number) * y;
    }

    /** Multiplies the transform by the matrix `a b c d e f`, as `ctx.transform` does. */
    public transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
        const m = this.matrix;
        const ma = m[0] as number;
        const mb = m[1] as number;
        const mc = m[2] as number;
        const md = m[3] as number;
        m[0] = ma * a + mc * b;
        m[1] = mb * a + md * b;
        m[2] = ma * c + mc * d;
        m[3] = mb * c + md * d;
        m[4] = ma * e + mc * f + (m[4] as number);
        m[5] = mb * e + md * f + (m[5] as number);
    }

    public setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
        this.matrix.set([a, b, c, d, e, f]);
    }
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";
import type { Gradient, PatternRepetition } from "../render/gradient";
import { warnColor } from "../render/paint";
import type { Shader } from "../render/shader";
import type { TextureEntry } from "./textures";

/** Width of a color ramp, in texels: a gradient is read from it with a linear filter. */
export const RAMP_WIDTH = 512;
/** Ramps the atlas holds, one per row: past this, it is emptied. */
export const RAMP_ROWS = 256;

/** What a paint slot of the shader draws with. */
export const PaintKind = {
    Solid: 0,
    Linear: 1,
    Radial: 2,
    Conic: 3,
    Pattern: 4,
    /** Painted by the code of a shader of the user. */
    Shader: 5,
} as const;

export type PaintKind = (typeof PaintKind)[keyof typeof PaintKind];

/** Floats of a slot, as the shader reads them: see {@link PaintBinding.values}. */
export const PAINT_FLOATS = 16;

/**
 * What a paint slot (fill or stroke) of a batch is set to: the kind, the transform that takes a
 * device pixel back to the space the paint was set in, its parameters, the row of its color ramp or
 * the texture of its pattern. Two draws share a batch when their bindings are equal. No WebGL here,
 * so it can be tested alone. @internal
 */
export class PaintBinding {
    public kind: PaintKind = PaintKind.Solid;
    /** Row of the ramp atlas, for a gradient. */
    public row = 0;
    public texture: TextureEntry | null = null;
    /** The shader of the user, for the kind `Shader`. */
    public shader: Shader | null = null;
    /**
     * Four vec4 for the shader: the inverse matrix `a b c d`, then `e f` and the ramp row (as a texture
     * coordinate), then two vec4 of parameters that depend on the kind.
     */
    public readonly values = new Float64Array(PAINT_FLOATS);

    public equals(other: PaintBinding): boolean {
        if (
            this.kind !== other.kind
            || this.row !== other.row
            || this.texture !== other.texture
            || this.shader !== other.shader
        ) {
            return false;
        }

        for (let i = 0; i < PAINT_FLOATS; i++) {
            if (this.values[i] !== other.values[i]) {
                return false;
            }
        }

        return true;
    }

    public copyFrom(other: PaintBinding): void {
        this.kind = other.kind;
        this.row = other.row;
        this.texture = other.texture;
        this.shader = other.shader;
        this.values.set(other.values);
    }

    public reset(): void {
        this.kind = PaintKind.Solid;
        this.row = 0;
        this.texture = null;
        this.shader = null;
        this.values.fill(0);
    }

    /** Sets the inverse of `matrix` (`a b c d e f`, space to device): false when it cannot be inverted. */
    public setInverse(matrix: ArrayLike<number>): boolean {
        const a = matrix[0] as number;
        const b = matrix[1] as number;
        const c = matrix[2] as number;
        const d = matrix[3] as number;
        const e = matrix[4] as number;
        const f = matrix[5] as number;
        const det = a * d - b * c;

        if (!(Math.abs(det) > 1e-12)) {
            return false;
        }

        const v = this.values;
        v[0] = d / det;
        v[1] = -b / det;
        v[2] = -c / det;
        v[3] = a / det;
        v[4] = (c * f - d * e) / det;
        v[5] = (b * e - a * f) / det;
        return true;
    }

    /**
     * Becomes the shader, seen through `matrix`. `box` (`minX minY maxX maxY`, in the same space) gives the
     * coordinates `uv` to a shape made of triangles; the shapes made of an instance know their own.
     */
    public setShader(shader: Shader, matrix: ArrayLike<number>, box: readonly number[] | null): boolean {
        if (!this.setInverse(matrix)) {
            return false;
        }

        const v = this.values;
        this.kind = PaintKind.Shader;
        this.row = 0;
        this.texture = null;
        this.shader = shader;
        v.fill(0, 6);

        if (box) {
            for (let i = 0; i < 4; i++) {
                v[8 + i] = box[i] as number;
            }
        }

        return true;
    }

    /** Becomes the gradient, seen through `matrix`, whose ramp is at `row`. False when nothing can be drawn with it. */
    public setGradient(gradient: Gradient, matrix: ArrayLike<number>, row: number): boolean {
        if (!this.setInverse(matrix)) {
            return false;
        }

        const v = this.values;
        const c = gradient.coords;
        this.row = row;
        this.texture = null;
        v[6] = (row + 0.5) / RAMP_ROWS;
        v.fill(0, 7);

        if (gradient.type === "linear") {
            const dx = (c[2] as number) - (c[0] as number);
            const dy = (c[3] as number) - (c[1] as number);
            this.kind = PaintKind.Linear;
            v[8] = c[0] as number;
            v[9] = c[1] as number;
            v[10] = dx;
            v[11] = dy;
            // a gradient that goes nowhere paints nothing
            v[12] = dx === 0 && dy === 0 ? 0 : 1 / (dx * dx + dy * dy);
        } else if (gradient.type === "radial") {
            this.kind = PaintKind.Radial;
            v[8] = c[0] as number;
            v[9] = c[1] as number;
            v[10] = c[2] as number;
            v[11] = (c[5] as number) - (c[2] as number);
            v[12] = (c[3] as number) - (c[0] as number);
            v[13] = (c[4] as number) - (c[1] as number);
        } else {
            this.kind = PaintKind.Conic;
            v[8] = c[1] as number;
            v[9] = c[2] as number;
            v[10] = c[0] as number;
        }

        return true;
    }

    /** Becomes the pattern, seen through `matrix`, over a tile of `width` × `height` units. */
    public setPattern(
        repetition: PatternRepetition,
        matrix: ArrayLike<number>,
        texture: TextureEntry,
        width: number,
        height: number,
    ): boolean {
        if (!this.setInverse(matrix) || !(width > 0) || !(height > 0)) {
            return false;
        }

        const v = this.values;
        this.kind = PaintKind.Pattern;
        this.row = 0;
        this.texture = texture;
        v.fill(0, 6);
        v[8] = 1 / width;
        v[9] = 1 / height;
        v[10] = repetition === "repeat" || repetition === "repeat-x" ? 1 : 0;
        v[11] = repetition === "repeat" || repetition === "repeat-y" ? 1 : 0;
        return true;
    }
}

/** The size of an image in the units a pattern repeats it in: 0 when it has none yet. */
export function sourceSize(source: CanvasImageSource): { width: number; height: number } {
    const sized = source as {
        naturalWidth?: number;
        naturalHeight?: number;
        videoWidth?: number;
        videoHeight?: number;
        width?: number;
        height?: number;
    };
    const width = sized.naturalWidth ?? sized.videoWidth ?? sized.width ?? 0;
    const height = sized.naturalHeight ?? sized.videoHeight ?? sized.height ?? 0;
    return { width, height };
}

/** The `RAMP_WIDTH` colors of a gradient, as bytes (red, green, blue, alpha; not multiplied by the alpha). */
export function rampBytes(stops: Gradient["stops"]): Uint8Array {
    const colors = stops
        .map(([offset, paint]): { offset: number; color: Color } | null => {
            const color = paint instanceof Color ? paint : Color.tryParse(paint);

            if (!color) {
                warnColor(JSON.stringify(paint));
                return null;
            }

            return { offset: Math.min(1, Math.max(0, offset)), color };
        })
        .filter(stop => stop !== null)
        .sort((a, b) => a.offset - b.offset);
    const bytes = new Uint8Array(RAMP_WIDTH * 4);

    if (colors.length === 0) {
        return bytes;
    }

    let next = 0;

    for (let i = 0; i < RAMP_WIDTH; i++) {
        const t = i / (RAMP_WIDTH - 1);

        while (next < colors.length && (colors[next] as { offset: number }).offset <= t) {
            next++;
        }

        const after = colors[Math.min(next, colors.length - 1)] as { offset: number; color: Color };
        const before = colors[Math.max(next - 1, 0)] as { offset: number; color: Color };
        const span = after.offset - before.offset;
        const mix = next === 0 || next >= colors.length || span <= 0 ? 0 : (t - before.offset) / span;
        const first = next === 0 ? after.color : before.color;
        const second = next >= colors.length ? before.color : after.color;
        const o = i * 4;
        bytes[o] = Math.round((first.r + (second.r - first.r) * mix) * 255);
        bytes[o + 1] = Math.round((first.g + (second.g - first.g) * mix) * 255);
        bytes[o + 2] = Math.round((first.b + (second.b - first.b) * mix) * 255);
        bytes[o + 3] = Math.round((first.a + (second.a - first.a) * mix) * 255);
    }

    return bytes;
}

/** A key that is the same for two gradients with the same color stops: they share a row. */
export function rampKey(stops: Gradient["stops"]): string {
    return stops.map(([offset, paint]) => `${offset}:${paint instanceof Color ? paint.toCss() : paint}`).join("|");
}

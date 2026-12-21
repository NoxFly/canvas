/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** Floats of one instance: see {@link InstanceBatch.add}. */
export const INSTANCE_FLOATS = 17;
export const INSTANCE_BYTES: number = INSTANCE_FLOATS * 4;

/** The instances a batch holds at most: past this, the renderer sends it. */
export const MAX_INSTANCES = 1 << 16;

const INITIAL_INSTANCES = 256;

/** What an instance draws; the value is read by the fragment shader. */
export const InstanceKind = {
    /** Rectangle with rounded corners. */
    Rect: 0,
    Circle: 1,
    Ellipse: 2,
    /** Segment with round ends. */
    Capsule: 3,
    /** A texture over the rectangle. */
    Image: 4,
    /** The alpha of a texture (a text, the silhouette of an image) times the fill color or paint. */
    Mask: 5,
    /** Rectangle with square corners, inside and outside the stroke: a stroke with miter joins. */
    SharpRect: 6,
    /**
     * A glyph cut out of a distance field (SDF, MSDF) at its edge, painted with the fill: sharp at any zoom. The
     * stroke width moves the edge out by that many texels of the field (a bold, an outline); the blur softens it.
     */
    Field: 7,
} as const;

export type InstanceKind = (typeof InstanceKind)[keyof typeof InstanceKind];

/**
 * Where the fields of the packed kind of an instance start, in bits: the kind (3 bits), the texture unit (3 bits),
 * the paints (2 bits), then the normal. The shaders read them by these names too.
 */
export const UNIT_SHIFT = 3;
export const PAINT_SHIFT = 6;
export const NORMAL_SHIFT = 8;

/** Set in the kind of an instance to paint its fill with the paint slot 0, and its stroke with the slot 1. */
export const FILL_PAINT: number = 1 << PAINT_SHIFT;
export const STROKE_PAINT: number = 2 << PAINT_SHIFT;
/** Set in the kind of a picture (which has no paint): laid edge to edge with others (tiles), its edges are sharp. */
export const SHARP_EDGES: number = FILL_PAINT;

/**
 * The normal an instance writes when the G-buffer is on: 0 flat, 1 + unit for a normal map read up the picture
 * (OpenGL), 1 + 8 + unit for one read down it (DirectX), {@link NO_NORMAL} for none (a shadow is not a surface).
 */
export const FLAT_NORMAL = 0;
export const DIRECTX_NORMAL = 8;
export const NO_NORMAL = 17;

/** Texture units a batch can use. */
export const TEXTURE_UNITS = 8;

function byte(value: number): number {
    return Math.min(255, Math.max(0, Math.round(value)));
}

/** A color as the four bytes of an instance (red in the lowest one): channels 0–255, alpha 0–255. */
export function packRgba(r: number, g: number, b: number, a: number): number {
    return (byte(r) | (byte(g) << 8) | (byte(b) << 16) | (byte(a) << 24)) >>> 0;
}

/** `packed` with its alpha multiplied by `opacity`, in [0, 1]. */
export function fadePacked(packed: number, opacity: number): number {
    const alpha = byte((packed >>> 24) * opacity);
    return ((packed & 0xffffff) | (alpha << 24)) >>> 0;
}

/**
 * The instances waiting to be sent, one per shape, in drawing order. Each is {@link INSTANCE_FLOATS}
 * floats: the matrix from the shape's space to device pixels (`a b c d e f`, computed in double
 * precision before it is rounded to float), the half size, four parameters that depend on the
 * kind (corner radii, the half length of a segment, the texture rectangle), the stroke width, the
 * kind with its texture unit, its paints and its normal, the fill and stroke colors as bytes, then how far the
 * edge of a shadow is blurred. No WebGL here, so it can be tested alone. @internal
 */
export class InstanceBatch {
    #floats = new Float32Array(INITIAL_INSTANCES * INSTANCE_FLOATS);
    #words = new Uint32Array(this.#floats.buffer);
    #count = 0;

    public get count(): number {
        return this.#count;
    }

    /** True when the batch holds as many instances as it should: send it before adding more. */
    public get full(): boolean {
        return this.#count >= MAX_INSTANCES;
    }

    /** The floats of the instances added so far, as the GPU takes them. */
    public get data(): Float32Array {
        return this.#floats.subarray(0, this.#count * INSTANCE_FLOATS);
    }

    public clear(): void {
        this.#count = 0;
    }

    public add(
        kind: InstanceKind,
        unit: number,
        paints: number,
        matrix: ArrayLike<number>,
        halfWidth: number,
        halfHeight: number,
        p0: number,
        p1: number,
        p2: number,
        p3: number,
        strokeWidth: number,
        fill: number,
        stroke: number,
        blur = 0,
        normal = FLAT_NORMAL,
    ): void {
        if ((this.#count + 1) * INSTANCE_FLOATS > this.#floats.length) {
            this.#grow();
        }

        const f = this.#floats;
        const o = this.#count * INSTANCE_FLOATS;
        f[o] = matrix[0] as number;
        f[o + 1] = matrix[1] as number;
        f[o + 2] = matrix[2] as number;
        f[o + 3] = matrix[3] as number;
        f[o + 4] = matrix[4] as number;
        f[o + 5] = matrix[5] as number;
        f[o + 6] = halfWidth;
        f[o + 7] = halfHeight;
        f[o + 8] = p0;
        f[o + 9] = p1;
        f[o + 10] = p2;
        f[o + 11] = p3;
        f[o + 12] = strokeWidth;
        f[o + 13] = kind + (unit << UNIT_SHIFT) + paints + (normal << NORMAL_SHIFT);
        this.#words[o + 14] = fill;
        this.#words[o + 15] = stroke;
        f[o + 16] = blur;
        this.#count++;
    }

    /**
     * Room for `count` more instances, written by the caller in {@link floats} and {@link words} (read them after
     * this call: growing replaces them) from the returned offset, in floats. For loops over many shapes.
     */
    public reserve(count: number): number {
        const offset = this.#count * INSTANCE_FLOATS;

        while (offset + count * INSTANCE_FLOATS > this.#floats.length) {
            this.#grow();
        }

        this.#count += count;
        return offset;
    }

    /** Every float of the batch: see {@link reserve}. */
    public get floats(): Float32Array {
        return this.#floats;
    }

    /** The same memory as {@link floats}, for the colors. */
    public get words(): Uint32Array {
        return this.#words;
    }

    #grow(): void {
        const floats = new Float32Array(this.#floats.length * 2);
        floats.set(this.#floats);
        this.#floats = floats;
        this.#words = new Uint32Array(floats.buffer);
    }
}

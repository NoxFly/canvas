/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** Six numbers of a 2D affine transform, as `CanvasRenderingContext2D.setTransform(a, b, c, d, e, f)` takes them. */
export type CanvasTransform = [a: number, b: number, c: number, d: number, e: number, f: number];

/** The fields of a `DOMMatrix` (or `DOMMatrix2DInit`) that describe a 2D transform. */
export interface Matrix2DLike {
    a: number;
    b: number;
    c: number;
    d: number;
    e: number;
    f: number;
}

const EPSILON = 1e-6;

/** The 9 elements, typed as a tuple: indexes 0–8 always exist. */
type Nine = [number, number, number, number, number, number, number, number, number];

function el(m: Mat3): Nine {
    return m.elements as unknown as Nine;
}

/**
 * Mutable 3×3 matrix for 2D affine transforms (homogeneous coordinates).
 *
 * `elements` is column-major, as in WebGL:
 * ```
 * | e[0] e[3] e[6] |   | a c e |
 * | e[1] e[4] e[7] | = | b d f |
 * | e[2] e[5] e[8] |   | 0 0 1 |
 * ```
 * Stored as float64: a float32 matrix loses precision on large world coordinates.
 *
 * `translate`, `rotate` and `scale` post-multiply, like the canvas API: the last one
 * called applies first to the points. Angles are in radians, anticlockwise in a Y-up world.
 */
export class Mat3 {
    public readonly elements: Float64Array;

    /** Identity, or the 9 given elements in column-major order. */
    public constructor(elements?: ArrayLike<number>) {
        this.elements = new Float64Array(9);

        if (elements === undefined) {
            this.identity();
        } else {
            if (elements.length !== 9) {
                throw new RangeError(`Mat3: 9 elements expected, got ${elements.length}`);
            }

            this.elements.set(elements);
        }
    }

    public static identity(): Mat3 {
        return new Mat3();
    }

    public static fromTranslation(x: number, y: number): Mat3 {
        return new Mat3().translate(x, y);
    }

    public static fromRotation(angle: number): Mat3 {
        return new Mat3().rotate(angle);
    }

    public static fromScale(x: number, y = x): Mat3 {
        return new Mat3().scale(x, y);
    }

    /** From the `setTransform(a, b, c, d, e, f)` numbers. */
    public static fromCanvasTransform(a: number, b: number, c: number, d: number, e: number, f: number): Mat3 {
        return new Mat3().setCanvasTransform(a, b, c, d, e, f);
    }

    /** From a `DOMMatrix`, e.g. `ctx.getTransform()`. */
    public static fromDOMMatrix(m: Matrix2DLike): Mat3 {
        return new Mat3().setCanvasTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    }

    // --- no-allocation variants: write the result into `out` and return it ---

    /** `out = a × b`: applies `b` first, then `a`. `out` may be `a` or `b`. */
    public static multiply(out: Mat3, a: Mat3, b: Mat3): Mat3 {
        const [a0, a1, a2, a3, a4, a5, a6, a7, a8] = el(a);
        const [b0, b1, b2, b3, b4, b5, b6, b7, b8] = el(b);
        const o = el(out);

        o[0] = a0 * b0 + a3 * b1 + a6 * b2;
        o[1] = a1 * b0 + a4 * b1 + a7 * b2;
        o[2] = a2 * b0 + a5 * b1 + a8 * b2;
        o[3] = a0 * b3 + a3 * b4 + a6 * b5;
        o[4] = a1 * b3 + a4 * b4 + a7 * b5;
        o[5] = a2 * b3 + a5 * b4 + a8 * b5;
        o[6] = a0 * b6 + a3 * b7 + a6 * b8;
        o[7] = a1 * b6 + a4 * b7 + a7 * b8;
        o[8] = a2 * b6 + a5 * b7 + a8 * b8;
        return out;
    }

    /** `out = m⁻¹`, or null (and `out` unchanged) when `m` is singular. `out` may be `m`. */
    public static invert(out: Mat3, m: Mat3): Mat3 | null {
        const [e0, e1, e2, e3, e4, e5, e6, e7, e8] = el(m);

        // cofactors of the first column, reused by the determinant
        const c0 = e4 * e8 - e5 * e7;
        const c1 = e5 * e6 - e3 * e8;
        const c2 = e3 * e7 - e4 * e6;
        const det = e0 * c0 + e1 * c1 + e2 * c2;

        if (det === 0 || !Number.isFinite(det)) {
            return null;
        }

        const inv = 1 / det;
        const o = el(out);

        o[0] = c0 * inv;
        o[1] = (e2 * e7 - e1 * e8) * inv;
        o[2] = (e1 * e5 - e2 * e4) * inv;
        o[3] = c1 * inv;
        o[4] = (e0 * e8 - e2 * e6) * inv;
        o[5] = (e2 * e3 - e0 * e5) * inv;
        o[6] = c2 * inv;
        o[7] = (e1 * e6 - e0 * e7) * inv;
        o[8] = (e0 * e4 - e1 * e3) * inv;
        return out;
    }

    // --- instance methods: mutate this and return it ---

    /** Elements in reading order (row by row), unlike `elements`. */
    public set(
        n11: number,
        n12: number,
        n13: number,
        n21: number,
        n22: number,
        n23: number,
        n31: number,
        n32: number,
        n33: number,
    ): this {
        const e = el(this);
        e[0] = n11;
        e[1] = n21;
        e[2] = n31;
        e[3] = n12;
        e[4] = n22;
        e[5] = n32;
        e[6] = n13;
        e[7] = n23;
        e[8] = n33;
        return this;
    }

    public setCanvasTransform(a: number, b: number, c: number, d: number, e: number, f: number): this {
        return this.set(a, c, e, b, d, f, 0, 0, 1);
    }

    public identity(): this {
        return this.set(1, 0, 0, 0, 1, 0, 0, 0, 1);
    }

    public copy(m: Mat3): this {
        this.elements.set(m.elements);
        return this;
    }

    public clone(): Mat3 {
        return new Mat3(this.elements);
    }

    /** `this = this × m`: `m` applies first. */
    public multiply(m: Mat3): this {
        Mat3.multiply(this, this, m);
        return this;
    }

    /** `this = m × this`: `m` applies last. */
    public premultiply(m: Mat3): this {
        Mat3.multiply(this, m, this);
        return this;
    }

    /** `this = this × translation(x, y)`, like `ctx.translate`. */
    public translate(x: number, y: number): this {
        // third column += first column × x + second column × y
        const e = el(this);
        e[6] += e[0] * x + e[3] * y;
        e[7] += e[1] * x + e[4] * y;
        e[8] += e[2] * x + e[5] * y;
        return this;
    }

    /** `this = this × rotation(angle)`, angle in radians. */
    public rotate(angle: number): this {
        // first and second columns: (c0, c1) → (c0 cos + c1 sin, c1 cos - c0 sin)
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        const e = el(this);
        const [e0, e1, e2, e3, e4, e5] = e;
        e[0] = e0 * c + e3 * s;
        e[1] = e1 * c + e4 * s;
        e[2] = e2 * c + e5 * s;
        e[3] = e3 * c - e0 * s;
        e[4] = e4 * c - e1 * s;
        e[5] = e5 * c - e2 * s;
        return this;
    }

    /** `this = this × scaling(x, y)`, like `ctx.scale`. */
    public scale(x: number, y = x): this {
        const e = el(this);
        e[0] *= x;
        e[1] *= x;
        e[2] *= x;
        e[3] *= y;
        e[4] *= y;
        e[5] *= y;
        return this;
    }

    /** Inverts in place; returns null and leaves the matrix unchanged when it is singular. */
    public invert(): this | null {
        const inverted = Mat3.invert(this, this);
        const result = inverted === null ? null : this;
        return result;
    }

    public transpose(): this {
        const e = el(this);
        [e[1], e[3]] = [e[3], e[1]];
        [e[2], e[6]] = [e[6], e[2]];
        [e[5], e[7]] = [e[7], e[5]];
        return this;
    }

    public get determinant(): number {
        const [e0, e1, e2, e3, e4, e5, e6, e7, e8] = el(this);
        const c0 = e4 * e8 - e5 * e7;
        const c1 = e5 * e6 - e3 * e8;
        const c2 = e3 * e7 - e4 * e6;
        return e0 * c0 + e1 * c1 + e2 * c2;
    }

    public get isIdentity(): boolean {
        return this.equals(IDENTITY);
    }

    public equals(m: Mat3): boolean {
        return this.elements.every((v, i) => v === m.elements[i]);
    }

    public approxEquals(m: Mat3, epsilon = EPSILON): boolean {
        return this.elements.every((v, i) => Math.abs(v - (m.elements[i] ?? Number.NaN)) <= epsilon);
    }

    /** The `setTransform(a, b, c, d, e, f)` numbers: `ctx.setTransform(...m.toCanvasTransform())`. */
    public toCanvasTransform(): CanvasTransform {
        const e = el(this);
        return [e[0], e[1], e[3], e[4], e[6], e[7]];
    }

    /** Column-major, as `elements`. */
    public toArray(): number[] {
        return Array.from(this.elements);
    }

    public toString(): string {
        const e = el(this);
        return `Mat3(${e[0]}, ${e[3]}, ${e[6]} | ${e[1]}, ${e[4]}, ${e[7]} | ${e[2]}, ${e[5]}, ${e[8]})`;
    }
}

const IDENTITY = new Mat3();

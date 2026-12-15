/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Quat, QuatLike } from "./quat";
import { Vec3 } from "./vec";
import type { Vec3Like } from "./vec-like";

const EPSILON = 1e-6;

/** The 16 elements, typed as a tuple: indexes 0–15 always exist. */
type Sixteen = [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
];

function el(m: Mat4): Sixteen {
    return m.elements as unknown as Sixteen;
}

/**
 * Mutable 4×4 matrix for 3D transforms and projections (homogeneous coordinates).
 *
 * `elements` is column-major, as in WebGL (`toFloat32Array()` gives a uniform):
 * ```
 * | e[0] e[4] e[8]  e[12] |
 * | e[1] e[5] e[9]  e[13] |
 * | e[2] e[6] e[10] e[14] |
 * | e[3] e[7] e[11] e[15] |
 * ```
 * Stored as float64. The space is right-handed; a camera looks down -z, and the projections
 * map the depth to [-1, 1] as WebGL does.
 *
 * `translate`, `rotateX`… and `scale` post-multiply, like `Mat3`: the last one called applies
 * first to the points. Angles are in radians, anticlockwise when the axis points at the viewer.
 */
export class Mat4 {
    public readonly elements: Float64Array;

    /** Identity, or the 16 given elements in column-major order. */
    public constructor(elements?: ArrayLike<number>) {
        this.elements = new Float64Array(16);

        if (elements === undefined) {
            this.identity();
        } else {
            if (elements.length !== 16) {
                throw new RangeError(`Mat4: 16 elements expected, got ${elements.length}`);
            }

            this.elements.set(elements);
        }
    }

    public static identity(): Mat4 {
        return new Mat4();
    }

    public static fromTranslation(x: number, y: number, z: number): Mat4 {
        return new Mat4().translate(x, y, z);
    }

    public static fromScale(x: number, y = x, z = x): Mat4 {
        return new Mat4().scale(x, y, z);
    }

    /** Rotation of `angle` radians around `axis` (normalized here). */
    public static fromRotation(axis: Vec3Like, angle: number): Mat4 {
        return new Mat4().setRotation(axis, angle);
    }

    /** Rotation of a unit quaternion. */
    public static fromQuat(q: QuatLike): Mat4 {
        return new Mat4().setQuat(q);
    }

    /** Translation × rotation × scale: scales, then rotates, then moves. */
    public static compose(position: Vec3Like, rotation: QuatLike, scale: Vec3Like): Mat4 {
        return new Mat4().compose(position, rotation, scale);
    }

    /** Perspective projection: `fovY` in radians, `far` may be `Infinity`. */
    public static perspective(fovY: number, aspect: number, near: number, far = Number.POSITIVE_INFINITY): Mat4 {
        return new Mat4().setPerspective(fovY, aspect, near, far);
    }

    /** Orthographic projection of the box [left, right] × [bottom, top] × [-near, -far]. */
    public static orthographic(
        left: number,
        right: number,
        bottom: number,
        top: number,
        near: number,
        far: number,
    ): Mat4 {
        return new Mat4().setOrthographic(left, right, bottom, top, near, far);
    }

    /** View matrix of a camera at `eye` looking at `target`, `up` giving the roll. */
    public static lookAt(eye: Vec3Like, target: Vec3Like, up: Vec3Like = { x: 0, y: 1, z: 0 }): Mat4 {
        return new Mat4().setLookAt(eye, target, up);
    }

    // --- no-allocation variants: write the result into `out` and return it ---

    /** `out = a × b`: applies `b` first, then `a`. `out` may be `a` or `b`. */
    public static multiply(out: Mat4, a: Mat4, b: Mat4): Mat4 {
        const ae = el(a);
        const be = el(b);
        const [a0, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11, a12, a13, a14, a15] = ae;
        const o = el(out);

        for (let c = 0; c < 16; c += 4) {
            const b0 = be[c] as number;
            const b1 = be[c + 1] as number;
            const b2 = be[c + 2] as number;
            const b3 = be[c + 3] as number;
            o[c] = a0 * b0 + a4 * b1 + a8 * b2 + a12 * b3;
            o[c + 1] = a1 * b0 + a5 * b1 + a9 * b2 + a13 * b3;
            o[c + 2] = a2 * b0 + a6 * b1 + a10 * b2 + a14 * b3;
            o[c + 3] = a3 * b0 + a7 * b1 + a11 * b2 + a15 * b3;
        }

        return out;
    }

    /** `out = m⁻¹`, or null (and `out` unchanged) when `m` is singular. `out` may be `m`. */
    public static invert(out: Mat4, m: Mat4): Mat4 | null {
        const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = el(m);

        // 2×2 sub-determinants of the first two and the last two columns
        const b00 = a00 * a11 - a01 * a10;
        const b01 = a00 * a12 - a02 * a10;
        const b02 = a00 * a13 - a03 * a10;
        const b03 = a01 * a12 - a02 * a11;
        const b04 = a01 * a13 - a03 * a11;
        const b05 = a02 * a13 - a03 * a12;
        const b06 = a20 * a31 - a21 * a30;
        const b07 = a20 * a32 - a22 * a30;
        const b08 = a20 * a33 - a23 * a30;
        const b09 = a21 * a32 - a22 * a31;
        const b10 = a21 * a33 - a23 * a31;
        const b11 = a22 * a33 - a23 * a32;
        const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;

        if (det === 0 || !Number.isFinite(det)) {
            return null;
        }

        const inv = 1 / det;
        const o = el(out);

        o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * inv;
        o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * inv;
        o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * inv;
        o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * inv;
        o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * inv;
        o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * inv;
        o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * inv;
        o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * inv;
        o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * inv;
        o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * inv;
        o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * inv;
        o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * inv;
        o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * inv;
        o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * inv;
        o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * inv;
        o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * inv;
        return out;
    }

    // --- instance methods: mutate this and return it ---

    /** Elements in reading order (row by row), unlike `elements`. */
    public set(
        n11: number,
        n12: number,
        n13: number,
        n14: number,
        n21: number,
        n22: number,
        n23: number,
        n24: number,
        n31: number,
        n32: number,
        n33: number,
        n34: number,
        n41: number,
        n42: number,
        n43: number,
        n44: number,
    ): this {
        const e = el(this);
        e[0] = n11;
        e[1] = n21;
        e[2] = n31;
        e[3] = n41;
        e[4] = n12;
        e[5] = n22;
        e[6] = n32;
        e[7] = n42;
        e[8] = n13;
        e[9] = n23;
        e[10] = n33;
        e[11] = n43;
        e[12] = n14;
        e[13] = n24;
        e[14] = n34;
        e[15] = n44;
        return this;
    }

    public identity(): this {
        return this.set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
    }

    public copy(m: Mat4): this {
        this.elements.set(m.elements);
        return this;
    }

    public clone(): Mat4 {
        return new Mat4(this.elements);
    }

    /** `this = this × m`: `m` applies first. */
    public multiply(m: Mat4): this {
        Mat4.multiply(this, this, m);
        return this;
    }

    /** `this = m × this`: `m` applies last. */
    public premultiply(m: Mat4): this {
        Mat4.multiply(this, m, this);
        return this;
    }

    /** `this = this × translation(x, y, z)`. */
    public translate(x: number, y: number, z: number): this {
        // fourth column += first × x + second × y + third × z
        const e = el(this);

        for (let r = 0; r < 4; r++) {
            e[12 + r] =
                (e[12 + r] as number) + (e[r] as number) * x + (e[4 + r] as number) * y + (e[8 + r] as number) * z;
        }

        return this;
    }

    /** `this = this × scaling(x, y, z)`. */
    public scale(x: number, y = x, z = x): this {
        const e = el(this);

        for (let r = 0; r < 4; r++) {
            e[r] = (e[r] as number) * x;
            e[4 + r] = (e[4 + r] as number) * y;
            e[8 + r] = (e[8 + r] as number) * z;
        }

        return this;
    }

    /** `this = this × rotation around x`. */
    public rotateX(angle: number): this {
        return this.#rotateColumns(4, 8, angle);
    }

    /** `this = this × rotation around y`. */
    public rotateY(angle: number): this {
        return this.#rotateColumns(8, 0, angle);
    }

    /** `this = this × rotation around z`. */
    public rotateZ(angle: number): this {
        return this.#rotateColumns(0, 4, angle);
    }

    /** `this = this × rotation of `angle` around `axis``. */
    public rotate(axis: Vec3Like, angle: number): this {
        return this.multiply(TEMP.setRotation(axis, angle));
    }

    /** Sets a rotation of `angle` radians around `axis` (normalized here; a zero axis gives the identity). */
    public setRotation(axis: Vec3Like, angle: number): this {
        const length = Math.hypot(axis.x, axis.y, axis.z);

        if (length === 0) {
            return this.identity();
        }

        const x = axis.x / length;
        const y = axis.y / length;
        const z = axis.z / length;
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        const t = 1 - c;
        return this.set(
            x * x * t + c,
            x * y * t - z * s,
            x * z * t + y * s,
            0,
            y * x * t + z * s,
            y * y * t + c,
            y * z * t - x * s,
            0,
            z * x * t - y * s,
            z * y * t + x * s,
            z * z * t + c,
            0,
            0,
            0,
            0,
            1,
        );
    }

    /** Sets the rotation of a unit quaternion. */
    public setQuat(q: QuatLike): this {
        const { x, y, z, w } = q;
        const x2 = x + x;
        const y2 = y + y;
        const z2 = z + z;
        const xx = x * x2;
        const yx = y * x2;
        const yy = y * y2;
        const zx = z * x2;
        const zy = z * y2;
        const zz = z * z2;
        const wx = w * x2;
        const wy = w * y2;
        const wz = w * z2;
        return this.set(
            1 - yy - zz,
            yx - wz,
            zx + wy,
            0,
            yx + wz,
            1 - xx - zz,
            zy - wx,
            0,
            zx - wy,
            zy + wx,
            1 - xx - yy,
            0,
            0,
            0,
            0,
            1,
        );
    }

    /** Sets translation × rotation × scale. */
    public compose(position: Vec3Like, rotation: QuatLike, scale: Vec3Like): this {
        this.setQuat(rotation);
        const e = el(this);

        for (let r = 0; r < 3; r++) {
            e[r] = (e[r] as number) * scale.x;
            e[4 + r] = (e[4 + r] as number) * scale.y;
            e[8 + r] = (e[8 + r] as number) * scale.z;
        }

        e[12] = position.x;
        e[13] = position.y;
        e[14] = position.z;
        return this;
    }

    /**
     * Splits a translation × rotation × scale matrix (no shear, no projection) into its parts,
     * written into the given objects. A mirrored matrix gets a negative x scale.
     */
    public decompose(position: Vec3, rotation: Quat, scale: Vec3): this {
        const e = el(this);
        let sx = Math.hypot(e[0], e[1], e[2]);
        const sy = Math.hypot(e[4], e[5], e[6]);
        const sz = Math.hypot(e[8], e[9], e[10]);

        if (this.determinant < 0) {
            sx = -sx;
        }

        position.set(e[12], e[13], e[14]);
        scale.set(sx, sy, sz);

        // the rotation: the columns divided by their scale
        const ix = sx === 0 ? 0 : 1 / sx;
        const iy = sy === 0 ? 0 : 1 / sy;
        const iz = sz === 0 ? 0 : 1 / sz;
        const r = TEMP.copy(this);
        const t = el(r);

        for (let i = 0; i < 3; i++) {
            t[i] = (t[i] as number) * ix;
            t[4 + i] = (t[4 + i] as number) * iy;
            t[8 + i] = (t[8 + i] as number) * iz;
        }

        rotation.setFromMat4(r);
        return this;
    }

    /** Sets a perspective projection: `fovY` in radians, `far` may be `Infinity`. */
    public setPerspective(fovY: number, aspect: number, near: number, far = Number.POSITIVE_INFINITY): this {
        const f = 1 / Math.tan(fovY / 2);
        let a = -1;
        let b = -2 * near;

        if (Number.isFinite(far)) {
            const nf = 1 / (near - far);
            a = (far + near) * nf;
            b = 2 * far * near * nf;
        }

        return this.set(f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, a, b, 0, 0, -1, 0);
    }

    /** Sets an orthographic projection of [left, right] × [bottom, top] × [-near, -far]. */
    public setOrthographic(left: number, right: number, bottom: number, top: number, near: number, far: number): this {
        const w = 1 / (right - left);
        const h = 1 / (top - bottom);
        const d = 1 / (far - near);
        const tx = -(right + left) * w;
        const ty = -(top + bottom) * h;
        const tz = -(far + near) * d;
        return this.set(2 * w, 0, 0, tx, 0, 2 * h, 0, ty, 0, 0, -2 * d, tz, 0, 0, 0, 1);
    }

    /**
     * Sets the view matrix of a camera at `eye` looking at `target`: the world moves so that the
     * camera sits at the origin and looks down -z, `up` pointing up the screen.
     */
    public setLookAt(eye: Vec3Like, target: Vec3Like, up: Vec3Like = { x: 0, y: 1, z: 0 }): this {
        // z: from the target to the eye
        let zx = eye.x - target.x;
        let zy = eye.y - target.y;
        let zz = eye.z - target.z;
        let length = Math.hypot(zx, zy, zz);

        if (length === 0) {
            return this.identity();
        }

        zx /= length;
        zy /= length;
        zz /= length;

        // x = up × z; with `up` along the view, another up is taken
        let xx = up.y * zz - up.z * zy;
        let xy = up.z * zx - up.x * zz;
        let xz = up.x * zy - up.y * zx;
        length = Math.hypot(xx, xy, xz);

        if (length < EPSILON) {
            const alt = Math.abs(zy) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
            xx = alt.y * zz - alt.z * zy;
            xy = alt.z * zx - alt.x * zz;
            xz = alt.x * zy - alt.y * zx;
            length = Math.hypot(xx, xy, xz);
        }

        xx /= length;
        xy /= length;
        xz /= length;

        // y = z × x
        const yx = zy * xz - zz * xy;
        const yy = zz * xx - zx * xz;
        const yz = zx * xy - zy * xx;

        // translation: the eye expressed in the camera axes, negated
        const tx = -(xx * eye.x + xy * eye.y + xz * eye.z);
        const ty = -(yx * eye.x + yy * eye.y + yz * eye.z);
        const tz = -(zx * eye.x + zy * eye.y + zz * eye.z);

        return this.set(xx, xy, xz, tx, yx, yy, yz, ty, zx, zy, zz, tz, 0, 0, 0, 1);
    }

    /** Inverts in place; returns null and leaves the matrix unchanged when it is singular. */
    public invert(): this | null {
        const inverted = Mat4.invert(this, this);
        const result = inverted === null ? null : this;
        return result;
    }

    public transpose(): this {
        const e = el(this);
        [e[1], e[4]] = [e[4], e[1]];
        [e[2], e[8]] = [e[8], e[2]];
        [e[3], e[12]] = [e[12], e[3]];
        [e[6], e[9]] = [e[9], e[6]];
        [e[7], e[13]] = [e[13], e[7]];
        [e[11], e[14]] = [e[14], e[11]];
        return this;
    }

    public get determinant(): number {
        const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = el(this);
        const b00 = a00 * a11 - a01 * a10;
        const b01 = a00 * a12 - a02 * a10;
        const b02 = a00 * a13 - a03 * a10;
        const b03 = a01 * a12 - a02 * a11;
        const b04 = a01 * a13 - a03 * a11;
        const b05 = a02 * a13 - a03 * a12;
        const b06 = a20 * a31 - a21 * a30;
        const b07 = a20 * a32 - a22 * a30;
        const b08 = a20 * a33 - a23 * a30;
        const b09 = a21 * a32 - a22 * a31;
        const b10 = a21 * a33 - a23 * a31;
        const b11 = a22 * a33 - a23 * a32;
        return b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    }

    public get isIdentity(): boolean {
        return this.equals(IDENTITY);
    }

    /** The point `v` transformed, divided by w (a projection gives normalized device coordinates). */
    public transformPoint(v: Vec3Like, out: Vec3 = new Vec3()): Vec3 {
        return Vec3.transform(out, v, this);
    }

    /** The direction `v` transformed by the linear part only: no translation, no projection, not normalized. */
    public transformDirection(v: Vec3Like, out: Vec3 = new Vec3()): Vec3 {
        return Vec3.transformDirection(out, v, this);
    }

    public equals(m: Mat4): boolean {
        return this.elements.every((v, i) => v === m.elements[i]);
    }

    public approxEquals(m: Mat4, epsilon = EPSILON): boolean {
        return this.elements.every((v, i) => Math.abs(v - (m.elements[i] ?? Number.NaN)) <= epsilon);
    }

    /** Column-major, as `elements`. */
    public toArray(): number[] {
        return Array.from(this.elements);
    }

    /** Column-major float32, as `gl.uniformMatrix4fv` takes it. */
    public toFloat32Array(out: Float32Array = new Float32Array(16)): Float32Array {
        out.set(this.elements);
        return out;
    }

    public toString(): string {
        const e = el(this);
        const row = (r: number): string => `${e[r]}, ${e[4 + r]}, ${e[8 + r]}, ${e[12 + r]}`;
        return `Mat4(${row(0)} | ${row(1)} | ${row(2)} | ${row(3)})`;
    }

    /** Post-multiplies by a rotation in the plane of two columns: (a, b) → (a cos + b sin, b cos - a sin). */
    #rotateColumns(a: number, b: number, angle: number): this {
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        const e = el(this);

        for (let r = 0; r < 4; r++) {
            const ea = e[a + r] as number;
            const eb = e[b + r] as number;
            e[a + r] = ea * c + eb * s;
            e[b + r] = eb * c - ea * s;
        }

        return this;
    }
}

const IDENTITY = new Mat4();
const TEMP = new Mat4();

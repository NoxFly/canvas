/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Mat4 } from "./mat4";
import type { QuatLike } from "./quat";
import type { Vec3Swizzles } from "./swizzle";
import type { Vec, Vec2Like, Vec3Like } from "./vec-like";
import { VEC_EPSILON } from "./vec-like";

/** Swizzle accessors: defined on the prototype by `./swizzle`. */
export interface Vec3 extends Vec3Swizzles {}

/**
 * Mutable 3D vector, right-handed. Swizzles (`v.xy`, `v.zyx`…) are installed by `./swizzle`;
 * see `Vec3Swizzles`.
 */
// biome-ignore lint/suspicious/noUnsafeDeclarationMerging: the merged interface only declares the swizzles that ./swizzle defines on the prototype
export class Vec3 implements Vec<Vec3, Vec3Like> {
    public x: number;
    public y: number;
    public z: number;

    /**
     * `new Vec3()` → (0, 0, 0), `new Vec3(s)` → (s, s, s), `new Vec3(x, y, z)`,
     * `new Vec3(v)` copies `v`, `new Vec3(xy, z)` extends a 2D vector.
     */
    public constructor();
    public constructor(s: number);
    public constructor(x: number, y: number, z: number);
    public constructor(v: Vec3Like);
    public constructor(xy: Vec2Like, z: number);
    public constructor(a: number | Vec2Like | Vec3Like = 0, b?: number, z?: number) {
        this.x = 0;
        this.y = 0;
        this.z = 0;
        this.assign(a, b, z);
    }

    // --- no-allocation variants: write the result into `out` and return it ---

    public static add(out: Vec3, a: Vec3Like, b: Vec3Like): Vec3 {
        return out.set(a.x + b.x, a.y + b.y, a.z + b.z);
    }

    public static sub(out: Vec3, a: Vec3Like, b: Vec3Like): Vec3 {
        return out.set(a.x - b.x, a.y - b.y, a.z - b.z);
    }

    public static mul(out: Vec3, a: Vec3Like, b: Vec3Like): Vec3 {
        return out.set(a.x * b.x, a.y * b.y, a.z * b.z);
    }

    public static div(out: Vec3, a: Vec3Like, b: Vec3Like): Vec3 {
        return out.set(a.x / b.x, a.y / b.y, a.z / b.z);
    }

    public static scale(out: Vec3, a: Vec3Like, s: number): Vec3 {
        return out.set(a.x * s, a.y * s, a.z * s);
    }

    public static negate(out: Vec3, a: Vec3Like): Vec3 {
        return out.set(-a.x, -a.y, -a.z);
    }

    public static normalize(out: Vec3, a: Vec3Like): Vec3 {
        const m = Math.hypot(a.x, a.y, a.z);

        if (m === 0) {
            return out.set(0, 0, 0);
        }

        return out.set(a.x / m, a.y / m, a.z / m);
    }

    public static lerp(out: Vec3, a: Vec3Like, b: Vec3Like, t: number): Vec3 {
        const x = a.x + (b.x - a.x) * t;
        const y = a.y + (b.y - a.y) * t;
        const z = a.z + (b.z - a.z) * t;
        return out.set(x, y, z);
    }

    /** `out = a × b` (`out` may be `a` or `b`). */
    public static cross(out: Vec3, a: Vec3Like, b: Vec3Like): Vec3 {
        const x = a.y * b.z - a.z * b.y;
        const y = a.z * b.x - a.x * b.z;
        const z = a.x * b.y - a.y * b.x;
        return out.set(x, y, z);
    }

    /** `out = m × (a, 1)`, divided by w: a point, the translation (and a projection) applies. */
    public static transform(out: Vec3, a: Vec3Like, m: Mat4): Vec3 {
        const e = m.elements;
        const { x, y, z } = a;
        const w = (e[3] as number) * x + (e[7] as number) * y + (e[11] as number) * z + (e[15] as number);
        const inv = w === 1 || w === 0 ? 1 : 1 / w; // affine matrices keep w = 1
        const outX = ((e[0] as number) * x + (e[4] as number) * y + (e[8] as number) * z + (e[12] as number)) * inv;
        const outY = ((e[1] as number) * x + (e[5] as number) * y + (e[9] as number) * z + (e[13] as number)) * inv;
        const outZ = ((e[2] as number) * x + (e[6] as number) * y + (e[10] as number) * z + (e[14] as number)) * inv;
        return out.set(outX, outY, outZ);
    }

    /** `out = m × (a, 0)`: a direction, the translation does not apply (not normalized). */
    public static transformDirection(out: Vec3, a: Vec3Like, m: Mat4): Vec3 {
        const e = m.elements;
        const { x, y, z } = a;
        const outX = (e[0] as number) * x + (e[4] as number) * y + (e[8] as number) * z;
        const outY = (e[1] as number) * x + (e[5] as number) * y + (e[9] as number) * z;
        const outZ = (e[2] as number) * x + (e[6] as number) * y + (e[10] as number) * z;
        return out.set(outX, outY, outZ);
    }

    /** `out = a` rotated by the unit quaternion `q`. */
    public static transformQuat(out: Vec3, a: Vec3Like, q: QuatLike): Vec3 {
        // v + 2w (q × v) + 2 q × (q × v), without building the matrix
        const { x, y, z } = a;
        const tx = 2 * (q.y * z - q.z * y);
        const ty = 2 * (q.z * x - q.x * z);
        const tz = 2 * (q.x * y - q.y * x);
        const outX = x + q.w * tx + q.y * tz - q.z * ty;
        const outY = y + q.w * ty + q.z * tx - q.x * tz;
        const outZ = z + q.w * tz + q.x * ty - q.y * tx;
        return out.set(outX, outY, outZ);
    }

    public static min(out: Vec3, a: Vec3Like, b: Vec3Like): Vec3 {
        return out.set(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z));
    }

    public static max(out: Vec3, a: Vec3Like, b: Vec3Like): Vec3 {
        return out.set(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z));
    }

    // --- scalar results on any Vec3Like (no allocation) ---

    public static dot(a: Vec3Like, b: Vec3Like): number {
        return a.x * b.x + a.y * b.y + a.z * b.z;
    }

    public static distance(a: Vec3Like, b: Vec3Like): number {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        return Math.hypot(dx, dy, dz);
    }

    public static distanceSq(a: Vec3Like, b: Vec3Like): number {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        return dx * dx + dy * dy + dz * dz;
    }

    public get magnitude(): number {
        return Math.hypot(this.x, this.y, this.z);
    }

    public get magnitudeSq(): number {
        return this.x * this.x + this.y * this.y + this.z * this.z;
    }

    public get isZero(): boolean {
        return this.x === 0 && this.y === 0 && this.z === 0;
    }

    public set(s: number): this;
    public set(x: number, y: number, z: number): this;
    public set(v: Vec3Like): this;
    public set(xy: Vec2Like, z: number): this;
    public set(a: number | Vec2Like | Vec3Like, b?: number, z?: number): this {
        this.assign(a, b, z);
        return this;
    }

    public clone(): Vec3 {
        return new Vec3(this.x, this.y, this.z);
    }

    public copy(v: Vec3Like): this {
        this.x = v.x;
        this.y = v.y;
        this.z = v.z;
        return this;
    }

    public add(v: Vec3Like): this;
    public add(s: number): this;
    public add(x: number, y: number, z: number): this;
    public add(a: number | Vec3Like, y?: number, z?: number): this {
        if (typeof a === "number") {
            this.x += a;
            this.y += y ?? a;
            this.z += z ?? a;
        } else {
            this.x += a.x;
            this.y += a.y;
            this.z += a.z;
        }

        return this;
    }

    public sub(v: Vec3Like): this;
    public sub(s: number): this;
    public sub(x: number, y: number, z: number): this;
    public sub(a: number | Vec3Like, y?: number, z?: number): this {
        if (typeof a === "number") {
            this.x -= a;
            this.y -= y ?? a;
            this.z -= z ?? a;
        } else {
            this.x -= a.x;
            this.y -= a.y;
            this.z -= a.z;
        }

        return this;
    }

    public mul(v: Vec3Like): this;
    public mul(s: number): this;
    public mul(x: number, y: number, z: number): this;
    public mul(a: number | Vec3Like, y?: number, z?: number): this {
        if (typeof a === "number") {
            this.x *= a;
            this.y *= y ?? a;
            this.z *= z ?? a;
        } else {
            this.x *= a.x;
            this.y *= a.y;
            this.z *= a.z;
        }

        return this;
    }

    public div(v: Vec3Like): this;
    public div(s: number): this;
    public div(x: number, y: number, z: number): this;
    public div(a: number | Vec3Like, y?: number, z?: number): this {
        if (typeof a === "number") {
            this.x /= a;
            this.y /= y ?? a;
            this.z /= z ?? a;
        } else {
            this.x /= a.x;
            this.y /= a.y;
            this.z /= a.z;
        }

        return this;
    }

    public scale(s: number): this {
        this.x *= s;
        this.y *= s;
        this.z *= s;
        return this;
    }

    public negate(): this {
        this.x = -this.x;
        this.y = -this.y;
        this.z = -this.z;
        return this;
    }

    public normalize(): this {
        const m = this.magnitude;

        if (m !== 0) {
            this.x /= m;
            this.y /= m;
            this.z /= m;
        }

        return this;
    }

    public setMagnitude(magnitude: number): this {
        return this.normalize().scale(magnitude);
    }

    public limit(max: number): this {
        const sq = this.magnitudeSq;

        if (sq > max * max) {
            return this.scale(max / Math.sqrt(sq));
        }

        return this;
    }

    /** `this = this × v`. */
    public cross(v: Vec3Like): this {
        Vec3.cross(this, this, v);
        return this;
    }

    public angleTo(v: Vec3Like): number {
        const m = this.magnitude * Math.hypot(v.x, v.y, v.z);

        if (m === 0) {
            return 0;
        }

        const cos = Math.min(1, Math.max(-1, this.dot(v) / m));
        return Math.acos(cos);
    }

    public dot(v: Vec3Like): number {
        return this.x * v.x + this.y * v.y + this.z * v.z;
    }

    public distance(v: Vec3Like): number {
        return Vec3.distance(this, v);
    }

    public distanceSq(v: Vec3Like): number {
        return Vec3.distanceSq(this, v);
    }

    public lerp(v: Vec3Like, t: number): this {
        Vec3.lerp(this, this, v, t);
        return this;
    }

    /** Applies `m` to this point (with the translation, divided by w). */
    public transform(m: Mat4): this {
        Vec3.transform(this, this, m);
        return this;
    }

    /** Applies `m` to this direction (without the translation). */
    public transformDirection(m: Mat4): this {
        Vec3.transformDirection(this, this, m);
        return this;
    }

    /** Rotates by the unit quaternion `q`. */
    public transformQuat(q: QuatLike): this {
        Vec3.transformQuat(this, this, q);
        return this;
    }

    public min(v: Vec3Like): this {
        Vec3.min(this, this, v);
        return this;
    }

    public max(v: Vec3Like): this {
        Vec3.max(this, this, v);
        return this;
    }

    public floor(): this {
        return this.set(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z));
    }

    public ceil(): this {
        return this.set(Math.ceil(this.x), Math.ceil(this.y), Math.ceil(this.z));
    }

    public round(): this {
        return this.set(Math.round(this.x), Math.round(this.y), Math.round(this.z));
    }

    public equals(v: Vec3Like): boolean {
        return this.x === v.x && this.y === v.y && this.z === v.z;
    }

    public approxEquals(v: Vec3Like, epsilon = VEC_EPSILON): boolean {
        return (
            Math.abs(this.x - v.x) <= epsilon && Math.abs(this.y - v.y) <= epsilon && Math.abs(this.z - v.z) <= epsilon
        );
    }

    public toArray(): [number, number, number] {
        return [this.x, this.y, this.z];
    }

    public toString(): string {
        return `Vec3(${this.x}, ${this.y}, ${this.z})`;
    }

    public *[Symbol.iterator](): IterableIterator<number> {
        yield this.x;
        yield this.y;
        yield this.z;
    }

    private assign(a: number | Vec2Like | Vec3Like, b: number | undefined, z: number | undefined): void {
        if (typeof a === "number") {
            this.x = a;
            this.y = b ?? a;
            this.z = z ?? a;
        } else if (b === undefined) {
            this.x = a.x;
            this.y = a.y;
            this.z = (a as Vec3Like).z;
        } else {
            this.x = a.x;
            this.y = a.y;
            this.z = b;
        }
    }
}

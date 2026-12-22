/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec4Swizzles } from "./swizzle";
import type { Vec, Vec2Like, Vec3Like, Vec4Like } from "./vec-like";
import { VEC_EPSILON } from "./vec-like";

/** Swizzle accessors: defined on the prototype by `./swizzle`. */
export interface Vec4 extends Vec4Swizzles {}

/**
 * Mutable 4D vector (homogeneous coordinates, quaternions' storage, RGBA-like data).
 * Swizzles (`v.xyz`, `v.wzyx`…) are installed by `./swizzle`; see `Vec4Swizzles`.
 */
// biome-ignore lint/suspicious/noUnsafeDeclarationMerging: the merged interface only declares the swizzles that ./swizzle defines on the prototype
export class Vec4 implements Vec<Vec4, Vec4Like> {
    public x: number;
    public y: number;
    public z: number;
    public w: number;

    /**
     * `new Vec4()` → (0, 0, 0, 0), `new Vec4(s)` → (s, s, s, s), `new Vec4(x, y, z, w)`,
     * `new Vec4(v)` copies `v`, `new Vec4(xyz, w)` and `new Vec4(xy, z, w)` extend smaller vectors.
     */
    public constructor();
    public constructor(s: number);
    public constructor(x: number, y: number, z: number, w: number);
    public constructor(v: Vec4Like);
    public constructor(xyz: Vec3Like, w: number);
    public constructor(xy: Vec2Like, z: number, w: number);
    public constructor(a: number | Vec2Like | Vec3Like | Vec4Like = 0, b?: number, c?: number, w?: number) {
        this.x = 0;
        this.y = 0;
        this.z = 0;
        this.w = 0;
        this.assign(a, b, c, w);
    }

    // --- no-allocation variants: write the result into `out` and return it ---

    public static add(out: Vec4, a: Vec4Like, b: Vec4Like): Vec4 {
        return out.set(a.x + b.x, a.y + b.y, a.z + b.z, a.w + b.w);
    }

    public static sub(out: Vec4, a: Vec4Like, b: Vec4Like): Vec4 {
        return out.set(a.x - b.x, a.y - b.y, a.z - b.z, a.w - b.w);
    }

    public static mul(out: Vec4, a: Vec4Like, b: Vec4Like): Vec4 {
        return out.set(a.x * b.x, a.y * b.y, a.z * b.z, a.w * b.w);
    }

    public static div(out: Vec4, a: Vec4Like, b: Vec4Like): Vec4 {
        return out.set(a.x / b.x, a.y / b.y, a.z / b.z, a.w / b.w);
    }

    public static scale(out: Vec4, a: Vec4Like, s: number): Vec4 {
        return out.set(a.x * s, a.y * s, a.z * s, a.w * s);
    }

    public static negate(out: Vec4, a: Vec4Like): Vec4 {
        return out.set(-a.x, -a.y, -a.z, -a.w);
    }

    public static normalize(out: Vec4, a: Vec4Like): Vec4 {
        const m = Math.hypot(a.x, a.y, a.z, a.w);

        if (m === 0) {
            return out.set(0, 0, 0, 0);
        }

        return out.set(a.x / m, a.y / m, a.z / m, a.w / m);
    }

    public static lerp(out: Vec4, a: Vec4Like, b: Vec4Like, t: number): Vec4 {
        const x = a.x + (b.x - a.x) * t;
        const y = a.y + (b.y - a.y) * t;
        const z = a.z + (b.z - a.z) * t;
        const w = a.w + (b.w - a.w) * t;
        return out.set(x, y, z, w);
    }

    public static min(out: Vec4, a: Vec4Like, b: Vec4Like): Vec4 {
        return out.set(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z), Math.min(a.w, b.w));
    }

    public static max(out: Vec4, a: Vec4Like, b: Vec4Like): Vec4 {
        return out.set(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z), Math.max(a.w, b.w));
    }

    // --- scalar results on any Vec4Like (no allocation) ---

    public static dot(a: Vec4Like, b: Vec4Like): number {
        return a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
    }

    public static distance(a: Vec4Like, b: Vec4Like): number {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const dw = b.w - a.w;
        return Math.hypot(dx, dy, dz, dw);
    }

    public static distanceSq(a: Vec4Like, b: Vec4Like): number {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const dw = b.w - a.w;
        return dx * dx + dy * dy + dz * dz + dw * dw;
    }

    public get magnitude(): number {
        return Math.hypot(this.x, this.y, this.z, this.w);
    }

    public get magnitudeSq(): number {
        return this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w;
    }

    public get isZero(): boolean {
        return this.x === 0 && this.y === 0 && this.z === 0 && this.w === 0;
    }

    public set(s: number): this;
    public set(x: number, y: number, z: number, w: number): this;
    public set(v: Vec4Like): this;
    public set(xyz: Vec3Like, w: number): this;
    public set(xy: Vec2Like, z: number, w: number): this;
    public set(a: number | Vec2Like | Vec3Like | Vec4Like, b?: number, c?: number, w?: number): this {
        this.assign(a, b, c, w);
        return this;
    }

    public clone(): Vec4 {
        return new Vec4(this.x, this.y, this.z, this.w);
    }

    public copy(v: Vec4Like): this {
        this.x = v.x;
        this.y = v.y;
        this.z = v.z;
        this.w = v.w;
        return this;
    }

    public add(v: Vec4Like): this;
    public add(s: number): this;
    public add(x: number, y: number, z: number, w: number): this;
    public add(a: number | Vec4Like, y?: number, z?: number, w?: number): this {
        if (typeof a === "number") {
            this.x += a;
            this.y += y ?? a;
            this.z += z ?? a;
            this.w += w ?? a;
        } else {
            this.x += a.x;
            this.y += a.y;
            this.z += a.z;
            this.w += a.w;
        }

        return this;
    }

    public sub(v: Vec4Like): this;
    public sub(s: number): this;
    public sub(x: number, y: number, z: number, w: number): this;
    public sub(a: number | Vec4Like, y?: number, z?: number, w?: number): this {
        if (typeof a === "number") {
            this.x -= a;
            this.y -= y ?? a;
            this.z -= z ?? a;
            this.w -= w ?? a;
        } else {
            this.x -= a.x;
            this.y -= a.y;
            this.z -= a.z;
            this.w -= a.w;
        }

        return this;
    }

    public mul(v: Vec4Like): this;
    public mul(s: number): this;
    public mul(x: number, y: number, z: number, w: number): this;
    public mul(a: number | Vec4Like, y?: number, z?: number, w?: number): this {
        if (typeof a === "number") {
            this.x *= a;
            this.y *= y ?? a;
            this.z *= z ?? a;
            this.w *= w ?? a;
        } else {
            this.x *= a.x;
            this.y *= a.y;
            this.z *= a.z;
            this.w *= a.w;
        }

        return this;
    }

    public div(v: Vec4Like): this;
    public div(s: number): this;
    public div(x: number, y: number, z: number, w: number): this;
    public div(a: number | Vec4Like, y?: number, z?: number, w?: number): this {
        if (typeof a === "number") {
            this.x /= a;
            this.y /= y ?? a;
            this.z /= z ?? a;
            this.w /= w ?? a;
        } else {
            this.x /= a.x;
            this.y /= a.y;
            this.z /= a.z;
            this.w /= a.w;
        }

        return this;
    }

    public scale(s: number): this {
        this.x *= s;
        this.y *= s;
        this.z *= s;
        this.w *= s;
        return this;
    }

    public negate(): this {
        return this.set(-this.x, -this.y, -this.z, -this.w);
    }

    public normalize(): this {
        const m = this.magnitude;

        if (m === 0) {
            return this;
        }

        return this.scale(1 / m);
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

    public angleTo(v: Vec4Like): number {
        const m = this.magnitude * Math.hypot(v.x, v.y, v.z, v.w);

        if (m === 0) {
            return 0;
        }

        const cos = Math.min(1, Math.max(-1, this.dot(v) / m));
        return Math.acos(cos);
    }

    public dot(v: Vec4Like): number {
        return this.x * v.x + this.y * v.y + this.z * v.z + this.w * v.w;
    }

    public distance(v: Vec4Like): number {
        return Vec4.distance(this, v);
    }

    public distanceSq(v: Vec4Like): number {
        return Vec4.distanceSq(this, v);
    }

    public lerp(v: Vec4Like, t: number): this {
        Vec4.lerp(this, this, v, t);
        return this;
    }

    public min(v: Vec4Like): this {
        Vec4.min(this, this, v);
        return this;
    }

    public max(v: Vec4Like): this {
        Vec4.max(this, this, v);
        return this;
    }

    public floor(): this {
        return this.set(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z), Math.floor(this.w));
    }

    public ceil(): this {
        return this.set(Math.ceil(this.x), Math.ceil(this.y), Math.ceil(this.z), Math.ceil(this.w));
    }

    public round(): this {
        return this.set(Math.round(this.x), Math.round(this.y), Math.round(this.z), Math.round(this.w));
    }

    public equals(v: Vec4Like): boolean {
        return this.x === v.x && this.y === v.y && this.z === v.z && this.w === v.w;
    }

    public approxEquals(v: Vec4Like, epsilon = VEC_EPSILON): boolean {
        return (
            Math.abs(this.x - v.x) <= epsilon
            && Math.abs(this.y - v.y) <= epsilon
            && Math.abs(this.z - v.z) <= epsilon
            && Math.abs(this.w - v.w) <= epsilon
        );
    }

    public toArray(): [number, number, number, number] {
        return [this.x, this.y, this.z, this.w];
    }

    public toString(): string {
        return `Vec4(${this.x}, ${this.y}, ${this.z}, ${this.w})`;
    }

    public *[Symbol.iterator](): IterableIterator<number> {
        yield this.x;
        yield this.y;
        yield this.z;
        yield this.w;
    }

    private assign(
        a: number | Vec2Like | Vec3Like | Vec4Like,
        b: number | undefined,
        c: number | undefined,
        w: number | undefined,
    ): void {
        if (typeof a === "number") {
            this.x = a;
            this.y = b ?? a;
            this.z = c ?? a;
            this.w = w ?? a;
        } else if (b === undefined) {
            const v = a as Vec4Like;
            this.x = v.x;
            this.y = v.y;
            this.z = v.z;
            this.w = v.w;
        } else if (c === undefined) {
            const v = a as Vec3Like;
            this.x = v.x;
            this.y = v.y;
            this.z = v.z;
            this.w = b;
        } else {
            this.x = a.x;
            this.y = a.y;
            this.z = b;
            this.w = c;
        }
    }
}

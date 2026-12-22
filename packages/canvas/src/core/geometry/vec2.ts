/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Mat3 } from "./mat3";
import type { Vec2Swizzles } from "./swizzle";
import type { Vec, Vec2Like } from "./vec-like";
import { VEC_EPSILON } from "./vec-like";

/** Swizzle accessors: defined on the prototype by `./swizzle`. */
export interface Vec2 extends Vec2Swizzles {}

/**
 * Mutable 2D vector. World space is Y-up: a positive angle turns anticlockwise.
 * Swizzles (`v.yx`, `v.xxy`…) are installed by `./swizzle`; see `Vec2Swizzles`.
 */
// biome-ignore lint/suspicious/noUnsafeDeclarationMerging: the merged interface only declares the swizzles that ./swizzle defines on the prototype
export class Vec2 implements Vec<Vec2, Vec2Like> {
    public x: number;
    public y: number;

    /** `new Vec2()` → (0, 0), `new Vec2(s)` → (s, s), `new Vec2(x, y)`, `new Vec2(v)` copies `v`. */
    public constructor();
    public constructor(s: number);
    public constructor(x: number, y: number);
    public constructor(v: Vec2Like);
    public constructor(a: number | Vec2Like = 0, y?: number) {
        if (typeof a === "number") {
            this.x = a;
            this.y = y ?? a;
        } else {
            this.x = a.x;
            this.y = a.y;
        }
    }

    /** Unit vector at `angle` radians (anticlockwise from +X), scaled by `magnitude`. */
    public static fromAngle(angle: number, magnitude = 1): Vec2 {
        const x = Math.cos(angle) * magnitude;
        const y = Math.sin(angle) * magnitude;
        return new Vec2(x, y);
    }

    // --- no-allocation variants: write the result into `out` and return it ---

    public static add(out: Vec2, a: Vec2Like, b: Vec2Like): Vec2 {
        out.x = a.x + b.x;
        out.y = a.y + b.y;
        return out;
    }

    public static sub(out: Vec2, a: Vec2Like, b: Vec2Like): Vec2 {
        out.x = a.x - b.x;
        out.y = a.y - b.y;
        return out;
    }

    public static mul(out: Vec2, a: Vec2Like, b: Vec2Like): Vec2 {
        out.x = a.x * b.x;
        out.y = a.y * b.y;
        return out;
    }

    public static div(out: Vec2, a: Vec2Like, b: Vec2Like): Vec2 {
        out.x = a.x / b.x;
        out.y = a.y / b.y;
        return out;
    }

    public static scale(out: Vec2, a: Vec2Like, s: number): Vec2 {
        out.x = a.x * s;
        out.y = a.y * s;
        return out;
    }

    public static negate(out: Vec2, a: Vec2Like): Vec2 {
        out.x = -a.x;
        out.y = -a.y;
        return out;
    }

    public static normalize(out: Vec2, a: Vec2Like): Vec2 {
        const m = Math.hypot(a.x, a.y);

        if (m === 0) {
            return out.set(0, 0);
        }

        return out.set(a.x / m, a.y / m);
    }

    public static lerp(out: Vec2, a: Vec2Like, b: Vec2Like, t: number): Vec2 {
        out.x = a.x + (b.x - a.x) * t;
        out.y = a.y + (b.y - a.y) * t;
        return out;
    }

    public static rotate(out: Vec2, a: Vec2Like, angle: number): Vec2 {
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        const x = a.x * c - a.y * s;
        const y = a.x * s + a.y * c;
        return out.set(x, y);
    }

    /** `out = m × (a, 1)`: a point, the translation applies. */
    public static transform(out: Vec2, a: Vec2Like, m: Mat3): Vec2 {
        const e = m.elements;
        const x = a.x;
        const y = a.y;
        const w = (e[2] as number) * x + (e[5] as number) * y + (e[8] as number);
        const inv = w === 1 || w === 0 ? 1 : 1 / w; // affine matrices keep w = 1
        const outX = ((e[0] as number) * x + (e[3] as number) * y + (e[6] as number)) * inv;
        const outY = ((e[1] as number) * x + (e[4] as number) * y + (e[7] as number)) * inv;
        return out.set(outX, outY);
    }

    /** `out = m × (a, 0)`: a direction, the translation does not apply. */
    public static transformDirection(out: Vec2, a: Vec2Like, m: Mat3): Vec2 {
        const e = m.elements;
        const x = a.x;
        const y = a.y;
        const outX = (e[0] as number) * x + (e[3] as number) * y;
        const outY = (e[1] as number) * x + (e[4] as number) * y;
        return out.set(outX, outY);
    }

    public static min(out: Vec2, a: Vec2Like, b: Vec2Like): Vec2 {
        return out.set(Math.min(a.x, b.x), Math.min(a.y, b.y));
    }

    public static max(out: Vec2, a: Vec2Like, b: Vec2Like): Vec2 {
        return out.set(Math.max(a.x, b.x), Math.max(a.y, b.y));
    }

    // --- scalar results on any Vec2Like (no allocation) ---

    public static dot(a: Vec2Like, b: Vec2Like): number {
        return a.x * b.x + a.y * b.y;
    }

    /** Z of the 3D cross product: > 0 when `b` is anticlockwise from `a`. */
    public static cross(a: Vec2Like, b: Vec2Like): number {
        return a.x * b.y - a.y * b.x;
    }

    public static distance(a: Vec2Like, b: Vec2Like): number {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        return Math.hypot(dx, dy);
    }

    public static distanceSq(a: Vec2Like, b: Vec2Like): number {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        return dx * dx + dy * dy;
    }

    public get magnitude(): number {
        return Math.hypot(this.x, this.y);
    }

    public get magnitudeSq(): number {
        return this.x * this.x + this.y * this.y;
    }

    public get isZero(): boolean {
        return this.x === 0 && this.y === 0;
    }

    public set(s: number): this;
    public set(x: number, y: number): this;
    public set(v: Vec2Like): this;
    public set(a: number | Vec2Like, y?: number): this {
        if (typeof a === "number") {
            this.x = a;
            this.y = y ?? a;
        } else {
            this.x = a.x;
            this.y = a.y;
        }

        return this;
    }

    public clone(): Vec2 {
        return new Vec2(this.x, this.y);
    }

    public copy(v: Vec2Like): this {
        this.x = v.x;
        this.y = v.y;
        return this;
    }

    public add(v: Vec2Like): this;
    public add(s: number): this;
    public add(x: number, y: number): this;
    public add(a: number | Vec2Like, y?: number): this {
        if (typeof a === "number") {
            this.x += a;
            this.y += y ?? a;
        } else {
            this.x += a.x;
            this.y += a.y;
        }

        return this;
    }

    public sub(v: Vec2Like): this;
    public sub(s: number): this;
    public sub(x: number, y: number): this;
    public sub(a: number | Vec2Like, y?: number): this {
        if (typeof a === "number") {
            this.x -= a;
            this.y -= y ?? a;
        } else {
            this.x -= a.x;
            this.y -= a.y;
        }

        return this;
    }

    public mul(v: Vec2Like): this;
    public mul(s: number): this;
    public mul(x: number, y: number): this;
    public mul(a: number | Vec2Like, y?: number): this {
        if (typeof a === "number") {
            this.x *= a;
            this.y *= y ?? a;
        } else {
            this.x *= a.x;
            this.y *= a.y;
        }

        return this;
    }

    public div(v: Vec2Like): this;
    public div(s: number): this;
    public div(x: number, y: number): this;
    public div(a: number | Vec2Like, y?: number): this {
        if (typeof a === "number") {
            this.x /= a;
            this.y /= y ?? a;
        } else {
            this.x /= a.x;
            this.y /= a.y;
        }

        return this;
    }

    public scale(s: number): this {
        this.x *= s;
        this.y *= s;
        return this;
    }

    public negate(): this {
        this.x = -this.x;
        this.y = -this.y;
        return this;
    }

    public normalize(): this {
        const m = this.magnitude;

        if (m !== 0) {
            this.x /= m;
            this.y /= m;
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

    /** Perpendicular, turned a quarter anticlockwise: (x, y) → (-y, x). */
    public perp(): this {
        const x = this.x;
        this.x = -this.y;
        this.y = x;
        return this;
    }

    /** Rotates by `angle` radians, anticlockwise (Y-up). */
    public rotate(angle: number): this {
        Vec2.rotate(this, this, angle);
        return this;
    }

    /** Direction in radians, in (-π, π], anticlockwise from +X. */
    public angle(): number {
        return Math.atan2(this.y, this.x);
    }

    public angleTo(v: Vec2Like): number {
        const m = this.magnitude * Math.hypot(v.x, v.y);

        if (m === 0) {
            return 0;
        }

        const cos = Math.min(1, Math.max(-1, this.dot(v) / m));
        return Math.acos(cos);
    }

    public dot(v: Vec2Like): number {
        return this.x * v.x + this.y * v.y;
    }

    /** Z of the 3D cross product: > 0 when `v` is anticlockwise from `this`. */
    public cross(v: Vec2Like): number {
        return this.x * v.y - this.y * v.x;
    }

    public distance(v: Vec2Like): number {
        return Vec2.distance(this, v);
    }

    public distanceSq(v: Vec2Like): number {
        return Vec2.distanceSq(this, v);
    }

    public lerp(v: Vec2Like, t: number): this {
        Vec2.lerp(this, this, v, t);
        return this;
    }

    /** Applies `m` to this point (with the translation). */
    public transform(m: Mat3): this {
        Vec2.transform(this, this, m);
        return this;
    }

    /** Applies `m` to this direction (without the translation). */
    public transformDirection(m: Mat3): this {
        Vec2.transformDirection(this, this, m);
        return this;
    }

    public min(v: Vec2Like): this {
        Vec2.min(this, this, v);
        return this;
    }

    public max(v: Vec2Like): this {
        Vec2.max(this, this, v);
        return this;
    }

    public floor(): this {
        this.x = Math.floor(this.x);
        this.y = Math.floor(this.y);
        return this;
    }

    public ceil(): this {
        this.x = Math.ceil(this.x);
        this.y = Math.ceil(this.y);
        return this;
    }

    public round(): this {
        this.x = Math.round(this.x);
        this.y = Math.round(this.y);
        return this;
    }

    public equals(v: Vec2Like): boolean {
        return this.x === v.x && this.y === v.y;
    }

    public approxEquals(v: Vec2Like, epsilon = VEC_EPSILON): boolean {
        return Math.abs(this.x - v.x) <= epsilon && Math.abs(this.y - v.y) <= epsilon;
    }

    public toArray(): [number, number] {
        return [this.x, this.y];
    }

    public toString(): string {
        return `Vec2(${this.x}, ${this.y})`;
    }

    public *[Symbol.iterator](): IterableIterator<number> {
        yield this.x;
        yield this.y;
    }
}

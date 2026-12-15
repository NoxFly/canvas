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
    x: number;
    y: number;
    z: number;

    /**
     * `new Vec3()` → (0, 0, 0), `new Vec3(s)` → (s, s, s), `new Vec3(x, y, z)`,
     * `new Vec3(v)` copies `v`, `new Vec3(xy, z)` extends a 2D vector.
     */
    constructor();
    constructor(s: number);
    constructor(x: number, y: number, z: number);
    constructor(v: Vec3Like);
    constructor(xy: Vec2Like, z: number);
    constructor(a: number | Vec2Like | Vec3Like = 0, b?: number, z?: number) {
        this.x = 0;
        this.y = 0;
        this.z = 0;
        this.assign(a, b, z);
    }

    // --- no-allocation variants: write the result into `out` and return it ---

    static add(out: Vec3, a: Vec3Like, b: Vec3Like): Vec3 {
        return out.set(a.x + b.x, a.y + b.y, a.z + b.z);
    }

    static sub(out: Vec3, a: Vec3Like, b: Vec3Like): Vec3 {
        return out.set(a.x - b.x, a.y - b.y, a.z - b.z);
    }

    static mul(out: Vec3, a: Vec3Like, b: Vec3Like): Vec3 {
        return out.set(a.x * b.x, a.y * b.y, a.z * b.z);
    }

    static div(out: Vec3, a: Vec3Like, b: Vec3Like): Vec3 {
        return out.set(a.x / b.x, a.y / b.y, a.z / b.z);
    }

    static scale(out: Vec3, a: Vec3Like, s: number): Vec3 {
        return out.set(a.x * s, a.y * s, a.z * s);
    }

    static negate(out: Vec3, a: Vec3Like): Vec3 {
        return out.set(-a.x, -a.y, -a.z);
    }

    static normalize(out: Vec3, a: Vec3Like): Vec3 {
        const m = Math.hypot(a.x, a.y, a.z);
        return m === 0 ? out.set(0, 0, 0) : out.set(a.x / m, a.y / m, a.z / m);
    }

    static lerp(out: Vec3, a: Vec3Like, b: Vec3Like, t: number): Vec3 {
        return out.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
    }

    /** `out = a × b` (`out` may be `a` or `b`). */
    static cross(out: Vec3, a: Vec3Like, b: Vec3Like): Vec3 {
        return out.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
    }

    /** `out = m × (a, 1)`, divided by w: a point, the translation (and a projection) applies. */
    static transform(out: Vec3, a: Vec3Like, m: Mat4): Vec3 {
        const e = m.elements;
        const { x, y, z } = a;
        const w = (e[3] as number) * x + (e[7] as number) * y + (e[11] as number) * z + (e[15] as number);
        const inv = w === 1 || w === 0 ? 1 : 1 / w; // affine matrices keep w = 1
        return out.set(
            ((e[0] as number) * x + (e[4] as number) * y + (e[8] as number) * z + (e[12] as number)) * inv,
            ((e[1] as number) * x + (e[5] as number) * y + (e[9] as number) * z + (e[13] as number)) * inv,
            ((e[2] as number) * x + (e[6] as number) * y + (e[10] as number) * z + (e[14] as number)) * inv,
        );
    }

    /** `out = m × (a, 0)`: a direction, the translation does not apply (not normalized). */
    static transformDirection(out: Vec3, a: Vec3Like, m: Mat4): Vec3 {
        const e = m.elements;
        const { x, y, z } = a;
        return out.set(
            (e[0] as number) * x + (e[4] as number) * y + (e[8] as number) * z,
            (e[1] as number) * x + (e[5] as number) * y + (e[9] as number) * z,
            (e[2] as number) * x + (e[6] as number) * y + (e[10] as number) * z,
        );
    }

    /** `out = a` rotated by the unit quaternion `q`. */
    static transformQuat(out: Vec3, a: Vec3Like, q: QuatLike): Vec3 {
        // v + 2w (q × v) + 2 q × (q × v), without building the matrix
        const { x, y, z } = a;
        const tx = 2 * (q.y * z - q.z * y);
        const ty = 2 * (q.z * x - q.x * z);
        const tz = 2 * (q.x * y - q.y * x);
        return out.set(
            x + q.w * tx + q.y * tz - q.z * ty,
            y + q.w * ty + q.z * tx - q.x * tz,
            z + q.w * tz + q.x * ty - q.y * tx,
        );
    }

    static min(out: Vec3, a: Vec3Like, b: Vec3Like): Vec3 {
        return out.set(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z));
    }

    static max(out: Vec3, a: Vec3Like, b: Vec3Like): Vec3 {
        return out.set(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z));
    }

    // --- scalar results on any Vec3Like (no allocation) ---

    static dot(a: Vec3Like, b: Vec3Like): number {
        return a.x * b.x + a.y * b.y + a.z * b.z;
    }

    static distance(a: Vec3Like, b: Vec3Like): number {
        return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    }

    static distanceSq(a: Vec3Like, b: Vec3Like): number {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        return dx * dx + dy * dy + dz * dz;
    }

    get magnitude(): number {
        return Math.hypot(this.x, this.y, this.z);
    }

    get magnitudeSq(): number {
        return this.x * this.x + this.y * this.y + this.z * this.z;
    }

    get isZero(): boolean {
        return this.x === 0 && this.y === 0 && this.z === 0;
    }

    set(s: number): this;
    set(x: number, y: number, z: number): this;
    set(v: Vec3Like): this;
    set(xy: Vec2Like, z: number): this;
    set(a: number | Vec2Like | Vec3Like, b?: number, z?: number): this {
        this.assign(a, b, z);
        return this;
    }

    clone(): Vec3 {
        return new Vec3(this.x, this.y, this.z);
    }

    copy(v: Vec3Like): this {
        this.x = v.x;
        this.y = v.y;
        this.z = v.z;
        return this;
    }

    add(v: Vec3Like): this;
    add(s: number): this;
    add(x: number, y: number, z: number): this;
    add(a: number | Vec3Like, y?: number, z?: number): this {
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

    sub(v: Vec3Like): this;
    sub(s: number): this;
    sub(x: number, y: number, z: number): this;
    sub(a: number | Vec3Like, y?: number, z?: number): this {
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

    mul(v: Vec3Like): this;
    mul(s: number): this;
    mul(x: number, y: number, z: number): this;
    mul(a: number | Vec3Like, y?: number, z?: number): this {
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

    div(v: Vec3Like): this;
    div(s: number): this;
    div(x: number, y: number, z: number): this;
    div(a: number | Vec3Like, y?: number, z?: number): this {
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

    scale(s: number): this {
        this.x *= s;
        this.y *= s;
        this.z *= s;
        return this;
    }

    negate(): this {
        this.x = -this.x;
        this.y = -this.y;
        this.z = -this.z;
        return this;
    }

    normalize(): this {
        const m = this.magnitude;

        if (m !== 0) {
            this.x /= m;
            this.y /= m;
            this.z /= m;
        }

        return this;
    }

    setMagnitude(magnitude: number): this {
        return this.normalize().scale(magnitude);
    }

    limit(max: number): this {
        const sq = this.magnitudeSq;
        return sq > max * max ? this.scale(max / Math.sqrt(sq)) : this;
    }

    /** `this = this × v`. */
    cross(v: Vec3Like): this {
        Vec3.cross(this, this, v);
        return this;
    }

    angleTo(v: Vec3Like): number {
        const m = this.magnitude * Math.hypot(v.x, v.y, v.z);
        return m === 0 ? 0 : Math.acos(Math.min(1, Math.max(-1, this.dot(v) / m)));
    }

    dot(v: Vec3Like): number {
        return this.x * v.x + this.y * v.y + this.z * v.z;
    }

    distance(v: Vec3Like): number {
        return Vec3.distance(this, v);
    }

    distanceSq(v: Vec3Like): number {
        return Vec3.distanceSq(this, v);
    }

    lerp(v: Vec3Like, t: number): this {
        Vec3.lerp(this, this, v, t);
        return this;
    }

    /** Applies `m` to this point (with the translation, divided by w). */
    transform(m: Mat4): this {
        Vec3.transform(this, this, m);
        return this;
    }

    /** Applies `m` to this direction (without the translation). */
    transformDirection(m: Mat4): this {
        Vec3.transformDirection(this, this, m);
        return this;
    }

    /** Rotates by the unit quaternion `q`. */
    transformQuat(q: QuatLike): this {
        Vec3.transformQuat(this, this, q);
        return this;
    }

    min(v: Vec3Like): this {
        Vec3.min(this, this, v);
        return this;
    }

    max(v: Vec3Like): this {
        Vec3.max(this, this, v);
        return this;
    }

    floor(): this {
        return this.set(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z));
    }

    ceil(): this {
        return this.set(Math.ceil(this.x), Math.ceil(this.y), Math.ceil(this.z));
    }

    round(): this {
        return this.set(Math.round(this.x), Math.round(this.y), Math.round(this.z));
    }

    equals(v: Vec3Like): boolean {
        return this.x === v.x && this.y === v.y && this.z === v.z;
    }

    approxEquals(v: Vec3Like, epsilon = VEC_EPSILON): boolean {
        return (
            Math.abs(this.x - v.x) <= epsilon && Math.abs(this.y - v.y) <= epsilon && Math.abs(this.z - v.z) <= epsilon
        );
    }

    toArray(): [number, number, number] {
        return [this.x, this.y, this.z];
    }

    toString(): string {
        return `Vec3(${this.x}, ${this.y}, ${this.z})`;
    }

    *[Symbol.iterator](): IterableIterator<number> {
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

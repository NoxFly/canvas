/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, expectTypeOf, it } from "vitest";
import { VEC_EPSILON, Vec2, Vec3, Vec4 } from "../../src/index";

describe("Vec2", () => {
    it("constructors", () => {
        expect(new Vec2().toArray()).toEqual([0, 0]);
        expect(new Vec2(3).toArray()).toEqual([3, 3]);
        expect(new Vec2(1, 2).toArray()).toEqual([1, 2]);
        expect(new Vec2({ x: 4, y: 5 }).toArray()).toEqual([4, 5]);
        expect(new Vec2(new Vec3(1, 2, 3)).toArray()).toEqual([1, 2]);
        expect(Object.keys(new Vec2(1, 2))).toEqual(["x", "y"]);
    });

    it("set, copy, clone", () => {
        const v = new Vec2(1, 2);
        expect(v.set(5)).toBe(v);
        expect(v.toArray()).toEqual([5, 5]);
        expect(v.set(1, 2).toArray()).toEqual([1, 2]);
        expect(v.set({ x: 3, y: 4 }).toArray()).toEqual([3, 4]);
        expect(v.copy({ x: 7, y: 8 }).toArray()).toEqual([7, 8]);
        const c = v.clone();
        expect(c).not.toBe(v);
        expect(c).toBeInstanceOf(Vec2);
        expect(c.equals(v)).toBe(true);
    });

    it("arithmetic overloads mutate and chain", () => {
        const v = new Vec2(6, 8);
        expect(v.add({ x: 1, y: 2 })).toBe(v);
        expect(v.toArray()).toEqual([7, 10]);
        expect(new Vec2(6, 8).add(1).toArray()).toEqual([7, 9]);
        expect(new Vec2(6, 8).add(1, 2).toArray()).toEqual([7, 10]);
        expect(new Vec2(6, 8).sub(1, 2).toArray()).toEqual([5, 6]);
        expect(new Vec2(6, 8).sub(new Vec2(6, 8)).isZero).toBe(true);
        expect(new Vec2(6, 8).mul(2, 0.5).toArray()).toEqual([12, 4]);
        expect(new Vec2(6, 8).mul({ x: 2, y: 3 }).toArray()).toEqual([12, 24]);
        expect(new Vec2(6, 8).div(2).toArray()).toEqual([3, 4]);
        expect(new Vec2(6, 8).div({ x: 3, y: 4 }).toArray()).toEqual([2, 2]);
        expect(new Vec2(1, -1).div(0).toArray()).toEqual([Infinity, -Infinity]);
        expect(new Vec2(6, 8).scale(0.5).toArray()).toEqual([3, 4]);
        expect(new Vec2(6, -8).negate().toArray()).toEqual([-6, 8]);
        expect(new Vec2(1, 1).add(1).scale(2).sub(4).isZero).toBe(true);
    });

    it("magnitude, normalize, setMagnitude, limit", () => {
        const v = new Vec2(3, 4);
        expect(v.magnitude).toBe(5);
        expect(v.magnitudeSq).toBe(25);
        expect(v.normalize()).toBe(v);
        expect(v.approxEquals({ x: 0.6, y: 0.8 })).toBe(true);
        expect(new Vec2().normalize().toArray()).toEqual([0, 0]);
        expect(new Vec2(3, 4).setMagnitude(10).toArray()).toEqual([6, 8]);
        expect(new Vec2().setMagnitude(10).toArray()).toEqual([0, 0]);
        expect(new Vec2(30, 40).limit(5).toArray()).toEqual([3, 4]);
        expect(new Vec2(3, 4).limit(10).toArray()).toEqual([3, 4]);
        expect(new Vec2(0, 0).isZero).toBe(true);
        expect(new Vec2(0, 1e-9).isZero).toBe(false);
    });

    it("angles are radians, anticlockwise with Y up", () => {
        expect(new Vec2(0, 1).angle()).toBe(Math.PI / 2);
        expect(new Vec2(-1, 0).angle()).toBe(Math.PI);
        expect(new Vec2(1, 0).rotate(Math.PI / 2).approxEquals({ x: 0, y: 1 })).toBe(true);
        expect(new Vec2(1, 0).rotate(-Math.PI / 2).approxEquals({ x: 0, y: -1 })).toBe(true);
        expect(new Vec2(1, 0).perp().toArray()).toEqual([-0, 1]);
        expect(Vec2.fromAngle(Math.PI, 2).approxEquals({ x: -2, y: 0 })).toBe(true);
        expect(Vec2.fromAngle(0).toArray()).toEqual([1, 0]);
        expect(new Vec2(1, 0).angleTo({ x: 0, y: 5 })).toBe(Math.PI / 2);
        expect(new Vec2(1, 1).angleTo({ x: 3, y: 3 })).toBeCloseTo(0, 7);
        expect(new Vec2(1, 0).angleTo({ x: -2, y: 0 })).toBe(Math.PI);
        expect(new Vec2().angleTo({ x: 1, y: 0 })).toBe(0);
    });

    it("products and distances", () => {
        const a = new Vec2(1, 2);
        expect(a.dot({ x: 3, y: 4 })).toBe(11);
        expect(a.cross({ x: 3, y: 4 })).toBe(-2);
        expect(new Vec2(1, 0).cross({ x: 0, y: 1 })).toBe(1);
        expect(new Vec2(0, 0).distance({ x: 3, y: 4 })).toBe(5);
        expect(new Vec2(0, 0).distanceSq({ x: 3, y: 4 })).toBe(25);
    });

    it("lerp, min, max, rounding", () => {
        expect(new Vec2(0, 10).lerp({ x: 10, y: 0 }, 0.25).toArray()).toEqual([2.5, 7.5]);
        expect(new Vec2(1, 5).min({ x: 3, y: 2 }).toArray()).toEqual([1, 2]);
        expect(new Vec2(1, 5).max({ x: 3, y: 2 }).toArray()).toEqual([3, 5]);
        expect(new Vec2(1.5, -1.5).floor().toArray()).toEqual([1, -2]);
        expect(new Vec2(1.5, -1.5).ceil().toArray()).toEqual([2, -1]);
        expect(new Vec2(1.5, -1.4).round().toArray()).toEqual([2, -1]);
    });

    it("equality, conversions, iteration", () => {
        expect(new Vec2(1, 2).equals({ x: 1, y: 2 })).toBe(true);
        expect(new Vec2(1, 2).equals({ x: 1, y: 2.0000001 })).toBe(false);
        expect(new Vec2(1, 2).approxEquals({ x: 1, y: 2 + VEC_EPSILON / 2 })).toBe(true);
        expect(new Vec2(1, 2).approxEquals({ x: 1, y: 2.1 }, 0.2)).toBe(true);
        expect(new Vec2(1, 2).approxEquals({ x: 1, y: 2.1 })).toBe(false);
        expect(new Vec2(1, 2).toString()).toBe("Vec2(1, 2)");
        const [x, y] = new Vec2(1, 2);
        expect([x, y]).toEqual([1, 2]);
        expect(JSON.stringify(new Vec2(1, 2))).toBe('{"x":1,"y":2}');
    });

    it("static out variants write into out, which may alias an input", () => {
        const a = new Vec2(1, 2);
        const b = { x: 3, y: 5 };
        const out = new Vec2();
        expect(Vec2.add(out, a, b)).toBe(out);
        expect(out.toArray()).toEqual([4, 7]);
        expect(Vec2.sub(out, a, b).toArray()).toEqual([-2, -3]);
        expect(Vec2.mul(out, a, b).toArray()).toEqual([3, 10]);
        expect(Vec2.div(out, b, { x: 3, y: 5 }).toArray()).toEqual([1, 1]);
        expect(Vec2.scale(out, a, 3).toArray()).toEqual([3, 6]);
        expect(Vec2.negate(out, a).toArray()).toEqual([-1, -2]);
        expect(Vec2.normalize(out, { x: 0, y: 2 }).toArray()).toEqual([0, 1]);
        expect(Vec2.normalize(out, { x: 0, y: 0 }).toArray()).toEqual([0, 0]);
        expect(Vec2.lerp(out, a, b, 0.5).toArray()).toEqual([2, 3.5]);
        expect(Vec2.rotate(out, { x: 2, y: 0 }, Math.PI).approxEquals({ x: -2, y: 0 })).toBe(true);
        expect(Vec2.min(out, a, b).toArray()).toEqual([1, 2]);
        expect(Vec2.max(out, a, b).toArray()).toEqual([3, 5]);
        expect(Vec2.add(a, a, a).toArray()).toEqual([2, 4]);
        expect(Vec2.rotate(a, a, Math.PI / 2).approxEquals({ x: -4, y: 2 })).toBe(true);
        expect([Vec2.dot(a, b), Vec2.cross({ x: 1, y: 0 }, { x: 0, y: 1 })]).toEqual([a.x * 3 + a.y * 5, 1]);
        expect([
            Vec2.distance({ x: 0, y: 0 }, { x: 3, y: 4 }),
            Vec2.distanceSq({ x: 0, y: 0 }, { x: 3, y: 4 }),
        ]).toEqual([5, 25]);
    });
});

describe("Vec3", () => {
    it("constructors and set", () => {
        expect(new Vec3().toArray()).toEqual([0, 0, 0]);
        expect(new Vec3(2).toArray()).toEqual([2, 2, 2]);
        expect(new Vec3(1, 2, 3).toArray()).toEqual([1, 2, 3]);
        expect(new Vec3({ x: 1, y: 2, z: 3 }).toArray()).toEqual([1, 2, 3]);
        expect(new Vec3(new Vec2(1, 2), 9).toArray()).toEqual([1, 2, 9]);
        expect(new Vec3(new Vec4(1, 2, 3, 4)).toArray()).toEqual([1, 2, 3]);
        expect(Object.keys(new Vec3())).toEqual(["x", "y", "z"]);
        const v = new Vec3();
        expect(v.set(1)).toBe(v);
        expect(v.set({ x: 1, y: 2 }, 3).toArray()).toEqual([1, 2, 3]);
        expect(v.set({ x: 4, y: 5, z: 6 }).toArray()).toEqual([4, 5, 6]);
        expect(v.copy({ x: 7, y: 8, z: 9 }).toArray()).toEqual([7, 8, 9]);
        expect(v.clone()).not.toBe(v);
    });

    it("arithmetic, magnitude, normalize", () => {
        expect(new Vec3(1, 2, 3).add(1).toArray()).toEqual([2, 3, 4]);
        expect(new Vec3(1, 2, 3).add(1, 2, 3).toArray()).toEqual([2, 4, 6]);
        expect(new Vec3(1, 2, 3).sub({ x: 1, y: 2, z: 3 }).isZero).toBe(true);
        expect(new Vec3(1, 2, 3).mul(2).toArray()).toEqual([2, 4, 6]);
        expect(new Vec3(2, 4, 6).div(2, 4, 6).toArray()).toEqual([1, 1, 1]);
        expect(new Vec3(1, 2, 3).scale(-1).toArray()).toEqual(new Vec3(1, 2, 3).negate().toArray());
        expect(new Vec3(1, 2, 2).magnitude).toBe(3);
        expect(new Vec3(1, 2, 2).magnitudeSq).toBe(9);
        expect(new Vec3(0, 0, 5).normalize().toArray()).toEqual([0, 0, 1]);
        expect(new Vec3().normalize().toArray()).toEqual([0, 0, 0]);
        expect(new Vec3(0, 3, 4).setMagnitude(10).toArray()).toEqual([0, 6, 8]);
        expect(new Vec3(0, 30, 40).limit(5).toArray()).toEqual([0, 3, 4]);
    });

    it("cross product is right-handed and supports aliasing", () => {
        expect(new Vec3(1, 0, 0).cross({ x: 0, y: 1, z: 0 }).toArray()).toEqual([0, 0, 1]);
        expect(new Vec3(0, 1, 0).cross({ x: 1, y: 0, z: 0 }).toArray()).toEqual([0, 0, -1]);
        const a = new Vec3(1, 2, 3);
        const b = new Vec3(4, 5, 6);
        expect(Vec3.cross(b, a, b).toArray()).toEqual([-3, 6, -3]);
    });

    it("products, distances, angles, interpolation, rounding, equality", () => {
        expect(new Vec3(1, 2, 3).dot({ x: 4, y: 5, z: 6 })).toBe(32);
        expect(new Vec3(1, 1, 1).distance({ x: 2, y: 3, z: 3 })).toBe(3);
        expect(new Vec3(1, 1, 1).distanceSq({ x: 2, y: 3, z: 3 })).toBe(9);
        expect(new Vec3(1, 0, 0).angleTo({ x: 0, y: 0, z: 1 })).toBe(Math.PI / 2);
        expect(new Vec3().angleTo({ x: 0, y: 0, z: 1 })).toBe(0);
        expect(new Vec3(0, 0, 0).lerp({ x: 2, y: 4, z: 6 }, 0.5).toArray()).toEqual([1, 2, 3]);
        expect(new Vec3(1, 5, 3).min({ x: 2, y: 2, z: 2 }).toArray()).toEqual([1, 2, 2]);
        expect(new Vec3(1, 5, 3).max({ x: 2, y: 2, z: 2 }).toArray()).toEqual([2, 5, 3]);
        expect(new Vec3(1.5, -1.5, 0.4).floor().toArray()).toEqual([1, -2, 0]);
        expect(new Vec3(1.5, -1.5, 0.4).ceil().toArray()).toEqual([2, -1, 1]);
        expect(new Vec3(1.5, -1.6, 0.4).round().toArray()).toEqual([2, -2, 0]);
        expect(new Vec3(1, 2, 3).equals({ x: 1, y: 2, z: 3 })).toBe(true);
        expect(new Vec3(1, 2, 3).approxEquals({ x: 1, y: 2, z: 3.0000001 })).toBe(true);
        expect(new Vec3(1, 2, 3).toString()).toBe("Vec3(1, 2, 3)");
        expect([...new Vec3(1, 2, 3)]).toEqual([1, 2, 3]);
    });

    it("static out variants", () => {
        const out = new Vec3();
        const a = { x: 1, y: 2, z: 3 };
        const b = { x: 4, y: 5, z: 6 };
        expect(Vec3.add(out, a, b).toArray()).toEqual([5, 7, 9]);
        expect(Vec3.sub(out, a, b).toArray()).toEqual([-3, -3, -3]);
        expect(Vec3.mul(out, a, b).toArray()).toEqual([4, 10, 18]);
        expect(Vec3.div(out, b, b).toArray()).toEqual([1, 1, 1]);
        expect(Vec3.scale(out, a, 2).toArray()).toEqual([2, 4, 6]);
        expect(Vec3.negate(out, a).toArray()).toEqual([-1, -2, -3]);
        expect(Vec3.normalize(out, { x: 0, y: 0, z: 2 }).toArray()).toEqual([0, 0, 1]);
        expect(Vec3.normalize(out, { x: 0, y: 0, z: 0 }).toArray()).toEqual([0, 0, 0]);
        expect(Vec3.lerp(out, a, b, 1).toArray()).toEqual([4, 5, 6]);
        expect(Vec3.min(out, a, b).toArray()).toEqual([1, 2, 3]);
        expect(Vec3.max(out, a, b).toArray()).toEqual([4, 5, 6]);
        expect([Vec3.dot(a, b), Vec3.distance(a, a), Vec3.distanceSq(a, b)]).toEqual([32, 0, 27]);
    });
});

describe("Vec4", () => {
    it("constructors and set", () => {
        expect(new Vec4().toArray()).toEqual([0, 0, 0, 0]);
        expect(new Vec4(2).toArray()).toEqual([2, 2, 2, 2]);
        expect(new Vec4(1, 2, 3, 4).toArray()).toEqual([1, 2, 3, 4]);
        expect(new Vec4({ x: 1, y: 2, z: 3, w: 4 }).toArray()).toEqual([1, 2, 3, 4]);
        expect(new Vec4(new Vec3(1, 2, 3), 4).toArray()).toEqual([1, 2, 3, 4]);
        expect(new Vec4(new Vec2(1, 2), 3, 4).toArray()).toEqual([1, 2, 3, 4]);
        expect(Object.keys(new Vec4())).toEqual(["x", "y", "z", "w"]);
        const v = new Vec4();
        expect(v.set(1)).toBe(v);
        expect(v.set({ x: 1, y: 2, z: 3 }, 4).toArray()).toEqual([1, 2, 3, 4]);
        expect(v.set({ x: 1, y: 2 }, 5, 6).toArray()).toEqual([1, 2, 5, 6]);
        expect(v.copy({ x: 9, y: 8, z: 7, w: 6 }).toArray()).toEqual([9, 8, 7, 6]);
        expect(v.clone().equals(v)).toBe(true);
    });

    it("arithmetic and the rest of the contract", () => {
        expect(new Vec4(1, 2, 3, 4).add(1).toArray()).toEqual([2, 3, 4, 5]);
        expect(new Vec4(1, 2, 3, 4).add(1, 1, 1, 1).toArray()).toEqual([2, 3, 4, 5]);
        expect(new Vec4(1, 2, 3, 4).sub({ x: 1, y: 2, z: 3, w: 4 }).isZero).toBe(true);
        expect(new Vec4(1, 2, 3, 4).mul(2).toArray()).toEqual([2, 4, 6, 8]);
        expect(new Vec4(2, 4, 6, 8).div(2).toArray()).toEqual([1, 2, 3, 4]);
        expect(new Vec4(1, 1, 1, 1).magnitude).toBe(2);
        expect(new Vec4(1, 1, 1, 1).magnitudeSq).toBe(4);
        expect(new Vec4(0, 0, 0, 3).normalize().toArray()).toEqual([0, 0, 0, 1]);
        expect(new Vec4().normalize().toArray()).toEqual([0, 0, 0, 0]);
        expect(new Vec4(1, 1, 1, 1).setMagnitude(4).toArray()).toEqual([2, 2, 2, 2]);
        expect(new Vec4(2, 2, 2, 2).limit(2).toArray()).toEqual([1, 1, 1, 1]);
        expect(new Vec4(1, -2, 3, -4).negate().toArray()).toEqual([-1, 2, -3, 4]);
        expect(new Vec4(1, 2, 3, 4).dot({ x: 1, y: 1, z: 1, w: 1 })).toBe(10);
        expect(new Vec4(0, 0, 0, 0).distance({ x: 1, y: 1, z: 1, w: 1 })).toBe(2);
        expect(new Vec4(1, 0, 0, 0).angleTo({ x: 0, y: 0, z: 0, w: 1 })).toBe(Math.PI / 2);
        expect(new Vec4(0, 0, 0, 0).lerp({ x: 4, y: 4, z: 4, w: 4 }, 0.25).toArray()).toEqual([1, 1, 1, 1]);
        expect(new Vec4(1.5, -1.5, 0.4, 2).floor().toArray()).toEqual([1, -2, 0, 2]);
        expect(new Vec4(1, 2, 3, 4).toString()).toBe("Vec4(1, 2, 3, 4)");
        expect([...new Vec4(1, 2, 3, 4)]).toEqual([1, 2, 3, 4]);
        const out = new Vec4();
        expect(Vec4.lerp(out, new Vec4(0), new Vec4(2), 0.5).toArray()).toEqual([1, 1, 1, 1]);
        expect(Vec4.distanceSq(new Vec4(0), new Vec4(1))).toBe(4);
    });
});

describe("swizzles", () => {
    const swizzleNames = (proto: object): string[] =>
        Object.getOwnPropertyNames(proto).filter(n => /^[xyzw]{2,4}$/.test(n) || /^get[XYZW]{2,4}$/.test(n));

    it("are generated for every combination, on the prototype only", () => {
        expect(swizzleNames(Vec2.prototype).length).toBe(2 * (4 + 8 + 16));
        expect(swizzleNames(Vec3.prototype).length).toBe(2 * (9 + 27 + 81));
        expect(swizzleNames(Vec4.prototype).length).toBe(2 * (16 + 64 + 256));
        expect(Object.keys(new Vec4(1, 2, 3, 4))).toEqual(["x", "y", "z", "w"]);
        expect("xy" in new Vec2()).toBe(true);
    });

    it("getters allocate a vector of the swizzle length", () => {
        const v = new Vec3(1, 2, 3);
        expect(v.zy).toBeInstanceOf(Vec2);
        expect(v.zy.toArray()).toEqual([3, 2]);
        expect(v.zy).not.toBe(v.zy);
        expect(v.xxz.toArray()).toEqual([1, 1, 3]);
        expect(v.zyxz.toArray()).toEqual([3, 2, 1, 3]);
        expect(new Vec2(1, 2).yxyx).toBeInstanceOf(Vec4);
        expect(new Vec4(1, 2, 3, 4).wzyx.toArray()).toEqual([4, 3, 2, 1]);
        expect(new Vec4(1, 2, 3, 4).xyz).toBeInstanceOf(Vec3);
        const tmp = v.xy;
        tmp.x = 100;
        expect(v.x).toBe(1);
    });

    it("setters write the components in place, aliasing included", () => {
        const v = new Vec3(1, 2, 3);
        v.zx = { x: 10, y: 20 } as Vec2;
        expect(v.toArray()).toEqual([20, 2, 10]);
        v.zyx = new Vec3(7, 8, 9);
        expect(v.toArray()).toEqual([9, 8, 7]);
        const s = new Vec2(1, 2);
        s.yx = s;
        expect(s.toArray()).toEqual([2, 1]);
        const q = new Vec4(1, 2, 3, 4);
        q.wzyx = q;
        expect(q.toArray()).toEqual([4, 3, 2, 1]);
    });

    it("swizzles with a repeated component are read-only", () => {
        const v = new Vec2(1, 2);
        expect(() => {
            (v as unknown as Record<string, unknown>).xx = new Vec2();
        }).toThrow(TypeError);
    });

    it("get…(out) variants fill out without allocating", () => {
        const v = new Vec4(1, 2, 3, 4);
        const out2 = new Vec2();
        const out3 = new Vec3();
        const out4 = new Vec4();
        expect(v.getWX(out2)).toBe(out2);
        expect(out2.toArray()).toEqual([4, 1]);
        expect(v.getZZY(out3).toArray()).toEqual([3, 3, 2]);
        expect(v.getYXWZ(out4).toArray()).toEqual([2, 1, 4, 3]);
        expect(v.getXYZW(v)).toBe(v);
    });

    it("are typed", () => {
        const v2 = new Vec2();
        const v3 = new Vec3();
        const v4 = new Vec4();
        expectTypeOf(v2.yx).toEqualTypeOf<Vec2>();
        expectTypeOf(v2.xyy).toEqualTypeOf<Vec3>();
        expectTypeOf(v3.zyxx).toEqualTypeOf<Vec4>();
        expectTypeOf(v4.wzy).toEqualTypeOf<Vec3>();
        expectTypeOf(v4.getWZ).toEqualTypeOf<(out: Vec2) => Vec2>();
        expectTypeOf(v2.add(1).scale(2)).toEqualTypeOf<Vec2>();
        v3.xz = v2;

        // compile-time checks only: never called
        const typeErrors = (): void => {
            // @ts-expect-error a swizzle with a repeated component is read-only
            v3.xx = v2;
            // @ts-expect-error Vec2 has no z
            void v2.xz;
            // @ts-expect-error a swizzle is at most 4 components long
            void v2.xyxyx;
        };

        expect(typeof typeErrors).toBe("function");
        // v2 was scaled to (2, 2) by the chaining check above
        expect(v3.toArray()).toEqual([2, 0, 2]);
    });
});

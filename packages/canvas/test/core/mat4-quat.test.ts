/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { type EulerOrder, Mat4, Quat, Random, Vec3 } from "../../src/index";

const HALF_PI: number = Math.PI / 2;

function close(v: Vec3, x: number, y: number, z: number, digits = 9): void {
    expect(v.x).toBeCloseTo(x, digits);
    expect(v.y).toBeCloseTo(y, digits);
    expect(v.z).toBeCloseTo(z, digits);
}

const rng = new Random(4);

// the draws keep this order: the seeded values depend on it
function randomQuat(): Quat {
    const axis = new Vec3(rng.float(-1, 1), rng.float(-1, 1), rng.float(-1, 1));
    const angle = rng.float(-Math.PI, Math.PI);
    return Quat.fromAxisAngle(axis, angle);
}

function randomMatrix(): Mat4 {
    const translation = new Vec3(rng.float(-50, 50), rng.float(-50, 50), rng.float(-50, 50));
    const rotation = randomQuat();
    const scale = new Vec3(rng.float(0.2, 3), rng.float(0.2, 3), rng.float(0.2, 3));
    return Mat4.compose(translation, rotation, scale);
}

describe("Mat4", () => {
    it("is the identity by default, takes 16 elements, sets row by row", () => {
        expect(new Mat4().isIdentity).toBe(true);
        expect(() => new Mat4([1, 2, 3])).toThrow(RangeError);
        const m = new Mat4().set(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16);
        expect(m.toArray()).toEqual([1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15, 4, 8, 12, 16]);
        expect(m.clone().transpose().toArray()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
        expect(m.toString()).toBe("Mat4(1, 2, 3, 4 | 5, 6, 7, 8 | 9, 10, 11, 12 | 13, 14, 15, 16)");
        expect(m.toFloat32Array()).toEqual(new Float32Array(m.elements));
    });

    it("rotates anticlockwise around each axis, right-handed", () => {
        close(new Mat4().rotateZ(HALF_PI).transformPoint(new Vec3(1, 0, 0)), 0, 1, 0);
        close(new Mat4().rotateX(HALF_PI).transformPoint(new Vec3(0, 1, 0)), 0, 0, 1);
        close(new Mat4().rotateY(HALF_PI).transformPoint(new Vec3(0, 0, 1)), 1, 0, 0);
        const axis = new Vec3(1, 2, -3);
        expect(new Mat4().rotate(axis, 0.7).approxEquals(Mat4.fromRotation(axis, 0.7))).toBe(true);
        expect(Mat4.fromRotation({ x: 2, y: 0, z: 0 }, 0.3).approxEquals(new Mat4().rotateX(0.3))).toBe(true);
    });

    it("post-multiplies: the last transform called applies first", () => {
        const m = new Mat4().translate(10, 0, 0).rotateZ(HALF_PI).scale(2);
        close(m.transformPoint(new Vec3(1, 0, 0)), 10, 2, 0);
        close(m.transformDirection(new Vec3(1, 0, 0)), 0, 2, 0);
        const a = randomMatrix();
        const b = randomMatrix();
        const ab = Mat4.multiply(new Mat4(), a, b);
        const p = new Vec3(1, 2, 3);
        expect(ab.transformPoint(p).approxEquals(a.transformPoint(b.transformPoint(p)))).toBe(true);
        expect(b.clone().premultiply(a).approxEquals(ab)).toBe(true);
        // out may alias an input
        expect(Mat4.multiply(a, a, b).approxEquals(ab)).toBe(true);
    });

    it("inverts, and leaves a singular matrix unchanged", () => {
        for (let i = 0; i < 50; i++) {
            const m = randomMatrix();
            const inv = m.clone().invert() as Mat4;
            expect(m.clone().multiply(inv).approxEquals(new Mat4(), 1e-9)).toBe(true);
        }

        const singular = Mat4.fromScale(1, 0, 1);
        expect(singular.invert()).toBeNull();
        expect(singular.equals(Mat4.fromScale(1, 0, 1))).toBe(true);
        expect(Mat4.fromScale(2, 3, 4).determinant()).toBe(24);
    });

    it("composes and decomposes translation, rotation and scale", () => {
        const position = new Vec3();
        const rotation = new Quat();
        const scale = new Vec3();

        for (let i = 0; i < 50; i++) {
            const p = new Vec3(rng.float(-9, 9), rng.float(-9, 9), rng.float(-9, 9));
            const q = randomQuat();
            const s = new Vec3(rng.float(0.1, 4), rng.float(0.1, 4), rng.float(0.1, 4));
            Mat4.compose(p, q, s).decompose(position, rotation, scale);
            expect(position.approxEquals(p)).toBe(true);
            expect(scale.approxEquals(s)).toBe(true);
            expect(rotation.angleTo(q)).toBeCloseTo(0, 5);
        }

        // a mirror: the x scale comes back negative, and recomposes to the same matrix
        const mirror = Mat4.compose(new Vec3(1, 2, 3), randomQuat(), new Vec3(-2, 1, 1));
        mirror.decompose(position, rotation, scale);
        expect(scale.x).toBeLessThan(0);
        expect(Mat4.compose(position, rotation, scale).approxEquals(mirror, 1e-9)).toBe(true);
    });

    it("projects in perspective to [-1, 1], with an infinite far plane by default", () => {
        const fov = Math.PI / 3;
        const aspect = 2;
        const m = Mat4.perspective(fov, aspect, 1, 100);
        close(m.transformPoint(new Vec3(0, 0, -1)), 0, 0, -1);
        close(m.transformPoint(new Vec3(0, 0, -100)), 0, 0, 1);
        const edge = Math.tan(fov / 2);
        close(
            m.transformPoint(new Vec3(edge * aspect * 5, edge * 5, -5)),
            1,
            1,
            m.transformPoint(new Vec3(0, 0, -5)).z,
        );

        const infinite = Mat4.perspective(fov, aspect, 1);
        close(infinite.transformPoint(new Vec3(0, 0, -1)), 0, 0, -1);
        expect(infinite.transformPoint(new Vec3(0, 0, -1e9)).z).toBeCloseTo(1, 6);
    });

    it("projects orthographically the box to [-1, 1]", () => {
        const m = Mat4.orthographic(-4, 6, -2, 8, 1, 11);
        close(m.transformPoint(new Vec3(-4, -2, -1)), -1, -1, -1);
        close(m.transformPoint(new Vec3(6, 8, -11)), 1, 1, 1);
    });

    it("looks at a target: the camera sits at the origin and looks down -z", () => {
        close(Mat4.lookAt(new Vec3(0, 0, 5), new Vec3()).transformPoint(new Vec3()), 0, 0, -5);
        const side = Mat4.lookAt(new Vec3(5, 0, 0), new Vec3());
        close(side.transformPoint(new Vec3()), 0, 0, -5);
        close(side.transformPoint(new Vec3(0, 1, 0)), 0, 1, -5); // up stays up
        close(side.transformPoint(new Vec3(0, 0, 1)), -1, 0, -5); // +z is on the left, seen from +x

        // up along the view: another up is taken, no NaN
        const above = Mat4.lookAt(new Vec3(0, 5, 0), new Vec3());
        expect(above.elements.every(Number.isFinite)).toBe(true);
        close(above.transformPoint(new Vec3()), 0, 0, -5);
        expect(Mat4.lookAt(new Vec3(1, 1, 1), new Vec3(1, 1, 1)).isIdentity).toBe(true);
    });
});

describe("Quat", () => {
    it("rotates vectors like the matrix of the same rotation", () => {
        close(new Vec3(1, 0, 0).transformQuat(Quat.fromAxisAngle({ x: 0, y: 0, z: 1 }, HALF_PI)), 0, 1, 0);

        for (let i = 0; i < 50; i++) {
            const q = randomQuat();
            const v = new Vec3(rng.float(-5, 5), rng.float(-5, 5), rng.float(-5, 5));
            expect(v.clone().transformQuat(q).approxEquals(Mat4.fromQuat(q).transformDirection(v))).toBe(true);
        }
    });

    it("multiplies like matrices: a × b applies b first", () => {
        for (let i = 0; i < 50; i++) {
            const a = randomQuat();
            const b = randomQuat();
            const ab = Mat4.fromQuat(Quat.multiply(new Quat(), a, b));
            expect(ab.approxEquals(Mat4.fromQuat(a).multiply(Mat4.fromQuat(b)))).toBe(true);
            expect(b.clone().premultiply(a).approxEquals(a.clone().multiply(b))).toBe(true);
        }

        const q = new Quat().rotateX(0.3).rotateY(-1.1).rotateZ(2);
        expect(Mat4.fromQuat(q).approxEquals(new Mat4().rotateX(0.3).rotateY(-1.1).rotateZ(2))).toBe(true);
    });

    it("comes back from its matrix, whatever the largest component", () => {
        for (let i = 0; i < 200; i++) {
            const q = randomQuat();
            expect(Quat.fromMat4(Mat4.fromQuat(q)).angleTo(q)).toBeCloseTo(0, 6);
        }

        for (const axis of [
            { x: 1, y: 0, z: 0 },
            { x: 0, y: 1, z: 0 },
            { x: 0, y: 0, z: 1 },
        ]) {
            const half = Quat.fromAxisAngle(axis, Math.PI); // trace -1: the non-w branches
            expect(Quat.fromMat4(Mat4.fromQuat(half)).angleTo(half)).toBeCloseTo(0, 6);
        }
    });

    const ORDERS: EulerOrder[] = ["XYZ", "XZY", "YXZ", "YZX", "ZXY", "ZYX"];

    const axisRotation = (m: Mat4, axis: string, angle: number): Mat4 => {
        if (axis === "X") {
            return m.rotateX(angle);
        }

        if (axis === "Y") {
            return m.rotateY(angle);
        }

        return m.rotateZ(angle);
    };

    it.each(ORDERS)("builds and reads Euler angles in the %s order", order => {
        for (let i = 0; i < 100; i++) {
            const angles = { X: rng.float(-3, 3), Y: rng.float(-3, 3), Z: rng.float(-3, 3) };
            const q = Quat.fromEuler(angles.X, angles.Y, angles.Z, order);

            // 'XYZ' is Rx · Ry · Rz
            const m = new Mat4();

            for (const axis of order) {
                axisRotation(m, axis, angles[axis as "X" | "Y" | "Z"]);
            }

            expect(Mat4.fromQuat(q).approxEquals(m)).toBe(true);

            // toEuler gives angles of the same rotation back
            const e = q.toEuler(order);
            expect(Quat.fromEuler(e.x, e.y, e.z, order).angleTo(q)).toBeCloseTo(0, 6);
        }

        // gimbal lock: the middle angle at ±π/2
        const middle = { X: 0.4, Y: 0.4, Z: 0.4 };
        middle[order[1] as "X" | "Y" | "Z"] = HALF_PI;
        const locked = Quat.fromEuler(middle.X, middle.Y, middle.Z, order);
        const e = locked.toEuler(order);
        expect(Quat.fromEuler(e.x, e.y, e.z, order).angleTo(locked)).toBeCloseTo(0, 5);
    });

    it("turns one unit vector onto another", () => {
        const from = new Vec3(1, 2, 3).normalize();
        const to = new Vec3(-2, 0.5, 1).normalize();
        expect(from.clone().transformQuat(Quat.fromUnitVectors(from, to)).approxEquals(to)).toBe(true);
        // opposite vectors: half a turn
        const back = Quat.fromUnitVectors(from, from.clone().negate());
        expect(from.clone().transformQuat(back).approxEquals(from.clone().negate())).toBe(true);
        expect(Quat.fromUnitVectors(new Vec3(0, 0, 1), new Vec3(0, 0, -1)).length).toBeCloseTo(1, 12);
        expect(Quat.fromUnitVectors(from, from).approxEquals(new Quat())).toBe(true);
    });

    it("slerps at constant speed along the shortest way", () => {
        const a = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, 0.2);
        const b = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, 1.8);
        expect(Quat.slerp(new Quat(), a, b, 0).approxEquals(a)).toBe(true);
        expect(Quat.slerp(new Quat(), a, b, 1).approxEquals(b)).toBe(true);
        const quarter = a.clone().slerp(b, 0.25);
        expect(quarter.angleTo(a)).toBeCloseTo(0.4, 9);
        expect(quarter.length).toBeCloseTo(1, 12);

        // -b is the same rotation: the path does not go the long way round
        const negated = new Quat(-b.x, -b.y, -b.z, -b.w);
        expect(Quat.slerp(new Quat(), a, negated, 0.5).angleTo(a)).toBeCloseTo(0.8, 9);
        // nearly equal rotations: still unit length
        const near = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, 0.2 + 1e-9);
        expect(Quat.slerp(new Quat(), a, near, 0.5).length).toBeCloseTo(1, 12);
    });

    it("inverts, normalizes, and gives its axis and angle", () => {
        const q = new Quat(1, 2, 3, 4);
        expect(q.clone().multiply(q.clone().invert()).approxEquals(new Quat())).toBe(true);
        const unit = randomQuat();
        expect(unit.clone().conjugate().approxEquals(unit.clone().invert())).toBe(true);
        expect(new Quat(0, 0, 0, 0).normalize().equals(new Quat())).toBe(true);
        expect(new Quat(0, 3, 0, 4).normalize().length).toBeCloseTo(1, 12);

        const { axis, angle } = Quat.fromAxisAngle({ x: 0, y: 3, z: 4 }, 1.2).toAxisAngle();
        close(axis, 0, 0.6, 0.8);
        expect(angle).toBeCloseTo(1.2, 12);
        const none = new Quat().toAxisAngle();
        expect([none.axis.toArray(), none.angle]).toEqual([[1, 0, 0], 0]);
        expect(Quat.fromAxisAngle({ x: 0, y: 0, z: 0 }, 1).equals(new Quat())).toBe(true);
        expect(new Quat(1, 2, 3, 4).toString()).toBe("Quat(1, 2, 3, 4)");
    });
});

describe("Vec3 transforms", () => {
    it("divides by w after a projection, not after an affine matrix", () => {
        const p = new Vec3(2, 4, -2).transform(Mat4.perspective(HALF_PI, 1, 1, 10));
        expect(p.x).toBeCloseTo(1, 12);
        expect(p.y).toBeCloseTo(2, 12);
        close(new Vec3(1, 2, 3).transform(Mat4.fromTranslation(1, 1, 1)), 2, 3, 4);
        close(new Vec3(1, 2, 3).transformDirection(Mat4.fromTranslation(1, 1, 1)), 1, 2, 3);
    });
});

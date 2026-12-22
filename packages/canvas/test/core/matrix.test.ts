/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { HALF_PI, Mat3, Matrix, Vec2 } from "../../src/index";

function point(m: Mat3, x: number, y: number): [number, number] {
    return new Vec2(x, y).transform(m).toArray();
}

describe("Mat3", () => {
    it("identity, set, elements in column-major order", () => {
        const m = new Mat3();
        expect(m.isIdentity).toBe(true);
        expect(m.elements).toBeInstanceOf(Float64Array);
        expect(m.set(1, 2, 3, 4, 5, 6, 7, 8, 9).toArray()).toEqual([1, 4, 7, 2, 5, 8, 3, 6, 9]);
        expect(new Mat3([1, 4, 7, 2, 5, 8, 3, 6, 9]).equals(m)).toBe(true);
        expect(() => new Mat3([1, 2])).toThrow(RangeError);
        expect(m.toString()).toBe("Mat3(1, 2, 3 | 4, 5, 6 | 7, 8, 9)");
    });

    it("translate, rotate, scale post-multiply like the canvas API", () => {
        expect(point(Mat3.fromTranslation(10, 20), 1, 2)).toEqual([11, 22]);
        expect(point(Mat3.fromScale(2, 3), 1, 2)).toEqual([2, 6]);
        expect(point(Mat3.fromScale(2), 1, 2)).toEqual([2, 4]);

        // anticlockwise in a Y-up world: +X turns to +Y
        const [x, y] = point(Mat3.fromRotation(HALF_PI), 1, 0);
        expect(x).toBeCloseTo(0, 12);
        expect(y).toBeCloseTo(1, 12);

        // the last call applies first: scale, then translate
        expect(point(new Mat3().translate(10, 0).scale(2), 1, 1)).toEqual([12, 2]);
        expect(point(new Mat3().scale(2).translate(10, 0), 1, 1)).toEqual([22, 2]);
    });

    it("multiply and premultiply, aliasing included", () => {
        const t = Mat3.fromTranslation(5, 0);
        const s = Mat3.fromScale(3);
        expect(point(t.clone().multiply(s), 1, 0)).toEqual([8, 0]); // s first
        expect(point(t.clone().premultiply(s), 1, 0)).toEqual([18, 0]); // t first
        const a = Mat3.fromRotation(0.3).translate(4, -2);
        const expected = Mat3.multiply(new Mat3(), a, a);
        expect(Mat3.multiply(a, a, a).equals(expected)).toBe(true);
    });

    it("invert and determinant", () => {
        const m = new Mat3().translate(7, -3).rotate(0.8).scale(2, 0.5);
        expect(m.determinant()).toBeCloseTo(1, 12);
        const inv = m.clone().invert();
        expect(inv).not.toBeNull();
        expect(
            m
                .clone()
                .multiply(inv as Mat3)
                .approxEquals(new Mat3()),
        ).toBe(true);
        expect(
            new Vec2(3, 4)
                .transform(m)
                .transform(inv as Mat3)
                .approxEquals({ x: 3, y: 4 }),
        ).toBe(true);

        const singular = Mat3.fromScale(0, 1);
        const before = singular.toArray();
        expect(singular.determinant()).toBe(0);
        expect(singular.invert()).toBeNull();
        expect(singular.toArray()).toEqual(before);
    });

    it("transpose, equals, approxEquals", () => {
        const m = new Mat3().set(1, 2, 3, 4, 5, 6, 7, 8, 9);
        expect(
            m
                .clone()
                .transpose()
                .equals(new Mat3().set(1, 4, 7, 2, 5, 8, 3, 6, 9)),
        ).toBe(true);
        expect(m.equals(m.clone())).toBe(true);
        expect(m.approxEquals(m.clone().translate(1e-9, 0))).toBe(true);
        expect(m.approxEquals(m.clone().translate(1, 0))).toBe(false);
    });

    it("canvas and DOMMatrix bridges", () => {
        const m = new Mat3().translate(10, 20).rotate(0.5).scale(2);
        const t = m.toCanvasTransform();
        expect(t).toHaveLength(6);
        expect(Mat3.fromCanvasTransform(...t).equals(m)).toBe(true);
        const [a, b, c, d, e, f] = t;
        expect(Mat3.fromDOMMatrix({ a, b, c, d, e, f }).equals(m)).toBe(true);
        // x' = a x + c y + e, y' = b x + d y + f
        const expectedX = a * 3 + c * 4 + e;
        const expectedY = b * 3 + d * 4 + f;
        expect(point(m, 3, 4)).toEqual([expectedX, expectedY]);
    });
});

describe("Vec2 and Mat3", () => {
    it("transform applies the translation, transformDirection does not", () => {
        const m = new Mat3().translate(10, 0).scale(2);
        const v = new Vec2(1, 1);
        expect(v.clone().transform(m).toArray()).toEqual([12, 2]);
        expect(v.clone().transformDirection(m).toArray()).toEqual([2, 2]);
        const out = new Vec2();
        expect(Vec2.transform(out, { x: 1, y: 1 }, m)).toBe(out);
        expect(Vec2.transformDirection(out, { x: 1, y: 0 }, m).toArray()).toEqual([2, 0]);
    });
});

describe("Matrix", () => {
    const a = (): Matrix =>
        Matrix.from([
            [1, 2],
            [3, 4],
        ]);
    const b = (): Matrix =>
        Matrix.from([
            [5, 6],
            [7, 8],
        ]);

    it("construction", () => {
        expect(new Matrix(2, 3).toArray()).toEqual([
            [0, 0, 0],
            [0, 0, 0],
        ]);
        expect(Matrix.zeros(2).toArray()).toEqual([
            [0, 0],
            [0, 0],
        ]);
        expect(Matrix.identity(2).isIdentity).toBe(true);
        expect(new Matrix(2, 2, [1, 2, 3, 4]).equals(a())).toBe(true);
        expect(a().data).toBeInstanceOf(Float64Array);
        expect([a().rows, a().cols]).toEqual([2, 2]);
        expect(() => Matrix.from([[1, 2], [3]])).toThrow(RangeError);
        expect(() => Matrix.from([])).toThrow(RangeError);
        expect(() => new Matrix(0, 2)).toThrow(RangeError);
        expect(() => new Matrix(2, 2, [1])).toThrow(RangeError);
        expect(a().toString()).toBe("Matrix 2×2 [1, 2 | 3, 4]");
    });

    it("access by (row, col), bounds checked", () => {
        const m = Matrix.from([
            [1, 2, 3],
            [4, 5, 6],
        ]);
        expect([m.get(0, 0), m.get(0, 2), m.get(1, 0)]).toEqual([1, 3, 4]);
        expect(() => m.get(2, 0)).toThrow(RangeError);
        expect(() => m.get(0, -1)).toThrow(RangeError);
        expect(m.getRow(1)).toEqual([4, 5, 6]);
        expect(m.getColumn(2)).toEqual([3, 6]);
        expect(() => m.getRow(2)).toThrow(RangeError);
        expect(m.clone().set(1, 2, 9).get(1, 2)).toBe(9);
        expect(m.clone().setRow(0, [7, 8, 9]).getRow(0)).toEqual([7, 8, 9]);
        expect(m.clone().setColumn(1, [0, 0]).getColumn(1)).toEqual([0, 0]);
        expect(() => m.clone().setRow(0, [1])).toThrow(RangeError);
        expect(() => m.clone().setColumn(0, [1, 2, 3])).toThrow(RangeError);
    });

    it("add, sub, scale, map change the matrix in place", () => {
        const m = a();
        expect(m.add(b())).toBe(m);
        expect(m.toArray()).toEqual([
            [6, 8],
            [10, 12],
        ]);
        expect(a().sub(b()).toArray()).toEqual([
            [-4, -4],
            [-4, -4],
        ]);
        expect(a().add(10).getRow(0)).toEqual([11, 12]);
        expect(a().sub(1).getRow(0)).toEqual([0, 1]);
        expect(a().scale(2).getRow(1)).toEqual([6, 8]);
        expect(
            a()
                .map((v, r, c) => v * 10 + r + c)
                .toArray(),
        ).toEqual([
            [10, 21],
            [31, 42],
        ]);
        expect(() => a().add(Matrix.from([[1, 2, 3]]))).toThrow(RangeError);

        // clone first to keep the original
        const original = a();
        original.clone().add(b());
        expect(original.equals(a())).toBe(true);
    });

    it("multiply and transpose return new matrices", () => {
        const m = a();
        const p = m.multiply(b());
        expect(p).not.toBe(m);
        expect(p.toArray()).toEqual([
            [19, 22],
            [43, 50],
        ]);
        expect(m.equals(a())).toBe(true);

        const rect = Matrix.from([
            [1, 2, 3],
            [4, 5, 6],
        ]).multiply(Matrix.from([[1], [1], [1]]));
        expect([rect.rows, rect.cols, ...rect.data]).toEqual([2, 1, 6, 15]);
        expect(() => a().multiply(Matrix.from([[1, 2, 3]]))).toThrow(RangeError);

        expect(
            Matrix.from([
                [1, 2, 3],
                [4, 5, 6],
            ])
                .transpose()
                .toArray(),
        ).toEqual([
            [1, 4],
            [2, 5],
            [3, 6],
        ]);
    });

    it("determinant and inverse by LU", () => {
        expect(a().determinant()).toBeCloseTo(-2, 12);
        expect(
            Matrix.from([
                [2, 0, 1],
                [1, 3, 2],
                [1, 1, 2],
            ]).determinant(),
        ).toBeCloseTo(6, 12);
        expect(
            Matrix.from([
                [1, 0, 2, -1],
                [3, 0, 0, 5],
                [2, 1, 4, -3],
                [1, 0, 5, 0],
            ]).determinant(),
        ).toBeCloseTo(30, 10);
        // a zero first pivot needs a row swap
        expect(
            Matrix.from([
                [0, 1],
                [1, 0],
            ]).determinant(),
        ).toBe(-1);

        const m = Matrix.from([
            [4, 7, 2],
            [3, 6, 1],
            [2, 5, 3],
        ]);
        const inv = m.inverse() as Matrix;
        expect(m.multiply(inv).approxEquals(Matrix.identity(3))).toBe(true);
        // tiny but regular: the singularity test is relative to the scale
        expect(Matrix.identity(2).scale(1e-12).inverse()?.get(0, 0)).toBeCloseTo(1e12, 0);

        const singular = Matrix.from([
            [1, 2],
            [2, 4],
        ]);
        expect(singular.determinant()).toBe(0);
        expect(singular.inverse()).toBeNull();
        expect(Matrix.zeros(3).inverse()).toBeNull();
        expect(() => Matrix.from([[1, 2, 3]]).determinant()).toThrow(RangeError);
    });

    it("predicates", () => {
        const lower = Matrix.from([
            [1, 0],
            [2, 3],
        ]);
        const upper = Matrix.from([
            [1, 2],
            [0, 3],
        ]);
        const sym = Matrix.from([
            [1, 2],
            [2, 1],
        ]);
        const rect = Matrix.from([
            [1, 0, 0],
            [0, 1, 0],
        ]);
        expect([lower.isLowerTriangular, lower.isUpperTriangular, lower.determinant()]).toEqual([true, false, 3]);
        expect([upper.isLowerTriangular, upper.isUpperTriangular]).toEqual([false, true]);
        expect([sym.isSymmetric, lower.isSymmetric]).toEqual([true, false]);
        expect([Matrix.identity(3).isDiagonal, sym.isDiagonal]).toEqual([true, false]);
        expect([rect.isSquare, rect.isIdentity, rect.isDiagonal, rect.isSymmetric]).toEqual([
            false,
            false,
            false,
            false,
        ]);
        expect(rect.diagonal()).toEqual([1, 1]);
        expect(a().equals(a())).toBe(true);
        expect(a().equals(rect)).toBe(false);
        expect(a().approxEquals(a().add(1e-12))).toBe(true);
    });
});

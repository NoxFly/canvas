/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import {
    arcPoints,
    arcSegments,
    arcSweep,
    dashPattern,
    dashPolyline,
    dedupe,
    fillPolygon,
    polygonKind,
    roundRectPoints,
    type StrokeStyle,
    signedArea,
    strokePolyline,
    triangulate,
} from "../../src/webgl/geometry";
import { MeshBatch } from "../../src/webgl/mesh-batch";

const WHITE = 0xffffffff;

function style(overrides: Partial<StrokeStyle> = {}): StrokeStyle {
    return {
        width: 4,
        cap: "butt",
        join: "miter",
        miterLimit: 10,
        color: WHITE,
        slot: 0,
        fringe: 1,
        soft: 1,
        ...overrides,
    };
}

/** Total area of the triangles of a batch, in device pixels. */
function area(batch: MeshBatch): number {
    const v = batch.vertexData;
    const i = batch.indexData;
    let total = 0;

    for (let t = 0; t < i.length; t += 3) {
        const a = (i[t] as number) * 7;
        const b = (i[t + 1] as number) * 7;
        const c = (i[t + 2] as number) * 7;
        total +=
            Math.abs(
                ((v[b] as number) - (v[a] as number)) * ((v[c + 1] as number) - (v[a + 1] as number))
                    - ((v[c] as number) - (v[a] as number)) * ((v[b + 1] as number) - (v[a + 1] as number)),
            ) / 2;
    }

    return total;
}

function trianglesArea(points: number[], indices: number[]): number {
    let total = 0;

    for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]].map(v => (v as number) * 2) as [
            number,
            number,
            number,
        ];
        total +=
            Math.abs(
                ((points[b] as number) - (points[a] as number))
                    * ((points[c + 1] as number) - (points[a + 1] as number))
                    - ((points[c] as number) - (points[a] as number))
                        * ((points[b + 1] as number) - (points[a + 1] as number)),
            ) / 2;
    }

    return total;
}

describe("arcs", () => {
    it("sweeps clockwise from the start, a full turn at most", () => {
        expect(arcSweep(0, Math.PI)).toBeCloseTo(Math.PI);
        expect(arcSweep(0, Math.PI * 4)).toBeCloseTo(Math.PI * 2);
        expect(arcSweep(Math.PI, 0)).toBeCloseTo(Math.PI);
        expect(arcSweep(1, 1)).toBe(0);
    });

    it("cuts a circle finely enough for its size", () => {
        expect(arcSegments(100, Math.PI * 2, 0.25)).toBeGreaterThan(arcSegments(10, Math.PI * 2, 0.25));
        expect(arcSegments(0.1, Math.PI * 2, 0.25)).toBeGreaterThanOrEqual(1);
    });

    it("gives points on the circle, the ends included", () => {
        const out: number[] = [];
        arcPoints(10, 20, 5, 5, 0, 0, Math.PI / 2, 0.1, out);
        expect(out.slice(0, 2)).toEqual([15, 20]);
        expect(out[out.length - 2]).toBeCloseTo(10);
        expect(out[out.length - 1]).toBeCloseTo(25);

        for (let i = 0; i < out.length; i += 2) {
            expect(Math.hypot((out[i] as number) - 10, (out[i + 1] as number) - 20)).toBeCloseTo(5);
        }
    });

    it("draws a rounded rectangle", () => {
        const out: number[] = [];
        roundRectPoints(0, 0, 20, 10, [3, 3, 3, 3], 0.1, out);
        expect(Math.abs(signedArea(out)) / 2).toBeLessThan(200);
        expect(Math.abs(signedArea(out)) / 2).toBeGreaterThan(200 - 4 * 9 * (1 - Math.PI / 4) - 1);
    });
});

describe("dedupe, polygonKind", () => {
    it("removes repeated points and the closing one", () => {
        expect(dedupe([0, 0, 0, 0, 1, 0, 1, 1, 0, 0], true)).toEqual([0, 0, 1, 0, 1, 1]);
        expect(dedupe([0, 0, 0, 0, 1, 0], false)).toEqual([0, 0, 1, 0]);
    });

    it("tells convex, simple and crossing outlines apart", () => {
        expect(polygonKind([0, 0, 4, 0, 4, 4, 0, 4])).toBe("convex");
        expect(polygonKind([0, 0, 4, 0, 4, 4, 2, 1, 0, 4])).toBe("simple");
        // a bow tie
        expect(polygonKind([0, 0, 4, 4, 4, 0, 0, 4])).toBe("complex");
        // a pentagram turns the same way at each corner, but goes round twice
        const star = Array.from({ length: 5 }, (_, i) => [
            Math.cos((i * 4 * Math.PI) / 5),
            Math.sin((i * 4 * Math.PI) / 5),
        ]);
        expect(polygonKind(star.flat())).toBe("complex");
    });
});

describe("triangulate", () => {
    it("covers a concave outline exactly, whichever way it turns", () => {
        const l = [0, 0, 6, 0, 6, 2, 2, 2, 2, 6, 0, 6];
        const expected = Math.abs(signedArea(l)) / 2;

        for (const points of [
            l,
            [...l].reverse().flatMap((_, i, all) => (i % 2 === 0 ? [all[i + 1], all[i]] : [])) as number[],
        ]) {
            const out: number[] = [];
            triangulate(points, out);
            expect(out).toHaveLength(12);
            expect(trianglesArea(points, out)).toBeCloseTo(expected);
        }
    });

    it("does nothing for fewer than three points", () => {
        const out: number[] = [];
        triangulate([0, 0, 1, 1], out);
        expect(out).toEqual([]);
    });
});

describe("fillPolygon", () => {
    it("adds the inside and a ring that fades", () => {
        const batch = new MeshBatch();
        fillPolygon(batch, [0, 0, 10, 0, 10, 10, 0, 10], "convex", WHITE, 0, 1);
        // 4 inner vertices, 4 on the ring
        expect(batch.vertexCount).toBe(8);
        // 2 triangles for the inside, 8 for the ring
        expect(batch.indexCount).toBe(30);
        expect(area(batch)).toBeGreaterThan(100);
        expect(area(batch)).toBeLessThan(150);
    });

    it("ignores a flat outline", () => {
        const batch = new MeshBatch();
        fillPolygon(batch, [0, 0, 5, 0, 10, 0], "convex", WHITE, 0, 1);
        expect(batch.vertexCount).toBe(0);
    });

    it("applies the matrix of the batch", () => {
        const batch = new MeshBatch();
        batch.matrix.set([2, 0, 0, 2, 10, 10]);
        fillPolygon(batch, [0, 0, 1, 0, 1, 1], "convex", WHITE, 0, 0.5);
        const xs: number[] = [];

        for (let i = 0; i < batch.vertexCount; i++) {
            xs.push(batch.vertexData[i * 7] as number);
        }

        // the triangle is 2 pixels wide, from x = 10; the ring around it is half a pixel wide
        expect(Math.min(...xs)).toBeGreaterThan(8);
        expect(Math.min(...xs)).toBeLessThan(10.6);
        expect(Math.max(...xs)).toBeGreaterThan(11.5);
        expect(Math.max(...xs)).toBeLessThan(13);
    });
});

describe("dashes", () => {
    it("reads a pattern like Canvas2D", () => {
        expect(dashPattern([])).toBeNull();
        expect(dashPattern([0, 0])).toBeNull();
        expect(dashPattern([-1, 2])).toBeNull();
        expect(dashPattern([5])).toEqual([5, 5]);
        expect(dashPattern([4, 2, 1])).toEqual([4, 2, 1, 4, 2, 1]);
    });

    it("cuts a line in dashes", () => {
        const dashes = dashPolyline([0, 0, 20, 0], false, [4, 6], 0);
        expect(dashes).toEqual([
            [0, 0, 4, 0],
            [10, 0, 14, 0],
        ]);
    });

    it("starts inside the pattern when it has an offset", () => {
        const dashes = dashPolyline([0, 0, 20, 0], false, [4, 6], 2);
        expect(dashes[0]).toEqual([0, 0, 2, 0]);
        expect(dashes[1]).toEqual([8, 0, 12, 0]);
    });

    it("goes round the corners of a closed polyline", () => {
        const dashes = dashPolyline([0, 0, 10, 0, 10, 10], true, [8, 4], 0);
        const total = dashes.reduce((sum, dash) => {
            let length = 0;

            for (let i = 0; i + 3 < dash.length; i += 2) {
                length += Math.hypot(
                    (dash[i + 2] as number) - (dash[i] as number),
                    (dash[i + 3] as number) - (dash[i + 1] as number),
                );
            }

            return sum + length;
        }, 0);
        // the perimeter is 34.14: three dashes of 8 fit
        expect(total).toBeCloseTo(24);
    });
});

describe("strokePolyline", () => {
    it("draws a straight segment as a strip as wide as the line plus its soft edge", () => {
        const batch = new MeshBatch();
        strokePolyline(batch, [0, 0, 100, 0], false, style());
        expect(batch.vertexCount).toBe(4);
        expect(area(batch)).toBeCloseTo(100 * 5);
    });

    it("extends a square cap by half the width", () => {
        const batch = new MeshBatch();
        strokePolyline(batch, [0, 0, 100, 0], false, style({ cap: "square" }));
        expect(area(batch)).toBeCloseTo(104 * 5);
    });

    it("adds a half circle at each end for round caps", () => {
        const butt = new MeshBatch();
        const round = new MeshBatch();
        strokePolyline(butt, [0, 0, 100, 0], false, style());
        strokePolyline(round, [0, 0, 100, 0], false, style({ cap: "round" }));
        // the circle is a polygon that stays within a tenth of a pixel of it
        expect(area(round) - area(butt)).toBeGreaterThan(Math.PI * 2.5 * 2.5 * 0.93);
        expect(area(round) - area(butt)).toBeLessThan(Math.PI * 2.5 * 2.5);
    });

    it("closes a square without overlap at the corners", () => {
        const batch = new MeshBatch();
        strokePolyline(batch, [0, 0, 50, 0, 50, 50, 0, 50], true, style({ width: 2 }));
        // the band between two squares: 50 + 2 * 1.5 outside, 50 - 2 * 1.5 inside
        expect(area(batch)).toBeCloseTo(53 * 53 - 47 * 47, 0);
    });

    it("bevels a corner past the miter limit", () => {
        const miter = new MeshBatch();
        const bevel = new MeshBatch();
        const sharp = [0, 0, 50, 0, 0, 3];
        strokePolyline(miter, sharp, false, style({ miterLimit: 100 }));
        strokePolyline(bevel, sharp, false, style({ miterLimit: 2 }));
        expect(area(miter)).toBeGreaterThan(area(bevel));
    });

    it("draws a dot for a round cap and nothing for a butt cap", () => {
        const round = new MeshBatch();
        const butt = new MeshBatch();
        strokePolyline(round, [5, 5], false, style({ cap: "round" }));
        strokePolyline(butt, [5, 5], false, style());
        expect(area(round)).toBeGreaterThan(Math.PI * 2.5 * 2.5 * 0.93);
        expect(area(round)).toBeLessThan(Math.PI * 2.5 * 2.5);
        expect(butt.vertexCount).toBe(0);
    });

    it("keeps a line thinner than a pixel at one pixel, fainter", () => {
        const batch = new MeshBatch();
        strokePolyline(batch, [0, 0, 10, 0], false, style({ width: 0.25 }));
        const color = new Uint32Array(
            batch.vertexData.buffer,
            batch.vertexData.byteOffset,
            batch.vertexData.length,
        )[5] as number;
        expect(color >>> 24).toBe(64);
    });

    it("gives every vertex of the strip a valid index", () => {
        const batch = new MeshBatch();
        const points = [0, 0, 10, 5, 20, 0, 30, 8, 30, 20];

        for (const join of ["miter", "round", "bevel"] as const) {
            batch.clear();
            strokePolyline(batch, points, false, style({ join, cap: "round" }));

            for (const index of batch.indexData) {
                expect(index).toBeLessThan(batch.vertexCount);
            }
        }
    });
});

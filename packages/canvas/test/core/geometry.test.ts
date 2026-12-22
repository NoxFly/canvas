/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import {
    circleCircle,
    circleRect,
    closestPointOnSegment,
    convexHull,
    Delaunay,
    distanceToSegment,
    pointInPolygon,
    poissonDisk,
    polygonArea,
    polygonCentroid,
    Random,
    Rect,
    raySegment,
    segmentIntersection,
    Vec2,
} from "../../src/index";

function v(x: number, y: number): Vec2 {
    return new Vec2(x, y);
}

function xy(p: Vec2 | null): number[] | null {
    if (!p) {
        return null;
    }

    return [p.x, p.y];
}

const square = [v(0, 0), v(10, 0), v(10, 10), v(0, 10)];

describe("Rect", () => {
    it("edges, center and area", () => {
        const r = new Rect(10, 20, 30, 40);
        expect([r.minX, r.minY, r.maxX, r.maxY, r.area]).toEqual([10, 20, 40, 60, 1200]);
        expect(xy(r.center)).toEqual([25, 40]);
    });

    it("contains points and rects, edges included", () => {
        const r = new Rect(0, 0, 10, 10);
        expect([r.contains(v(0, 0)), r.contains(v(10, 10)), r.contains(v(10.1, 5)), r.contains(v(-1, 5))]).toEqual([
            true,
            true,
            false,
            false,
        ]);
        expect(r.containsRect(new Rect(0, 0, 10, 10))).toBe(true);
        expect(r.containsRect(new Rect(5, 5, 10, 1))).toBe(false);
    });

    it("intersects, touching included", () => {
        const r = new Rect(0, 0, 10, 10);
        expect(r.intersects(new Rect(10, 10, 5, 5))).toBe(true);
        expect(r.intersects(new Rect(10.5, 0, 5, 5))).toBe(false);
        expect(r.intersects(new Rect(2, 2, 1, 1))).toBe(true);
    });

    it("union and expand mutate and chain", () => {
        const r = new Rect(0, 0, 10, 10);
        expect(r.union({ x: 20, y: -5, width: 5, height: 5 }).expand(1)).toBe(r);
        expect([r.x, r.y, r.width, r.height]).toEqual([-1, -6, 27, 17]);
        expect(new Rect(0, 0, 4, 4).expand(-3).width).toBe(0);
    });

    it("builds from points and from a center", () => {
        expect(Rect.fromPoints([v(3, 1), v(-2, 5), v(0, 0)]).equals({ x: -2, y: 0, width: 5, height: 5 })).toBe(true);
        expect(Rect.fromPoints([]).equals(new Rect())).toBe(true);
        expect(Rect.fromCenter(v(5, 5), 4, 2).equals({ x: 3, y: 4, width: 4, height: 2 })).toBe(true);
        const r = new Rect(1, 2, 3, 4);
        expect(r.clone()).not.toBe(r);
        expect(r.clone().equals(r)).toBe(true);
        expect(String(r)).toBe("Rect(1, 2, 3, 4)");
    });
});

describe("intersections", () => {
    it("segmentIntersection", () => {
        expect(xy(segmentIntersection(v(0, 0), v(10, 10), v(0, 10), v(10, 0)))).toEqual([5, 5]);
        expect(segmentIntersection(v(0, 0), v(1, 1), v(0, 10), v(10, 0))).toBeNull(); // apart
        expect(segmentIntersection(v(0, 0), v(10, 0), v(0, 1), v(10, 1))).toBeNull(); // parallel
        expect(xy(segmentIntersection(v(0, 0), v(10, 0), v(10, 0), v(10, 5)))).toEqual([10, 0]); // touching ends
        const out = new Vec2();
        expect(segmentIntersection(v(0, 0), v(10, 10), v(0, 10), v(10, 0), out)).toBe(out);
    });

    it("raySegment gives the distance along the ray", () => {
        expect(raySegment(v(0, 0), v(1, 0), v(5, -1), v(5, 1))).toBe(5);
        expect(raySegment(v(0, 0), v(2, 0), v(5, -1), v(5, 1))).toBe(2.5); // in units of the direction
        expect(raySegment(v(0, 0), v(-1, 0), v(5, -1), v(5, 1))).toBeNull(); // behind
        expect(raySegment(v(0, 0), v(1, 0), v(5, 1), v(5, 2))).toBeNull(); // misses
    });

    it("closestPointOnSegment and distanceToSegment", () => {
        expect(xy(closestPointOnSegment(v(5, 5), v(0, 0), v(10, 0)))).toEqual([5, 0]);
        expect(xy(closestPointOnSegment(v(-5, 5), v(0, 0), v(10, 0)))).toEqual([0, 0]);
        expect(xy(closestPointOnSegment(v(3, 3), v(1, 1), v(1, 1)))).toEqual([1, 1]);
        expect(distanceToSegment(v(13, 4), v(0, 0), v(10, 0))).toBe(5);
    });

    it("circleCircle", () => {
        const hit = circleCircle(v(0, 0), 2, v(3, 0), 2);
        expect(hit && [xy(hit.normal), hit.depth]).toEqual([[1, 0], 1]);
        expect(circleCircle(v(0, 0), 1, v(3, 0), 1)).toBeNull();
        expect(xy(circleCircle(v(1, 1), 1, v(1, 1), 1)?.normal ?? null)).toEqual([1, 0]); // same center
    });

    it("circleRect", () => {
        const r = new Rect(0, 0, 10, 10);
        const outside = circleRect(v(12, 5), 3, r);
        expect(outside && [xy(outside.point), xy(outside.normal), outside.depth]).toEqual([[10, 5], [1, 0], 1]);
        expect(circleRect(v(20, 5), 3, r)).toBeNull();
        const inside = circleRect(v(5, 1), 2, r); // nearest edge: the top one (y = 0)
        expect(inside && [xy(inside.normal), inside.depth]).toEqual([[0, -1], 3]);
    });
});

describe("polygons", () => {
    it("pointInPolygon (even-odd)", () => {
        expect(pointInPolygon(v(5, 5), square)).toBe(true);
        expect(pointInPolygon(v(15, 5), square)).toBe(false);
        const ring = [v(0, 0), v(10, 0), v(10, 10), v(0, 10), v(0, 0), v(3, 3), v(3, 7), v(7, 7), v(7, 3), v(3, 3)];
        expect(pointInPolygon(v(5, 5), ring)).toBe(false); // in the hole
        expect(pointInPolygon(v(1, 5), ring)).toBe(true);
    });

    it("polygonArea is signed", () => {
        expect(polygonArea(square)).toBe(100);
        expect(polygonArea([...square].reverse())).toBe(-100);
        expect(polygonArea([v(0, 0), v(1, 1)])).toBe(0);
    });

    it("polygonCentroid", () => {
        expect(xy(polygonCentroid(square))).toEqual([5, 5]);
        const l = [v(0, 0), v(2, 0), v(2, 1), v(1, 1), v(1, 2), v(0, 2)]; // an L of area 3
        const c = polygonCentroid(l);
        expect(c.x).toBeCloseTo(5 / 6);
        expect(c.y).toBeCloseTo(5 / 6);
        expect(xy(polygonCentroid([v(0, 0), v(4, 0)]))).toEqual([2, 0]); // flat: the mean
    });

    it("convexHull drops inner and collinear points, positive area", () => {
        const pts = [...square, v(5, 5), v(5, 0), v(2, 8)];
        const hull = convexHull(pts);
        expect(hull).toHaveLength(4);
        expect(new Set(hull)).toEqual(new Set(square));
        expect(polygonArea(hull)).toBe(100);
        expect(convexHull([v(1, 1)])).toHaveLength(1);
    });
});

describe("poissonDisk", () => {
    const bounds = new Rect(0, 0, 200, 100);

    it("keeps the minimum distance, inside the bounds", () => {
        const pts = poissonDisk(bounds, 10, { rng: new Random(3) });
        expect(pts.length).toBeGreaterThan(100);
        expect(pts.every(p => p.x >= 0 && p.x < 200 && p.y >= 0 && p.y < 100)).toBe(true);
        let min = Infinity;

        for (let i = 0; i < pts.length; i++) {
            for (let j = i + 1; j < pts.length; j++) {
                min = Math.min(min, Vec2.distance(pts[i] as Vec2, pts[j] as Vec2));
            }
        }

        expect(min).toBeGreaterThanOrEqual(10);
    });

    it("fills the area (no hole wider than 2r)", () => {
        const pts = poissonDisk(bounds, 10, { rng: new Random(4) });
        const d = Delaunay.from(pts);
        const r = new Random(5);

        for (let k = 0; k < 200; k++) {
            const q = v(r.float(0, 200), r.float(0, 100));
            expect(Vec2.distance(q, pts[d.find(q.x, q.y)] as Vec2)).toBeLessThan(20);
        }
    });

    it("is repeatable with a seed, and honours max", () => {
        const a = poissonDisk(bounds, 10, { rng: new Random("s") });
        const b = poissonDisk(bounds, 10, { rng: new Random("s") });
        expect(a.map(xy)).toEqual(b.map(xy));
        expect(poissonDisk(bounds, 10, { rng: new Random(1), max: 7 })).toHaveLength(7);
        expect(poissonDisk(bounds, 0)).toEqual([]);
    });
});

describe("Delaunay", () => {
    const random = (n: number, seed = 1): Vec2[] => {
        const r = new Random(seed);
        return Array.from({ length: n }, () => v(r.float(0, 1000), r.float(0, 1000)));
    };

    it("every circumcircle is empty, with 2n - 2 - h triangles", () => {
        const pts = random(300);
        const d = Delaunay.from(pts);
        const t = d.triangles;
        expect(t.length / 3).toBe(2 * pts.length - 2 - d.hull.length);

        for (let k = 0; k < t.length; k += 3) {
            const [a, b, c] = [pts[t[k] as number], pts[t[k + 1] as number], pts[t[k + 2] as number]] as [
                Vec2,
                Vec2,
                Vec2,
            ];
            const D = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
            const sq = (p: Vec2): number => p.x * p.x + p.y * p.y;
            const ux = (sq(a) * (b.y - c.y) + sq(b) * (c.y - a.y) + sq(c) * (a.y - b.y)) / D;
            const uy = (sq(a) * (c.x - b.x) + sq(b) * (a.x - c.x) + sq(c) * (b.x - a.x)) / D;
            const r2 = (a.x - ux) ** 2 + (a.y - uy) ** 2;
            const inside = pts.filter(p => (p.x - ux) ** 2 + (p.y - uy) ** 2 < r2 * (1 - 1e-9));
            expect(inside).toHaveLength(0);
        }
    });

    it("halfedges pair up, the hull is convex", () => {
        const pts = random(200, 2);
        const d = Delaunay.from(pts);

        d.halfedges.forEach((o, e) => {
            if (o !== -1) {
                expect(d.halfedges[o]).toBe(e);
            }
        });

        expect(d.halfedges.filter(o => o === -1)).toHaveLength(d.hull.length);
        expect(new Set(d.hull)).toEqual(new Set(convexHull(pts).map(p => pts.indexOf(p))));
    });

    it("neighbors are symmetric", () => {
        const d = Delaunay.from(random(100, 3));

        for (let i = 0; i < d.length; i++) {
            for (const j of d.neighbors(i)) {
                expect([...d.neighbors(j)]).toContain(i);
            }
        }
    });

    it("find returns the nearest point", () => {
        const pts = random(500, 4);
        const d = Delaunay.from(pts);
        const r = new Random(9);

        for (let k = 0; k < 200; k++) {
            const q = v(r.float(-100, 1100), r.float(-100, 1100));
            const nearest = pts.reduce((best, p, i) => {
                const closer = Vec2.distanceSq(p, q) < Vec2.distanceSq(pts[best] as Vec2, q);

                if (closer) {
                    return i;
                }

                return best;
            }, 0);
            expect(d.find(q.x, q.y)).toBe(nearest);
        }
    });

    it("Voronoi cells tile the bounds and hold their site", () => {
        const pts = random(200, 5);
        const bounds = new Rect(0, 0, 1000, 1000);
        const cells = Delaunay.from(pts).voronoi(bounds);
        const totalArea = cells.reduce((s, c) => s + Math.abs(polygonArea(c)), 0);
        expect(totalArea).toBeCloseTo(1e6, 3);

        cells.forEach((cell, i) => {
            expect(pointInPolygon(pts[i] as Vec2, cell)).toBe(true);
        });
    });

    it("degenerate input: empty, collinear, duplicates", () => {
        const empty = new Delaunay([]);
        expect([empty.triangles.length, empty.hull.length, empty.find(0, 0)]).toEqual([0, 0, -1]);

        const line = Delaunay.from([v(0, 0), v(2, 2), v(1, 1), v(3, 3)]);
        expect(line.triangles.length).toBe(0);
        expect([...line.hull]).toEqual([0, 2, 1, 3]);
        expect(line.find(2.9, 3.2)).toBe(3);
        const strips = line.voronoi(new Rect(0, 0, 3, 3));
        const stripsArea = strips.reduce((s, c) => s + Math.abs(polygonArea(c)), 0);
        expect(stripsArea).toBeCloseTo(9);

        const dup = Delaunay.from([v(0, 0), v(10, 0), v(0, 10), v(10, 0)]);
        expect(dup.triangles.length).toBe(3);
        expect(
            dup.voronoiCell(3, new Rect(0, 0, 10, 10)).length + dup.voronoiCell(1, new Rect(0, 0, 10, 10)).length,
        ).toBeGreaterThan(0);

        const single = Delaunay.from([v(5, 5)]);
        expect(Math.abs(polygonArea(single.voronoiCell(0, new Rect(0, 0, 10, 10))))).toBe(100);
    });

    it("triangulates 5000 points quickly", () => {
        const pts = random(5000, 6);
        const t0 = performance.now();
        const d = Delaunay.from(pts);
        const ms = performance.now() - t0;
        expect(d.triangles.length / 3).toBe(2 * 5000 - 2 - d.hull.length);
        expect(ms).toBeLessThan(200); // ~10 ms on a laptop; loose for slow CI machines
    });
});

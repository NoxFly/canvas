/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Quadtree, type QuadtreeNodeInfo, Random, Rect, SpatialHash } from "../../src/index";

interface Item {
    id: number;
    x: number;
    y: number;
}

function items(n: number, seed = 1, size = 100): Item[] {
    const r = new Random(seed);
    return Array.from({ length: n }, (_, id) => ({ id, x: r.float(0, size), y: r.float(0, size) }));
}

function ids(list: Item[]): number[] {
    return list.map(i => i.id).sort((a, b) => a - b);
}

function bruteRect(all: Item[], r: Rect): Item[] {
    return all.filter(i => r.contains(i));
}

function bruteRadius(all: Item[], x: number, y: number, radius: number): Item[] {
    return all.filter(i => Math.hypot(i.x - x, i.y - y) <= radius);
}

const structures = [
    ["Quadtree", (): Quadtree<Item> => new Quadtree<Item>(new Rect(0, 0, 100, 100), { capacity: 4 })],
    ["SpatialHash", (): SpatialHash<Item> => new SpatialHash<Item>(7)],
] as const;

describe.each(structures)("%s", (_, create) => {
    const all = items(500);

    const filled = (): Quadtree<Item> | SpatialHash<Item> => {
        const s = create();

        for (const i of all) {
            s.insert(i.x, i.y, i);
        }

        return s;
    };

    it("query matches a brute-force search", () => {
        const s = filled();
        expect(s.size).toBe(500);
        const r = new Random(2);

        for (let k = 0; k < 50; k++) {
            const rect = new Rect(r.float(-10, 100), r.float(-10, 100), r.float(0, 40), r.float(0, 40));
            expect(ids(s.query(rect))).toEqual(ids(bruteRect(all, rect)));
        }

        expect(ids(s.query(new Rect(-1000, -1000, 5000, 5000)))).toHaveLength(500);
    });

    it("queryRadius matches a brute-force search", () => {
        const s = filled();
        const r = new Random(3);

        for (let k = 0; k < 50; k++) {
            const [x, y, radius] = [r.float(0, 100), r.float(0, 100), r.float(0, 25)];
            expect(ids(s.queryRadius(x, y, radius))).toEqual(ids(bruteRadius(all, x, y, radius)));
        }
    });

    it("appends to out and clears", () => {
        const s = filled();
        const out: Item[] = [{ id: -1, x: 0, y: 0 }];
        expect(s.query(new Rect(0, 0, 100, 100), out)).toBe(out);
        expect(out).toHaveLength(501);
        s.clear();
        expect(s.size).toBe(0);
        expect(s.query(new Rect(0, 0, 100, 100))).toEqual([]);
        s.insert(1, 1, all[0] as Item);
        expect(s.queryRadius(0, 0, 2)).toEqual([all[0]]);
    });
});

describe("Quadtree", () => {
    it("refuses points outside its half-open bounds", () => {
        const q = new Quadtree<string>(new Rect(0, 0, 10, 10));
        expect([q.insert(0, 0, "a"), q.insert(9.99, 9.99, "b"), q.insert(10, 5, "c"), q.insert(-1, 5, "d")]).toEqual([
            true,
            true,
            false,
            false,
        ]);
        expect(q.size).toBe(2);
    });

    it("identical points stop splitting at maxDepth", () => {
        const q = new Quadtree<number>(new Rect(0, 0, 100, 100), { capacity: 1, maxDepth: 5 });

        for (let i = 0; i < 1000; i++) {
            q.insert(10, 10, i);
        }

        expect(q.size).toBe(1000);
        const nodes: QuadtreeNodeInfo[] = [];
        q.forEachNode(n => nodes.push(n));
        expect(Math.max(...nodes.map(n => n.depth))).toBe(5);
        const itemCount = nodes.reduce((s, n) => s + n.count, 0);
        expect(itemCount).toBe(1000);
        expect(q.query(new Rect(10, 10, 0, 0))).toHaveLength(1000);
    });

    it("forEachNode visits parents first, leaves hold the items", () => {
        const q = new Quadtree<number>(new Rect(0, 0, 100, 100), { capacity: 2 });

        [
            [10, 10],
            [20, 20],
            [30, 30],
            [90, 90],
        ].forEach(([x, y], i) => {
            q.insert(x as number, y as number, i);
        });

        const nodes: QuadtreeNodeInfo[] = [];
        q.forEachNode(n => nodes.push(n));
        expect(nodes[0]).toMatchObject({ x: 0, y: 0, width: 100, height: 100, depth: 0, count: 0, leaf: false });
        expect(nodes.filter(n => !n.leaf).every(n => n.count === 0)).toBe(true);
        const itemCount = nodes.reduce((s, n) => s + n.count, 0);
        expect(itemCount).toBe(4);
        expect(q.bounds).toEqual({ x: 0, y: 0, width: 100, height: 100 });
    });

    it("nearest matches a brute-force search", () => {
        const all = items(400, 7);
        const q = new Quadtree<Item>(new Rect(0, 0, 100, 100), { capacity: 3 });

        for (const i of all) {
            q.insert(i.x, i.y, i);
        }

        const r = new Random(8);

        for (let k = 0; k < 100; k++) {
            const [x, y] = [r.float(-20, 120), r.float(-20, 120)];
            const best = all.reduce((b, i) => {
                const closer = Math.hypot(i.x - x, i.y - y) < Math.hypot(b.x - x, b.y - y);

                if (closer) {
                    return i;
                }

                return b;
            });
            expect(q.nearest(x, y)).toBe(best);
        }

        expect(q.nearest(-500, -500, 10)).toBeUndefined();
        expect(new Quadtree(new Rect(0, 0, 1, 1)).nearest(0, 0)).toBeUndefined();
    });
});

describe("SpatialHash", () => {
    it("works over negative and far coordinates", () => {
        const h = new SpatialHash<string>(10);
        h.insert(-5, -5, "a");
        h.insert(1e6, 1e6, "b");
        h.insert(1e6 + 65536 * 10, 1e6, "c"); // same key as 'b': filtered by position
        expect(h.queryRadius(-4, -4, 2)).toEqual(["a"]);
        expect(h.queryRadius(1e6, 1e6, 1)).toEqual(["b"]);
        expect(h.query(new Rect(-10, -10, 10, 10))).toEqual(["a"]);
    });

    it("rejects a cell size that is not positive", () => {
        expect(() => new SpatialHash(0)).toThrow(RangeError);
    });
});

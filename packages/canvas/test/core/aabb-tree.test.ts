/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Random, Rect } from "../../src/index";
import { AabbTree } from "../../src/physics/index";

/** A box of the tests, by id. */
interface Box {
    id: number;
    x: number;
    y: number;
    width: number;
    height: number;
}

function boxes(n: number, seed = 1): Box[] {
    const r = new Random(seed);
    return Array.from({ length: n }, (_: unknown, id: number): Box => {
        // one box in ten is a large one
        const size = id % 10 === 0 ? 120 : 8;
        return { id, x: r.float(-500, 500), y: r.float(-500, 500), width: r.float(1, size), height: r.float(1, size) };
    });
}

function overlaps(a: Box, b: Box): boolean {
    return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

/** Whether the segment crosses the box, by the slabs. */
function crosses(box: Box, x1: number, y1: number, x2: number, y2: number): boolean {
    let low = 0;
    let high = 1;
    const axes: [number, number, number, number][] = [
        [x1, x2 - x1, box.x, box.x + box.width],
        [y1, y2 - y1, box.y, box.y + box.height],
    ];

    for (const [start, delta, min, max] of axes) {
        if (Math.abs(delta) < 1e-12) {
            if (start < min || start > max) {
                return false;
            }

            continue;
        }

        const a = (min - start) / delta;
        const b = (max - start) / delta;
        low = Math.max(low, Math.min(a, b));
        high = Math.min(high, Math.max(a, b));
    }

    return low <= high;
}

function distanceTo(box: Box, x: number, y: number): number {
    const dx = Math.max(box.x - x, 0, x - box.x - box.width);
    const dy = Math.max(box.y - y, 0, y - box.y - box.height);
    return Math.hypot(dx, dy);
}

function filled(list: Box[], margin = 0): { tree: AabbTree<Box>; proxies: number[] } {
    const tree = new AabbTree<Box>({ margin });
    const proxies = list.map((b: Box): number => tree.insert(b, b));
    return { tree, proxies };
}

function found(tree: AabbTree<Box>, area: Box): number[] {
    const ids: number[] = [];

    tree.query(area, (p: number): void => {
        ids.push(tree.item(p).id);
    });

    return ids.sort((a: number, b: number): number => a - b);
}

/** Checks that each inner node holds its children, and that the parents point back. */
function checkStructure(tree: AabbTree<Box>): void {
    const nodes = new Map<number, { parent: number; box: Box; leaf: boolean }>();

    tree.forEachNode((n): void => {
        const box = { id: n.proxy, x: n.minX, y: n.minY, width: n.maxX - n.minX, height: n.maxY - n.minY };
        nodes.set(n.proxy, { parent: n.parent, box, leaf: n.leaf });
    });

    let leaves = 0;

    nodes.forEach((node): void => {
        if (node.leaf) {
            leaves++;
        }

        if (node.parent < 0) {
            return;
        }

        const parent = nodes.get(node.parent)?.box as Box;
        expect(parent.x).toBeLessThanOrEqual(node.box.x);
        expect(parent.y).toBeLessThanOrEqual(node.box.y);
        expect(parent.x + parent.width).toBeGreaterThanOrEqual(node.box.x + node.box.width);
        expect(parent.y + parent.height).toBeGreaterThanOrEqual(node.box.y + node.box.height);
    });

    expect(leaves).toBe(tree.count);
}

describe("AabbTree", () => {
    it("finds the same boxes as a brute force search, large and small", () => {
        const list = boxes(600);
        const { tree } = filled(list);
        const r = new Random(2);
        checkStructure(tree);

        for (let i = 0; i < 50; i++) {
            const area = { id: -1, x: r.float(-600, 500), y: r.float(-600, 500), width: r.float(0, 200), height: 40 };
            const expected = list.filter((b: Box): boolean => overlaps(b, area)).map((b: Box): number => b.id);
            expect(found(tree, area)).toEqual(expected);
        }

        expect(tree.count).toBe(600);
        // a balanced tree: far less than one node per item
        expect(tree.height).toBeLessThan(24);
    });

    it("visits a few nodes per small query", () => {
        const list = boxes(2000, 5).map((b: Box): Box => ({ ...b, width: 4, height: 4 }));
        const { tree } = filled(list);

        tree.query(new Rect(0, 0, 10, 10), (): void => {});

        expect(tree.visited).toBeLessThan(200);
    });

    it("stops a query on false", () => {
        const { tree } = filled(boxes(100));
        let calls = 0;

        tree.query(new Rect(-1000, -1000, 2000, 2000), (): boolean => {
            calls++;
            return false;
        });

        expect(calls).toBe(1);
    });

    it("casts rays and swept boxes like a brute force search", () => {
        const list = boxes(400, 3);
        const { tree } = filled(list);
        const r = new Random(4);

        for (let i = 0; i < 60; i++) {
            const from = { x: r.float(-600, 600), y: r.float(-600, 600) };
            const to = { x: r.float(-600, 600), y: r.float(-600, 600) };
            // a third of the casts sweep a box of half sizes 6 × 3
            const extentX = i % 3 === 0 ? 6 : 0;
            const extentY = i % 3 === 0 ? 3 : 0;
            const grown = (b: Box): Box => ({
                id: b.id,
                x: b.x - extentX,
                y: b.y - extentY,
                width: b.width + 2 * extentX,
                height: b.height + 2 * extentY,
            });
            const expected = list
                .filter((b: Box): boolean => crosses(grown(b), from.x, from.y, to.x, to.y))
                .map((b: Box): number => b.id);
            const ids: number[] = [];

            tree.raycast(
                from,
                to,
                (p: number): void => {
                    ids.push(tree.item(p).id);
                },
                extentX,
                extentY,
            );

            expect(ids.sort((a: number, b: number): number => a - b)).toEqual(expected);
        }
    });

    it("finds the nearest box, the bound pruning the far ones", () => {
        const list = boxes(500, 6);
        const { tree } = filled(list);
        const r = new Random(7);

        for (let i = 0; i < 40; i++) {
            const x = r.float(-700, 700);
            const y = r.float(-700, 700);
            let best = Infinity;

            tree.nearest(x, y, (p: number, distance: number): number => {
                expect(distance).toBeCloseTo(distanceTo(tree.item(p), x, y), 9);
                best = Math.min(best, distance);
                return best;
            });

            const expected = Math.min(...list.map((b: Box): number => distanceTo(b, x, y)));
            expect(best).toBeCloseTo(expected, 9);
        }

        let calls = 0;

        tree.nearest(
            0,
            0,
            (): number => {
                calls++;
                return 0;
            },
            -1,
        );

        expect(calls).toBe(0);
    });

    it("keeps a move inside the fat box, and reinserts one out of it", () => {
        const tree = new AabbTree<string>({ margin: 4 });
        const proxy = tree.insert({ x: 0, y: 0, width: 10, height: 10 }, "a");
        tree.insert({ x: 50, y: 0, width: 10, height: 10 }, "b");
        expect(tree.fatBox(proxy)).toMatchObject({ x: -4, y: -4, width: 18, height: 18 });
        expect(tree.move(proxy, { x: 3, y: -2, width: 10, height: 10 })).toBe(false);
        expect(tree.moves).toBe(0);
        expect(tree.move(proxy, { x: 30, y: 0, width: 10, height: 10 })).toBe(true);
        expect(tree.moves).toBe(1);
        // the same proxy, its new place
        expect(tree.item(proxy)).toBe("a");
        expect(tree.fatBox(proxy)).toMatchObject({ x: 26, y: -4 });
        const hits: string[] = [];

        tree.query({ x: 35, y: 5, width: 0, height: 0 }, (p: number): void => {
            hits.push(tree.item(p));
        });

        expect(hits).toEqual(["a"]);
    });

    it("follows moving and removed boxes, and stays a valid tree", () => {
        const list = boxes(300, 8);
        const { tree, proxies } = filled(list, 2);
        const r = new Random(9);
        const live = new Set(list.map((b: Box): number => b.id));

        for (let frame = 0; frame < 30; frame++) {
            list.forEach((b: Box, i: number): void => {
                if (!live.has(b.id)) {
                    return;
                }

                b.x += r.float(-6, 6);
                b.y += r.float(-6, 6);
                tree.move(proxies[i] as number, b);
            });

            // one box in fifty goes away each frame
            const gone = r.int(0, list.length - 1);

            if (live.has(gone)) {
                live.delete(gone);
                tree.remove(proxies[gone] as number);
            }
        }

        checkStructure(tree);
        expect(tree.count).toBe(live.size);

        // every live box is found where it is now (its fat box holds it)
        list.forEach((b: Box): void => {
            const ids = found(tree, b);
            expect(ids.includes(b.id)).toBe(live.has(b.id));
        });
    });

    it("rotates the tree into a cheaper one than plain insertion", () => {
        // sorted along a line: the worst order for a greedy insertion
        const tree = new AabbTree<number>();

        for (let i = 0; i < 512; i++) {
            tree.insert({ x: i * 10, y: 0, width: 5, height: 5 }, i);
        }

        expect(tree.rotations).toBeGreaterThan(0);
        // a balanced tree of 512 leaves is 9 high
        expect(tree.height).toBeLessThan(20);
    });

    it("reuses the slots of removed items, and empties with clear", () => {
        const tree = new AabbTree<number>();
        const a = tree.insert({ x: 0, y: 0, width: 1, height: 1 }, 1);
        tree.insert({ x: 5, y: 0, width: 1, height: 1 }, 2);
        tree.remove(a);
        expect(() => tree.item(a)).toThrow(/not a proxy/);
        expect(() => tree.remove(a)).toThrow(/not a proxy/);
        tree.insert({ x: 9, y: 0, width: 1, height: 1 }, 3);
        expect(tree.count).toBe(2);
        tree.clear();
        expect(tree.count).toBe(0);
        expect(tree.height).toBe(-1);
        let calls = 0;

        tree.query(new Rect(-100, -100, 200, 200), (): void => {
            calls++;
        });

        expect(calls).toBe(0);
    });
});

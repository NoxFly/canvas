/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import type { Vec2Like } from "../../src/core/geometry/vec-like";
import { findPath, NavGrid, PathQueue, type PathRequest } from "../../src/pathfinding/index";

const ROWS = [
    "....................",
    ".#######.......#....",
    ".#.....#.......#....",
    ".#..#..#..######....",
    ".#..#.............#.",
    ".####..########...#.",
    "...............#..#.",
    "...............#....",
];

function grid(): NavGrid {
    return NavGrid.fromRows(ROWS, { cellSize: 10, origin: "top-left", yUp: false });
}

function plain(path: readonly Vec2Like[] | null): number[][] | null {
    return path ? path.map((p: Vec2Like): number[] => [p.x, p.y]) : null;
}

describe("PathQueue", () => {
    it("finds the same paths as findPath, one after the other", () => {
        const space = grid();
        const queue = new PathQueue(space, { budget: 7 });
        const pairs = [
            [
                { x: 5, y: 5 },
                { x: 195, y: 75 },
            ],
            [
                { x: 35, y: 35 },
                { x: 115, y: 25 },
            ],
            [
                { x: 195, y: 5 },
                { x: 5, y: 75 },
            ],
        ] as const;
        const requests = pairs.map(([from, to]: readonly [Vec2Like, Vec2Like]): PathRequest => queue.request(from, to));

        for (let i = 0; i < 500 && queue.pending > 0; i++) {
            queue.step();
        }

        expect(queue.pending).toBe(0);

        requests.forEach((request: PathRequest, i: number): void => {
            const [from, to] = pairs[i] as readonly [Vec2Like, Vec2Like];
            expect(request.status).toBe("found");
            expect(plain(request.path)).toEqual(plain(findPath(space, from, to)));
        });
    });

    it("runs Jump Point Search in its own workspace, the same path as findPath with it", () => {
        const space = grid();
        const from = { x: 5, y: 5 };
        const to = { x: 195, y: 75 };
        const astar = new PathQueue(space);
        const jps = new PathQueue(space, { algorithm: "jps" });
        const slow = astar.request(from, to);
        const fast = jps.request(from, to);
        astar.step(10_000);
        jps.step(10_000);
        expect(fast.status).toBe("found");
        expect(plain(fast.path)).toEqual(plain(findPath(space, from, to, { algorithm: "jps" })));
        expect(fast.expanded).toBeLessThan(slow.expanded);
        // the workspace kept from search to search: a second search gives the same path again
        const again = jps.request(from, to);
        jps.step(10_000);
        expect(plain(again.path)).toEqual(plain(fast.path));
    });

    it("never develops more nodes than its budget in a step", () => {
        const queue = new PathQueue(grid(), { budget: 13 });

        for (let i = 0; i < 20; i++) {
            queue.request({ x: 5, y: 5 }, { x: 195, y: 5 + (i % 8) * 10 });
        }

        let steps = 0;

        while (queue.pending > 0) {
            const developed = queue.step();
            expect(developed).toBeLessThanOrEqual(13);
            expect(queue.expanded).toBe(developed);
            steps++;
        }

        expect(steps).toBeGreaterThan(20);
    });

    it("cancels, resolves `done`, and says when there is no path", async () => {
        const queue = new PathQueue(grid(), { budget: 1000 });
        const blocked = queue.request({ x: 5, y: 5 }, { x: 25, y: 15 });
        const cancelled = queue.request({ x: 5, y: 5 }, { x: 195, y: 75 });
        const found = queue.request({ x: 5, y: 5 }, { x: 55, y: 5 });
        cancelled.cancel();
        expect(cancelled.status).toBe("cancelled");
        expect(queue.pending).toBe(2);
        queue.step();
        expect(blocked.status).toBe("none");
        expect(blocked.path).toBeNull();
        await expect(found.done).resolves.toHaveLength(6);
        await expect(cancelled.done).resolves.toBeNull();
    });

    it("searches the request in progress again in a new space", () => {
        const queue = new PathQueue(grid(), { budget: 3 });
        const request = queue.request({ x: 5, y: 5 }, { x: 195, y: 75 });
        queue.step();
        expect(request.status).toBe("pending");
        const open = NavGrid.fromRows(["....................", "...................."], {
            cellSize: 10,
            origin: "top-left",
            yUp: false,
        });
        queue.space = open;
        queue.budget = 1000;
        queue.step();
        // the goal is out of the new grid
        expect(request.status).toBe("none");
    });

    it("is a sketch plugin that searches before each update", () => {
        const queue = new PathQueue(grid(), { budget: 1000, smooth: true });
        const request = queue.request({ x: 5, y: 5 }, { x: 195, y: 75 });
        queue.beforeUpdate();
        expect(request.status).toBe("found");
        expect(plain(request.path)).toEqual(
            plain(findPath(grid(), { x: 5, y: 5 }, { x: 195, y: 75 }, { smooth: true })),
        );
        expect(queue.name).toBe("pathQueue");
    });
});

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { RectLike } from "../geometry/rect";

export interface QuadtreeOptions {
    /** Items a leaf holds before it splits. Defaults to 8. */
    capacity?: number;
    /** Deepest level: leaves there never split. Defaults to 8. */
    maxDepth?: number;
}

/** A region of the tree, as given to `forEachNode`. */
export interface QuadtreeNodeInfo {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly depth: number;
    /** Items stored in this node (0 for a node that has split). */
    readonly count: number;
    readonly leaf: boolean;
}

interface Node<T> {
    x: number;
    y: number;
    width: number;
    height: number;
    depth: number;
    xs: number[];
    ys: number[];
    items: T[];
    children: [Node<T>, Node<T>, Node<T>, Node<T>] | null;
}

function createNode<T>(x: number, y: number, width: number, height: number, depth: number): Node<T> {
    return {
        x,
        y,
        width,
        height,
        depth,
        xs: [],
        ys: [],
        items: [],
        children: null,
    };
}

/** Squared distance from (x, y) to the node's area (0 inside). */
function nodeDistSq(n: Node<unknown>, x: number, y: number): number {
    let dx = 0;
    let dy = 0;

    if (x < n.x) {
        dx = n.x - x;
    } else if (x > n.x + n.width) {
        dx = x - n.x - n.width;
    }

    if (y < n.y) {
        dy = n.y - y;
    } else if (y > n.y + n.height) {
        dy = y - n.y - n.height;
    }

    return dx * dx + dy * dy;
}

/**
 * Point quadtree: items stored at a position, found by area, radius or nearest.
 * Bounds are half-open, `[x, x + width) × [y, y + height)`: a point outside is refused.
 */
export class Quadtree<T> {
    public readonly capacity: number;
    public readonly maxDepth: number;
    #root: Node<T>;
    #size = 0;

    public constructor(bounds: RectLike, options: QuadtreeOptions = {}) {
        this.capacity = Math.max(1, options.capacity ?? 8);
        this.maxDepth = Math.max(0, options.maxDepth ?? 8);
        this.#root = createNode(bounds.x, bounds.y, bounds.width, bounds.height, 0);
    }

    public get size(): number {
        return this.#size;
    }

    public get bounds(): RectLike {
        const { x, y, width, height } = this.#root;
        return { x, y, width, height };
    }

    /** Stores `item` at (x, y). False, and nothing stored, when the point is outside the bounds. */
    public insert(x: number, y: number, item: T): boolean {
        const r = this.#root;

        if (!(x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height)) {
            return false;
        }

        let node = r;

        while (node.children) {
            node = node.children[this.#quadrant(node, x, y)];
        }

        node.xs.push(x);
        node.ys.push(y);
        node.items.push(item);
        this.#size++;

        if (node.items.length > this.capacity && node.depth < this.maxDepth) {
            this.#split(node);
        }

        return true;
    }

    /** Items whose point is in `rect` (edges included), appended to `out`. */
    public query(rect: RectLike, out: T[] = []): T[] {
        const minX = rect.x;
        const minY = rect.y;
        const maxX = rect.x + rect.width;
        const maxY = rect.y + rect.height;
        const stack: Node<T>[] = [this.#root];

        while (stack.length > 0) {
            const n = stack.pop() as Node<T>;

            if (n.x > maxX || n.y > maxY || n.x + n.width < minX || n.y + n.height < minY) {
                continue;
            }

            if (n.children) {
                stack.push(...n.children);
                continue;
            }

            for (let i = 0; i < n.items.length; i++) {
                const x = n.xs[i] as number;
                const y = n.ys[i] as number;

                if (x >= minX && x <= maxX && y >= minY && y <= maxY) {
                    out.push(n.items[i] as T);
                }
            }
        }

        return out;
    }

    /** Items within `radius` of (x, y) (boundary included), appended to `out`. */
    public queryRadius(x: number, y: number, radius: number, out: T[] = []): T[] {
        const rSq = radius * radius;
        const stack: Node<T>[] = [this.#root];

        while (stack.length > 0) {
            const n = stack.pop() as Node<T>;

            if (nodeDistSq(n, x, y) > rSq) {
                continue;
            }

            if (n.children) {
                stack.push(...n.children);
                continue;
            }

            for (let i = 0; i < n.items.length; i++) {
                const dx = (n.xs[i] as number) - x;
                const dy = (n.ys[i] as number) - y;

                if (dx * dx + dy * dy <= rSq) {
                    out.push(n.items[i] as T);
                }
            }
        }

        return out;
    }

    /** The item nearest to (x, y), within `maxDistance`; undefined when there is none. */
    public nearest(x: number, y: number, maxDistance = Infinity): T | undefined {
        let bestSq = maxDistance * maxDistance;
        let best: T | undefined;

        const visit = (n: Node<T>): void => {
            if (nodeDistSq(n, x, y) > bestSq) {
                return;
            }

            if (n.children) {
                // nearest quadrants first: they shrink the search radius sooner
                const sorted = [...n.children].sort((a, b) => nodeDistSq(a, x, y) - nodeDistSq(b, x, y));

                for (const c of sorted) {
                    visit(c);
                }

                return;
            }

            for (let i = 0; i < n.items.length; i++) {
                const dx = (n.xs[i] as number) - x;
                const dy = (n.ys[i] as number) - y;
                const d = dx * dx + dy * dy;

                if (d <= bestSq) {
                    bestSq = d;
                    best = n.items[i] as T;
                }
            }
        };

        visit(this.#root);
        return best;
    }

    /** Calls `callback` for every node, parents before children: to draw the tree, for instance. */
    public forEachNode(callback: (node: QuadtreeNodeInfo) => void): void {
        const stack: Node<T>[] = [this.#root];

        while (stack.length > 0) {
            const n = stack.pop() as Node<T>;
            callback({
                x: n.x,
                y: n.y,
                width: n.width,
                height: n.height,
                depth: n.depth,
                count: n.items.length,
                leaf: n.children === null,
            });

            if (n.children) {
                stack.push(...n.children);
            }
        }
    }

    /** Removes every item; the bounds are kept. */
    public clear(): void {
        const { x, y, width, height } = this.#root;
        this.#root = createNode(x, y, width, height, 0);
        this.#size = 0;
    }

    #quadrant(n: Node<T>, x: number, y: number): 0 | 1 | 2 | 3 {
        const right = x >= n.x + n.width / 2 ? 1 : 0;
        const bottom = y >= n.y + n.height / 2 ? 2 : 0;
        return (right + bottom) as 0 | 1 | 2 | 3;
    }

    #split(n: Node<T>): void {
        const w = n.width / 2;
        const h = n.height / 2;
        const d = n.depth + 1;
        const children: [Node<T>, Node<T>, Node<T>, Node<T>] = [
            createNode(n.x, n.y, w, h, d),
            createNode(n.x + w, n.y, w, h, d),
            createNode(n.x, n.y + h, w, h, d),
            createNode(n.x + w, n.y + h, w, h, d),
        ];
        n.children = children;

        for (let i = 0; i < n.items.length; i++) {
            const x = n.xs[i] as number;
            const y = n.ys[i] as number;
            const c = children[this.#quadrant(n, x, y)];
            c.xs.push(x);
            c.ys.push(y);
            c.items.push(n.items[i] as T);
        }

        n.xs = [];
        n.ys = [];
        n.items = [];

        // every point may have landed in the same quadrant
        for (const c of children) {
            if (c.items.length > this.capacity && c.depth < this.maxDepth) {
                this.#split(c);
            }
        }
    }
}

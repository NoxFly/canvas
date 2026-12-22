/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { RectLike } from "../geometry/rect";
import { Rect } from "../geometry/rect";
import type { Vec2Like } from "../geometry/vec-like";

export interface AabbTreeOptions {
    /**
     * Units added on each side of a box when it goes in (its fat box): a move that stays inside costs nothing. Default 0;
     * `insert` and `move` take their own.
     */
    margin?: number;
}

/** A node of the tree, as given to `forEachNode` (the same object, reused: copy what you keep). */
export interface AabbTreeNodeInfo {
    /** The node; for a leaf, its proxy (the number `insert` returned). */
    proxy: number;
    /** -1 for the root. */
    parent: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    /** 0 for the root. */
    depth: number;
    leaf: boolean;
}

const NONE = -1;

/** Half the perimeter of a box: the cost of a node in the surface area heuristic (its perimeter, in 2D). */
function halfPerimeter(minX: number, minY: number, maxX: number, maxY: number): number {
    return maxX - minX + (maxY - minY);
}

/**
 * A dynamic AABB tree (a bounding volume hierarchy, as in Box2D): each item is a leaf with its box grown by a margin (a
 * fat box), each inner node the union of its two children. An item goes in next to the sibling that grows the tree the
 * least (surface area heuristic), and the nodes on the way back up are turned when that shrinks their children
 * (tree rotations): the tree stays shallow without ever being rebuilt. A box that moves inside its fat box changes
 * nothing; out of it, its leaf goes in again. Large and small boxes of any shape mix well (a quadtree of points has to
 * widen its queries by the largest item).
 * ```
 * const tree = new AabbTree<Entity>({ margin: 4 });
 * const proxy = tree.insert({ x: 0, y: 0, width: 20, height: 10 }, entity);
 * tree.move(proxy, { x: 3, y: 0, width: 20, height: 10 }); // false: still in its fat box
 * tree.query(area, (p: number) => { hits.push(tree.item(p)); });
 * ```
 */
export class AabbTree<T> {
    public readonly margin: number;
    /** Nodes looked at by the last `query`, `raycast` or `nearest`. */
    public visited = 0;
    /** Leaves put in again by `move` (out of their fat box) since the tree was made: reset it to count by frame. */
    public moves = 0;
    /** Tree rotations done since the tree was made: reset it to count by frame. */
    public rotations = 0;

    #minX: Float64Array = new Float64Array(16);
    #minY: Float64Array = new Float64Array(16);
    #maxX: Float64Array = new Float64Array(16);
    #maxY: Float64Array = new Float64Array(16);
    #parent: Int32Array = new Int32Array(16);
    #child1: Int32Array = new Int32Array(16);
    #child2: Int32Array = new Int32Array(16);
    /** 0 for a leaf, -1 for a free node. */
    #height: Int32Array = new Int32Array(16).fill(-1);
    #items: (T | undefined)[] = [];
    #root = NONE;
    /** The first free node; the next ones are chained through `#parent`. */
    #free = NONE;
    /** Nodes ever used: the free ones above this are not chained yet. */
    #used = 0;
    #count = 0;
    #stack: Int32Array = new Int32Array(64);
    readonly #info: AabbTreeNodeInfo = {
        proxy: 0,
        parent: NONE,
        minX: 0,
        minY: 0,
        maxX: 0,
        maxY: 0,
        depth: 0,
        leaf: true,
    };

    public constructor(options: AabbTreeOptions = {}) {
        this.margin = options.margin ?? 0;
    }

    /** Items in the tree. */
    public get count(): number {
        return this.#count;
    }

    /** Levels below the root (0 for a single leaf, -1 when empty). */
    public get height(): number {
        if (this.#root === NONE) {
            return -1;
        }

        return this.#height[this.#root] as number;
    }

    /**
     * Sum of the half perimeters of the inner nodes: what the surface area heuristic keeps low. Two trees of the same
     * boxes compare by it: the lower, the fewer nodes a query looks at.
     */
    public get cost(): number {
        let total = 0;

        for (let n = 0; n < this.#used; n++) {
            if ((this.#height[n] as number) > 0) {
                total += halfPerimeter(
                    this.#minX[n] as number,
                    this.#minY[n] as number,
                    this.#maxX[n] as number,
                    this.#maxY[n] as number,
                );
            }
        }

        return total;
    }

    /** Puts `item` in with `box` grown by `margin`; returns its proxy, a number kept until `remove`. */
    public insert(box: RectLike, item: T, margin = this.margin): number {
        const leaf = this.#allocate();
        this.#setBox(leaf, box, margin);
        this.#height[leaf] = 0;
        this.#items[leaf] = item;
        this.#count++;
        this.#insertLeaf(leaf);
        return leaf;
    }

    /** Takes a proxy out of the tree. */
    public remove(proxy: number): void {
        this.#check(proxy);
        this.#removeLeaf(proxy);
        this.#items[proxy] = undefined;
        this.#release(proxy);
        this.#count--;
    }

    /**
     * Moves a proxy to `box`: nothing when `box` is inside its fat box (false), else its leaf goes in again with `box`
     * grown by `margin` (true).
     */
    public move(proxy: number, box: RectLike, margin = this.margin): boolean {
        this.#check(proxy);
        const inside =
            box.x >= (this.#minX[proxy] as number)
            && box.y >= (this.#minY[proxy] as number)
            && box.x + box.width <= (this.#maxX[proxy] as number)
            && box.y + box.height <= (this.#maxY[proxy] as number);

        if (inside) {
            return false;
        }

        this.#removeLeaf(proxy);
        this.#setBox(proxy, box, margin);
        this.#insertLeaf(proxy);
        this.moves++;
        return true;
    }

    /** The item of a proxy. */
    public item(proxy: number): T {
        this.#check(proxy);
        return this.#items[proxy] as T;
    }

    /** The fat box of a proxy. */
    public fatBox(proxy: number, out: Rect = new Rect()): Rect {
        this.#check(proxy);
        const minX = this.#minX[proxy] as number;
        const minY = this.#minY[proxy] as number;
        const width = (this.#maxX[proxy] as number) - minX;
        const height = (this.#maxY[proxy] as number) - minY;
        return out.set(minX, minY, width, height);
    }

    /** Calls `visit` with each proxy whose fat box overlaps `box` (edges included); `false` from it stops. */
    public query(box: RectLike, visit: (proxy: number) => unknown): void {
        const minX = box.x;
        const minY = box.y;
        const maxX = box.x + box.width;
        const maxY = box.y + box.height;
        // the arrays at hand: this loop is the hot path of a broadphase
        const stack = this.#reserveStack();
        const nodeMinX = this.#minX;
        const nodeMinY = this.#minY;
        const nodeMaxX = this.#maxX;
        const nodeMaxY = this.#maxY;
        const height = this.#height;
        const child1 = this.#child1;
        const child2 = this.#child2;
        let visited = 0;
        let top = 0;

        if (this.#root !== NONE) {
            stack[top++] = this.#root;
        }

        while (top > 0) {
            const n = stack[--top] as number;
            visited++;

            if (
                (nodeMinX[n] as number) > maxX
                || (nodeMinY[n] as number) > maxY
                || (nodeMaxX[n] as number) < minX
                || (nodeMaxY[n] as number) < minY
            ) {
                continue;
            }

            if (height[n] !== 0) {
                stack[top++] = child1[n] as number;
                stack[top++] = child2[n] as number;
            } else if (visit(n) === false) {
                break;
            }
        }

        this.visited = visited;
    }

    /**
     * Calls `visit` with each proxy whose fat box, grown by `extentX` and `extentY` on each side, the segment from
     * `from` to `to` crosses: a box of these half sizes swept along it (a shape cast). `false` from it stops.
     */
    public raycast(from: Vec2Like, to: Vec2Like, visit: (proxy: number) => unknown, extentX = 0, extentY = 0): void {
        const x1 = from.x;
        const y1 = from.y;
        const dx = to.x - x1;
        const dy = to.y - y1;
        const length = Math.sqrt(dx * dx + dy * dy);
        // the axis across the segment, the third one of the separating axis test (with x and y)
        const vx = length > 0 ? -dy / length : 0;
        const vy = length > 0 ? dx / length : 0;
        const absX = Math.abs(vx);
        const absY = Math.abs(vy);
        const minX = Math.min(x1, x1 + dx) - extentX;
        const minY = Math.min(y1, y1 + dy) - extentY;
        const maxX = Math.max(x1, x1 + dx) + extentX;
        const maxY = Math.max(y1, y1 + dy) + extentY;
        const stack = this.#reserveStack();
        let top = 0;
        this.visited = 0;

        if (this.#root !== NONE) {
            stack[top++] = this.#root;
        }

        while (top > 0) {
            const n = stack[--top] as number;
            this.visited++;
            const nMinX = this.#minX[n] as number;
            const nMinY = this.#minY[n] as number;
            const nMaxX = this.#maxX[n] as number;
            const nMaxY = this.#maxY[n] as number;

            if (nMinX > maxX || nMinY > maxY || nMaxX < minX || nMaxY < minY) {
                continue;
            }

            const centerX = (nMinX + nMaxX) / 2;
            const centerY = (nMinY + nMaxY) / 2;
            const halfX = (nMaxX - nMinX) / 2 + extentX;
            const halfY = (nMaxY - nMinY) / 2 + extentY;
            const across = Math.abs(vx * (x1 - centerX) + vy * (y1 - centerY));

            if (across > absX * halfX + absY * halfY) {
                continue;
            }

            if (this.#height[n] !== 0) {
                stack[top++] = this.#child1[n] as number;
                stack[top++] = this.#child2[n] as number;
            } else if (visit(n) === false) {
                return;
            }
        }
    }

    /**
     * The proxies near (x, y), nearest boxes first, as long as their fat box is within the bound: it starts at
     * `maxDistance` and becomes what `visit` returns (the distance of the best item so far, say), which prunes the rest.
     * `visit` gets the distance from the point to the fat box (0 inside).
     */
    public nearest(
        x: number,
        y: number,
        visit: (proxy: number, distance: number) => number,
        maxDistance = Infinity,
    ): void {
        let bound = maxDistance;
        const stack = this.#reserveStack();
        let top = 0;
        this.visited = 0;

        if (this.#root !== NONE) {
            stack[top++] = this.#root;
        }

        while (top > 0) {
            const n = stack[--top] as number;
            this.visited++;
            const distance = this.#distance(n, x, y);

            if (distance > bound) {
                continue;
            }

            if (this.#height[n] === 0) {
                bound = visit(n, distance);
                continue;
            }

            const a = this.#child1[n] as number;
            const b = this.#child2[n] as number;

            // the nearer child last: it comes out first
            const nearA = this.#distance(a, x, y) < this.#distance(b, x, y);
            stack[top++] = nearA ? b : a;
            stack[top++] = nearA ? a : b;
        }
    }

    /** Calls `callback` for every node, parents before children: to draw the tree. */
    public forEachNode(callback: (node: AabbTreeNodeInfo) => void): void {
        if (this.#root === NONE) {
            return;
        }

        const info = this.#info;
        // the depth of each node waiting, beside it on the stack
        const depths: number[] = [0];
        const nodes: number[] = [this.#root];

        while (nodes.length > 0) {
            const n = nodes.pop() as number;
            const depth = depths.pop() as number;
            info.proxy = n;
            info.parent = this.#parent[n] as number;
            info.minX = this.#minX[n] as number;
            info.minY = this.#minY[n] as number;
            info.maxX = this.#maxX[n] as number;
            info.maxY = this.#maxY[n] as number;
            info.depth = depth;
            info.leaf = this.#height[n] === 0;
            callback(info);

            if (!info.leaf) {
                nodes.push(this.#child1[n] as number, this.#child2[n] as number);
                depths.push(depth + 1, depth + 1);
            }
        }
    }

    /** Removes every item. */
    public clear(): void {
        this.#height.fill(-1);
        this.#items.length = 0;
        this.#root = NONE;
        this.#free = NONE;
        this.#used = 0;
        this.#count = 0;
    }

    // ── the nodes ────────────────────────────────────────────────────────

    #check(proxy: number): void {
        if (!(proxy >= 0 && proxy < this.#used && this.#height[proxy] === 0)) {
            throw new Error(`AabbTree: ${proxy} is not a proxy of this tree`);
        }
    }

    #setBox(n: number, box: RectLike, margin: number): void {
        this.#minX[n] = box.x - margin;
        this.#minY[n] = box.y - margin;
        this.#maxX[n] = box.x + box.width + margin;
        this.#maxY[n] = box.y + box.height + margin;
    }

    /** Distance from (x, y) to the box of node `n` (0 inside). */
    #distance(n: number, x: number, y: number): number {
        const gapX = Math.max((this.#minX[n] as number) - x, 0, x - (this.#maxX[n] as number));
        const gapY = Math.max((this.#minY[n] as number) - y, 0, y - (this.#maxY[n] as number));
        return Math.sqrt(gapX * gapX + gapY * gapY);
    }

    /** The stack of a traversal, deep enough for the tree: each node taken out puts its two children in. */
    #reserveStack(): Int32Array {
        const needed = 2 * (this.height + 2);

        if (this.#stack.length < needed) {
            this.#stack = new Int32Array(2 ** Math.ceil(Math.log2(needed)));
        }

        return this.#stack;
    }

    #allocate(): number {
        if (this.#free !== NONE) {
            const n = this.#free;
            this.#free = this.#parent[n] as number;
            return n;
        }

        if (this.#used === this.#height.length) {
            this.#grow(this.#used * 2);
        }

        return this.#used++;
    }

    #release(n: number): void {
        this.#height[n] = -1;
        this.#parent[n] = this.#free;
        this.#free = n;
    }

    #grow(capacity: number): void {
        const floats = (array: Float64Array): Float64Array => {
            const next = new Float64Array(capacity);
            next.set(array);
            return next;
        };

        const ints = (array: Int32Array, fill: number): Int32Array => {
            const next = new Int32Array(capacity).fill(fill);
            next.set(array);
            return next;
        };

        this.#minX = floats(this.#minX);
        this.#minY = floats(this.#minY);
        this.#maxX = floats(this.#maxX);
        this.#maxY = floats(this.#maxY);
        this.#parent = ints(this.#parent, NONE);
        this.#child1 = ints(this.#child1, NONE);
        this.#child2 = ints(this.#child2, NONE);
        this.#height = ints(this.#height, -1);
    }

    /** Half the perimeter of the union of the boxes of nodes `a` and `b`. */
    #union(a: number, b: number): number {
        const minX = Math.min(this.#minX[a] as number, this.#minX[b] as number);
        const minY = Math.min(this.#minY[a] as number, this.#minY[b] as number);
        const maxX = Math.max(this.#maxX[a] as number, this.#maxX[b] as number);
        const maxY = Math.max(this.#maxY[a] as number, this.#maxY[b] as number);
        return halfPerimeter(minX, minY, maxX, maxY);
    }

    #area(n: number): number {
        const minX = this.#minX[n] as number;
        const minY = this.#minY[n] as number;
        return halfPerimeter(minX, minY, this.#maxX[n] as number, this.#maxY[n] as number);
    }

    /** Node `n` becomes the parent of `a` and `b`: their union, one level above the higher one. */
    #join(n: number, a: number, b: number): void {
        this.#child1[n] = a;
        this.#child2[n] = b;
        this.#parent[a] = n;
        this.#parent[b] = n;
        this.#fit(n);
    }

    /** The box and the height of inner node `n` from its children. */
    #fit(n: number): void {
        const a = this.#child1[n] as number;
        const b = this.#child2[n] as number;
        this.#minX[n] = Math.min(this.#minX[a] as number, this.#minX[b] as number);
        this.#minY[n] = Math.min(this.#minY[a] as number, this.#minY[b] as number);
        this.#maxX[n] = Math.max(this.#maxX[a] as number, this.#maxX[b] as number);
        this.#maxY[n] = Math.max(this.#maxY[a] as number, this.#maxY[b] as number);
        this.#height[n] = 1 + Math.max(this.#height[a] as number, this.#height[b] as number);
    }

    /**
     * Puts a leaf in next to its best sibling (Box2D's descent by the surface area heuristic): at each inner node, a new
     * parent here costs twice the union, going down costs what the child grows plus what this node grows.
     */
    #insertLeaf(leaf: number): void {
        if (this.#root === NONE) {
            this.#root = leaf;
            this.#parent[leaf] = NONE;
            return;
        }

        let index = this.#root;

        while ((this.#height[index] as number) > 0) {
            const a = this.#child1[index] as number;
            const b = this.#child2[index] as number;
            const area = this.#area(index);
            const combined = this.#union(index, leaf);
            const here = 2 * combined;
            // what going down adds to this node and its ancestors
            const inherited = 2 * (combined - area);
            const costA = this.#descent(a, leaf, inherited);
            const costB = this.#descent(b, leaf, inherited);

            if (here < costA && here < costB) {
                break;
            }

            index = costA < costB ? a : b;
        }

        const sibling = index;
        const above = this.#parent[sibling] as number;
        const parent = this.#allocate();
        this.#parent[parent] = above;
        this.#items[parent] = undefined;

        if (above === NONE) {
            this.#root = parent;
        } else if (this.#child1[above] === sibling) {
            this.#child1[above] = parent;
        } else {
            this.#child2[above] = parent;
        }

        this.#join(parent, sibling, leaf);
        this.#refit(above);
    }

    /** What putting `leaf` under `child` costs: its growth, plus a new parent if it is a leaf. */
    #descent(child: number, leaf: number, inherited: number): number {
        const union = this.#union(child, leaf);

        if (this.#height[child] === 0) {
            return union + inherited;
        }

        return union - this.#area(child) + inherited;
    }

    #removeLeaf(leaf: number): void {
        if (leaf === this.#root) {
            this.#root = NONE;
            return;
        }

        const parent = this.#parent[leaf] as number;
        const above = this.#parent[parent] as number;
        const sibling =
            this.#child1[parent] === leaf ? (this.#child2[parent] as number) : (this.#child1[parent] as number);
        this.#release(parent);

        if (above === NONE) {
            this.#root = sibling;
            this.#parent[sibling] = NONE;
            return;
        }

        if (this.#child1[above] === parent) {
            this.#child1[above] = sibling;
        } else {
            this.#child2[above] = sibling;
        }

        this.#parent[sibling] = above;
        this.#refit(above);
    }

    /** From node `n` up to the root: boxes and heights again, and a rotation where it pays. */
    #refit(n: number): void {
        let index = n;

        while (index !== NONE) {
            this.#fit(index);
            this.#rotate(index);
            index = this.#parent[index] as number;
        }
    }

    /**
     * Box2D v3's tree rotation at node A (children B and C): swaps a child with a grandchild on the other side when the
     * inner node that changes gets a smaller box (the surface area heuristic); A's own box does not change.
     */
    #rotate(a: number): void {
        if ((this.#height[a] as number) < 2) {
            return;
        }

        const b = this.#child1[a] as number;
        const c = this.#child2[a] as number;
        const bLeaf = this.#height[b] === 0;
        const cLeaf = this.#height[c] === 0;
        // the best of the four swaps, against the inner children as they are
        const areaB = bLeaf ? 0 : this.#area(b);
        const areaC = cLeaf ? 0 : this.#area(c);
        let best = areaB + areaC;
        let swap = 0;

        if (!cLeaf) {
            const f = this.#child1[c] as number;
            const g = this.#child2[c] as number;
            // B and F: C becomes (B, G); B and G: C becomes (F, B)
            const costBF = areaB + this.#union(b, g);
            const costBG = areaB + this.#union(b, f);

            if (costBF < best) {
                best = costBF;
                swap = 1;
            }

            if (costBG < best) {
                best = costBG;
                swap = 2;
            }
        }

        if (!bLeaf) {
            const d = this.#child1[b] as number;
            const e = this.#child2[b] as number;
            // C and D: B becomes (C, E); C and E: B becomes (D, C)
            const costCD = areaC + this.#union(c, e);
            const costCE = areaC + this.#union(c, d);

            if (costCD < best) {
                best = costCD;
                swap = 3;
            }

            if (costCE < best) {
                swap = 4;
            }
        }

        if (swap === 0) {
            return;
        }

        this.rotations++;

        if (swap === 1) {
            const f = this.#child1[c] as number;
            this.#child1[a] = f;
            this.#parent[f] = a;
            this.#join(c, b, this.#child2[c] as number);
        } else if (swap === 2) {
            const g = this.#child2[c] as number;
            this.#child1[a] = g;
            this.#parent[g] = a;
            this.#join(c, this.#child1[c] as number, b);
        } else if (swap === 3) {
            const d = this.#child1[b] as number;
            this.#child2[a] = d;
            this.#parent[d] = a;
            this.#join(b, c, this.#child2[b] as number);
        } else {
            const e = this.#child2[b] as number;
            this.#child2[a] = e;
            this.#parent[e] = a;
            this.#join(b, this.#child1[b] as number, c);
        }

        this.#fit(a);
    }
}

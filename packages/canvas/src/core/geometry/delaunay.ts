/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { RectLike } from "./rect";
import { Vec2 } from "./vec";
import type { Vec2Like } from "./vec-like";

/*
 * Delaunay triangulation by sweep-hull (the algorithm of Mapbox's Delaunator, rewritten):
 * points are inserted by distance to a seed triangle; each one is joined to the hull edges it
 * sees, then edges are flipped until every triangle has an empty circumcircle. O(n log n).
 */

const EPSILON = 2 ** -52;
const edgeStack = new Uint32Array(512);

/** > 0, < 0 or 0 depending on the side of [a, b] where c lies. */
function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
    const left = (ay - cy) * (bx - cx);
    const right = (ax - cx) * (by - cy);
    return left - right;
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
    const dx = ax - bx;
    const dy = ay - by;
    return dx * dx + dy * dy;
}

/** True when p is inside the circumcircle of the triangle a, b, c. */
function inCircle(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    px: number,
    py: number,
): boolean {
    const dx = ax - px;
    const dy = ay - py;
    const ex = bx - px;
    const ey = by - py;
    const fx = cx - px;
    const fy = cy - py;
    const ap = dx * dx + dy * dy;
    const bp = ex * ex + ey * ey;
    const cp = fx * fx + fy * fy;
    const det = dx * (ey * cp - bp * fy) - dy * (ex * cp - bp * fx) + ap * (ex * fy - ey * fx);
    return det < 0;
}

/** Offset from a to the circumcenter of a, b, c (NaN or infinite when they are collinear). */
function circumOffset(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
): { x: number; y: number } {
    const dx = bx - ax;
    const dy = by - ay;
    const ex = cx - ax;
    const ey = cy - ay;
    const bl = dx * dx + dy * dy;
    const cl = ex * ex + ey * ey;
    const d = 0.5 / (dx * ey - dy * ex);
    const x = (ey * bl - dy * cl) * d;
    const y = (dx * cl - ex * bl) * d;
    return { x, y };
}

/** Monotonic in the angle of (dx, dy), in [0, 1): cheaper than atan2 for hashing. */
function pseudoAngle(dx: number, dy: number): number {
    const p = dx / (Math.abs(dx) + Math.abs(dy));
    const quadrantAngle = dy > 0 ? 3 - p : 1 + p;
    return quadrantAngle / 4;
}

export class Delaunay {
    /** Flat coordinates: x0, y0, x1, y1… */
    public readonly coords: Float64Array;
    /** Point indices, three per triangle. */
    public readonly triangles: Uint32Array;
    /** For the half-edge `e` (from `triangles[e]` to the next vertex), the opposite one, or -1 on the hull. */
    public readonly halfedges: Int32Array;
    /** Point indices of the convex hull, in order. */
    public readonly hull: Uint32Array;

    #neighborStart: Uint32Array;
    #neighborList: Uint32Array;
    #used: Uint8Array;

    // construction state
    #trianglesLen = 0;
    #hullStart = 0;
    #hullPrev: Uint32Array;
    #hullNext: Uint32Array;
    #hullTri: Uint32Array;
    #hullHash: Int32Array;
    #hashSize: number;
    #cx = 0;
    #cy = 0;
    #tri: Uint32Array;
    #half: Int32Array;

    /** @param coords flat coordinates x0, y0, x1, y1… */
    public constructor(coords: ArrayLike<number>) {
        this.coords = Float64Array.from(coords);
        const n = this.coords.length >> 1;
        const maxTriangles = Math.max(2 * n - 5, 0);

        this.#tri = new Uint32Array(maxTriangles * 3);
        this.#half = new Int32Array(maxTriangles * 3);
        this.#hashSize = Math.max(1, Math.ceil(Math.sqrt(n)));
        this.#hullPrev = new Uint32Array(n);
        this.#hullNext = new Uint32Array(n);
        this.#hullTri = new Uint32Array(n);
        this.#hullHash = new Int32Array(this.#hashSize);

        this.hull = this.#triangulate();
        this.triangles = this.#tri.subarray(0, this.#trianglesLen);
        this.halfedges = this.#half.subarray(0, this.#trianglesLen);

        const { start, list, used } = this.#buildNeighbors();
        this.#neighborStart = start;
        this.#neighborList = list;
        this.#used = used;
    }

    public static from(points: readonly Vec2Like[]): Delaunay {
        const coords = new Float64Array(points.length * 2);

        points.forEach((p, i) => {
            coords[2 * i] = p.x;
            coords[2 * i + 1] = p.y;
        });

        return new Delaunay(coords);
    }

    public get length(): number {
        return this.coords.length >> 1;
    }

    /** Indices of the points joined to point `i` by an edge (empty for a skipped duplicate). */
    public neighbors(i: number): Uint32Array {
        return this.#neighborList.subarray(this.#neighborStart[i], this.#neighborStart[i + 1]);
    }

    /** Index of the point nearest to (x, y), or -1 without points. Walks from `start`. */
    public find(x: number, y: number, start = 0): number {
        const c = this.coords;
        let i = -1;

        if (this.#used[start] === 1) {
            i = start;
        } else if (this.hull.length > 0) {
            i = this.hull[0] as number;
        }

        if (i < 0) {
            return -1;
        }

        let best = distSq(x, y, c[2 * i] as number, c[2 * i + 1] as number);

        for (;;) {
            let next = -1;

            for (const j of this.neighbors(i)) {
                const d = distSq(x, y, c[2 * j] as number, c[2 * j + 1] as number);

                if (d < best) {
                    best = d;
                    next = j;
                }
            }

            if (next < 0) {
                return i;
            }

            i = next;
        }
    }

    /** Voronoi cell of point `i`, clipped to `bounds` (empty for a skipped duplicate). */
    public voronoiCell(i: number, bounds: RectLike): Vec2[] {
        if (this.#used[i] !== 1) {
            return [];
        }

        const c = this.coords;
        const px = c[2 * i] as number;
        const py = c[2 * i + 1] as number;
        const { x, y, width, height } = bounds;
        let cell = [new Vec2(x, y), new Vec2(x + width, y), new Vec2(x + width, y + height), new Vec2(x, y + height)];

        // the cell is the bounds cut by the bisector with every neighbour
        for (const j of this.neighbors(i)) {
            const dx = (c[2 * j] as number) - px;
            const dy = (c[2 * j + 1] as number) - py;
            const limit = (dx * dx + dy * dy) / 2;
            const side = (q: Vec2): number => (q.x - px) * dx + (q.y - py) * dy - limit; // <= 0: keep
            const clipped: Vec2[] = [];

            for (let k = 0; k < cell.length; k++) {
                const a = cell[k] as Vec2;
                const b = cell[(k + 1) % cell.length] as Vec2;
                const sa = side(a);
                const sb = side(b);

                if (sa <= 0) {
                    clipped.push(a);
                }

                if (sa < 0 !== sb < 0 && sa !== 0 && sb !== 0) {
                    const t = sa / (sa - sb);
                    const crossX = a.x + (b.x - a.x) * t;
                    const crossY = a.y + (b.y - a.y) * t;
                    clipped.push(new Vec2(crossX, crossY));
                }
            }

            cell = clipped;

            if (cell.length === 0) {
                break;
            }
        }

        return cell;
    }

    /** Every Voronoi cell, clipped to `bounds`, indexed like the points. */
    public voronoi(bounds: RectLike): Vec2[][] {
        return Array.from({ length: this.length }, (_, i) => this.voronoiCell(i, bounds));
    }

    #triangulate(): Uint32Array {
        const c = this.coords;
        const n = c.length >> 1;
        const X = (i: number): number => c[2 * i] as number;
        const Y = (i: number): number => c[2 * i + 1] as number;
        const ids = new Uint32Array(n);
        const dists = new Float64Array(n);

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        for (let i = 0; i < n; i++) {
            minX = Math.min(minX, X(i));
            minY = Math.min(minY, Y(i));
            maxX = Math.max(maxX, X(i));
            maxY = Math.max(maxY, Y(i));
            ids[i] = i;
        }

        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;

        // seed triangle: the point nearest to the center, its nearest point, then the smallest circumcircle
        let i0 = -1;
        let i1 = -1;
        let i2 = -1;
        let best = Infinity;

        for (let i = 0; i < n; i++) {
            const d = distSq(cx, cy, X(i), Y(i));

            if (d < best) {
                [i0, best] = [i, d];
            }
        }

        best = Infinity;

        for (let i = 0; i < n && i0 >= 0; i++) {
            const d = distSq(X(i0), Y(i0), X(i), Y(i));

            if (i !== i0 && d > 0 && d < best) {
                [i1, best] = [i, d];
            }
        }

        best = Infinity;

        for (let i = 0; i < n && i1 >= 0; i++) {
            if (i === i0 || i === i1) {
                continue;
            }

            const o = circumOffset(X(i0), Y(i0), X(i1), Y(i1), X(i), Y(i));
            const r = o.x * o.x + o.y * o.y;

            if (r < best) {
                [i2, best] = [i, r];
            }
        }

        if (i2 < 0 || best === Infinity) {
            return this.#collinearHull(ids, dists);
        }

        if (orient(X(i0), Y(i0), X(i1), Y(i1), X(i2), Y(i2)) < 0) {
            [i1, i2] = [i2, i1];
        }

        const center = circumOffset(X(i0), Y(i0), X(i1), Y(i1), X(i2), Y(i2));
        this.#cx = X(i0) + center.x;
        this.#cy = Y(i0) + center.y;

        for (let i = 0; i < n; i++) {
            dists[i] = distSq(X(i), Y(i), this.#cx, this.#cy);
        }

        ids.sort((a, b) => (dists[a] as number) - (dists[b] as number));

        const hullPrev = this.#hullPrev;
        const hullNext = this.#hullNext;
        const hullTri = this.#hullTri;
        const hullHash = this.#hullHash;

        this.#hullStart = i0;
        let hullSize = 3;
        hullNext[i0] = hullPrev[i2] = i1;
        hullNext[i1] = hullPrev[i0] = i2;
        hullNext[i2] = hullPrev[i1] = i0;
        hullTri[i0] = 0;
        hullTri[i1] = 1;
        hullTri[i2] = 2;
        hullHash.fill(-1);
        hullHash[this.#hashKey(X(i0), Y(i0))] = i0;
        hullHash[this.#hashKey(X(i1), Y(i1))] = i1;
        hullHash[this.#hashKey(X(i2), Y(i2))] = i2;
        this.#addTriangle(i0, i1, i2, -1, -1, -1);

        let xp = Number.NaN;
        let yp = Number.NaN;

        for (let k = 0; k < n; k++) {
            const i = ids[k] as number;
            const x = X(i);
            const y = Y(i);

            // skip near-duplicates (they are sorted next to each other) and the seed
            if (Math.abs(x - xp) <= EPSILON && Math.abs(y - yp) <= EPSILON) {
                continue;
            }

            xp = x;
            yp = y;

            if (i === i0 || i === i1 || i === i2) {
                continue;
            }

            // find a hull edge visible from the point, through the angular hash
            let start = 0;

            for (let j = 0, key = this.#hashKey(x, y); j < this.#hashSize; j++) {
                start = hullHash[(key + j) % this.#hashSize] as number;

                if (start !== -1 && start !== hullNext[start]) {
                    break;
                }
            }

            start = hullPrev[start] as number;

            let e = start;
            let q = hullNext[e] as number;

            while (orient(x, y, X(e), Y(e), X(q), Y(q)) >= 0) {
                e = q;

                if (e === start) {
                    e = -1;
                    break;
                }

                q = hullNext[e] as number;
            }

            if (e === -1) {
                continue; // a near-duplicate
            }

            // first triangle from the point, then flips
            let t = this.#addTriangle(e, i, hullNext[e] as number, -1, -1, hullTri[e] as number);
            hullTri[i] = this.#legalize(t + 2);
            hullTri[e] = t;
            hullSize++;

            // walk forward along the hull
            let m = hullNext[e] as number;
            q = hullNext[m] as number;

            while (orient(x, y, X(m), Y(m), X(q), Y(q)) < 0) {
                t = this.#addTriangle(m, i, q, hullTri[i] as number, -1, hullTri[m] as number);
                hullTri[i] = this.#legalize(t + 2);
                hullNext[m] = m; // removed from the hull
                hullSize--;
                m = q;
                q = hullNext[m] as number;
            }

            // walk backward from the other side
            if (e === start) {
                q = hullPrev[e] as number;

                while (orient(x, y, X(q), Y(q), X(e), Y(e)) < 0) {
                    t = this.#addTriangle(q, i, e, -1, hullTri[e] as number, hullTri[q] as number);
                    this.#legalize(t + 2);
                    hullTri[q] = t;
                    hullNext[e] = e;
                    hullSize--;
                    e = q;
                    q = hullPrev[e] as number;
                }
            }

            this.#hullStart = hullPrev[i] = e;
            hullNext[e] = hullPrev[m] = i;
            hullNext[i] = m;
            hullHash[this.#hashKey(x, y)] = i;
            hullHash[this.#hashKey(X(e), Y(e))] = e;
        }

        const hull = new Uint32Array(hullSize);

        for (let k = 0, e = this.#hullStart; k < hullSize; k++) {
            hull[k] = e;
            e = hullNext[e] as number;
        }

        return hull;
    }

    /** All points on a line (or fewer than 3): no triangle, the hull is the sorted distinct points. */
    #collinearHull(ids: Uint32Array, dists: Float64Array): Uint32Array {
        const c = this.coords;
        const n = ids.length;

        for (let i = 0; i < n; i++) {
            dists[i] = (c[2 * i] as number) - (c[0] as number) || (c[2 * i + 1] as number) - (c[1] as number);
        }

        ids.sort((a, b) => (dists[a] as number) - (dists[b] as number));
        const hull: number[] = [];
        let d0 = -Infinity;

        for (const id of ids) {
            const d = dists[id] as number;

            if (d > d0) {
                hull.push(id);
                d0 = d;
            }
        }

        return Uint32Array.from(hull);
    }

    #hashKey(x: number, y: number): number {
        const angle = pseudoAngle(x - this.#cx, y - this.#cy);
        const key = Math.floor(angle * this.#hashSize) % this.#hashSize;
        const safeKey = Number.isNaN(key) ? 0 : key;
        return safeKey;
    }

    #link(a: number, b: number): void {
        this.#half[a] = b;

        if (b !== -1) {
            this.#half[b] = a;
        }
    }

    #addTriangle(i0: number, i1: number, i2: number, a: number, b: number, c: number): number {
        const t = this.#trianglesLen;
        this.#tri[t] = i0;
        this.#tri[t + 1] = i1;
        this.#tri[t + 2] = i2;
        this.#link(t, a);
        this.#link(t + 1, b);
        this.#link(t + 2, c);
        this.#trianglesLen += 3;
        return t;
    }

    /**
     * Flips the edge `a` and the ones it uncovers until the Delaunay condition holds:
     *
     *           pl                    pl
     *          /||\                  /  \
     *       al/ || \bl            al/    \a
     *        /  ||  \              /      \
     *       /  a||b  \    flip    /___ar___\
     *     p0\   ||   /p1   =>   p0\---bl---/p1
     *        \  ||  /              \      /
     *       ar\ || /br             b\    /br
     *          \||/                  \  /
     *           pr                    pr
     */
    #legalize(edge: number): number {
        const tri = this.#tri;
        const half = this.#half;
        const c = this.coords;
        let a = edge;
        let i = 0;
        let ar = 0;

        for (;;) {
            const b = half[a] as number;
            const a0 = a - (a % 3);
            ar = a0 + ((a + 2) % 3);

            if (b === -1) {
                if (i === 0) {
                    break;
                }

                a = edgeStack[--i] as number;
                continue;
            }

            const b0 = b - (b % 3);
            const al = a0 + ((a + 1) % 3);
            const bl = b0 + ((b + 2) % 3);
            const p0 = tri[ar] as number;
            const pr = tri[a] as number;
            const pl = tri[al] as number;
            const p1 = tri[bl] as number;

            const illegal = inCircle(
                c[2 * p0] as number,
                c[2 * p0 + 1] as number,
                c[2 * pr] as number,
                c[2 * pr + 1] as number,
                c[2 * pl] as number,
                c[2 * pl + 1] as number,
                c[2 * p1] as number,
                c[2 * p1 + 1] as number,
            );

            if (illegal) {
                tri[a] = p1;
                tri[b] = p0;
                const hbl = half[bl] as number;

                // the flipped edge was on the hull's other side: fix its reference
                if (hbl === -1) {
                    let e = this.#hullStart;

                    do {
                        if (this.#hullTri[e] === bl) {
                            this.#hullTri[e] = a;
                            break;
                        }

                        e = this.#hullPrev[e] as number;
                    } while (e !== this.#hullStart);
                }

                this.#link(a, hbl);
                this.#link(b, half[ar] as number);
                this.#link(ar, bl);

                const br = b0 + ((b + 1) % 3);

                if (i < edgeStack.length) {
                    edgeStack[i++] = br; // only degenerate input can fill it
                }
            } else {
                if (i === 0) {
                    break;
                }

                a = edgeStack[--i] as number;
            }
        }

        return ar;
    }

    #buildNeighbors(): { start: Uint32Array; list: Uint32Array; used: Uint8Array } {
        const n = this.length;
        const tri = this.triangles;
        const half = this.halfedges;
        const used = new Uint8Array(n);
        const counts = new Uint32Array(n + 1);
        const pairs: number[] = [];

        const addEdge = (a: number, b: number): void => {
            pairs.push(a, b);
            counts[a] = (counts[a] as number) + 1;
        };

        for (let e = 0; e < tri.length; e++) {
            const a = tri[e] as number;
            const b = tri[e - (e % 3) + ((e + 1) % 3)] as number;
            used[a] = 1;
            addEdge(a, b);

            if (half[e] === -1) {
                addEdge(b, a); // hull edges are seen once
            }
        }

        if (tri.length === 0) {
            // collinear: a chain
            for (let k = 0; k < this.hull.length; k++) {
                const a = this.hull[k] as number;
                used[a] = 1;

                if (k > 0) {
                    addEdge(a, this.hull[k - 1] as number);
                }

                if (k < this.hull.length - 1) {
                    addEdge(a, this.hull[k + 1] as number);
                }
            }
        }

        const start = new Uint32Array(n + 1);

        for (let i = 0; i < n; i++) {
            start[i + 1] = (start[i] as number) + (counts[i] as number);
        }

        const fill = start.slice(0, n);
        const list = new Uint32Array(pairs.length / 2);

        for (let k = 0; k < pairs.length; k += 2) {
            const a = pairs[k] as number;
            list[fill[a] as number] = pairs[k + 1] as number;
            fill[a] = (fill[a] as number) + 1;
        }

        return { start, list, used };
    }
}

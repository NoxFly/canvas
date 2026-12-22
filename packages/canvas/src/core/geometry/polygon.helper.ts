/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Vec2 } from "./vec";
import type { Vec2Like } from "./vec-like";

/** Even-odd rule: true when `p` is inside `polygon` (its vertices in order, open or closed). */
export function pointInPolygon(p: Vec2Like, polygon: readonly Vec2Like[]): boolean {
    let inside = false;

    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i] as Vec2Like;
        const b = polygon[j] as Vec2Like;

        if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
            inside = !inside;
        }
    }

    return inside;
}

/** Signed area (shoelace): positive when the vertices turn from +X towards +Y. */
export function polygonArea(polygon: readonly Vec2Like[]): number {
    let sum = 0;

    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[j] as Vec2Like;
        const b = polygon[i] as Vec2Like;
        sum += a.x * b.y - b.x * a.y;
    }

    return sum / 2;
}

/** Centroid (center of mass) of a simple polygon; the mean of the vertices when its area is 0. */
export function polygonCentroid(polygon: readonly Vec2Like[]): Vec2 {
    let cx = 0;
    let cy = 0;
    let twiceArea = 0;

    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[j] as Vec2Like;
        const b = polygon[i] as Vec2Like;
        const f = a.x * b.y - b.x * a.y;
        cx += (a.x + b.x) * f;
        cy += (a.y + b.y) * f;
        twiceArea += f;
    }

    if (twiceArea === 0) {
        const n = Math.max(polygon.length, 1);
        const meanX = polygon.reduce((s, p) => s + p.x, 0) / n;
        const meanY = polygon.reduce((s, p) => s + p.y, 0) / n;
        return new Vec2(meanX, meanY);
    }

    const sixTimesArea = 3 * twiceArea;
    return new Vec2(cx / sixTimesArea, cy / sixTimesArea);
}

/**
 * Convex hull (Andrew's monotone chain, O(n log n)): the points of `points` on the hull,
 * from +X towards +Y (positive area), without collinear points.
 */
export function convexHull<T extends Vec2Like>(points: readonly T[]): T[] {
    const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);

    if (sorted.length < 3) {
        return sorted;
    }

    const turn = (o: Vec2Like, a: Vec2Like, b: Vec2Like): number =>
        (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

    const half = (list: T[]): T[] => {
        const chain: T[] = [];

        for (const p of list) {
            while (chain.length >= 2 && turn(chain[chain.length - 2] as T, chain[chain.length - 1] as T, p) <= 0) {
                chain.pop();
            }

            chain.push(p);
        }

        chain.pop(); // the last point starts the other half
        return chain;
    };

    const lower = half(sorted);
    const upper = half(sorted.reverse());
    return [...lower, ...upper];
}

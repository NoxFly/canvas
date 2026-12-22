/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2 } from "../core/geometry/vec2";
import type { SearchSpace } from "./search-space";

/**
 * "String pulling" on a grid: from each kept point, goes straight to the farthest point of the path that a segment
 * reaches without crossing a blocked cell, a cell with too little room for `radius`, or a cell dearer than the
 * dearest one of the stretch it replaces (a straight line over mud is not shorter than the road around it).
 * `points[i]` lies in the cell `cells[i]`. A space without `segmentCost` (a graph) keeps its path as it is.
 * @internal
 */
export function smoothPath(space: SearchSpace, points: Vec2[], cells: Int32Array, radius: number): Vec2[] {
    const count = points.length;

    if (!space.segmentCost || count < 3 || cells.length !== count) {
        return points;
    }

    const costOf = (i: number): number => space.nodeCost?.(cells[i] as number) ?? 1;
    const kept: Vec2[] = [points[0] as Vec2];
    let anchor = 0;
    let highest = Math.max(costOf(0), costOf(1));
    let k = 2;

    while (k < count) {
        const withNext = Math.max(highest, costOf(k));
        const a = points[anchor] as Vec2;
        const b = points[k] as Vec2;
        const crossing = space.segmentCost?.(a.x, a.y, b.x, b.y, radius) ?? Number.POSITIVE_INFINITY;

        if (crossing <= withNext) {
            highest = withNext;
            k++;
            continue;
        }

        // the straight line cannot reach k: the point before it is kept, and the pulling starts again from there
        anchor = k - 1;
        kept.push(points[anchor] as Vec2);
        highest = Math.max(costOf(anchor), costOf(k));
        k = anchor + 2;
    }

    kept.push(points[count - 1] as Vec2);
    return kept;
}

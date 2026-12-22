/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { arcToCenter, type PathCommand, parseSvgPath } from "../core/geometry/svg-path";

/** Builds a native `Path2D` from normalized path commands. */
export function commandsToPath2D(commands: readonly PathCommand[]): Path2D {
    const p = new Path2D();
    let x = 0;
    let y = 0;
    let startX = 0;
    let startY = 0;

    for (const c of commands) {
        switch (c.type) {
            case "M":
                p.moveTo(c.x, c.y);
                startX = c.x;
                startY = c.y;
                break;
            case "L":
                p.lineTo(c.x, c.y);
                break;
            case "C":
                p.bezierCurveTo(c.x1, c.y1, c.x2, c.y2, c.x, c.y);
                break;
            case "Q":
                p.quadraticCurveTo(c.x1, c.y1, c.x, c.y);
                break;
            case "A": {
                const a = arcToCenter(x, y, c);
                const endAngle = a.startAngle + a.deltaAngle;
                const anticlockwise = a.deltaAngle < 0;
                p.ellipse(a.cx, a.cy, a.rx, a.ry, a.phi, a.startAngle, endAngle, anticlockwise);
                break;
            }
            case "Z":
                p.closePath();
                x = startX;
                y = startY;
                continue;
        }

        x = c.x;
        y = c.y;
    }

    return p;
}

const PATH_CACHE_LIMIT = 256;
const pathCache = new Map<string, Path2D>();

/** The `Path2D` of an SVG `d` string, parsed once then cached (the least recently used go first). */
export function svgPath2D(d: string): Path2D {
    let p = pathCache.get(d);

    if (p) {
        pathCache.delete(d); // refresh its rank
    } else {
        p = commandsToPath2D(parseSvgPath(d));

        if (pathCache.size >= PATH_CACHE_LIMIT) {
            const leastRecent = pathCache.keys().next().value as string;
            pathCache.delete(leastRecent);
        }
    }

    pathCache.set(d, p);
    return p;
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Rect } from "../core/geometry/rect";
import type { Graphics } from "../render/graphics";
import { type Paint, toCanvasStyle } from "../render/paint";
import { type Shape, ShapeKind, type Transform } from "./builtins";
import type { Columns } from "./component";
import type { Entity } from "./entity";
import type { Query } from "./query";

const TAU: number = Math.PI * 2;
/** Room for the entity order in a sort key: layer × SLOTS + order. */
const SLOTS = 2 ** 22;

/**
 * Draws the shapes of a world: culled, sorted by layer, interpolated, and batched (one path, one
 * fill, one stroke for consecutive entities with the same style). In a batch, strokes go over all
 * the fills. @internal
 */
export class ShapeRenderer {
    #order = new Uint32Array(0);
    #xs = new Float64Array(0);
    #ys = new Float64Array(0);
    #angles = new Float64Array(0);
    #keys = new Float64Array(0);

    public render(
        g: Graphics,
        query: Query,
        t: Columns<typeof Transform.schema>,
        s: Columns<typeof Shape.schema>,
        alpha: number,
        bounds: Rect | null,
        isAlive: (index: number) => boolean,
        entityOf: (index: number) => Entity,
    ): void {
        // entities added while drawing (by a custom draw) wait for the next frame
        const count = query.count;
        this.#reserve(count);
        const order = this.#order;
        const xs = this.#xs;
        const ys = this.#ys;
        const angles = this.#angles;
        const list = query.entities;
        const minX = bounds?.x ?? 0;
        const minY = bounds?.y ?? 0;
        const maxX = bounds ? bounds.x + bounds.width : 0;
        const maxY = bounds ? bounds.y + bounds.height : 0;

        let n = 0;
        let layered = false;
        let firstLayer = 0;

        for (let i = 0; i < count; i++) {
            const e = list[i] as number;

            if (!s.visible[e] || !isAlive(e)) {
                continue;
            }

            const px = t.prevX[e] as number;
            const py = t.prevY[e] as number;
            const pr = t.prevRotation[e] as number;
            const x = px + ((t.x[e] as number) - px) * alpha;
            const y = py + ((t.y[e] as number) - py) * alpha;

            if (bounds && !s.draw[e]) {
                const halfStroke = s.stroke[e] === undefined ? 0 : (s.lineWidth[e] as number) / 2;
                const r = (s.radius[e] as number) + halfStroke;

                if (x + r < minX || x - r > maxX || y + r < minY || y - r > maxY) {
                    continue;
                }
            }

            const layer = s.layer[e] as number;

            if (n === 0) {
                firstLayer = layer;
            } else if (layer !== firstLayer) {
                layered = true;
            }

            order[n] = e;
            xs[n] = x;
            ys[n] = y;
            angles[n] = pr + ((t.rotation[e] as number) - pr) * alpha;
            n++;
        }

        // sort by layer, stable: the key holds the layer, then the position in the list
        const keys = this.#keys;

        if (layered) {
            for (let k = 0; k < n; k++) {
                const layer = s.layer[order[k] as number] as number;
                // + 32768 makes the i16 layers positive, so that the keys sort as numbers
                keys[k] = (layer + 32768) * SLOTS + k;
            }

            keys.subarray(0, n).sort();
        } else {
            for (let k = 0; k < n; k++) {
                keys[k] = k;
            }
        }

        const ctx = g.context;
        const baseAlpha = ctx.globalAlpha;
        let open = false;
        let fill: Paint | undefined;
        let stroke: Paint | undefined;
        let lineWidth = 1;
        let opacity = 1;

        const flush = (): void => {
            if (!open) {
                return;
            }

            open = false;
            ctx.globalAlpha = baseAlpha * opacity;

            if (fill !== undefined) {
                ctx.fillStyle = toCanvasStyle(fill);
                ctx.fill();
            }

            if (stroke !== undefined) {
                ctx.lineWidth = lineWidth;
                ctx.strokeStyle = toCanvasStyle(stroke);
                ctx.stroke();
            }
        };

        for (let k = 0; k < n; k++) {
            const at = (keys[k] as number) % SLOTS;
            const e = order[at] as number;
            const x = xs[at] as number;
            const y = ys[at] as number;
            const angle = angles[at] as number;
            const kind = s.kind[e] as number;
            const f = s.fill[e];
            const st = s.stroke[e];

            if (kind !== ShapeKind.None && (f !== undefined || st !== undefined)) {
                const w = s.lineWidth[e] as number;
                const a = s.alpha[e] as number;

                if (open && (f !== fill || st !== stroke || a !== opacity || (st !== undefined && w !== lineWidth))) {
                    flush();
                }

                if (!open) {
                    open = true;
                    fill = f;
                    stroke = st;
                    lineWidth = w;
                    opacity = a;
                    ctx.beginPath();
                }

                if (kind === ShapeKind.Circle) {
                    const r = s.radius[e] as number;
                    ctx.moveTo(x + r, y);
                    ctx.arc(x, y, r, 0, TAU);
                } else if (kind === ShapeKind.Rect) {
                    const hw = (s.width[e] as number) / 2;
                    const hh = (s.height[e] as number) / 2;

                    if (angle === 0) {
                        ctx.rect(x - hw, y - hh, hw * 2, hh * 2);
                    } else {
                        const c = Math.cos(angle);
                        const sn = Math.sin(angle);
                        // corners in the entity's space, rotated then moved to its position
                        const bottomLeftX = x + -hw * c - -hh * sn;
                        const bottomLeftY = y + -hw * sn + -hh * c;
                        const bottomRightX = x + hw * c - -hh * sn;
                        const bottomRightY = y + hw * sn + -hh * c;
                        const topRightX = x + hw * c - hh * sn;
                        const topRightY = y + hw * sn + hh * c;
                        const topLeftX = x + -hw * c - hh * sn;
                        const topLeftY = y + -hw * sn + hh * c;
                        ctx.moveTo(bottomLeftX, bottomLeftY);
                        ctx.lineTo(bottomRightX, bottomRightY);
                        ctx.lineTo(topRightX, topRightY);
                        ctx.lineTo(topLeftX, topLeftY);
                        ctx.closePath();
                    }
                } else if (kind === ShapeKind.Polygon) {
                    const points = s.points[e];

                    if (points && points.length >= 4) {
                        const c = Math.cos(angle);
                        const sn = Math.sin(angle);

                        for (let p = 0; p < points.length; p += 2) {
                            const px = points[p] as number;
                            const py = points[p + 1] as number;
                            const wx = x + px * c - py * sn;
                            const wy = y + px * sn + py * c;

                            if (p === 0) {
                                ctx.moveTo(wx, wy);
                            } else {
                                ctx.lineTo(wx, wy);
                            }
                        }

                        ctx.closePath();
                    }
                }
            }

            const draw = s.draw[e];

            if (draw) {
                flush();
                const depth = g.stackDepth;
                g.push().translate(x, y).rotate(angle);
                ctx.globalAlpha = baseAlpha * (s.alpha[e] as number);

                try {
                    draw(g, entityOf(e), alpha);
                } finally {
                    g.popTo(depth);
                }
            }
        }

        flush();
        ctx.globalAlpha = baseAlpha;
    }

    #reserve(count: number): void {
        if (this.#order.length >= count) {
            return;
        }

        const nextPowerOfTwo = 2 ** Math.ceil(Math.log2(count));
        const size = Math.max(64, nextPowerOfTwo);
        this.#order = new Uint32Array(size);
        this.#xs = new Float64Array(size);
        this.#ys = new Float64Array(size);
        this.#angles = new Float64Array(size);
        this.#keys = new Float64Array(size);
    }
}

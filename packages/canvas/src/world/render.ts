/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Rect } from "../core/geometry/rect";
import type { Graphics } from "../render/graphics";
import { ShapeKind, type ShapeRun } from "../render/renderer";
import type { Shape, Transform } from "./builtins";
import type { Columns } from "./component";
import type { Entity } from "./entity";
import type { Query } from "./query";

/** Room for the entity order in a sort key: layer × SLOTS + order. */
const SLOTS = 2 ** 22;

/** A {@link ShapeRun} that the renderer refills for each series of shapes. */
type MutableShapeRun = { -readonly [K in keyof ShapeRun]: ShapeRun[K] };

/**
 * Prepares the shapes of a world for the renderer: culled, sorted by layer and interpolated. The
 * renderer then draws them in series (the 2D one batches the consecutive entities with the same
 * style); the custom `draw` of an entity ends a series. @internal
 */
export class ShapeRenderer {
    #order = new Uint32Array(0);
    #xs = new Float64Array(0);
    #ys = new Float64Array(0);
    #angles = new Float64Array(0);
    #keys = new Float64Array(0);
    /** The same, in drawing order: only filled when the layers sort the entities. */
    #sortedOrder = new Uint32Array(0);
    #sortedXs = new Float64Array(0);
    #sortedYs = new Float64Array(0);
    #sortedAngles = new Float64Array(0);

    public render(
        g: Graphics,
        query: Query,
        t: Columns<typeof Transform.schema>,
        s: Columns<typeof Shape.schema>,
        alpha: number,
        bounds: Rect | null,
        isAlive: (index: number) => boolean,
        entityOf: (index: number) => Entity,
        drawSprite: (g: Graphics, index: number) => void,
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

            // an entity with a custom drawing is never culled: it may draw outside its radius (a sprite stays inside)
            if (bounds && (!s.draw[e] || s.kind[e] === ShapeKind.Sprite)) {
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

        let entities = order;
        let drawXs = xs;
        let drawYs = ys;
        let drawAngles = angles;

        // sort by layer, stable: the key holds the layer, then the position in the list
        if (layered) {
            const keys = this.#keys;

            for (let k = 0; k < n; k++) {
                const layer = s.layer[order[k] as number] as number;
                // + 32768 makes the i16 layers positive, so that the keys sort as numbers
                keys[k] = (layer + 32768) * SLOTS + k;
            }

            keys.subarray(0, n).sort();
            this.#reserveSorted();
            entities = this.#sortedOrder;
            drawXs = this.#sortedXs;
            drawYs = this.#sortedYs;
            drawAngles = this.#sortedAngles;

            for (let k = 0; k < n; k++) {
                const at = (keys[k] as number) % SLOTS;
                entities[k] = order[at] as number;
                drawXs[k] = xs[at] as number;
                drawYs[k] = ys[at] as number;
                drawAngles[k] = angles[at] as number;
            }
        }

        const renderer = g.renderer;
        const baseAlpha = renderer.alpha;
        const run: MutableShapeRun = {
            entities,
            xs: drawXs,
            ys: drawYs,
            angles: drawAngles,
            start: 0,
            end: 0,
            baseAlpha,
            shapes: s,
        };
        let start = 0;

        for (let k = 0; k < n; k++) {
            const e = entities[k] as number;
            const draw = s.draw[e];
            const sprite = s.kind[e] === ShapeKind.Sprite;

            if (!draw && !sprite) {
                continue;
            }

            // the shape of an entity goes before its custom drawing
            run.start = start;
            run.end = k + 1;
            renderer.shapes(run);
            start = k + 1;

            const depth = g.stackDepth;
            g.push()
                .translate(drawXs[k] as number, drawYs[k] as number)
                .rotate(drawAngles[k] as number);
            renderer.setAlpha(baseAlpha * (s.alpha[e] as number));

            try {
                if (sprite) {
                    drawSprite(g, e);
                }

                draw?.(g, entityOf(e), alpha);
            } finally {
                g.popTo(depth);
            }
        }

        if (start < n) {
            run.start = start;
            run.end = n;
            renderer.shapes(run);
        }

        renderer.setAlpha(baseAlpha);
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

    #reserveSorted(): void {
        const size = this.#order.length;

        if (this.#sortedOrder.length >= size) {
            return;
        }

        this.#sortedOrder = new Uint32Array(size);
        this.#sortedXs = new Float64Array(size);
        this.#sortedYs = new Float64Array(size);
        this.#sortedAngles = new Float64Array(size);
    }
}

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
import type { Parent, Scale } from "./hierarchy";
import type { Query } from "./query";

/** Room for the entity order in a sort key: layer × SLOTS + order. */
const SLOTS = 2 ** 22;

/** A {@link ShapeRun} that the renderer refills for each series of shapes. */
type MutableShapeRun = { -readonly [K in keyof ShapeRun]: ShapeRun[K] };

/**
 * What the renderer reads to order the actors (an entity and its descendants, drawn as a block) and to draw
 * the scaled entities: the columns, and which entities have the component. @internal
 */
export interface HierarchyView {
    readonly parent: Columns<typeof Parent.schema>;
    readonly hasParent: Uint8Array;
    readonly scale: Columns<typeof Scale.schema>;
    readonly hasScale: Uint8Array;
    readonly hasShape: Uint8Array;
}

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
    /** Actors: the position of the first drawn member of a group, by root entity (-1: none yet). */
    #first = new Int32Array(0);
    #perm = new Uint32Array(0);
    /** One shape drawn alone, at the origin of a transformed space. */
    readonly #soloEntity = new Uint32Array(1);
    readonly #soloZero = new Float64Array(1);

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
        hier: HierarchyView | null = null,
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
        let grouped = false;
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
                let r = (s.radius[e] as number) + halfStroke;

                if (hier?.hasParent[e]) {
                    r += Math.abs(s.pivotX[e] as number) + Math.abs(s.pivotY[e] as number);
                }

                if (hier?.hasScale[e]) {
                    r *= Math.max(Math.abs(hier.scale.x[e] as number), Math.abs(hier.scale.y[e] as number));
                }

                if (x + r < minX || x - r > maxX || y + r < minY || y - r > maxY) {
                    continue;
                }
            }

            const layer = s.layer[e] as number;

            if (hier?.hasParent[e]) {
                grouped = true;
            }

            if (n === 0) {
                firstLayer = layer;
            } else if (layer !== firstLayer) {
                layered = true;
            }

            const angle = pr + ((t.rotation[e] as number) - pr) * alpha;
            let shiftedX = x;
            let shiftedY = y;

            // the content of a part is shifted by its pivot, unless it is drawn one by one (shifted then)
            if (
                hier?.hasParent[e]
                && !s.draw[e]
                && s.kind[e] !== ShapeKind.Sprite
                && (hier.scale.x[e] as number) === 1
                && (hier.scale.y[e] as number) === 1
            ) {
                const ox = s.pivotX[e] as number;
                const oy = s.pivotY[e] as number;
                const cos = Math.cos(angle);
                const sin = Math.sin(angle);
                shiftedX -= ox * cos - oy * sin;
                shiftedY -= ox * sin + oy * cos;
            }

            order[n] = e;
            xs[n] = shiftedX;
            ys[n] = shiftedY;
            angles[n] = angle;
            n++;
        }

        let entities = order;
        let drawXs = xs;
        let drawYs = ys;
        let drawAngles = angles;

        if (grouped && hier) {
            // actors: the members of a group stay together, at the layer of their root
            this.#reserveSorted();
            this.#sortGroups(n, s, hier);
            entities = this.#sortedOrder;
            drawXs = this.#sortedXs;
            drawYs = this.#sortedYs;
            drawAngles = this.#sortedAngles;

            for (let k = 0; k < n; k++) {
                const at = this.#perm[k] as number;
                entities[k] = order[at] as number;
                drawXs[k] = xs[at] as number;
                drawYs[k] = ys[at] as number;
                drawAngles[k] = angles[at] as number;
            }
        } else if (layered) {
            // sort by layer, stable: the key holds the layer, then the position in the list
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
            const sx = hier?.hasScale[e] ? (hier.scale.x[e] as number) : 1;
            const sy = hier?.hasScale[e] ? (hier.scale.y[e] as number) : 1;
            const scaled = sx !== 1 || sy !== 1;

            if (!draw && !sprite && !scaled) {
                continue;
            }

            // the shape of an entity goes before its custom drawing (a scaled one is drawn in its own space)
            run.start = start;
            run.end = scaled ? k : k + 1;
            renderer.shapes(run);
            start = k + 1;

            const depth = g.stackDepth;
            g.push()
                .translate(drawXs[k] as number, drawYs[k] as number)
                .rotate(drawAngles[k] as number);

            if (scaled) {
                g.scale(sx, sy);
            }

            if (hier?.hasParent[e] && (s.draw[e] || sprite || scaled)) {
                g.translate(-(s.pivotX[e] as number), -(s.pivotY[e] as number));
            }

            if (scaled) {
                this.#soloEntity[0] = e;
                renderer.shapes({
                    entities: this.#soloEntity,
                    xs: this.#soloZero,
                    ys: this.#soloZero,
                    angles: this.#soloZero,
                    start: 0,
                    end: 1,
                    baseAlpha,
                    shapes: s,
                });
            }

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

    /**
     * Orders the drawn entities into `#perm`: by the layer of their root, then by where the group first appears in
     * the list (so that an actor is not mixed with the entities of the same layer), then by their own layer inside
     * the group, then by position.
     */
    #sortGroups(n: number, s: Columns<typeof Shape.schema>, hier: HierarchyView): void {
        const order = this.#order;
        const capacity = hier.hasParent.length;

        if (this.#first.length < capacity) {
            this.#first = new Int32Array(capacity).fill(-1);
        }

        if (this.#perm.length < n) {
            this.#perm = new Uint32Array(this.#order.length);
        }

        const first = this.#first;
        const roots = hier.parent.root;
        const parts = hier.parent.layer;
        const perm = this.#perm;

        for (let k = 0; k < n; k++) {
            const e = order[k] as number;
            const root = hier.hasParent[e] ? (roots[e] as number) : e;

            if (first[root] === -1) {
                first[root] = k;
            }

            perm[k] = k;
        }

        const rootOf = (e: number): number => (hier.hasParent[e] ? (roots[e] as number) : e);
        const layerOf = (root: number): number => (hier.hasShape[root] ? (s.layer[root] as number) : 0);

        perm.subarray(0, n).sort((a: number, b: number): number => {
            const ea = order[a] as number;
            const eb = order[b] as number;
            const ra = rootOf(ea);
            const rb = rootOf(eb);
            const byLayer = layerOf(ra) - layerOf(rb);

            if (byLayer !== 0) {
                return byLayer;
            }

            const byGroup = (first[ra] as number) - (first[rb] as number);

            if (byGroup !== 0) {
                return byGroup;
            }

            const byPart =
                (hier.hasParent[ea] ? (parts[ea] as number) : 0) - (hier.hasParent[eb] ? (parts[eb] as number) : 0);
            return byPart !== 0 ? byPart : a - b;
        });

        for (let k = 0; k < n; k++) {
            first[rootOf(order[k] as number)] = -1;
        }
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

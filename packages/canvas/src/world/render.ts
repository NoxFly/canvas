/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Rect } from "../core/geometry/rect";
import { type BlendMode, type FilterInput, filterChain, type LayerBounds, type LayerOptions } from "../render/filter";
import type { Graphics } from "../render/graphics";
import { ShapeKind, type ShapeRun } from "../render/renderer";
import type { Shape, Transform } from "./builtins";
import type { Columns } from "./component";
import type { Composite } from "./composite";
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

/** What the renderer reads of the entities with a `Composite`: `null` when there are none. @internal */
export interface CompositeView {
    readonly columns: Columns<typeof Composite.schema>;
    readonly has: Uint8Array;
    hasChildren(index: number): boolean;
}

/**
 * The settings of the `Composite` entities met from a layer (or the world) down to an entity, that are not drawn
 * through a layer of their own: their color filters, the last blend mode, the opacity of an entity without children.
 */
interface Settings {
    readonly filters: FilterInput[];
    blend: BlendMode | undefined;
    opacity: number;
    /** The frame these settings were computed for. */
    frame: number;
}

/** An entity drawn through a layer, with its children: a filter that reads its neighbours, a group. */
interface Group {
    filter: FilterInput | undefined;
    blend: BlendMode | undefined;
    opacity: number;
    /** The settings of the entities above it in the same layer: they apply to the layer as it is put down. */
    readonly outer: Settings;
    frame: number;
}

function newSettings(): Settings {
    return { filters: [], blend: undefined, opacity: 1, frame: -1 };
}

function sameFilters(a: readonly FilterInput[], b: readonly FilterInput[]): boolean {
    return a.length === b.length && a.every((filter: FilterInput, i: number): boolean => filter === b[i]);
}

function sameSettings(a: Settings | null, b: Settings | null): boolean {
    if (a === b) {
        return true;
    }

    if (a === null || b === null) {
        return false;
    }

    return a.blend === b.blend && a.opacity === b.opacity && sameFilters(a.filters, b.filters);
}

/** The entities of two groups that follow one another share a layer when they are set alike. */
function sameGroup(a: Group | null, b: Group): boolean {
    if (a === b) {
        return true;
    }

    return (
        a !== null
        && a.filter === b.filter
        && a.blend === b.blend
        && a.opacity === b.opacity
        && sameSettings(a.outer, b.outer)
    );
}

/** Whether settings change something: no filter, no blend mode, opaque. */
function isPlain(settings: Settings): boolean {
    return settings.filters.length === 0 && settings.blend === undefined && settings.opacity === 1;
}

/**
 * Prepares the shapes of a world for the renderer: culled, sorted by layer and interpolated. The
 * renderer then draws them in series (the 2D one batches the consecutive entities with the same
 * style); the custom `draw` of an entity ends a series. The entities with a `Composite` are drawn with their
 * filters, blend mode and opacity, through layers when they need some.
 * @internal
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

    /** What `render()` was given, read by the drawing of a range. */
    #run: MutableShapeRun | null = null;
    #shapes: Columns<typeof Shape.schema> | null = null;
    #hier: HierarchyView | null = null;
    #alpha = 1;
    #entityOf: ((index: number) => Entity) | null = null;
    #drawSprite: ((g: Graphics, index: number) => void) | null = null;

    // ── Composite ────────────────────────────────────────────────────────
    /** Counts the frames drawn with a `Composite`: what was computed for an entity is good for one of them. */
    #frame = 0;
    /** By position: where its groups start in `#groupList`, and how many it has. */
    #groupStart = new Int32Array(0);
    #groupCount = new Int32Array(0);
    readonly #groupList: Group[] = [];
    /** By position: the settings it is drawn with in its innermost group, or `null`. */
    readonly #settingsAt: (Settings | null)[] = [];
    /** By slot: the group of an entity, and the settings of the entities down to it (kept from frame to frame). */
    readonly #groups: (Group | undefined)[] = [];
    readonly #settings: (Settings | undefined)[] = [];
    /** Actors with sub-blocks: by position, the blocks that hold the entity, from the actor down, in `#paths`. */
    readonly #paths: number[] = [];
    #pathStart = new Int32Array(0);
    #pathLength = new Int32Array(0);
    /** The ancestors of an entity, itself first. */
    readonly #chain: number[] = [];
    readonly #scratch: Settings = newSettings();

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
        composite: CompositeView | null = null,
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
                const r = this.#radiusOf(e, s, hier);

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
            this.#sortGroups(n, s, hier, composite);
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
        this.#run ??= {
            entities,
            xs: drawXs,
            ys: drawYs,
            angles: drawAngles,
            start: 0,
            end: 0,
            baseAlpha,
            shapes: s,
        };
        const run = this.#run;
        run.entities = entities;
        run.xs = drawXs;
        run.ys = drawYs;
        run.angles = drawAngles;
        this.#shapes = s;
        this.#hier = hier;
        this.#alpha = alpha;
        this.#entityOf = entityOf;
        this.#drawSprite = drawSprite;

        try {
            if (composite) {
                this.#prepareComposite(n, composite);
                this.#drawLevel(g, 0, n, 0);
            } else {
                this.#drawRange(g, 0, n);
            }
        } finally {
            this.#entityOf = null;
            this.#drawSprite = null;
        }
    }

    /** The radius an entity is culled by: its shape, half its stroke, its pivot in an actor, its scale. */
    #radiusOf(e: number, s: Columns<typeof Shape.schema>, hier: HierarchyView | null): number {
        const halfStroke = s.stroke[e] === undefined ? 0 : (s.lineWidth[e] as number) / 2;
        let r = (s.radius[e] as number) + halfStroke;

        if (hier?.hasParent[e]) {
            r += Math.abs(s.pivotX[e] as number) + Math.abs(s.pivotY[e] as number);
        }

        if (hier?.hasScale[e]) {
            r *= Math.max(Math.abs(hier.scale.x[e] as number), Math.abs(hier.scale.y[e] as number));
        }

        return r;
    }

    /**
     * Draws the entities `from` to `to` of the drawing order in series, with the state of `g` as it is: the shape of
     * an entity before its custom drawing, a scaled one in its own space.
     */
    #drawRange(g: Graphics, from: number, to: number): void {
        const run = this.#run as MutableShapeRun;
        const s = this.#shapes as Columns<typeof Shape.schema>;
        const hier = this.#hier;
        const entities = run.entities;
        const drawXs = run.xs;
        const drawYs = run.ys;
        const drawAngles = run.angles;
        const renderer = g.renderer;
        const baseAlpha = renderer.alpha;
        run.baseAlpha = baseAlpha;
        let start = from;

        for (let k = from; k < to; k++) {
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
                    this.#drawSprite?.(g, e);
                }

                draw?.(g, (this.#entityOf as (index: number) => Entity)(e), this.#alpha);
            } finally {
                g.popTo(depth);
            }
        }

        if (start < to) {
            run.start = start;
            run.end = to;
            renderer.shapes(run);
        }

        renderer.setAlpha(baseAlpha);
    }

    // ── Composite ────────────────────────────────────────────────────────

    /** For each entity of the drawing order: the groups it is drawn in, and the settings it is drawn with. */
    #prepareComposite(n: number, view: CompositeView): void {
        this.#frame++;

        if (this.#groupStart.length < n) {
            this.#groupStart = new Int32Array(this.#order.length);
            this.#groupCount = new Int32Array(this.#order.length);
        }

        const entities = (this.#run as MutableShapeRun).entities;
        const hier = this.#hier;
        const chain = this.#chain;
        const list = this.#groupList;
        const scratch = this.#scratch;
        list.length = 0;
        this.#settingsAt.length = n;

        for (let k = 0; k < n; k++) {
            const e = entities[k] as number;
            chain.length = 0;

            for (let at = e; ; at = hier?.parent.parent[at] as number) {
                chain.push(at);

                if (!hier?.hasParent[at]) {
                    break;
                }
            }

            this.#groupStart[k] = list.length;
            scratch.filters.length = 0;
            scratch.blend = undefined;
            scratch.opacity = 1;
            let deepest = -1;

            // from the actor down to the entity
            for (let i = chain.length - 1; i >= 0; i--) {
                const node = chain[i] as number;

                if (!view.has[node]) {
                    continue;
                }

                if (this.#isGroup(node, view)) {
                    list.push(this.#groupOf(node, view, scratch));
                    scratch.filters.length = 0;
                    scratch.blend = undefined;
                    scratch.opacity = 1;
                    deepest = -1;
                    continue;
                }

                const filter = view.columns.filter[node];
                const blend = view.columns.blend[node];

                if (filter !== undefined) {
                    scratch.filters.push(filter);
                }

                if (blend !== undefined) {
                    scratch.blend = blend;
                }

                scratch.opacity *= view.columns.opacity[node] as number;
                deepest = node;
            }

            this.#groupCount[k] = list.length - (this.#groupStart[k] as number);
            this.#settingsAt[k] = deepest === -1 || isPlain(scratch) ? null : this.#settingsOf(deepest, scratch);
        }
    }

    /**
     * Whether an entity is drawn through a layer, with its children: a filter that reads its neighbours; with
     * children, an opacity below 1 or `isolate`.
     */
    #isGroup(node: number, view: CompositeView): boolean {
        const filter = view.columns.filter[node];

        if (filter !== undefined) {
            const chain = filterChain([filter]);
            chain?.refresh();

            if (chain?.layered) {
                return true;
            }
        }

        const opacity = view.columns.opacity[node] as number;
        const group = opacity < 1 || view.columns.isolate[node] === 1;
        return group && view.hasChildren(node);
    }

    /** The group of an entity, made once per frame: `outer`, the settings of the entities above it. */
    #groupOf(node: number, view: CompositeView, outer: Settings): Group {
        let group = this.#groups[node];

        if (group?.frame === this.#frame) {
            return group;
        }

        group ??= { filter: undefined, blend: undefined, opacity: 1, outer: newSettings(), frame: -1 };
        group.filter = view.columns.filter[node];
        group.blend = view.columns.blend[node];
        group.opacity = view.columns.opacity[node] as number;
        group.frame = this.#frame;
        this.#copySettings(outer, group.outer);
        this.#groups[node] = group;
        return group;
    }

    /** The settings down to `node`, the deepest entity that has some: the same object for each entity under it. */
    #settingsOf(node: number, scratch: Settings): Settings {
        let settings = this.#settings[node];

        if (settings?.frame === this.#frame) {
            return settings;
        }

        settings ??= newSettings();
        this.#copySettings(scratch, settings);
        this.#settings[node] = settings;
        return settings;
    }

    #copySettings(from: Settings, to: Settings): void {
        to.filters.length = 0;
        to.filters.push(...from.filters);
        to.blend = from.blend;
        to.opacity = from.opacity;
        to.frame = this.#frame;
    }

    /** The group at `level` of the entity at `k` of the drawing order, or `null`. */
    #groupAt(k: number, level: number): Group | null {
        if (level >= (this.#groupCount[k] as number)) {
            return null;
        }

        return this.#groupList[(this.#groupStart[k] as number) + level] as Group;
    }

    /**
     * Draws the entities `from` to `to` of the drawing order, which share their groups above `level`: the
     * entities that follow one another in the same group at `level` share its layer, the others are drawn in
     * series with their settings.
     */
    #drawLevel(g: Graphics, from: number, to: number, level: number): void {
        let k = from;

        while (k < to) {
            const group = this.#groupAt(k, level);
            let end = k + 1;

            if (group) {
                while (end < to && sameGroup(this.#groupAt(end, level), group)) {
                    end++;
                }

                this.#drawGroup(g, group, k, end, level);
                k = end;
                continue;
            }

            const settings = this.#settingsAt[k] as Settings | null;

            while (
                end < to
                && this.#groupAt(end, level) === null
                && sameSettings(this.#settingsAt[end] ?? null, settings)
            ) {
                end++;
            }

            if (settings === null) {
                this.#drawRange(g, k, end);
            } else {
                const depth = g.stackDepth;
                g.push();
                this.#apply(g, settings);

                try {
                    this.#drawRange(g, k, end);
                } finally {
                    g.popTo(depth);
                }
            }

            k = end;
        }
    }

    /** Draws the entities `from` to `to` into one layer, put down with the filters, mode and opacity of `group`. */
    #drawGroup(g: Graphics, group: Group, from: number, to: number, level: number): void {
        const options: LayerOptions = { filter: group.filter ?? null, alpha: group.opacity };
        const bounds = this.#boundsOf(g, from, to);

        if (group.blend !== undefined) {
            options.blend = group.blend;
        }

        if (bounds) {
            options.bounds = bounds;
        }

        const depth = g.stackDepth;
        g.push();
        this.#apply(g, group.outer);

        try {
            g.layer(options, (): void => this.#drawLevel(g, from, to, level + 1));
        } finally {
            g.popTo(depth);
        }
    }

    /** Sets the filters, blend mode and opacity of `settings` on the state of `g`. */
    #apply(g: Graphics, settings: Settings): void {
        if (settings.filters.length > 0) {
            g.filter(...settings.filters);
        }

        if (settings.blend !== undefined) {
            g.blendMode(settings.blend);
        }

        if (settings.opacity !== 1) {
            const renderer = g.renderer;
            renderer.setAlpha(renderer.alpha * settings.opacity);
        }
    }

    /**
     * The rectangle of the world that holds the entities `from` to `to`, by their culling radius, one device pixel
     * larger for the smoothed edges; `undefined` when one of them has a custom drawing (it may draw anywhere).
     */
    #boundsOf(g: Graphics, from: number, to: number): LayerBounds | undefined {
        const run = this.#run as MutableShapeRun;
        const s = this.#shapes as Columns<typeof Shape.schema>;
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;

        for (let k = from; k < to; k++) {
            const e = run.entities[k] as number;

            if (s.draw[e] && s.kind[e] !== ShapeKind.Sprite) {
                return undefined;
            }

            const r = this.#radiusOf(e, s, this.#hier);
            const x = run.xs[k] as number;
            const y = run.ys[k] as number;
            x0 = Math.min(x0, x - r);
            y0 = Math.min(y0, y - r);
            x1 = Math.max(x1, x + r);
            y1 = Math.max(y1, y + r);
        }

        const [a, b] = g.renderer.getTransform();
        const pixel = 1 / (Math.hypot(a, b) || 1);
        return { x: x0 - pixel, y: y0 - pixel, width: x1 - x0 + 2 * pixel, height: y1 - y0 + 2 * pixel };
    }

    /**
     * Orders the drawn entities into `#perm`: by the layer of their root, then by where the group first appears in
     * the list (so that an actor is not mixed with the entities of the same layer), then by their own layer inside
     * the group, then by position. A part with a `Composite` and children is a block inside its actor: drawn with
     * its descendants, at its own layer.
     */
    #sortGroups(n: number, s: Columns<typeof Shape.schema>, hier: HierarchyView, view: CompositeView | null): void {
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
        const blocks = view !== null && this.#findBlocks(n, hier, view);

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
        const partLayer = (e: number): number => (hier.hasParent[e] ? (parts[e] as number) : 0);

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

            if (blocks) {
                return this.#compareInBlocks(a, b, partLayer);
            }

            const byPart = partLayer(ea) - partLayer(eb);
            return byPart !== 0 ? byPart : a - b;
        });

        for (let k = 0; k < n; k++) {
            first[rootOf(order[k] as number)] = -1;
        }

        if (blocks) {
            this.#paths.forEach((block: number): void => {
                first[block] = -1;
            });
        }
    }

    /**
     * The blocks inside the actors (a part with a `Composite` and children) that hold each drawn entity, from the
     * actor down, and the position of the first drawn member of each block in `#first`. False when there are none.
     */
    #findBlocks(n: number, hier: HierarchyView, view: CompositeView): boolean {
        const order = this.#order;
        const paths = this.#paths;
        const chain = this.#chain;
        const first = this.#first;
        paths.length = 0;

        if (this.#pathStart.length < n) {
            this.#pathStart = new Int32Array(this.#order.length);
            this.#pathLength = new Int32Array(this.#order.length);
        }

        for (let k = 0; k < n; k++) {
            const e = order[k] as number;
            chain.length = 0;

            // the actor itself is not a block: its members are together already
            for (let at = e; hier.hasParent[at]; at = hier.parent.parent[at] as number) {
                if (view.has[at] && view.hasChildren(at)) {
                    chain.push(at);
                }
            }

            this.#pathStart[k] = paths.length;
            this.#pathLength[k] = chain.length;

            for (let i = chain.length - 1; i >= 0; i--) {
                const block = chain[i] as number;
                paths.push(block);

                if (first[block] === -1) {
                    first[block] = k;
                }
            }
        }

        return paths.length > 0;
    }

    /**
     * Orders two members of an actor with blocks: level by level from the actor down, what holds each of them there
     * (a block as a whole, or the entity itself), by its layer inside the actor, then by where it first appears.
     */
    #compareInBlocks(a: number, b: number, partLayer: (e: number) => number): number {
        const paths = this.#paths;
        const startA = this.#pathStart[a] as number;
        const startB = this.#pathStart[b] as number;
        const lengthA = this.#pathLength[a] as number;
        const lengthB = this.#pathLength[b] as number;

        for (let level = 0; ; level++) {
            const blockA = level < lengthA ? (paths[startA + level] as number) : -1;
            const blockB = level < lengthB ? (paths[startB + level] as number) : -1;

            if (blockA !== -1 && blockA === blockB) {
                continue;
            }

            const unitA = blockA === -1 ? (this.#order[a] as number) : blockA;
            const unitB = blockB === -1 ? (this.#order[b] as number) : blockB;
            const byPart = partLayer(unitA) - partLayer(unitB);

            if (byPart !== 0) {
                return byPart;
            }

            const placeA = blockA === -1 ? a : (this.#first[blockA] as number);
            const placeB = blockB === -1 ? b : (this.#first[blockB] as number);
            return placeA - placeB;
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

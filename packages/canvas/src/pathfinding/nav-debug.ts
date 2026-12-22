/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { RectLike } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import type { Graphics } from "../render/graphics";
import type { Paint } from "../render/paint";
import type { FlowField } from "./flow-field";
import type { NavGrid } from "./nav-grid";
import { pixelSize } from "./pixel-size";

/** Settings of {@link drawNavGrid} and {@link NavGridHelper}. */
export interface NavGridDrawOptions {
    /** Color of the blocked cells; `null` to leave them out. Default a dark slate. */
    blocked?: Paint | null;
    /** Shades the dearer cells, the dearest one the most. Default `true`. */
    costs?: boolean;
    /** Color of the shading of the costs. Default amber. */
    costColor?: Paint;
    /** Color of the lines between the cells; `null` for none. Default a faint white. */
    lines?: Paint | null;
    /** Width of the lines, in pixels on the screen. Default 1. */
    lineWidth?: number;
    /** The area to draw. Default: what `g` shows. */
    bounds?: RectLike;
}

/** Settings of {@link drawPath} and {@link PathHelper}. */
export interface PathDrawOptions {
    /** Default `"#ffd166"`. */
    color?: Paint;
    /** Width of the line, in pixels on the screen. Default 2. */
    width?: number;
    /** Draws a dot on every point of the path. Default `true`. */
    points?: boolean;
}

/** The dearest cost that is not a wall, by grid, computed again when the grid changes. */
const highestCosts = new WeakMap<NavGrid, { version: number; highest: number }>();

function highestCost(grid: NavGrid): number {
    const known = highestCosts.get(grid);

    if (known && known.version === grid.version) {
        return known.highest;
    }

    let highest = 1;

    for (const cost of grid.costs) {
        if (cost !== Number.POSITIVE_INFINITY && cost > highest) {
            highest = cost;
        }
    }

    highestCosts.set(grid, { version: grid.version, highest });
    return highest;
}

/**
 * Draws a {@link NavGrid}: its blocked cells, its dearer cells shaded by cost, the lines between the cells. Only the
 * cells in view are drawn; the lines keep their width on the screen. Works in a `draw()` without a scene.
 */
export function drawNavGrid(g: Graphics, grid: NavGrid, options: NavGridDrawOptions = {}): void {
    const view = options.bounds ?? g.visibleBounds();
    const range = grid.cellRange(view);

    if (!range) {
        return;
    }

    const unit = pixelSize(g);
    const blocked = options.blocked === undefined ? "#2b3442" : options.blocked;
    const shade = options.costs ?? true;
    const costColor = options.costColor ?? "#e0a040";
    const highest = highestCost(grid);
    const box = grid.cellBounds(0, 0);
    g.push().noStroke();

    for (let row = range.row0; row <= range.row1; row++) {
        for (let column = range.column0; column <= range.column1; column++) {
            const cost = grid.cost(column, row);
            grid.cellBounds(column, row, box);

            if (cost === Number.POSITIVE_INFINITY) {
                if (blocked !== null) {
                    g.alpha(1).fill(blocked).rect(box.x, box.y, box.width, box.height);
                }

                continue;
            }

            if (shade && cost > 1 && highest > 1) {
                const level = (cost - 1) / (highest - 1);
                const opacity = 0.18 + 0.5 * level;
                g.alpha(opacity).fill(costColor).rect(box.x, box.y, box.width, box.height);
            }
        }
    }

    const lines = options.lines === undefined ? "#ffffff14" : options.lines;

    if (lines !== null) {
        const first = grid.cellBounds(range.column0, range.row0);
        const last = grid.cellBounds(range.column1, range.row1);
        const left = Math.min(first.x, last.x);
        const right = Math.max(first.x, last.x) + grid.cellWidth;
        const bottom = Math.min(first.y, last.y);
        const top = Math.max(first.y, last.y) + grid.cellHeight;
        const lineWidth = (options.lineWidth ?? 1) * unit;
        g.alpha(1).noFill().stroke(lines).strokeWeight(lineWidth);

        for (let x = left; x <= right + 1e-9; x += grid.cellWidth) {
            g.line(x, bottom, x, top);
        }

        for (let y = bottom; y <= top + 1e-9; y += grid.cellHeight) {
            g.line(left, y, right, y);
        }
    }

    g.pop();
}

/**
 * Draws a path (a list of world points, as `findPath` gives it): a line of constant width on the screen, and a dot
 * on every point. Nothing for `null`.
 */
export function drawPath(g: Graphics, path: readonly Vec2Like[] | null, options: PathDrawOptions = {}): void {
    if (!path || path.length === 0) {
        return;
    }

    const unit = pixelSize(g);
    const color = options.color ?? "#ffd166";
    const width = (options.width ?? 2) * unit;
    g.push().noFill().stroke(color).strokeWeight(width).lineJoin("round").lineCap("round");

    if (path.length > 1) {
        g.polyline(path);
    }

    if (options.points ?? true) {
        const radius = width * 1.4;
        g.noStroke().fill(color);

        for (const point of path) {
            g.circle(point.x, point.y, radius);
        }
    }

    g.pop();
}

/**
 * A helper of `/scene` that draws a {@link NavGrid} (see {@link drawNavGrid}): `scene.helpers.add(new
 * NavGridHelper(grid))`. Without a scene, call its `draw(g)` in `afterDraw`.
 */
export class NavGridHelper {
    /** Hidden when `false`. */
    public visible = true;
    public grid: NavGrid;
    public options: NavGridDrawOptions;

    public constructor(grid: NavGrid, options: NavGridDrawOptions = {}) {
        this.grid = grid;
        this.options = options;
    }

    public draw(g: Graphics): void {
        drawNavGrid(g, this.grid, this.options);
    }
}

/** Something that holds many paths: the agents of `createPathfinding`. */
export interface PathList {
    forEachPath(visit: (path: readonly Vec2Like[], entity: number) => void): void;
}

/**
 * What a {@link PathHelper} draws: a path, an object that has one (a `PathSearch`), a function that gives it, or the
 * paths of every agent (`createPathfinding`).
 */
export type PathSource =
    | readonly Vec2Like[]
    | { readonly path: readonly Vec2Like[] | null }
    | (() => readonly Vec2Like[] | null)
    | PathList
    | null;

/**
 * A helper of `/scene` that draws a path (see {@link drawPath}), read again at every frame from its source:
 * `scene.helpers.add(new PathHelper(search))`, `new PathHelper(() => hero.path)`, or `new PathHelper(pathfinding)` for every agent.
 */
export class PathHelper {
    /** Hidden when `false`. */
    public visible = true;
    public source: PathSource;
    public options: PathDrawOptions;

    public constructor(source: PathSource, options: PathDrawOptions = {}) {
        this.source = source;
        this.options = options;
    }

    public draw(g: Graphics): void {
        const source = this.source;

        if (source !== null && typeof source === "object" && "forEachPath" in source) {
            source.forEachPath((path: readonly Vec2Like[]): void => {
                drawPath(g, path, this.options);
            });

            return;
        }

        drawPath(g, this.#path(), this.options);
    }

    #path(): readonly Vec2Like[] | null {
        const source = this.source;

        if (typeof source === "function") {
            return source();
        }

        if (source === null || Array.isArray(source)) {
            return source as readonly Vec2Like[] | null;
        }

        return (source as { readonly path: readonly Vec2Like[] | null }).path;
    }
}

/** Settings of {@link drawFlowField} and {@link FlowFieldHelper}; a color set to `null` leaves that part out. */
export interface FlowFieldDrawOptions {
    /** Color of the arrows (the direction of each cell). Default a light white. */
    arrows?: Paint | null;
    /** Shades the cells in reach by their cost to the nearest target, the nearest the brightest. Default `false`. */
    heat?: boolean;
    /** Color of the shading of `heat`. Default rose. */
    heatColor?: Paint;
    /** Color of the target cells. Default green. */
    targets?: Paint | null;
    /** Width of the arrows, in pixels on the screen. Default 1.25. */
    width?: number;
    /** The least room between two arrows, in pixels on the screen: far out, one cell in two, three… Default 12. */
    spacing?: number;
    /** The area to draw. Default: what `g` shows. */
    bounds?: RectLike;
}

/** The arrow of a cell, reused: tail, tip, one side of the head, the tip again, the other side. */
const arrow = new Float64Array(10);
const COS_HEAD = Math.cos(Math.PI / 6);
const SIN_HEAD = Math.sin(Math.PI / 6);

/**
 * Draws a {@link FlowField}: an arrow per cell along its direction, the cells shaded by their cost (`heat`), the
 * target cells. Only the cells in view are drawn, fewer arrows when the cells are small on the screen; lines keep
 * their width. Nothing before the first field is finished.
 */
export function drawFlowField(g: Graphics, field: FlowField, options: FlowFieldDrawOptions = {}): void {
    const costs = field.costs;
    const directions = field.directions;
    const grid = field.grid;
    const range = grid.cellRange(options.bounds ?? g.visibleBounds());

    if (!costs || !directions || !range) {
        return;
    }

    const unit = pixelSize(g);
    const arrows = options.arrows === undefined ? "#ffffffa0" : options.arrows;
    const targets = options.targets === undefined ? "#06d6a0" : options.targets;
    const box = grid.cellBounds(0, 0);
    g.push().noStroke();

    if (options.heat === true || targets !== null) {
        const heatColor = options.heatColor ?? "#ef476f";
        const farthest = Math.max(field.farthest, 1e-9);

        for (let row = range.row0; row <= range.row1; row++) {
            for (let column = range.column0; column <= range.column1; column++) {
                const cost = costs[row * grid.columns + column] as number;

                if (cost === Number.POSITIVE_INFINITY) {
                    continue;
                }

                grid.cellBounds(column, row, box);

                if (cost === 0 && targets !== null) {
                    g.alpha(1).fill(targets).rect(box.x, box.y, box.width, box.height);
                } else if (options.heat === true) {
                    const near = 1 - cost / farthest;
                    const opacity = 0.06 + 0.64 * near * near;
                    g.alpha(opacity).fill(heatColor).rect(box.x, box.y, box.width, box.height);
                }
            }
        }
    }

    if (arrows !== null) {
        const cellPixels = Math.min(grid.cellWidth, grid.cellHeight) / unit;
        const stride = Math.max(1, Math.ceil((options.spacing ?? 12) / cellPixels));
        const half = 0.35 * Math.min(grid.cellWidth, grid.cellHeight) * stride;
        const head = half * 0.55;
        const center = grid.cellToWorld(0, 0);
        g.alpha(1)
            .noFill()
            .stroke(arrows)
            .strokeWeight((options.width ?? 1.25) * unit)
            .lineCap("round")
            .lineJoin("round");

        // whole strides from the grid's corner: the arrows stay put while the view moves
        const row0 = Math.ceil(range.row0 / stride) * stride;
        const column0 = Math.ceil(range.column0 / stride) * stride;

        for (let row = row0; row <= range.row1; row += stride) {
            for (let column = column0; column <= range.column1; column += stride) {
                const node = row * grid.columns + column;

                // a wall's way out is not drawn
                if ((costs[node] as number) === Number.POSITIVE_INFINITY) {
                    continue;
                }

                const dx = directions[node * 2] as number;
                const dy = directions[node * 2 + 1] as number;

                if (dx === 0 && dy === 0) {
                    continue;
                }

                grid.cellToWorld(column, row, center);
                const tipX = center.x + dx * half;
                const tipY = center.y + dy * half;
                // the head: back from the tip, 30° each side
                const backX = -dx * head;
                const backY = -dy * head;
                arrow[0] = center.x - dx * half;
                arrow[1] = center.y - dy * half;
                arrow[2] = tipX;
                arrow[3] = tipY;
                arrow[4] = tipX + backX * COS_HEAD - backY * SIN_HEAD;
                arrow[5] = tipY + backX * SIN_HEAD + backY * COS_HEAD;
                arrow[6] = tipX;
                arrow[7] = tipY;
                arrow[8] = tipX + backX * COS_HEAD + backY * SIN_HEAD;
                arrow[9] = tipY - backX * SIN_HEAD + backY * COS_HEAD;
                g.polyline(arrow);
            }
        }
    }

    g.pop();
}

/**
 * A helper of `/scene` that draws a {@link FlowField} (see {@link drawFlowField}), read again at every frame from
 * its source: `scene.helpers.add(new FlowFieldHelper(flow, { heat: true }))`, or a function that gives the field
 * (`() => pathfinding.fieldOf(unit)`). Without a scene, call its `draw(g)` in `draw()`.
 */
export class FlowFieldHelper {
    /** Hidden when `false`. */
    public visible = true;
    public source: FlowField | (() => FlowField | null) | null;
    public options: FlowFieldDrawOptions;

    public constructor(source: FlowField | (() => FlowField | null) | null, options: FlowFieldDrawOptions = {}) {
        this.source = source;
        this.options = options;
    }

    public draw(g: Graphics): void {
        const source = this.source;
        const field = typeof source === "function" ? source() : source;

        if (field) {
            drawFlowField(g, field, this.options);
        }
    }
}

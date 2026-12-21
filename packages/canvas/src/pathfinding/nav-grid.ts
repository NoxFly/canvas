/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Rect, type RectLike } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import { Vec2 } from "../core/geometry/vec2";
import type { TileChunk, TileLayer } from "../tilemap/layer";
import type { Tilemap } from "../tilemap/tilemap";
import type { World } from "../world/world";
import { clearanceField } from "./clearance";
import { PathAgent } from "./path-agent";
import type { HeuristicName, NeighborQuery, SearchSpace } from "./search-space";
import { segmentBoxDistanceSq } from "./segment";
import { type ColliderFilter, coverCells, forEachStaticCollider, staticBounds } from "./world-grid";

/** Where `x`, `y` sits on the grid: its top-left corner, its center or its bottom-left corner (on the screen). */
export type NavGridOrigin = "top-left" | "center" | "bottom-left";

/** Size and place of the cells of a grid. */
export interface NavGridPlacement {
    /** Side of a square cell, in world units. Default 32. */
    cellSize?: number;
    /** Width of a cell, when they are not square. Default `cellSize`. */
    cellWidth?: number;
    /** Height of a cell, when they are not square. Default `cellSize`. */
    cellHeight?: number;
    /** Which point of the grid is at (`x`, `y`). Default `"center"`: the grid is centered on the point. */
    origin?: NavGridOrigin;
    /** World position of the `origin` point. Default 0. */
    x?: number;
    y?: number;
    /** The Y axis of the world points up (the default, as in a sketch). The rows always run down the screen. */
    yUp?: boolean;
}

export interface NavGridOptions extends NavGridPlacement {
    /** Number of columns and of rows; not needed with `bounds`. */
    columns?: number;
    rows?: number;
    /**
     * A world rectangle to cover instead of `columns`, `rows`, `origin`, `x` and `y`: as many cells as it takes,
     * the cell (0, 0) at its top-left corner on the screen.
     */
    bounds?: RectLike;
    /** Cost of every cell at the start. Default 1. */
    cost?: number;
}

/** Settings of {@link NavGrid.fromRows}. */
export interface NavGridRowsOptions extends NavGridPlacement {
    /**
     * Signs of your own and their costs, added to the default ones: `"."` and `" "` cost 1, `"#"` blocks
     * (`Infinity`), `"1"` to `"9"` cost that much.
     */
    legend?: Readonly<Record<string, number>>;
}

/** A rectangle of cells in a tile map: its top-left cell and its size. */
export interface TileArea {
    column: number;
    row: number;
    width: number;
    height: number;
}

/** Settings of {@link NavGrid.fromTilemap}. */
export interface NavGridTilemapOptions {
    /** The layers that block or cost something, by name. Default: all of them. */
    layers?: readonly string[];
    /** Which tiles block. Default: the ones their tileset marks `solid`. */
    solid?: (id: number, column: number, row: number) => boolean;
    /**
     * The cost of a tile that does not block (at least 1). Default: its `cost` property (a custom property of
     * Tiled, a field of LDtk, `properties.cost` of the tileset), or 1. Over several layers, the highest wins.
     */
    cost?: (id: number, column: number, row: number) => number;
    /** The tiles to cover. Default: every tile of the layers (the union of `layer.bounds()`). */
    bounds?: TileArea;
}

/** Settings of {@link NavGrid.blockColliders}. */
export interface BlockCollidersOptions {
    /** Layer bits of the colliders that block (`Collider.layer`). Default all. */
    mask?: number;
    /** World units of room added around each collider. Default 0. */
    padding?: number;
}

/** Settings of {@link NavGrid.fromWorld}. */
export interface NavGridWorldOptions extends BlockCollidersOptions {
    /** The world rectangle to cover. Default: the static colliders, the agents and their targets, plus `margin`. */
    bounds?: RectLike;
    /**
     * Side of a cell, in world units. Default: twice the smallest `PathAgent.radius` of the World (so that a corridor
     * one cell wide lets it through), 32 when no agent has a radius; 4 at least.
     */
    cellSize?: number;
    /** Cells added around the default bounds: room to go round the outer colliders. Default 2. */
    margin?: number;
    /** World points the default bounds must hold too (agents, targets). */
    include?: readonly Vec2Like[];
    /** Most cells: a larger area takes larger cells. Default 262 144 (512 × 512). */
    maxCells?: number;
    /** Cost of the free cells. Default 1. */
    cost?: number;
}

/** A rectangle of cells, the last column and row included. */
export interface CellRange {
    column0: number;
    row0: number;
    column1: number;
    row1: number;
}

/** What a grid made from a tile map reads again in {@link NavGrid.syncWith}. */
interface TileSource {
    map: Tilemap;
    layers: readonly string[] | null;
    solid: (id: number, column: number, row: number) => boolean;
    cost: (id: number, column: number, row: number) => number;
    /** The tile of the cell (0, 0), and which way the tile rows run. */
    column0: number;
    rowTop: number;
    rowsDown: boolean;
    /** The version of each chunk when it was last read. */
    seen: Map<TileChunk, number>;
    next: Map<TileChunk, number>;
}

const DEFAULT_LEGEND: Readonly<Record<string, number>> = {
    ".": 1,
    " ": 1,
    "#": Number.POSITIVE_INFINITY,
    "1": 1,
    "2": 2,
    "3": 3,
    "4": 4,
    "5": 5,
    "6": 6,
    "7": 7,
    "8": 8,
    "9": 9,
};

/** What a grid made by {@link NavGrid.fromWorld} reads again in {@link NavGrid.refreshColliders}. */
interface WorldSource {
    world: World;
    mask: number;
    padding: number;
    /** The cost of each cell without the colliders: what a cell gets back when its collider goes. */
    free: Float32Array;
}

const ALL_LAYERS = 0xffffffff;
const DEFAULT_MAX_CELLS = 512 * 512;

/** Changes remembered by {@link NavGrid.changedSince}; an older version gets the whole grid. */
const LOG_SIZE = 32;

/** The directions to the neighbours: four sides, then the four corners. */
const STEP_COLUMNS = [1, -1, 0, 0, 1, -1, 1, -1];
const STEP_ROWS = [0, 0, 1, -1, 1, 1, -1, -1];
/** For each corner, the two sides it needs free (indices in the arrays above). */
const CORNER_SIDE_A = [0, 1, 0, 1];
const CORNER_SIDE_B = [2, 2, 3, 3];

/** The cost a cell gets: at least 1, so that the estimates stay below the real cost. */
function normalizeCost(cost: number): number {
    if (Number.isNaN(cost)) {
        throw new RangeError("NavGrid: a cost cannot be NaN");
    }

    return Math.max(1, cost);
}

function positiveSize(value: number, name: string): number {
    if (!(value > 0) || !Number.isFinite(value)) {
        throw new RangeError(`NavGrid: ${name} must be a positive number`);
    }

    return value;
}

function cellCount(value: number | undefined, name: string): number {
    if (value === undefined || !Number.isInteger(value) || value < 1) {
        throw new RangeError(`NavGrid: ${name} must be a positive integer (or give bounds)`);
    }

    return value;
}

/** The cost written in the custom data of an LDtk tile: `"3"`, or JSON such as `{"cost": 3}`. */
function costInData(data: unknown): unknown {
    if (typeof data !== "string" || !data.includes("cost")) {
        return data;
    }

    try {
        const parsed = JSON.parse(data) as { cost?: unknown } | null;
        return parsed?.cost;
    } catch {
        return undefined;
    }
}

/**
 * The cost of a tile from its tileset: its `cost` property (Tiled), or the custom data of an LDtk tile; a number, or a
 * number written as text. 1 without one.
 */
function tilePropertyCost(map: Tilemap, id: number): number {
    const properties = map.tilesetOf(id)?.props(id)?.properties;
    const value = properties?.cost ?? costInData(properties?.data);
    const cost = typeof value === "string" ? Number(value) : value;

    if (typeof cost === "number" && !Number.isNaN(cost)) {
        return cost;
    }

    return 1;
}

/**
 * A grid of costs to find paths on: `1` an ordinary cell, more for one that is slower to cross (mud, a road the
 * other way round), `Infinity` a wall; a cell outside the grid is blocked. The grid sits in the world (Y up by
 * default, the rows running down the screen, as a tile map and as rows of text are read) and takes world points
 * everywhere: cells only in the low-level methods. Costs live in a `Float32Array`; every change goes up
 * {@link NavGrid.version} and is remembered by {@link NavGrid.changedSince}, so a path can be searched again only
 * when what it crosses has changed.
 * ```
 * const grid = NavGrid.fromRows(["....", ".##.", "...."], { cellSize: 40 });
 * const path = findPath(grid, { x: -60, y: 40 }, { x: 60, y: -40 });
 * ```
 */
export class NavGrid implements SearchSpace {
    public readonly columns: number;
    public readonly rows: number;
    public readonly cellWidth: number;
    public readonly cellHeight: number;
    public readonly yUp: boolean;
    public readonly maxNeighbors = 8;
    readonly #costs: Float32Array;
    /** World x of the left edge, world y of the top edge on the screen. */
    readonly #left: number;
    readonly #top: number;
    /** +1 when the rows run toward +y in the world, -1 when the world is Y up. */
    readonly #rowSign: number;
    readonly #diagonal: number;
    #version = 0;
    readonly #log = new Int32Array(LOG_SIZE * 4);
    #logCount = 0;
    #clearance: Float32Array | null = null;
    #clearanceVersion = -1;
    #tiles: TileSource | null = null;
    #world: WorldSource | null = null;

    public constructor(options: NavGridOptions) {
        this.cellWidth = positiveSize(options.cellWidth ?? options.cellSize ?? 32, "cellWidth");
        this.cellHeight = positiveSize(options.cellHeight ?? options.cellSize ?? 32, "cellHeight");
        this.yUp = options.yUp ?? true;
        this.#rowSign = this.yUp ? -1 : 1;
        this.#diagonal = Math.hypot(this.cellWidth, this.cellHeight);
        const bounds = options.bounds;

        if (bounds) {
            // a hair under a whole number of cells is that number, not one more
            this.columns = Math.max(1, Math.ceil(bounds.width / this.cellWidth - 1e-9));
            this.rows = Math.max(1, Math.ceil(bounds.height / this.cellHeight - 1e-9));
            this.#left = bounds.x;
            this.#top = this.yUp ? bounds.y + bounds.height : bounds.y;
        } else {
            this.columns = cellCount(options.columns, "columns");
            this.rows = cellCount(options.rows, "rows");
            const width = this.columns * this.cellWidth;
            const height = this.rows * this.cellHeight;
            const origin = options.origin ?? "center";
            const x = options.x ?? 0;
            const y = options.y ?? 0;
            // how far the top edge is above (x, y) on the screen
            let above = 0;

            if (origin === "center") {
                above = height / 2;
            } else if (origin === "bottom-left") {
                above = height;
            }

            this.#left = origin === "center" ? x - width / 2 : x;
            this.#top = y - above * this.#rowSign;
        }

        const cost = normalizeCost(options.cost ?? 1);
        this.#costs = new Float32Array(this.columns * this.rows).fill(cost);
    }

    /**
     * A grid from rows of text, the first row at the top: `"."` costs 1, `"#"` blocks, `"1"` to `"9"` cost that
     * much; other signs by `legend`. A shorter row is completed with cells of cost 1.
     */
    public static fromRows(rows: readonly string[], options: NavGridRowsOptions = {}): NavGrid {
        const legend = { ...DEFAULT_LEGEND, ...options.legend };
        let columns = 0;

        for (const line of rows) {
            columns = Math.max(columns, line.length);
        }

        const { legend: _legend, ...placement } = options;
        const grid = new NavGrid({ ...placement, columns, rows: rows.length });

        rows.forEach((line: string, row: number): void => {
            for (let column = 0; column < line.length; column++) {
                const sign = line[column] as string;
                const cost = legend[sign];

                if (cost === undefined) {
                    throw new RangeError(`NavGrid.fromRows: unknown sign "${sign}" (add it to legend)`);
                }

                grid.#costs[row * columns + column] = normalizeCost(cost);
            }
        });

        return grid;
    }

    /**
     * A grid over the tiles of a map, with its cell size, its place and its Y axis: a cell is blocked when a tile
     * of one of the `layers` is solid, and costs the highest `cost` of its tiles. {@link NavGrid.syncWith} then
     * reads again only the chunks that changed.
     */
    public static fromTilemap(map: Tilemap, options: NavGridTilemapOptions = {}): NavGrid {
        const layers = options.layers ?? null;
        const area = options.bounds ?? NavGrid.#tileBounds(map, layers);

        if (!area || area.width < 1 || area.height < 1) {
            throw new RangeError("NavGrid.fromTilemap: the layers hold no tile (give bounds)");
        }

        // a map from the bottom-left counts its rows up: the top row of the grid is its last one
        const rowsDown = map.origin !== "bottom-left";
        const rowTop = rowsDown ? area.row : area.row + area.height - 1;
        const corner = map.tileBounds(area.column, rowTop);
        const top = map.yUp ? corner.y + corner.height : corner.y;
        const grid = new NavGrid({
            columns: area.width,
            rows: area.height,
            cellWidth: map.tileWidth,
            cellHeight: map.tileHeight,
            yUp: map.yUp,
            origin: "top-left",
            x: corner.x,
            y: top,
        });
        const solid = options.solid ?? ((id: number): boolean => map.tilesetOf(id)?.solid(id) === true);
        const cost = options.cost ?? ((id: number): number => tilePropertyCost(map, id));
        grid.#tiles = {
            map,
            layers,
            solid,
            cost,
            column0: area.column,
            rowTop,
            rowsDown,
            seen: new Map(),
            next: new Map(),
        };
        grid.#readTiles(0, 0, grid.columns - 1, grid.rows - 1);
        grid.#rememberChunks();
        return grid;
    }

    static #tileBounds(map: Tilemap, names: readonly string[] | null): TileArea | null {
        let column0 = Infinity;
        let row0 = Infinity;
        let column1 = -Infinity;
        let row1 = -Infinity;

        for (const layer of NavGrid.#layersOf(map, names)) {
            const box = layer.bounds();

            if (!box) {
                continue;
            }

            column0 = Math.min(column0, box.column);
            row0 = Math.min(row0, box.row);
            column1 = Math.max(column1, box.column + box.width - 1);
            row1 = Math.max(row1, box.row + box.height - 1);
        }

        if (column0 === Infinity) {
            return null;
        }

        return { column: column0, row: row0, width: column1 - column0 + 1, height: row1 - row0 + 1 };
    }

    static #layersOf(map: Tilemap, names: readonly string[] | null): TileLayer[] {
        if (!names) {
            return [...map.layers];
        }

        // a layer named but not made yet is left out (asking the map for it would create it)
        const existing = names.filter((name: string): boolean => map.hasLayer(name));
        return existing.map((name: string): TileLayer => map.layer(name));
    }

    /**
     * A grid over the static colliders of a World: a cell is blocked when a collider overlaps it (its exact shape:
     * circle, turned box, polygon, capsule, segment), by the shared geometry of `/world`. Without `bounds`, it covers
     * the static colliders, the `PathAgent`s and their targets, plus a margin. {@link NavGrid.refreshColliders} reads
     * an area again when colliders come, move or go (`createPathfinding` does it by itself).
     */
    public static fromWorld(world: World, options: NavGridWorldOptions = {}): NavGrid {
        const mask = options.mask ?? ALL_LAYERS;
        const padding = Math.max(0, options.padding ?? 0);
        let cellSize = Math.max(4, options.cellSize ?? NavGrid.#agentCell(world));
        let area: Rect;

        if (options.bounds) {
            area = new Rect().copy(options.bounds);
        } else {
            area = NavGrid.#worldArea(world, { mask, padding }, options.include ?? []);
            const margin = Math.max(0, options.margin ?? 2);
            area.expand(margin * cellSize);
        }

        const maxCells = Math.max(1, options.maxCells ?? DEFAULT_MAX_CELLS);

        while (Math.ceil(area.width / cellSize) * Math.ceil(area.height / cellSize) > maxCells) {
            cellSize *= 2;
        }

        const cost = normalizeCost(options.cost ?? 1);
        const grid = new NavGrid({ bounds: area, cellSize, cost });
        grid.#world = { world, mask, padding, free: new Float32Array(grid.nodeCount).fill(cost) };
        grid.#coverAll(world, mask, padding);
        grid.#version = 0;
        grid.#logCount = 0;
        return grid;
    }

    /** Twice the smallest radius of the agents of a World, or 32. */
    static #agentCell(world: World): number {
        let smallest = Number.POSITIVE_INFINITY;
        const radius = world.fields(PathAgent).radius;

        world.query([PathAgent]).forEach((e: number): void => {
            const r = radius[e] as number;

            if (r > 0) {
                smallest = Math.min(smallest, r);
            }
        });

        return smallest === Number.POSITIVE_INFINITY ? 32 : smallest * 2;
    }

    /** The static colliders, the agents, their targets and the points given; a square of 1 around the origin if none. */
    static #worldArea(world: World, filter: ColliderFilter, include: readonly Vec2Like[]): Rect {
        const area = staticBounds(world, filter) ?? new Rect(Number.NaN, 0, 0, 0);

        const add = (x: number, y: number): void => {
            if (Number.isNaN(area.x)) {
                area.set(x, y, 0, 0);
                return;
            }

            area.union({ x, y, width: 0, height: 0 });
        };

        for (const point of include) {
            add(point.x, point.y);
        }

        if (Number.isNaN(area.x)) {
            area.set(-0.5, -0.5, 1, 1);
        }

        return area;
    }

    // ── the grid ─────────────────────────────────────────────────────────

    /** Number of cells. */
    public get nodeCount(): number {
        return this.#costs.length;
    }

    /** Goes up at every change of a cost. */
    public get version(): number {
        return this.#version;
    }

    /** The costs, row by row (read only: change them with the methods, so that the version follows). */
    public get costs(): Readonly<Float32Array> {
        return this.#costs;
    }

    /** True when the cell is in the grid. */
    public inside(column: number, row: number): boolean {
        return column >= 0 && row >= 0 && column < this.columns && row < this.rows;
    }

    /** The index of a cell in {@link NavGrid.costs} (its node), or -1 outside the grid. */
    public index(column: number, row: number): number {
        if (!this.inside(column, row)) {
            return -1;
        }

        return row * this.columns + column;
    }

    /** The cost of a cell: `Infinity` when it is blocked or outside the grid. */
    public cost(column: number, row: number): number {
        const index = this.index(column, row);

        if (index < 0) {
            return Number.POSITIVE_INFINITY;
        }

        return this.#costs[index] as number;
    }

    /** True when the cell is blocked or outside the grid. */
    public blocked(column: number, row: number): boolean {
        return this.cost(column, row) === Number.POSITIVE_INFINITY;
    }

    /** Sets the cost of a cell (`Infinity` blocks it; below 1 counts as 1). Outside the grid, nothing happens. */
    public setCost(column: number, row: number, cost: number): this {
        return this.fill(column, row, 1, 1, cost);
    }

    /** Sets the cost of a rectangle of `width` × `height` cells from (column, row), clipped to the grid. */
    public fill(column: number, row: number, width: number, height: number, cost: number): this {
        const value = normalizeCost(cost);
        const column0 = Math.max(0, column);
        const row0 = Math.max(0, row);
        const column1 = Math.min(this.columns - 1, column + width - 1);
        const row1 = Math.min(this.rows - 1, row + height - 1);
        // on a grid of a World, the cost under the colliders is kept: a cell stays blocked while one covers it
        const free = this.#world?.free ?? null;
        let changed = false;
        let uncover = false;

        for (let r = row0; r <= row1; r++) {
            for (let c = column0; c <= column1; c++) {
                const index = r * this.columns + c;

                if (free) {
                    free[index] = value;
                }

                if (this.#costs[index] === value) {
                    continue;
                }

                if (free && this.#costs[index] === Number.POSITIVE_INFINITY) {
                    // blocked: by a collider, or by an earlier cost; the colliders tell
                    uncover = true;
                    continue;
                }

                this.#costs[index] = value;
                changed = true;
            }
        }

        if (changed) {
            this.#touch(column0, row0, column1, row1);
        }

        if (uncover) {
            this.#refresh({ column0, row0, column1, row1 });
        }

        return this;
    }

    /** Blocks the cells a world rectangle covers (`cost` instead of `Infinity` to make them dearer). */
    public block(area: RectLike, cost = Number.POSITIVE_INFINITY): this {
        const range = this.cellRange(area);

        if (range) {
            const width = range.column1 - range.column0 + 1;
            const height = range.row1 - range.row0 + 1;
            this.fill(range.column0, range.row0, width, height, cost);
        }

        return this;
    }

    /** Gives every cell the same cost (1 by default). */
    public clear(cost = 1): this {
        return this.fill(0, 0, this.columns, this.rows, cost);
    }

    // ── colliders of a World ─────────────────────────────────────────────

    /**
     * Blocks the cells that the static colliders of a World overlap (a body of type `"static"`, or a collider without
     * a body; sensors aside), on their exact shape, `padding` units around them included. Touching the edge of a cell
     * does not block it.
     */
    public blockColliders(world: World, options: BlockCollidersOptions = {}): this {
        const mask = options.mask ?? ALL_LAYERS;
        const padding = Math.max(0, options.padding ?? 0);
        const range = { column0: Infinity, row0: Infinity, column1: -Infinity, row1: -Infinity };

        forEachStaticCollider(world, mask, (e: number): void => {
            coverCells(world, e, this, padding, null, (column: number, row: number): void => {
                const index = row * this.columns + column;

                if (this.#costs[index] === Number.POSITIVE_INFINITY) {
                    return;
                }

                this.#costs[index] = Number.POSITIVE_INFINITY;
                range.column0 = Math.min(range.column0, column);
                range.row0 = Math.min(range.row0, row);
                range.column1 = Math.max(range.column1, column);
                range.row1 = Math.max(range.row1, row);
            });
        });

        if (range.column0 !== Infinity) {
            this.#touch(range.column0, range.row0, range.column1, range.row1);
        }

        return this;
    }

    /**
     * For a grid made by {@link NavGrid.fromWorld}: reads the static colliders again over a world rectangle (the whole
     * grid by default): cells no collider covers any more get their cost back, the new ones are blocked. One change
     * of {@link NavGrid.version} at most.
     */
    public refreshColliders(area?: RectLike): this {
        const source = this.#world;

        if (!source) {
            throw new Error("NavGrid.refreshColliders: this grid was not made by NavGrid.fromWorld(world)");
        }

        const range = area ? this.cellRange(area) : this.#all();

        if (!range) {
            return this;
        }

        return this.#refresh(range);
    }

    /** Lays the static colliders again over a rectangle of cells, from the costs under them. */
    #refresh(range: CellRange): this {
        const source = this.#world as WorldSource;
        const width = range.column1 - range.column0 + 1;
        const height = range.row1 - range.row0 + 1;
        const covered = new Uint8Array(width * height);

        forEachStaticCollider(source.world, source.mask, (e: number): void => {
            coverCells(source.world, e, this, source.padding, range, (column: number, row: number): void => {
                covered[(row - range.row0) * width + (column - range.column0)] = 1;
            });
        });

        let changed = false;

        for (let row = range.row0; row <= range.row1; row++) {
            for (let column = range.column0; column <= range.column1; column++) {
                const index = row * this.columns + column;
                const blocked = covered[(row - range.row0) * width + (column - range.column0)] === 1;
                const value = blocked ? Number.POSITIVE_INFINITY : (source.free[index] as number);

                if (this.#costs[index] !== value) {
                    this.#costs[index] = value;
                    changed = true;
                }
            }
        }

        if (changed) {
            this.#touch(range.column0, range.row0, range.column1, range.row1);
        }

        return this;
    }

    /** The World a grid of {@link NavGrid.fromWorld} reads, `null` for another grid. */
    public get world(): World | null {
        return this.#world?.world ?? null;
    }

    /** Settings a grid of {@link NavGrid.fromWorld} was made with. @internal */
    public get colliderFilter(): Required<BlockCollidersOptions> | null {
        const source = this.#world;
        return source ? { mask: source.mask, padding: source.padding } : null;
    }

    #all(): CellRange {
        return { column0: 0, row0: 0, column1: this.columns - 1, row1: this.rows - 1 };
    }

    /** Lays every static collider on a fresh grid of a World. */
    #coverAll(world: World, mask: number, padding: number): void {
        forEachStaticCollider(world, mask, (e: number): void => {
            coverCells(world, e, this, padding, null, (column: number, row: number): void => {
                this.#costs[row * this.columns + column] = Number.POSITIVE_INFINITY;
            });
        });
    }

    // ── cells and the world ──────────────────────────────────────────────

    /** The column a world x falls in (it may be outside the grid). */
    public columnAt(x: number): number {
        return Math.floor((x - this.#left) / this.cellWidth);
    }

    /** The row a world y falls in (it may be outside the grid). */
    public rowAt(y: number): number {
        const down = (y - this.#top) * this.#rowSign;
        return Math.floor(down / this.cellHeight);
    }

    /** The cell a world point is in (it may be outside the grid). */
    public worldToCell(x: number, y: number): { column: number; row: number } {
        return { column: this.columnAt(x), row: this.rowAt(y) };
    }

    /** The center of a cell, in world units. */
    public cellToWorld(column: number, row: number, out: Vec2 = new Vec2()): Vec2 {
        const x = this.#left + (column + 0.5) * this.cellWidth;
        const y = this.#top + this.#rowSign * (row + 0.5) * this.cellHeight;
        return out.set(x, y);
    }

    /** The rectangle of a cell, in world units. */
    public cellBounds(column: number, row: number, out: Rect = new Rect()): Rect {
        const x = this.#left + column * this.cellWidth;
        const edge = this.#top + this.#rowSign * row * this.cellHeight;
        const y = this.yUp ? edge - this.cellHeight : edge;
        return out.set(x, y, this.cellWidth, this.cellHeight);
    }

    /** The world rectangle the grid covers. */
    public bounds(out: Rect = new Rect()): Rect {
        const width = this.columns * this.cellWidth;
        const height = this.rows * this.cellHeight;
        const y = this.yUp ? this.#top - height : this.#top;
        return out.set(this.#left, y, width, height);
    }

    /**
     * The cells a world rectangle overlaps (touching an edge is not overlapping), clipped to the grid; `null` when it
     * misses the grid. A rectangle of no size gives the cell its corner is in.
     */
    public cellRange(area: RectLike): CellRange | null {
        const u0 = (area.x - this.#left) / this.cellWidth;
        const u1 = (area.x + area.width - this.#left) / this.cellWidth;
        const va = ((area.y - this.#top) * this.#rowSign) / this.cellHeight;
        const vb = ((area.y + area.height - this.#top) * this.#rowSign) / this.cellHeight;
        const column0 = Math.floor(Math.min(u0, u1));
        const row0 = Math.floor(Math.min(va, vb));
        const column1 = Math.max(column0, Math.ceil(Math.max(u0, u1)) - 1);
        const row1 = Math.max(row0, Math.ceil(Math.max(va, vb)) - 1);

        if (column1 < 0 || row1 < 0 || column0 >= this.columns || row0 >= this.rows) {
            return null;
        }

        return {
            column0: Math.max(0, column0),
            row0: Math.max(0, row0),
            column1: Math.min(this.columns - 1, column1),
            row1: Math.min(this.rows - 1, row1),
        };
    }

    // ── changes ──────────────────────────────────────────────────────────

    /**
     * The cells changed since `version` (a value of {@link NavGrid.version} kept earlier), as one rectangle around
     * them all; `null` when nothing changed. A version too old to be remembered gives the whole grid.
     */
    public changedSince(version: number): CellRange | null {
        const missed = this.#version - version;

        if (missed <= 0) {
            return null;
        }

        if (missed > this.#logCount) {
            return { column0: 0, row0: 0, column1: this.columns - 1, row1: this.rows - 1 };
        }

        const range = { column0: Infinity, row0: Infinity, column1: -Infinity, row1: -Infinity };

        for (let v = version + 1; v <= this.#version; v++) {
            const slot = (v % LOG_SIZE) * 4;
            range.column0 = Math.min(range.column0, this.#log[slot] as number);
            range.row0 = Math.min(range.row0, this.#log[slot + 1] as number);
            range.column1 = Math.max(range.column1, this.#log[slot + 2] as number);
            range.row1 = Math.max(range.row1, this.#log[slot + 3] as number);
        }

        return range;
    }

    /**
     * Reads again the tiles of the chunks of `map` that changed since the last read (by their `TileChunk.version`),
     * for a grid made by {@link NavGrid.fromTilemap}: call it every step, it costs little when nothing changed.
     */
    public syncWith(map: Tilemap): this {
        const source = this.#tiles;

        if (!source || source.map !== map) {
            throw new Error("NavGrid.syncWith: this grid was not made by NavGrid.fromTilemap(map)");
        }

        for (const layer of NavGrid.#layersOf(map, source.layers)) {
            for (const chunk of layer.chunks()) {
                source.next.set(chunk, chunk.version);

                if (source.seen.get(chunk) !== chunk.version) {
                    this.#readChunk(chunk);
                }
            }
        }

        // a chunk gone (a layer cleared or removed) leaves its cells to read again
        for (const chunk of source.seen.keys()) {
            if (!source.next.has(chunk)) {
                this.#readChunk(chunk);
            }
        }

        const seen = source.seen;
        seen.clear();
        source.seen = source.next;
        source.next = seen;
        return this;
    }

    #readChunk(chunk: TileChunk): void {
        const source = this.#tiles as TileSource;
        // chunks are square
        const size = Math.round(Math.sqrt(chunk.tiles.length));
        const tileColumn = chunk.column * size;
        const tileRow = chunk.row * size;
        const column0 = tileColumn - source.column0;
        let row0 = tileRow - source.rowTop;

        if (!source.rowsDown) {
            row0 = source.rowTop - (tileRow + size - 1);
        }

        const column1 = Math.min(this.columns - 1, column0 + size - 1);
        const row1 = Math.min(this.rows - 1, row0 + size - 1);
        this.#readTiles(Math.max(0, column0), Math.max(0, row0), column1, row1);
    }

    #rememberChunks(): void {
        const source = this.#tiles as TileSource;

        for (const layer of NavGrid.#layersOf(source.map, source.layers)) {
            for (const chunk of layer.chunks()) {
                source.seen.set(chunk, chunk.version);
            }
        }
    }

    /** Computes again the cells of a rectangle from the tiles under them. */
    #readTiles(column0: number, row0: number, column1: number, row1: number): void {
        const source = this.#tiles as TileSource;
        const layers = NavGrid.#layersOf(source.map, source.layers);
        let changed = false;

        for (let row = row0; row <= row1; row++) {
            const tileRow = source.rowsDown ? source.rowTop + row : source.rowTop - row;

            for (let column = column0; column <= column1; column++) {
                const tileColumn = source.column0 + column;
                let cost = 1;

                for (const layer of layers) {
                    const id = layer.get(tileColumn, tileRow);

                    if (id === 0) {
                        continue;
                    }

                    if (source.solid(id, tileColumn, tileRow)) {
                        cost = Number.POSITIVE_INFINITY;
                        break;
                    }

                    cost = Math.max(cost, normalizeCost(source.cost(id, tileColumn, tileRow)));
                }

                const index = row * this.columns + column;

                if (this.#costs[index] !== cost) {
                    this.#costs[index] = cost;
                    changed = true;
                }
            }
        }

        if (changed) {
            this.#touch(column0, row0, column1, row1);
        }
    }

    #touch(column0: number, row0: number, column1: number, row1: number): void {
        this.#version++;
        const slot = (this.#version % LOG_SIZE) * 4;
        this.#log[slot] = column0;
        this.#log[slot + 1] = row0;
        this.#log[slot + 2] = column1;
        this.#log[slot + 3] = row1;
        this.#logCount = Math.min(LOG_SIZE, this.#logCount + 1);
    }

    // ── room and sight ───────────────────────────────────────────────────

    /**
     * The room around a cell: the distance from its center to the nearest blocked cell or edge of the grid, in world
     * units (0 for a blocked cell). Computed for the whole grid on the first call after a change.
     */
    public clearance(column: number, row: number): number {
        const index = this.index(column, row);

        if (index < 0) {
            return 0;
        }

        return this.#clearanceOf(index);
    }

    #clearanceOf(index: number): number {
        if (this.#clearanceVersion !== this.#version || !this.#clearance) {
            this.#clearance = clearanceField(this.#costs, this.columns, this.rows, this.cellWidth, this.cellHeight);
            this.#clearanceVersion = this.#version;
        }

        return this.#clearance[index] as number;
    }

    /**
     * True when the segment from `a` to `b` crosses no blocked cell (a corner touched counts as both cells around it),
     * and, with a `radius`, keeps that far from every blocked cell and from the edges of the grid.
     */
    public lineOfSight(a: Vec2Like, b: Vec2Like, radius = 0): boolean {
        return this.segmentCost(a.x, a.y, b.x, b.y, radius) !== Number.POSITIVE_INFINITY;
    }

    /**
     * The highest cost of the cells the segment crosses (a "supercover" walk: every cell it touches, both cells
     * around a corner it goes through), `Infinity` when one of them is blocked or, with a `radius`, too close.
     */
    public segmentCost(ax: number, ay: number, bx: number, by: number, radius = 0): number {
        const u0 = (ax - this.#left) / this.cellWidth;
        const v0 = ((ay - this.#top) * this.#rowSign) / this.cellHeight;
        const u1 = (bx - this.#left) / this.cellWidth;
        const v1 = ((by - this.#top) * this.#rowSign) / this.cellHeight;
        let column = Math.floor(u0);
        let row = Math.floor(v0);
        const endColumn = Math.floor(u1);
        const endRow = Math.floor(v1);
        const du = u1 - u0;
        const dv = v1 - v0;
        const stepColumn = Math.sign(endColumn - column);
        const stepRow = Math.sign(endRow - row);
        const deltaU = du === 0 ? Number.POSITIVE_INFINITY : 1 / Math.abs(du);
        const deltaV = dv === 0 ? Number.POSITIVE_INFINITY : 1 / Math.abs(dv);
        // the fraction of the segment at which it crosses the next column and the next row
        let nextU = deltaU * (stepColumn > 0 ? column + 1 - u0 : u0 - column);
        let nextV = deltaV * (stepRow > 0 ? row + 1 - v0 : v0 - row);
        let columnsLeft = Math.abs(endColumn - column);
        let rowsLeft = Math.abs(endRow - row);
        const segment = { ax, ay, bx, by, radius };
        let highest = this.#crossCost(column, row, segment);

        while (columnsLeft + rowsLeft > 0 && highest !== Number.POSITIVE_INFINITY) {
            const corner = columnsLeft > 0 && rowsLeft > 0 && Math.abs(nextU - nextV) < 1e-9;

            if (corner) {
                // through a corner: both cells around it count
                const side = Math.max(
                    this.#crossCost(column + stepColumn, row, segment),
                    this.#crossCost(column, row + stepRow, segment),
                );
                highest = Math.max(highest, side);
                column += stepColumn;
                row += stepRow;
                nextU += deltaU;
                nextV += deltaV;
                columnsLeft--;
                rowsLeft--;
            } else if (rowsLeft === 0 || (columnsLeft > 0 && nextU < nextV)) {
                column += stepColumn;
                nextU += deltaU;
                columnsLeft--;
            } else {
                row += stepRow;
                nextV += deltaV;
                rowsLeft--;
            }

            highest = Math.max(highest, this.#crossCost(column, row, segment));
        }

        return highest;
    }

    /** The cost of a cell a segment crosses, `Infinity` when an agent of the radius would touch a wall in it. */
    #crossCost(column: number, row: number, segment: SegmentQuery): number {
        const cost = this.cost(column, row);

        if (cost === Number.POSITIVE_INFINITY || segment.radius <= 0) {
            return cost;
        }

        // room enough around the center for a point anywhere in the cell
        const safe = segment.radius + this.#diagonal / 2;

        if (this.#clearanceOf(row * this.columns + column) >= safe) {
            return cost;
        }

        if (this.#wallNear(column, row, segment)) {
            return Number.POSITIVE_INFINITY;
        }

        return cost;
    }

    /** True when a blocked cell (or the outside of the grid) near the cell is closer to the segment than its radius. */
    #wallNear(column: number, row: number, segment: SegmentQuery): boolean {
        const reachColumns = Math.ceil(segment.radius / this.cellWidth) + 1;
        const reachRows = Math.ceil(segment.radius / this.cellHeight) + 1;
        const radiusSq = segment.radius * segment.radius;
        // the segment in grid space: world units, from the corner of the grid, rows down
        const ax = segment.ax - this.#left;
        const ay = (segment.ay - this.#top) * this.#rowSign;
        const bx = segment.bx - this.#left;
        const by = (segment.by - this.#top) * this.#rowSign;

        for (let r = row - reachRows; r <= row + reachRows; r++) {
            for (let c = column - reachColumns; c <= column + reachColumns; c++) {
                if (!this.blocked(c, r)) {
                    continue;
                }

                const x0 = c * this.cellWidth;
                const y0 = r * this.cellHeight;
                const x1 = x0 + this.cellWidth;
                const y1 = y0 + this.cellHeight;

                if (segmentBoxDistanceSq(ax, ay, bx, by, x0, y0, x1, y1) < radiusSq) {
                    return true;
                }
            }
        }

        return false;
    }

    // ── SearchSpace ──────────────────────────────────────────────────────

    /** The cell of a world point, or -1 outside the grid. */
    public nodeAt(x: number, y: number): number {
        return this.index(this.columnAt(x), this.rowAt(y));
    }

    /** The center of a cell, by its index. */
    public position(node: number, out: Vec2Like): Vec2Like {
        const column = node % this.columns;
        const row = (node - column) / this.columns;
        out.x = this.#left + (column + 0.5) * this.cellWidth;
        out.y = this.#top + this.#rowSign * (row + 0.5) * this.cellHeight;
        return out;
    }

    public passable(node: number, radius: number): boolean {
        if ((this.#costs[node] as number) === Number.POSITIVE_INFINITY) {
            return false;
        }

        return radius <= 0 || this.#clearanceOf(node) >= radius;
    }

    public nodeCost(node: number): number {
        return this.#costs[node] as number;
    }

    /**
     * The neighbours of a cell that can be entered. A step costs the distance between the centers times the cost of
     * the cell entered; a diagonal never cuts a corner (both cells beside it must be free). The grid is symmetric: the
     * cells that lead to a cell are its neighbours.
     */
    public neighbors(node: number, query: NeighborQuery, nodes: Int32Array, stepCosts: Float64Array): number {
        const costs = this.#costs;
        const radius = query.radius;
        const reverse = query.reverse === true;
        const ownCost = costs[node] as number;
        const columns = this.columns;
        const column = node % columns;
        const row = (node - column) / columns;
        const directions = query.diagonal ? 8 : 4;
        // which of the four sides are free, as bits: the corners need theirs
        let open = 0;
        let count = 0;

        for (let d = 0; d < directions; d++) {
            if (d >= 4) {
                const corner = d - 4;
                const sideA = 1 << (CORNER_SIDE_A[corner] as number);
                const sideB = 1 << (CORNER_SIDE_B[corner] as number);

                if ((open & sideA) === 0 || (open & sideB) === 0) {
                    continue;
                }
            }

            const c = column + (STEP_COLUMNS[d] as number);
            const r = row + (STEP_ROWS[d] as number);

            if (c < 0 || r < 0 || c >= columns || r >= this.rows) {
                continue;
            }

            const neighbour = r * columns + c;
            const enteredCost = costs[neighbour] as number;

            if (enteredCost === Number.POSITIVE_INFINITY || (radius > 0 && this.#clearanceOf(neighbour) < radius)) {
                continue;
            }

            if (d < 4) {
                open |= 1 << d;
            }

            let length = this.#diagonal;

            if (d < 2) {
                length = this.cellWidth;
            } else if (d < 4) {
                length = this.cellHeight;
            }

            // a step costs the cell it enters: backwards, the cell it comes from
            nodes[count] = neighbour;
            stepCosts[count] = length * (reverse ? ownCost : enteredCost);
            count++;
        }

        return count;
    }

    /** An estimate in world units that never exceeds the real cost, every cell costing at least 1. */
    public estimate(from: number, to: number, heuristic: HeuristicName): number {
        const columns = this.columns;
        const fromColumn = from % columns;
        const toColumn = to % columns;
        const fromRow = (from - fromColumn) / columns;
        const toRow = (to - toColumn) / columns;
        const columnsApart = Math.abs(fromColumn - toColumn);
        const rowsApart = Math.abs(fromRow - toRow);
        const dx = columnsApart * this.cellWidth;
        const dy = rowsApart * this.cellHeight;

        if (heuristic === "manhattan") {
            return dx + dy;
        }

        if (heuristic === "euclidean") {
            return Math.hypot(dx, dy);
        }

        if (heuristic === "chebyshev") {
            return Math.max(dx, dy);
        }

        // octile: as many diagonal steps as possible, then straight ones
        const diagonals = Math.min(columnsApart, rowsApart);
        const straight = dx + dy - diagonals * (this.cellWidth + this.cellHeight);
        return diagonals * this.#diagonal + straight;
    }
}

/** A segment and the radius around it, in world units. */
interface SegmentQuery {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    radius: number;
}

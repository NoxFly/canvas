/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { type ImageSource, imageOf } from "../render/image-source";
import { createRenderTexture } from "../render/render-texture";
import { sourceSize } from "../render/source-size";
import { type SpriteFrame, SpriteSheet } from "../render/sprite";

/** The three high bits of a tile id say how its picture is turned, as Tiled stores them. */
export const FLIP_H = 0x80000000;
export const FLIP_V = 0x40000000;
export const FLIP_D = 0x20000000;
/** What is left of an id once the flips are taken off: the number of the tile. */
export const TILE_MASK = 0x1fffffff;

/** One step of an animated tile: the tile to show (its index in the tileset, from 0), for how many seconds. */
export interface TileAnimationFrame {
    tile: number;
    duration: number;
}

/** What a tileset says about one of its tiles. */
export interface TileProps {
    /** Blocks: `tileColliders()` makes a collider of it. */
    solid?: boolean;
    /** Plays in place of the tile, for every layer at once. */
    animation?: readonly TileAnimationFrame[];
    /** Anything else: Tiled's custom properties land here. */
    properties?: Readonly<Record<string, unknown>>;
}

export interface TilesetOptions {
    tileWidth: number;
    tileHeight: number;
    /** Blank pixels around the whole picture. */
    margin?: number;
    /** Blank pixels between two tiles. */
    spacing?: number;
    /** The id of the first tile in the maps, when a map holds several tilesets. Default 1: 0 is empty. */
    firstGid?: number;
    /** Tiles to keep, when the last row is not full. Default: all of them. */
    count?: number;
    /** What each tile is, by its index in the tileset (from 0, as Tiled numbers them). */
    tiles?: Readonly<Record<number, TileProps>>;
    /**
     * Pixels of each tile's edge copied around it, in a copy of the picture made at load. With a smoothed or a
     * fractionally scaled drawing, a neighbouring tile of the sheet would show at the edge of a tile: with this,
     * what shows is the tile's own edge. Default 0.
     */
    extrude?: number;
}

interface Animation {
    readonly frames: readonly TileAnimationFrame[];
    /** Second at which each frame ends. */
    readonly ends: readonly number[];
}

/**
 * The tiles of a picture, cut in a grid, and what each one is: solid, animated, or carrying properties.
 * In a map, a tile is an **id**: `firstGid` plus the tile's index in the tileset (0 is an empty cell).
 * ```
 * const tiles = Tileset.grid(image, { tileWidth: 16, tileHeight: 16, tiles: { 3: { solid: true } } });
 * layer.set(0, 0, tiles.gid(3));
 * ```
 */
export class Tileset {
    public readonly sheet: SpriteSheet;
    public readonly tileWidth: number;
    public readonly tileHeight: number;
    public readonly firstGid: number;
    /** How many tiles. */
    public readonly count: number;
    /** Tiles per row of the picture. */
    public readonly columns: number;
    readonly #props = new Map<number, TileProps>();
    readonly #animations = new Map<number, Animation>();

    public constructor(sheet: SpriteSheet, options: TilesetOptions, columns: number) {
        this.sheet = sheet;
        this.tileWidth = options.tileWidth;
        this.tileHeight = options.tileHeight;
        this.firstGid = options.firstGid ?? 1;
        this.count = sheet.count;
        this.columns = columns;

        for (const [key, props] of Object.entries(options.tiles ?? {})) {
            const local = Number(key);
            this.#props.set(local, props);

            if (props.animation && props.animation.length > 0) {
                this.#animations.set(local, this.#animationOf(props.animation));
            }
        }
    }

    /** Cuts `image` (which must be loaded) into tiles, row by row. */
    public static grid(image: ImageSource, options: TilesetOptions): Tileset {
        const { tileWidth, tileHeight } = options;
        const margin = options.margin ?? 0;
        const spacing = options.spacing ?? 0;
        const extrude = options.extrude ?? 0;

        if (!(tileWidth > 0) || !(tileHeight > 0)) {
            throw new RangeError("Tileset.grid: tileWidth and tileHeight must be positive");
        }

        const [width, height] = sourceSize(imageOf(image));

        if (width === 0 || height === 0) {
            throw new Error("Tileset.grid: the image is not loaded yet (await loadImage())");
        }

        const columns = Math.floor((width - margin * 2 + spacing) / (tileWidth + spacing));
        const rows = Math.floor((height - margin * 2 + spacing) / (tileHeight + spacing));
        const count = Math.min(options.count ?? columns * rows, columns * rows);

        if (extrude > 0) {
            return new Tileset(extruded(image, options, columns, count), options, columns);
        }

        const sheet = SpriteSheet.grid(image, {
            frameWidth: tileWidth,
            frameHeight: tileHeight,
            margin,
            spacing,
            count,
        });
        return new Tileset(sheet, options, columns);
    }

    /** The id, in a map, of the tile `index` of this tileset. */
    public gid(index: number): number {
        return this.firstGid + index;
    }

    /** Whether an id (flips included) is one of this tileset's tiles. */
    public has(id: number): boolean {
        const gid = id & TILE_MASK;
        return gid >= this.firstGid && gid < this.firstGid + this.count;
    }

    /** The index in the tileset of an id (flips included). */
    public indexOf(id: number): number {
        return (id & TILE_MASK) - this.firstGid;
    }

    public props(id: number): TileProps | undefined {
        return this.#props.get(this.indexOf(id));
    }

    public solid(id: number): boolean {
        return this.props(id)?.solid === true;
    }

    public animated(id: number): boolean {
        return this.#animations.has(this.indexOf(id));
    }

    /** The tile to draw for an id `time` seconds into the animation: the tile itself when it is not animated. */
    public frameAt(id: number, time: number): number {
        const index = this.indexOf(id);
        const animation = this.#animations.get(index);

        if (!animation) {
            return index;
        }

        const total = animation.ends[animation.ends.length - 1] as number;
        const t = ((time % total) + total) % total;
        const step = animation.ends.findIndex(end => t < end);
        return (animation.frames[Math.max(0, step)] as TileAnimationFrame).tile;
    }

    #animationOf(frames: readonly TileAnimationFrame[]): Animation {
        let end = 0;
        const ends = frames.map(frame => {
            if (!(frame.duration > 0)) {
                throw new RangeError("Tileset: an animation frame needs a positive duration");
            }

            end += frame.duration;
            return end;
        });
        return { frames, ends };
    }
}

/** A copy of the picture where each tile is surrounded by its own edge, `extrude` pixels wide. */
function extruded(image: ImageSource, options: TilesetOptions, columns: number, count: number): SpriteSheet {
    const { tileWidth, tileHeight } = options;
    const margin = options.margin ?? 0;
    const spacing = options.spacing ?? 0;
    const e = options.extrude ?? 0;
    const source = imageOf(image);
    const rows = Math.ceil(count / columns);
    const cellWidth = tileWidth + e * 2;
    const cellHeight = tileHeight + e * 2;
    const texture = createRenderTexture(columns * cellWidth, rows * cellHeight);
    const frames: SpriteFrame[] = [];

    texture.draw(g => {
        const ctx = g.context;

        for (let i = 0; i < count; i++) {
            const column = i % columns;
            const row = Math.floor(i / columns);
            const sx = margin + column * (tileWidth + spacing);
            const sy = margin + row * (tileHeight + spacing);
            const dx = column * cellWidth;
            const dy = row * cellHeight;
            // the tile, then each side and corner stretched from the pixel line next to it
            ctx.drawImage(source, sx, sy, tileWidth, tileHeight, dx + e, dy + e, tileWidth, tileHeight);
            ctx.drawImage(source, sx, sy, tileWidth, 1, dx + e, dy, tileWidth, e);
            ctx.drawImage(source, sx, sy + tileHeight - 1, tileWidth, 1, dx + e, dy + e + tileHeight, tileWidth, e);
            ctx.drawImage(source, sx, sy, 1, tileHeight, dx, dy + e, e, tileHeight);
            ctx.drawImage(source, sx + tileWidth - 1, sy, 1, tileHeight, dx + e + tileWidth, dy + e, e, tileHeight);
            ctx.drawImage(source, sx, sy, 1, 1, dx, dy, e, e);
            ctx.drawImage(source, sx + tileWidth - 1, sy, 1, 1, dx + e + tileWidth, dy, e, e);
            ctx.drawImage(source, sx, sy + tileHeight - 1, 1, 1, dx, dy + e + tileHeight, e, e);
            ctx.drawImage(
                source,
                sx + tileWidth - 1,
                sy + tileHeight - 1,
                1,
                1,
                dx + e + tileWidth,
                dy + e + tileHeight,
                e,
                e,
            );
            frames.push({ x: dx + e, y: dy + e, width: tileWidth, height: tileHeight });
        }
    });

    return new SpriteSheet(texture, frames);
}

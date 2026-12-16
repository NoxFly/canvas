/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { type ImageSource, imageOf } from "./image-source";
import type { ImageCrop } from "./renderer";
import { sourceSize } from "./source-size";
import type { FrameRef, SpriteSheet } from "./sprite";

/** The width of the edges that keep their size, in pixels of the picture. */
export interface NineSliceBorders {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
}

export interface NineSliceOptions {
    /** The part of the picture that is the panel, in its pixels. Default: the whole picture. */
    region?: ImageCrop;
    /** Draws the middle. Default `true`: `false` makes a frame. */
    fillCenter?: boolean;
    /** Repeats the edges and the middle instead of stretching them. Default `false`. */
    repeat?: boolean;
}

/** One cut of a panel: where it comes from in the picture, and where it goes, from the top-left of the panel. */
export interface NineSlicePiece {
    readonly source: ImageCrop;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** A cut along one axis: start and length in the picture, then in the panel. */
type Span = readonly [number, number, number, number];

/** Cuts `length` of the panel into tiles of `tile` when it repeats, into one when it does not. */
function spans(from: number, length: number, at: number, room: number, tile: number, repeat: boolean): Span[] {
    if (length <= 0 || room <= 0) {
        return [];
    }

    if (!repeat || tile <= 0) {
        return [[from, length, at, room]];
    }

    const out: Span[] = [];

    for (let done = 0; done < room - 1e-6; done += tile) {
        const part = Math.min(tile, room - done);
        out.push([from, (length * part) / tile, at + done, part]);
    }

    return out;
}

/**
 * A panel that grows without distorting its corners: a picture cut in nine by its `borders`. The corners keep
 * their size, the edges stretch along one side, the middle along both.
 * ```
 * const panel = new NineSlice(image, { left: 8, right: 8, top: 8, bottom: 8 });
 * g.nineSlice(panel, x, y, 240, 80);
 * ```
 */
export class NineSlice {
    public readonly image: CanvasImageSource;
    public readonly borders: NineSliceBorders;
    public readonly region: ImageCrop;
    public readonly fillCenter: boolean;
    public readonly repeat: boolean;

    public constructor(image: ImageSource, borders: NineSliceBorders, options: NineSliceOptions = {}) {
        this.image = imageOf(image);
        const [width, height] = sourceSize(this.image);
        this.borders = borders;
        this.region = options.region ?? { x: 0, y: 0, width, height };
        this.fillCenter = options.fillCenter ?? true;
        this.repeat = options.repeat ?? false;
    }

    /** The slice an Aseprite export names (`sheet.slices`), with the borders it gives for its center. */
    public static fromSlice(
        sheet: SpriteSheet,
        name: string,
        options: Omit<NineSliceOptions, "region"> = {},
    ): NineSlice {
        const slice = sheet.slice(name);

        if (!slice.borders) {
            throw new RangeError(`NineSlice: the slice "${name}" has no center, so no borders`);
        }

        return new NineSlice(sheet.image, slice.borders, { ...options, region: slice });
    }

    /** A frame of a sheet, cut by the `borders` given. A frame that is trimmed or rotated is cut as it is stored. */
    public static fromFrame(
        sheet: SpriteSheet,
        frame: FrameRef,
        borders: NineSliceBorders,
        options: Omit<NineSliceOptions, "region"> = {},
    ): NineSlice {
        const part = sheet.frame(frame);
        const stored = part.rotated
            ? { x: part.x, y: part.y, width: part.height, height: part.width }
            : { x: part.x, y: part.y, width: part.width, height: part.height };
        return new NineSlice(sheet.image, borders, { ...options, region: stored });
    }

    /**
     * The pieces to draw for a panel of `width` × `height`, from its top-left. The borders are drawn at `scale` times
     * their size, less when the panel is too small to hold them.
     */
    public pieces(width: number, height: number, scale = 1): NineSlicePiece[] {
        const { left, right, top, bottom } = this.borders;
        const { x, y, width: sourceWidth, height: sourceHeight } = this.region;
        const fitX = Math.min(scale, left + right > 0 ? width / (left + right) : scale);
        const fitY = Math.min(scale, top + bottom > 0 ? height / (top + bottom) : scale);
        const middleWidth = sourceWidth - left - right;
        const middleHeight = sourceHeight - top - bottom;
        const roomX = Math.max(0, width - (left + right) * fitX);
        const roomY = Math.max(0, height - (top + bottom) * fitY);
        const columns: Span[][] = [
            spans(x, left, 0, left * fitX, 0, false),
            spans(x + left, middleWidth, left * fitX, roomX, middleWidth * scale, this.repeat),
            spans(x + sourceWidth - right, right, left * fitX + roomX, right * fitX, 0, false),
        ];
        const rows: Span[][] = [
            spans(y, top, 0, top * fitY, 0, false),
            spans(y + top, middleHeight, top * fitY, roomY, middleHeight * scale, this.repeat),
            spans(y + sourceHeight - bottom, bottom, top * fitY + roomY, bottom * fitY, 0, false),
        ];
        const pieces: NineSlicePiece[] = [];

        rows.forEach((row, r) => {
            columns.forEach((column, c) => {
                if (!this.fillCenter && r === 1 && c === 1) {
                    return;
                }

                for (const [sy, sh, dy, dh] of row) {
                    for (const [sx, sw, dx, dw] of column) {
                        pieces.push({
                            source: { x: sx, y: sy, width: sw, height: sh },
                            x: dx,
                            y: dy,
                            width: dw,
                            height: dh,
                        });
                    }
                }
            });
        });

        return pieces;
    }
}

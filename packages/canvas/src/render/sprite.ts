/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { type ImageSource, imageOf } from "./image-source";
import { sourceSize } from "./source-size";

/**
 * A rectangle of an image, in its own pixels from the top-left. The other fields come from an atlas whose
 * packer trimmed, rotated or gave a pivot to the frame: without them, the frame is the whole picture.
 */
export interface SpriteFrame {
    readonly x: number;
    readonly y: number;
    /** The size of the frame once upright (a rotated frame is stored with its width and height swapped). */
    readonly width: number;
    readonly height: number;
    /** Size of the picture before its transparent edges were trimmed: what the anchor and the scale refer to. */
    readonly sourceWidth?: number;
    readonly sourceHeight?: number;
    /** Where the trimmed rectangle sits in that picture, from its top-left. */
    readonly offsetX?: number;
    readonly offsetY?: number;
    /** Default anchor, from 0 to 1 across the picture, from its top-left. */
    readonly pivotX?: number;
    readonly pivotY?: number;
    /** Stored turned 90° clockwise in the image: `g.sprite()` stands it up. */
    readonly rotated?: boolean;
    /** Seconds this frame shows in an animation, when the atlas says (Aseprite). */
    readonly duration?: number;
}

/** The size of the whole picture of a frame: its trimmed size plus the edges that were cut. */
export function frameSize(frame: SpriteFrame): [number, number] {
    return [frame.sourceWidth ?? frame.width, frame.sourceHeight ?? frame.height];
}

/** How a grid of equal cells is cut: see {@link SpriteSheet.grid}. */
export interface GridOptions {
    frameWidth: number;
    frameHeight: number;
    /** Blank pixels around the whole grid. */
    margin?: number;
    /** Blank pixels between two cells. */
    spacing?: number;
    /** Cells to keep, when the last row is not full. Default: all of them. */
    count?: number;
}

interface AtlasRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** A frame of an atlas file, as TexturePacker and Aseprite export it. */
export interface AtlasFrameData {
    frame: AtlasRect;
    rotated?: boolean;
    trimmed?: boolean;
    spriteSourceSize?: AtlasRect;
    sourceSize?: { w: number; h: number };
    pivot?: { x: number; y: number };
    /** Milliseconds (Aseprite). */
    duration?: number;
}

/** An animation of an Aseprite file: the frames `from` to `to`, both included. */
export interface AtlasTag {
    name: string;
    from: number;
    to: number;
    direction?: "forward" | "reverse" | "pingpong" | "pingpong_reverse";
    /** Aseprite writes the number of plays as a string: "1" plays once. */
    repeat?: string | number;
}

/** A named area of an Aseprite file (a button, a panel), with an optional stretchable center and pivot. */
export interface AtlasSlice {
    name: string;
    keys: readonly {
        frame: number;
        bounds: AtlasRect;
        center?: AtlasRect;
        pivot?: { x: number; y: number };
    }[];
}

/** The common JSON atlas formats (TexturePacker, Aseprite): frames in an array or in an object. */
export interface AtlasData {
    frames: readonly (AtlasFrameData & { filename: string })[] | Readonly<Record<string, AtlasFrameData>>;
    meta?: {
        /** The picture's file name, relative to the JSON. */
        image?: string;
        frameTags?: readonly AtlasTag[];
        slices?: readonly AtlasSlice[];
    };
}

/** An area of a sheet, in the pixels of its image; the borders of a 9-slice when the atlas gives a center. */
export interface SheetSlice {
    readonly name: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly borders?: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
    /** From 0 to 1 across the area. */
    readonly pivotX?: number;
    readonly pivotY?: number;
}

/** What an atlas adds to the frames of a {@link SpriteSheet}. */
export interface SpriteSheetExtras {
    animations?: Readonly<Record<string, SpriteAnimation>>;
    slices?: Readonly<Record<string, SheetSlice>>;
}

/** A frame of a sheet: its number, or its name in an atlas. */
export type FrameRef = number | string;

/**
 * An image cut into frames, to draw with `g.sprite()`. The frames are numbered from 0, row by row for a grid;
 * an atlas also names them.
 * ```
 * const sheet = SpriteSheet.grid(await loadImage("hero.png"), { frameWidth: 32, frameHeight: 32 });
 * g.sprite(sheet, 3, 0, 0);
 * ```
 */
export class SpriteSheet {
    public readonly image: CanvasImageSource;
    /** The animations an atlas names (the tags of an Aseprite file). */
    public readonly animations: Readonly<Record<string, SpriteAnimation>>;
    /** The areas an atlas names (the slices of an Aseprite file). */
    public readonly slices: Readonly<Record<string, SheetSlice>>;
    readonly #frames: SpriteFrame[];
    readonly #names = new Map<string, number>();

    /** `frames`: a list (numbered from 0), or an object of named frames (numbered in its order). */
    public constructor(
        image: ImageSource,
        frames: readonly SpriteFrame[] | Readonly<Record<string, SpriteFrame>>,
        extras: SpriteSheetExtras = {},
    ) {
        this.image = imageOf(image);
        this.animations = extras.animations ?? {};
        this.slices = extras.slices ?? {};

        if (Array.isArray(frames)) {
            this.#frames = [...(frames as readonly SpriteFrame[])];
        } else {
            this.#frames = [];

            for (const [name, frame] of Object.entries(frames as Record<string, SpriteFrame>)) {
                this.#names.set(name, this.#frames.length);
                this.#frames.push(frame);
            }
        }
    }

    /** Cuts `image`, which must be loaded, into cells of `frameWidth` × `frameHeight`. */
    public static grid(image: ImageSource, options: GridOptions): SpriteSheet {
        const { frameWidth, frameHeight, margin = 0, spacing = 0 } = options;
        const [width, height] = sourceSize(imageOf(image));

        if (!(frameWidth > 0) || !(frameHeight > 0)) {
            throw new RangeError("SpriteSheet.grid: frameWidth and frameHeight must be positive");
        }

        if (!(width > 0) || !(height > 0)) {
            throw new Error("SpriteSheet.grid: the image is not loaded yet (await loadImage())");
        }

        const columns = Math.floor((width - margin * 2 + spacing) / (frameWidth + spacing));
        const rows = Math.floor((height - margin * 2 + spacing) / (frameHeight + spacing));
        const frames: SpriteFrame[] = [];
        const total = Math.min(options.count ?? Infinity, columns * rows);

        for (let i = 0; i < total; i++) {
            const x = margin + (i % columns) * (frameWidth + spacing);
            const y = margin + Math.floor(i / columns) * (frameHeight + spacing);
            frames.push({ x, y, width: frameWidth, height: frameHeight });
        }

        return new SpriteSheet(image, frames);
    }

    /**
     * Names the frames of an atlas file: the JSON exported by TexturePacker or Aseprite. Trimmed, rotated and
     * pivoted frames keep their picture, and the tags of an Aseprite file become `sheet.animations`.
     */
    public static atlas(image: ImageSource, data: AtlasData): SpriteSheet {
        const entries: (readonly [string, AtlasFrameData])[] = Array.isArray(data.frames)
            ? (data.frames as readonly (AtlasFrameData & { filename: string })[]).map(
                  entry => [entry.filename, entry] as const,
              )
            : Object.entries(data.frames as Record<string, AtlasFrameData>);
        const frames: Record<string, SpriteFrame> = {};

        for (const [name, entry] of entries) {
            frames[name] = atlasFrame(entry);
        }

        const list = Object.values(frames);
        const sheet = new SpriteSheet(image, frames, {
            animations: atlasAnimations(data.meta?.frameTags ?? [], list),
            slices: atlasSlices(data.meta?.slices ?? [], list),
        });
        return sheet;
    }

    /** The area an atlas names, by its name. Throws when there is none. */
    public slice(name: string): SheetSlice {
        const slice = this.slices[name];

        if (!slice) {
            throw new RangeError(`SpriteSheet: no slice ${JSON.stringify(name)}`);
        }

        return slice;
    }

    /** The number of frames. */
    public get count(): number {
        return this.#frames.length;
    }

    /** The names of the frames of an atlas, in order. */
    public get names(): string[] {
        return [...this.#names.keys()];
    }

    public has(ref: FrameRef): boolean {
        return typeof ref === "string" ? this.#names.has(ref) : Number.isInteger(ref) && ref >= 0 && ref < this.count;
    }

    /** The frame, by number or by name. Throws when there is none. */
    public frame(ref: FrameRef): SpriteFrame {
        const frame = this.#frames[this.indexOf(ref)];

        if (!frame) {
            throw new RangeError(`SpriteSheet: no frame ${JSON.stringify(ref)}`);
        }

        return frame;
    }

    /** The number of a frame given by name or by number. Throws when there is none. */
    public indexOf(ref: FrameRef): number {
        const index = typeof ref === "string" ? this.#names.get(ref) : ref;

        if (index === undefined || !Number.isInteger(index) || index < 0 || index >= this.#frames.length) {
            throw new RangeError(`SpriteSheet: no frame ${JSON.stringify(ref)}`);
        }

        return index;
    }
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** A frame of an atlas file as a {@link SpriteFrame}: unrotated, with what the packer trimmed. */
function atlasFrame(data: AtlasFrameData): SpriteFrame {
    const rotated = data.rotated === true;
    const { x, y, w, h } = data.frame;
    // a rotated frame is stored with its width and height swapped
    const frame: Mutable<SpriteFrame> = { x, y, width: rotated ? h : w, height: rotated ? w : h };
    const source = data.sourceSize;
    const offset = data.spriteSourceSize;

    if (source && (source.w !== frame.width || source.h !== frame.height)) {
        frame.sourceWidth = source.w;
        frame.sourceHeight = source.h;
        frame.offsetX = offset?.x ?? 0;
        frame.offsetY = offset?.y ?? 0;
    }

    if (data.pivot) {
        frame.pivotX = data.pivot.x;
        frame.pivotY = data.pivot.y;
    }

    if (rotated) {
        frame.rotated = true;
    }

    if (typeof data.duration === "number") {
        frame.duration = data.duration / 1000;
    }

    return frame;
}

/** The tags of an Aseprite file: one animation each, with the duration of each of its frames. */
function atlasAnimations(tags: readonly AtlasTag[], frames: readonly SpriteFrame[]): Record<string, SpriteAnimation> {
    const animations: Record<string, SpriteAnimation> = {};

    for (const tag of tags) {
        const numbers: number[] = [];

        for (let i = tag.from; i <= tag.to; i++) {
            numbers.push(i);
        }

        if (tag.direction === "reverse" || tag.direction === "pingpong_reverse") {
            numbers.reverse();
        }

        const durations = numbers.map(index => frames[index]?.duration);
        const timed = durations.every(duration => duration !== undefined);
        const once = tag.repeat === "1" || tag.repeat === 1;
        const options: SpriteAnimationOptions = {
            loop: !once,
            pingPong: tag.direction === "pingpong" || tag.direction === "pingpong_reverse",
            ...(timed ? { durations: durations as number[] } : {}),
        };
        animations[tag.name] = new SpriteAnimation(numbers, options);
    }

    return animations;
}

/** The slices of an Aseprite file, in the pixels of the image (from their first key). */
function atlasSlices(slices: readonly AtlasSlice[], frames: readonly SpriteFrame[]): Record<string, SheetSlice> {
    const result: Record<string, SheetSlice> = {};

    for (const slice of slices) {
        const key = slice.keys[0];

        if (!key) {
            continue;
        }

        const frame = frames[key.frame];
        const { bounds, center, pivot } = key;
        const x = (frame?.x ?? 0) + bounds.x - (frame?.offsetX ?? 0);
        const y = (frame?.y ?? 0) + bounds.y - (frame?.offsetY ?? 0);
        const found: Mutable<SheetSlice> = { name: slice.name, x, y, width: bounds.w, height: bounds.h };

        if (center) {
            found.borders = {
                left: center.x,
                right: bounds.w - center.x - center.w,
                top: center.y,
                bottom: bounds.h - center.y - center.h,
            };
        }

        if (pivot) {
            found.pivotX = pivot.x / bounds.w;
            found.pivotY = pivot.y / bounds.h;
        }

        result[slice.name] = found;
    }

    return result;
}

/** How an {@link SpriteAnimation} plays. */
export interface SpriteAnimationOptions {
    /** Frames per second. Default 12. */
    fps?: number;
    /** Starts again after the last frame. Default `true`. */
    loop?: boolean;
    /** Goes back down after the last frame instead of jumping to the first. Default `false`. */
    pingPong?: boolean;
    /** Seconds each frame shows, one per frame; replaces `fps` (Aseprite gives one per frame). */
    durations?: readonly number[];
}

/**
 * A sequence of frames played at a rate: `frameAt(time)` tells which one shows `time` seconds after the start.
 * ```
 * const walk = new SpriteAnimation([0, 1, 2, 3], { fps: 8 });
 * g.sprite(sheet, walk.frameAt(time), x, y);
 * ```
 */
export class SpriteAnimation {
    public readonly frames: readonly FrameRef[];
    public readonly fps: number;
    public readonly loop: boolean;
    public readonly pingPong: boolean;
    /** Seconds at which each step of a play ends: only with per-frame durations. */
    readonly #ends: readonly number[] | null;

    public constructor(frames: readonly FrameRef[], options: SpriteAnimationOptions = {}) {
        if (frames.length === 0) {
            throw new RangeError("SpriteAnimation: at least one frame is needed");
        }

        this.frames = frames;
        this.fps = options.fps ?? 12;
        this.loop = options.loop ?? true;
        this.pingPong = options.pingPong ?? false;

        if (!(this.fps > 0)) {
            throw new RangeError("SpriteAnimation: fps must be positive");
        }

        this.#ends = options.durations ? this.#cumulate(options.durations) : null;
    }

    /** The frames `from` to `to`, both included (downwards when `to` is smaller). */
    public static range(from: number, to: number, options: SpriteAnimationOptions = {}): SpriteAnimation {
        const step = to >= from ? 1 : -1;
        const frames: number[] = [];

        for (let i = from; i !== to + step; i += step) {
            frames.push(i);
        }

        return new SpriteAnimation(frames, options);
    }

    /** The steps of one play, going back down included. */
    get #cycle(): number {
        return this.pingPong && this.frames.length > 1 ? this.frames.length * 2 - 2 : this.frames.length;
    }

    /** How long one play takes, in seconds. */
    public get duration(): number {
        const ends = this.#ends;
        return ends ? (ends[ends.length - 1] as number) : this.#cycle / this.fps;
    }

    /** Whether a play that does not loop is over `time` seconds after its start. */
    public finished(time: number): boolean {
        return !this.loop && time >= this.duration;
    }

    /** The frame shown `time` seconds after the start (the last one when a play that does not loop is over). */
    public frameAt(time: number): FrameRef {
        const cycle = this.#cycle;
        const step = this.#stepAt(time);
        const at = this.loop ? step % cycle : Math.min(step, cycle - 1);
        const index = at < this.frames.length ? at : cycle - at;
        return this.frames[index] as FrameRef;
    }

    /** The step of a play that shows at `time`, counted from 0 (past the end for a play that does not loop). */
    #stepAt(time: number): number {
        const ends = this.#ends;

        if (!ends) {
            return Math.max(0, Math.floor(time * this.fps));
        }

        const total = ends[ends.length - 1] as number;
        const t = this.loop ? Math.max(0, time) % total : Math.max(0, time);
        const step = ends.findIndex(end => t < end);
        return step < 0 ? ends.length : step;
    }

    /** The end of each step of a play, going back down included; checks one duration per frame. */
    #cumulate(durations: readonly number[]): number[] {
        if (durations.length !== this.frames.length || durations.some(duration => !(duration > 0))) {
            throw new RangeError("SpriteAnimation: durations need one positive value per frame");
        }

        const ends: number[] = [];
        let end = 0;

        for (let step = 0; step < this.#cycle; step++) {
            const index = step < this.frames.length ? step : this.#cycle - step;
            end += durations[index] as number;
            ends.push(end);
        }

        return ends;
    }
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { sourceSize } from "./source-size";

/** A rectangle of an image, in its own pixels from the top-left. */
export interface SpriteFrame {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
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

/** The common JSON atlas formats (TexturePacker, Aseprite): frames in an array or in an object. */
export interface AtlasData {
    frames: readonly { filename: string; frame: AtlasRect }[] | Readonly<Record<string, { frame: AtlasRect }>>;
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
    readonly #frames: SpriteFrame[];
    readonly #names = new Map<string, number>();

    /** `frames`: a list (numbered from 0), or an object of named frames (numbered in its order). */
    public constructor(
        image: CanvasImageSource,
        frames: readonly SpriteFrame[] | Readonly<Record<string, SpriteFrame>>,
    ) {
        this.image = image;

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
    public static grid(image: CanvasImageSource, options: GridOptions): SpriteSheet {
        const { frameWidth, frameHeight, margin = 0, spacing = 0 } = options;
        const [width, height] = sourceSize(image);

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

    /** Names the frames of an atlas file: the JSON exported by TexturePacker or Aseprite. */
    public static atlas(image: CanvasImageSource, data: AtlasData): SpriteSheet {
        const entries: (readonly [string, AtlasRect])[] = Array.isArray(data.frames)
            ? (data.frames as readonly { filename: string; frame: AtlasRect }[]).map(
                  entry => [entry.filename, entry.frame] as const,
              )
            : Object.entries(data.frames as Record<string, { frame: AtlasRect }>).map(
                  ([name, entry]) => [name, entry.frame] as const,
              );
        const frames: Record<string, SpriteFrame> = {};

        for (const [name, frame] of entries) {
            frames[name] = { x: frame.x, y: frame.y, width: frame.w, height: frame.h };
        }

        return new SpriteSheet(image, frames);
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

/** How an {@link SpriteAnimation} plays. */
export interface SpriteAnimationOptions {
    /** Frames per second. Default 12. */
    fps?: number;
    /** Starts again after the last frame. Default `true`. */
    loop?: boolean;
    /** Goes back down after the last frame instead of jumping to the first. Default `false`. */
    pingPong?: boolean;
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
        return this.#cycle / this.fps;
    }

    /** Whether a play that does not loop is over `time` seconds after its start. */
    public finished(time: number): boolean {
        return !this.loop && time * this.fps >= this.#cycle;
    }

    /** The frame shown `time` seconds after the start (the last one when a play that does not loop is over). */
    public frameAt(time: number): FrameRef {
        const cycle = this.#cycle;
        const step = Math.max(0, Math.floor(time * this.fps));
        const at = this.loop ? step % cycle : Math.min(step, cycle - 1);
        const index = at < this.frames.length ? at : cycle - at;
        return this.frames[index] as FrameRef;
    }
}

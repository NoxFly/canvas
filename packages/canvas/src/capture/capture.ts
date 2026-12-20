/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Color } from "../index";
import { canvasToBlob, create2d } from "../render/canvas-factory";
import { warnOnce } from "../render/paint";
import type { Renderer } from "../render/renderer";
import type { Plugin } from "../sketch/plugin";
import type { Sketch } from "../sketch/sketch";
import { download, extensionOf, withExtension } from "./download";
import { Recorder, type RecordOptions } from "./recorder";
import { SvgRenderer } from "./svg-renderer";

/** Settings of {@link capture}. */
export interface CaptureOptions {
    /** Plugin name, unique in a sketch. Default `"capture"`. */
    name?: string;
}

/** Settings of `png()` and `save()`. */
export interface ImageOptions {
    /**
     * Device pixels per CSS pixel of the picture: 4 for a print. The sketch is drawn once more at this ratio, read,
     * then put back, in the same task (its `resize` hooks run). Capped by the largest canvas the browser allows (with
     * a warning). Default: the sketch's.
     */
    pixelRatio?: number;
    /** A color painted under a transparent background. Default: none (white for a JPEG). */
    background?: Color | string | null;
}

/** Settings of `save()`. */
export interface SaveOptions extends ImageOptions {
    /** JPEG and WebP: from 0 to 1. */
    quality?: number;
}

/** Image types by extension. */
const IMAGE_TYPES: Readonly<Record<string, string>> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
};

/** The largest canvas of Chrome, in pixels (Firefox and Safari allow as much or less on a desktop). */
const MAX_AREA = 268_435_456;
const MAX_SIDE = 16_384;

/** A picture asked for, taken after the next frame. */
interface Shot {
    readonly type: string;
    readonly quality: number | undefined;
    readonly options: ImageOptions;
    readonly resolve: (blob: Blob) => void;
    readonly reject: (error: unknown) => void;
}

/** The longest side of a drawing buffer of this renderer. */
function maxSide(renderer: Renderer): number {
    const gl = (renderer as { gl?: WebGL2RenderingContext }).gl;

    if (!gl) {
        return MAX_SIDE;
    }

    const renderbuffer = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number;
    const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    return Math.min(renderbuffer, viewport[0] ?? MAX_SIDE, viewport[1] ?? MAX_SIDE);
}

/** Encodes `canvas` now (the copy is taken in this task), over `background` when there is one. */
function encode(canvas: HTMLCanvasElement, shot: Shot): Promise<Blob> {
    const opaque = shot.type === "image/jpeg";
    const background = shot.options.background ?? (opaque ? "#ffffff" : null);

    if (background === null) {
        return canvasToBlob(canvas, shot.type, shot.quality);
    }

    const { canvas: copy, context } = create2d(canvas.width, canvas.height);
    context.fillStyle = typeof background === "string" ? background : background.toCss();
    context.fillRect(0, 0, copy.width, copy.height);
    context.drawImage(canvas, 0, 0);
    return canvasToBlob(copy, shot.type, shot.quality);
}

/**
 * Takes pictures of a sketch, as a plugin: PNG (high resolution with `pixelRatio`), JPEG, WebP, SVG, and videos in
 * real time. A picture is read right after the next frame is finished (the `afterFrame` hook), in the same task:
 * WebGL needs no `preserveDrawingBuffer`.
 */
export class Capture implements Plugin {
    public readonly name: string;
    #sketch: Sketch | null = null;
    #shots: Shot[] = [];
    /** Between `beforeFrame` and `afterFrame`: a picture asked for now is taken from this frame. */
    #drawing = false;
    /** Drawing at another pixel ratio: those frames are not the next ones. */
    #busy = false;
    readonly #recorders = new Set<Recorder>();

    public constructor(options: CaptureOptions = {}) {
        this.name = options.name ?? "capture";
    }

    /** The sketch it is added to, or null. */
    public get sketch(): Sketch | null {
        return this.#sketch;
    }

    /** True while a video is being recorded: hide what should not be in it. */
    public get recording(): boolean {
        return this.#recorders.size > 0;
    }

    public install(sketch: Sketch): undefined {
        if (this.#sketch !== null && this.#sketch !== sketch) {
            throw new Error(`capture: the plugin "${this.name}" already serves another sketch`);
        }

        this.#sketch = sketch;
        return undefined;
    }

    public beforeFrame(): void {
        this.#drawing = true;
    }

    public afterFrame(sketch: Sketch): void {
        this.#drawing = false;

        if (this.#busy || this.#shots.length === 0) {
            return;
        }

        for (const shot of this.#shots.splice(0)) {
            this.#take(sketch, shot);
        }
    }

    public dispose(): void {
        for (const recorder of [...this.#recorders]) {
            recorder.stop();
        }

        for (const shot of this.#shots.splice(0)) {
            shot.reject(new Error(`capture: the plugin "${this.name}" was removed before the next frame`));
        }

        this.#sketch = null;
    }

    /**
     * A PNG of the next finished frame (effects and HUD included). A sketch that is not running draws one at once.
     * ```
     * const blob = await cap.png({ pixelRatio: 4 });
     * ```
     */
    public png(options: ImageOptions = {}): Promise<Blob> {
        return this.#shoot("image/png", undefined, options);
    }

    /**
     * The frame as it is now, as an SVG document (see {@link SvgRenderer}): every camera, `draw`, the HUD and the
     * plugins, drawn again by an SVG renderer, in CSS pixels. Call it outside the drawing callbacks.
     */
    public svg(options: Pick<ImageOptions, "background"> = {}): string {
        const sketch = this.#require("svg");
        const renderer = new SvgRenderer({ background: options.background ?? null });
        sketch.renderTo(renderer, 1);
        return renderer.toString();
    }

    /**
     * Downloads a picture of the next frame: `.png` (default when the name has no extension), `.jpg`, `.webp`, or
     * `.svg` (the frame as it is now).
     * ```
     * await cap.save("poster.png", { pixelRatio: 4 });
     * ```
     */
    public async save(filename: string, options: SaveOptions = {}): Promise<void> {
        const name = withExtension(filename, "png");
        const extension = extensionOf(name);

        if (extension === "svg") {
            download(this.svg(options), name);
            return;
        }

        const type = IMAGE_TYPES[extension];

        if (type === undefined) {
            throw new Error(`capture.save: unknown extension ".${extension}" (.png, .jpg, .webp or .svg)`);
        }

        const blob = await this.#shoot(type, options.quality, options);
        download(blob, name);
    }

    /**
     * Records a video of the canvas in real time (`MediaRecorder`), as it is shown.
     * ```
     * const rec = cap.record({ seconds: 5 });
     * await rec.save("clip");
     * ```
     */
    public record(options: RecordOptions = {}): Recorder {
        const sketch = this.#require("record");
        const recorder = new Recorder(sketch.canvas, options, (ended: Recorder) => {
            this.#recorders.delete(ended);
        });
        this.#recorders.add(recorder);
        return recorder;
    }

    #require(method: string): Sketch {
        if (this.#sketch === null) {
            throw new Error(`capture.${method}: add the plugin to a sketch first (plugins: [capture()])`);
        }

        return this.#sketch;
    }

    #shoot(type: string, quality: number | undefined, options: ImageOptions): Promise<Blob> {
        const sketch = this.#require("png");
        const blob = new Promise<Blob>((resolve, reject) => {
            this.#shots.push({ type, quality, options, resolve, reject });
        });

        // a sketch that does not run draws no next frame by itself
        if (!sketch.running && !this.#drawing) {
            sketch.redraw();
        }

        return blob;
    }

    /** Reads the canvas for `shot`, after drawing it again at its pixel ratio when it asks for another one. */
    #take(sketch: Sketch, shot: Shot): void {
        try {
            const ratio = this.#ratio(sketch, shot.options.pixelRatio);

            if (ratio === sketch.pixelRatio) {
                encode(sketch.canvas, shot).then(shot.resolve, shot.reject);
                return;
            }

            const setting = sketch.pixelRatioSetting;
            this.#busy = true;

            try {
                // resizes the canvas and draws the frame again, in this task: nothing is shown in between
                sketch.setPixelRatio(ratio);
                encode(sketch.canvas, shot).then(shot.resolve, shot.reject);
            } finally {
                sketch.setPixelRatio(setting);
                this.#busy = false;
            }
        } catch (error) {
            shot.reject(error);
        }
    }

    /** The pixel ratio asked for, capped by the largest canvas of the renderer. */
    #ratio(sketch: Sketch, asked: number | undefined): number {
        if (asked === undefined) {
            return sketch.pixelRatio;
        }

        if (!(asked > 0 && Number.isFinite(asked))) {
            throw new RangeError(`capture: pixelRatio must be a positive number, got ${asked}`);
        }

        const side = maxSide(sketch.renderer);
        const width = Math.max(1, sketch.width);
        const height = Math.max(1, sketch.height);
        const area = Math.sqrt(MAX_AREA / (width * height));
        const largest = Math.min(side / width, side / height, area);

        if (asked <= largest) {
            return asked;
        }

        const capped = Math.floor(largest * 1000) / 1000;
        warnOnce("capture-ratio", `capture: pixelRatio ${asked} is more than the browser allows, ${capped} is used.`);
        return capped;
    }
}

/**
 * The capture plugin: pictures and videos of a sketch.
 * ```
 * const cap = capture();
 * createSketch({ plugins: [cap], ... });
 * await cap.save("poster.png", { pixelRatio: 4 });
 * ```
 */
export function capture(options: CaptureOptions = {}): Capture {
    return new Capture(options);
}

/** The capture plugin of `sketch`, added at the first call (global mode: `saveCanvas`, `saveSvg`). */
export function captureOf(sketch: Sketch): Capture {
    const found = sketch.plugins.find((plugin: Plugin) => plugin instanceof Capture);

    if (found) {
        return found as Capture;
    }

    const added = new Capture({ name: "capture/global" });
    sketch.use(added);
    return added;
}

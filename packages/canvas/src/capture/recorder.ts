/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Color } from "../index";
import { type Context2D, canvasToBlob, create2d } from "../render/canvas-factory";
import type { Sketch } from "../sketch/sketch";
import { download, withExtension } from "./download";
import { GifEncoder, type GifOptions } from "./gif";
import { ZipWriter } from "./zip";

/** What `capture().record()` makes: a video, an animated GIF, or a zip of numbered PNG frames. */
export type RecordFormat = "video" | "gif" | "frames";

/** Settings of `capture().record()`. The GIF settings (`colors`, `dither`, `palette`, `loop`…) only for a GIF. */
export interface RecordOptions extends GifOptions {
    /** Default `"video"`. */
    format?: RecordFormat;
    /** Stops by itself after this many seconds (of the file); without it or `frames`, it records until `stop()`. */
    seconds?: number;
    /** Stops by itself after this many frames (wins over `seconds`). */
    frames?: number;
    /**
     * Frames per second of the file. Default: 30 for a GIF, 60 for frames and an exact video; a video in real time
     * takes every frame the sketch draws.
     */
    fps?: number;
    /**
     * Frame-perfect, offline: the sketch leaves the real clock, each frame is `1 / fps` seconds of simulated time
     * later than the one before, drawn and read as slowly as it takes; then it goes on without a time jump. Default
     * `true` for a GIF and frames, `false` for a video (real time, as the screen shows it).
     */
    exact?: boolean;
    /** A video type `MediaRecorder` can write (`"video/webm;codecs=vp9"`). Default: MP4 (H.264) when the browser can, else WebM. */
    mimeType?: string;
    /** Video bits per second. Default 8 000 000. */
    bitrate?: number;
    /** GIF width in pixels, the height following. Default: the width of the sketch in CSS pixels. */
    width?: number;
    /** GIF: the color under the transparent parts of the canvas, unless `transparent`. Default white. */
    background?: Color | string | null;
    /** Frames: each PNG as it is made, with its index (it still goes into the zip). */
    onFrame?(blob: Blob, index: number): void;
}

/** What turns the frames into a file. */
interface Sink {
    readonly mimeType: string;
    readonly extension: string;
    /** Reads the canvas now, in the task of the frame; settles once the frame is encoded. */
    read(canvas: HTMLCanvasElement, index: number): Promise<void>;
    finish(): Promise<Blob>;
    /** Stops at once, the file is not made. */
    abort(): void;
}

/** In order of preference: MP4 plays everywhere, WebM is what most browsers record. */
const VIDEO_TYPES = [
    "video/mp4;codecs=avc1",
    "video/mp4",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
];

/** Frames being encoded at once while recording offline: memory stays bounded, the worker stays busy. */
const MAX_PENDING = 4;
/** Milliseconds of frames drawn offline between two frames shown on the page. */
const BUDGET = 12;

/** The first video type this browser records, or null. */
function videoType(): string | null {
    for (const type of VIDEO_TYPES) {
        if (MediaRecorder.isTypeSupported(type)) {
            return type;
        }
    }

    return null;
}

function animationFrame(): Promise<void> {
    return new Promise(resolve => {
        requestAnimationFrame(() => resolve());
    });
}

/** `MediaRecorder` on `canvas.captureStream()`: every frame shown, or only those asked for (`requestFrame`). */
class VideoSink implements Sink {
    public readonly mimeType: string;
    public readonly extension: string;
    readonly #recorder: MediaRecorder;
    readonly #stream: MediaStream;
    readonly #done: Promise<Blob>;

    public constructor(
        canvas: HTMLCanvasElement,
        options: RecordOptions,
        exact: boolean,
        onFail: (e: unknown) => void,
    ) {
        if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
            throw new Error("capture.record: this browser cannot record a canvas (no MediaRecorder or captureStream)");
        }

        const mimeType = options.mimeType ?? videoType();

        if (mimeType === null) {
            throw new Error("capture.record: this browser records no video type it knows (MP4, WebM)");
        }

        this.mimeType = mimeType;
        this.extension = mimeType.startsWith("video/mp4") ? "mp4" : "webm";

        // 0: no frame unless asked for, at the exact moment it is drawn
        if (exact) {
            this.#stream = canvas.captureStream(0);
        } else {
            this.#stream = options.fps === undefined ? canvas.captureStream() : canvas.captureStream(options.fps);
        }

        this.#recorder = new MediaRecorder(this.#stream, {
            mimeType,
            videoBitsPerSecond: options.bitrate ?? 8_000_000,
        });

        const chunks: Blob[] = [];
        this.#recorder.ondataavailable = (event: BlobEvent): void => {
            if (event.data.size > 0) {
                chunks.push(event.data);
            }
        };

        this.#done = new Promise<Blob>((resolve, reject) => {
            this.#recorder.onstop = (): void => {
                this.#release();
                resolve(new Blob(chunks, { type: mimeType }));
            };
            this.#recorder.onerror = (event: Event): void => {
                this.#release();
                const error = (event as Event & { error?: unknown }).error ?? new Error("capture.record: it failed");
                reject(error);
                onFail(error);
            };
        });
        // the error is given to onFail, and again by finish()
        this.#done.catch(() => undefined);
        this.#recorder.start();
    }

    public read(): Promise<void> {
        const track = this.#stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
        track?.requestFrame();
        return Promise.resolve();
    }

    public finish(): Promise<Blob> {
        if (this.#recorder.state !== "inactive") {
            this.#recorder.stop();
        }

        return this.#done;
    }

    public abort(): void {
        void this.finish().catch(() => undefined);
    }

    #release(): void {
        for (const track of this.#stream.getTracks()) {
            track.stop();
        }
    }
}

/** An animated GIF: each frame scaled into a canvas of the GIF size, read, and encoded in a worker. */
class GifSink implements Sink {
    public readonly mimeType = "image/gif";
    public readonly extension = "gif";
    readonly #encoder: GifEncoder;
    readonly #context: Context2D;
    readonly #background: string | null;

    public constructor(sketch: Sketch, options: RecordOptions, fps: number) {
        const width = Math.max(1, Math.round(options.width ?? sketch.width));
        const ratio = sketch.canvas.height / Math.max(1, sketch.canvas.width);
        const height = Math.max(1, Math.round(width * ratio));
        this.#encoder = new GifEncoder(width, height, { ...options, fps });
        this.#context = create2d(width, height, { willReadFrequently: true }).context;
        this.#context.imageSmoothingQuality = "high";
        const background = options.background === undefined ? "#ffffff" : options.background;

        if (options.transparent || background === null) {
            this.#background = null;
        } else {
            this.#background = typeof background === "string" ? background : background.toCss();
        }
    }

    public read(canvas: HTMLCanvasElement): Promise<void> {
        const context = this.#context;
        const { width, height } = this.#encoder;

        if (this.#background === null) {
            context.clearRect(0, 0, width, height);
        } else {
            context.fillStyle = this.#background;
            context.fillRect(0, 0, width, height);
        }

        context.drawImage(canvas, 0, 0, width, height);
        const pixels = context.getImageData(0, 0, width, height).data;
        return this.#encoder.add(pixels);
    }

    public finish(): Promise<Blob> {
        return this.#encoder.finish();
    }

    public abort(): void {
        // nothing to stop: the frames on their way are dropped with the encoder
    }
}

/** A zip of PNG frames, `frame-0000.png` on. */
class FramesSink implements Sink {
    public readonly mimeType = "application/zip";
    public readonly extension = "zip";
    readonly #zip = new ZipWriter();
    readonly #digits: number;
    readonly #onFrame: ((blob: Blob, index: number) => void) | undefined;

    public constructor(total: number | null, onFrame: ((blob: Blob, index: number) => void) | undefined) {
        this.#digits = Math.max(4, String(total ?? 0).length);
        this.#onFrame = onFrame;
    }

    public async read(canvas: HTMLCanvasElement, index: number): Promise<void> {
        const blob = await canvasToBlob(canvas, "image/png");
        const number = String(index).padStart(this.#digits, "0");
        await this.#zip.add(`frame-${number}.png`, blob);
        this.#onFrame?.(blob, index);
    }

    public finish(): Promise<Blob> {
        return Promise.resolve(this.#zip.finish());
    }

    public abort(): void {
        // the PNG on their way are dropped with the zip
    }
}

/**
 * A recording of the sketch, made by `capture().record()`: a video (`MediaRecorder`), an animated GIF or a zip of
 * PNG frames. In real time, it films the canvas as it is shown; `exact`, it steps the sketch itself, frame by frame
 * (`ticker.advance`), and the same sketch gives the same file on any machine.
 * ```
 * const gif = cap.record({ format: "gif", seconds: 4 });
 * await gif.save("loop");   // loop.gif
 * ```
 */
export class Recorder {
    public readonly format: RecordFormat;
    /** Whether it steps the sketch itself, frame by frame. */
    public readonly exact: boolean;
    /** Frames per second of the file; null for a video in real time that takes every frame drawn. */
    public readonly fps: number | null;
    /** The type of the file: the video type `MediaRecorder` writes, `image/gif`, or `application/zip`. */
    public readonly mimeType: string;
    /** `"mp4"`, `"webm"`, `"gif"` or `"zip"`. */
    public readonly extension: string;
    /** The file, once the recording has stopped and every frame is encoded. */
    public readonly result: Promise<Blob>;
    readonly #sketch: Sketch;
    readonly #sink: Sink;
    readonly #onEnd: (recorder: Recorder) => void;
    readonly #total: number | null;
    readonly #seconds: number | null;
    readonly #start: number = performance.now();
    readonly #pending = new Set<Promise<void>>();
    #end: number | null = null;
    #settled = false;
    #frames = 0;
    /** The frame being drawn goes into the file. */
    #want = false;
    /** In real time: when the next frame is due (ms). */
    #next = Number.NaN;
    #timer: ReturnType<typeof setTimeout> | undefined;
    #resolve: (blob: Blob) => void = () => undefined;
    #reject: (error: unknown) => void = () => undefined;

    /** @internal Made by `capture().record()`; `onEnd` runs when it stops. */
    public constructor(sketch: Sketch, options: RecordOptions, onEnd: (recorder: Recorder) => void) {
        const format = options.format ?? "video";
        const video = format === "video";

        if (format !== "video" && format !== "gif" && format !== "frames") {
            throw new Error(`capture.record: unknown format "${String(format)}"`);
        }

        this.format = format;
        this.exact = options.exact ?? !video;
        const fallback = format === "gif" ? 30 : 60;
        const fps = video && !this.exact ? (options.fps ?? null) : (options.fps ?? fallback);

        if (fps !== null && !(fps > 0 && Number.isFinite(fps))) {
            throw new RangeError(`capture.record: fps must be a positive number, got ${fps}`);
        }

        this.fps = format === "gif" && fps !== null ? Math.min(fps, 50) : fps;
        this.#sketch = sketch;
        this.#onEnd = onEnd;
        this.#seconds = options.seconds ?? null;
        const frames =
            options.frames ?? (this.#seconds !== null && this.fps !== null ? this.#seconds * this.fps : null);
        this.#total = frames === null ? null : Math.max(1, Math.round(frames));
        this.result = new Promise<Blob>((resolve, reject) => {
            this.#resolve = resolve;
            this.#reject = reject;
        });

        if (format === "gif") {
            this.#sink = new GifSink(sketch, options, fps ?? 30);
        } else if (format === "frames") {
            this.#sink = new FramesSink(this.#total, options.onFrame);
        } else {
            this.#sink = new VideoSink(sketch.canvas, options, this.exact, (error: unknown) => this.#fail(error));
        }

        this.mimeType = this.#sink.mimeType;
        this.extension = this.#sink.extension;

        if (this.exact) {
            this.#drive().catch((error: unknown) => this.#fail(error));
        } else if (video && this.#seconds !== null) {
            this.#timer = setTimeout(() => this.stop(), this.#seconds * 1000);
        }
    }

    /** True until it stops. */
    public get recording(): boolean {
        return this.#end === null;
    }

    /** Frames read so far (not counted for a video in real time). */
    public get frameCount(): number {
        return this.#frames;
    }

    /** Seconds recorded so far: of the file when it is exact, of real time otherwise. */
    public get elapsed(): number {
        if (this.exact && this.fps !== null) {
            return this.#frames / this.fps;
        }

        const end = this.#end ?? performance.now();
        return (end - this.#start) / 1000;
    }

    /** From 0 to 1 over `frames` or `seconds`; 0 without them. */
    public get progress(): number {
        let share = 0;

        if (this.#total !== null && !(this.format === "video" && !this.exact)) {
            share = this.#frames / this.#total;
        } else if (this.#seconds !== null) {
            share = this.elapsed / this.#seconds;
        }

        return Math.min(1, share);
    }

    /** Ends the recording now; `result` then gives the file, once the frames on their way are encoded. */
    public stop(): void {
        if (this.#end !== null) {
            return;
        }

        this.#end = performance.now();
        clearTimeout(this.#timer);
        void this.#finish();
    }

    /** Waits for the end of the recording, then downloads it; the extension is added to a name without one. */
    public async save(filename: string): Promise<void> {
        const blob = await this.result;
        download(blob, withExtension(filename, this.extension));
    }

    /** @internal At `beforeFrame`: whether the frame about to be drawn goes into the file. */
    public wantsFrame(now: number): boolean {
        if (this.#end !== null) {
            return false;
        }

        if (this.exact) {
            return this.#want;
        }

        // a video in real time films every frame shown
        if (this.fps === null || this.format === "video") {
            return true;
        }

        const interval = 1000 / this.fps;

        if (!(now >= this.#next - 1 || Number.isNaN(this.#next))) {
            return false;
        }

        // keep the phase so the rate holds, unless far behind
        const restarts = Number.isNaN(this.#next) || this.#next + interval < now;
        this.#next = restarts ? now + interval : this.#next + interval;
        this.#want = true;
        return true;
    }

    /** @internal At `afterFrame`: reads the canvas when this frame was wanted. */
    public readFrame(canvas: HTMLCanvasElement): void {
        if (!this.#want) {
            return;
        }

        this.#want = false;
        const index = this.#frames++;
        let reading: Promise<void>;

        // an error ends the recording, never the sketch
        try {
            reading = this.#sink.read(canvas, index);
        } catch (error) {
            reading = Promise.reject(error);
        }

        const done = reading.then(
            () => {
                this.#pending.delete(done);
            },
            (error: unknown) => {
                this.#pending.delete(done);
                this.#fail(error);
            },
        );
        this.#pending.add(done);

        if (this.#total !== null && this.#frames >= this.#total) {
            this.stop();
        }
    }

    /** Offline: pauses the ticker, then draws each frame `1 / fps` later, as fast as encoding allows. */
    async #drive(): Promise<void> {
        const sketch = this.#sketch;
        await sketch.ready;
        const ticker = sketch.ticker;
        const resume = ticker.running;
        const fps = this.fps ?? 60;
        const video = this.format === "video";
        ticker.pause();
        let due = performance.now();

        try {
            while (this.recording && !ticker.destroyed) {
                await animationFrame();
                const start = performance.now();

                // a video is filmed in real time, by its timestamps: one frame when it is due, shown as it is
                if (video && start < due - 1) {
                    continue;
                }

                due = Math.max(due + 1000 / fps, start);

                do {
                    this.#shoot(sketch, 1 / fps);
                } while (
                    !video
                    && this.recording
                    && this.#pending.size < MAX_PENDING
                    && performance.now() - start < BUDGET
                );

                // what the page shows: the last frame again, drawn for the screen (its HUD, a progress bar)
                if (!video) {
                    sketch.redraw();
                }

                while (this.#pending.size >= MAX_PENDING) {
                    await Promise.race(this.#pending);
                }
            }
        } finally {
            if (resume && !ticker.destroyed) {
                ticker.resume();
            }
        }
    }

    /** One frame of the file: the next step of the ticker, or the same frame again for a sketch that sits it out. */
    #shoot(sketch: Sketch, seconds: number): void {
        this.#want = true;
        sketch.ticker.advance(seconds);

        if (this.#want) {
            sketch.redraw();
        }

        if (this.#want) {
            this.#want = false;
            throw new Error("capture.record: the sketch draws no frame (stopped by an error?)");
        }
    }

    async #finish(): Promise<void> {
        try {
            await Promise.all(this.#pending);
            const blob = await this.#sink.finish();
            this.#settle(null, blob);
        } catch (error) {
            this.#settle(error, null);
        }
    }

    #fail(error: unknown): void {
        this.#end ??= performance.now();
        this.#sink.abort();
        this.#settle(error, null);
    }

    #settle(error: unknown, blob: Blob | null): void {
        if (this.#settled) {
            return;
        }

        this.#settled = true;
        this.#end ??= performance.now();
        clearTimeout(this.#timer);
        this.#onEnd(this);

        if (blob === null) {
            this.#reject(error);
        } else {
            this.#resolve(blob);
        }
    }
}

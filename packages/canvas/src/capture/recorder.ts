/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { download, withExtension } from "./download";

/** What `capture().record()` makes: a video, recorded in real time. */
export type RecordFormat = "video";

/** Settings of `capture().record()`. */
export interface RecordOptions {
    /** Default `"video"`. */
    format?: RecordFormat;
    /** Stops by itself after this many seconds; without, it records until `stop()`. */
    seconds?: number;
    /** Frames per second of the video. Default: one per frame the sketch draws. */
    fps?: number;
    /** A type `MediaRecorder` can write (`"video/webm;codecs=vp9"`). Default: MP4 (H.264) when the browser can, else WebM. */
    mimeType?: string;
    /** Bits per second. Default 8 000 000. */
    bitrate?: number;
}

/** In order of preference: MP4 plays everywhere, WebM is what most browsers record. */
const VIDEO_TYPES = [
    "video/mp4;codecs=avc1",
    "video/mp4",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
];

/** The first video type this browser records, or null. */
function videoType(): string | null {
    for (const type of VIDEO_TYPES) {
        if (MediaRecorder.isTypeSupported(type)) {
            return type;
        }
    }

    return null;
}

/**
 * A recording of the canvas, made by `capture().record()`: `canvas.captureStream()` through a `MediaRecorder`, in
 * real time. The canvas is filmed as it is shown, effects and HUD included: hide what should not be in it.
 * ```
 * const rec = cap.record({ seconds: 5 });
 * await rec.save("clip");   // clip.mp4 or clip.webm
 * ```
 */
export class Recorder {
    public readonly format: RecordFormat = "video";
    /** The type of the file, as `MediaRecorder` writes it. */
    public readonly mimeType: string;
    /** `"mp4"` or `"webm"`, from the type. */
    public readonly extension: string;
    /** The file, once the recording has stopped. */
    public readonly result: Promise<Blob>;
    readonly #recorder: MediaRecorder;
    readonly #stream: MediaStream;
    readonly #seconds: number | null;
    readonly #start: number;
    #end: number | null = null;
    #timer: ReturnType<typeof setTimeout> | undefined;

    /** @internal Made by `capture().record()`; `onEnd` runs when it stops. */
    public constructor(canvas: HTMLCanvasElement, options: RecordOptions, onEnd: (recorder: Recorder) => void) {
        const format = options.format ?? "video";

        if (format !== "video") {
            throw new Error(`capture.record: unknown format "${String(format)}"`);
        }

        if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
            throw new Error("capture.record: this browser cannot record a canvas (no MediaRecorder or captureStream)");
        }

        const mimeType = options.mimeType ?? videoType();

        if (mimeType === null) {
            throw new Error("capture.record: this browser records no video type it knows (MP4, WebM)");
        }

        this.mimeType = mimeType;
        this.extension = mimeType.startsWith("video/mp4") ? "mp4" : "webm";
        this.#seconds = options.seconds ?? null;
        this.#stream = options.fps === undefined ? canvas.captureStream() : canvas.captureStream(options.fps);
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

        this.result = new Promise<Blob>((resolve, reject) => {
            this.#recorder.onstop = (): void => {
                this.#finish(onEnd);
                resolve(new Blob(chunks, { type: mimeType }));
            };
            this.#recorder.onerror = (event: Event): void => {
                this.#finish(onEnd);
                const error = (event as Event & { error?: unknown }).error;
                reject(error ?? new Error("capture.record: the recording failed"));
            };
        });

        this.#start = performance.now();
        this.#recorder.start();

        if (this.#seconds !== null) {
            this.#timer = setTimeout(() => this.stop(), this.#seconds * 1000);
        }
    }

    /** True until it stops. */
    public get recording(): boolean {
        return this.#end === null;
    }

    /** Seconds recorded so far (real time). */
    public get elapsed(): number {
        const end = this.#end ?? performance.now();
        return (end - this.#start) / 1000;
    }

    /** From 0 to 1 over `seconds`; 0 without `seconds`. */
    public get progress(): number {
        if (this.#seconds === null) {
            return 0;
        }

        const share = this.elapsed / this.#seconds;
        return Math.min(1, share);
    }

    /** Ends the recording now; `result` then gives the file. */
    public stop(): void {
        if (this.#end !== null) {
            return;
        }

        this.#end = performance.now();
        clearTimeout(this.#timer);

        if (this.#recorder.state !== "inactive") {
            this.#recorder.stop();
        }
    }

    /** Waits for the end of the recording, then downloads it; the extension is added to a name without one. */
    public async save(filename: string): Promise<void> {
        const blob = await this.result;
        download(blob, withExtension(filename, this.extension));
    }

    #finish(onEnd: (recorder: Recorder) => void): void {
        this.#end ??= performance.now();
        clearTimeout(this.#timer);

        for (const track of this.#stream.getTracks()) {
            track.stop();
        }

        onEnd(this);
    }
}

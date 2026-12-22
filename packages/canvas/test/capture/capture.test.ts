/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Capture, capture, download } from "../../src/capture/index";
import { createSketch, type Graphics, Random, type Sketch, type SketchOptions } from "../../src/index";
import { createWorld } from "../../src/world/index";
import { ctxLog, fakeCtx } from "../helpers/env";
import { type DecodedFrame, decodeGif } from "../helpers/gif-decoder";

/** requestAnimationFrame stepped by hand. */
const callbacks = new Map<number, FrameRequestCallback>();
let nextId = 1;
let now = 1000;

function frame(ms = 1000 / 60): void {
    now += ms;
    const pending = [...callbacks.values()];
    callbacks.clear();

    for (const cb of pending) {
        cb(now);
    }
}

const sketches: Sketch[] = [];

/** What happened, in order: the drawing callbacks and the reads of a canvas (`read <width>`). */
const events: string[] = [];

/** Lets the promises and the timers of zero delay run. */
function flush(): Promise<void> {
    return new Promise(resolve => {
        setTimeout(resolve, 0);
    });
}

/** The value the last frame drew: the fake canvas reads it back as the gray of every pixel. */
let shown = 0;

function make(options: SketchOptions = {}): Sketch {
    const sketch = createSketch({ size: { width: 200, height: 100 }, pixelRatio: 2, ...options });
    sketches.push(sketch);
    return sketch;
}

/** A sketch with the capture plugin, running once its setup is done. */
async function started(options: SketchOptions = {}): Promise<{ sketch: Sketch; cap: Capture }> {
    const cap = capture();
    const sketch = make({
        plugins: [cap],
        drawHud(): void {
            events.push("hud");
        },
        ...options,
    });
    await sketch.ready;
    return { sketch, cap };
}

beforeEach(() => {
    window.requestAnimationFrame = (cb: FrameRequestCallback): number => {
        callbacks.set(nextId, cb);
        return nextId++;
    };
    window.cancelAnimationFrame = (id: number): void => {
        callbacks.delete(id);
    };
    events.length = 0;

    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
        this: HTMLCanvasElement,
        done: BlobCallback,
        type?: string,
    ): void {
        events.push(`read ${this.width}`);
        done(new Blob(["pixels"], { type: type ?? "image/png" }));
    });
});

afterEach(() => {
    for (const sketch of sketches.splice(0)) {
        sketch.destroy();
    }

    callbacks.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    delete (fakeCtx as Record<string, unknown>).getImageData;
});

describe("capture: pictures", () => {
    it("reads the next frame once it is finished, HUD included", async () => {
        const { cap } = await started();
        const blob = cap.png();
        expect(events).toEqual([]);
        frame();
        expect(events).toEqual(["hud", "read 400"]);
        await expect(blob).resolves.toBeInstanceOf(Blob);
        frame();
        expect(events).toEqual(["hud", "read 400", "hud"]);
    });

    it("draws a frame at once for a sketch that does not run", async () => {
        const { sketch, cap } = await started();
        sketch.pause();
        const blob = await cap.png();
        expect(blob.type).toBe("image/png");
        expect(events).toEqual(["hud", "read 400"]);
    });

    it("takes a picture asked for while drawing from that same frame, without drawing another", async () => {
        let blob: Promise<Blob> | null = null;
        const cap = capture();
        const sketch = make({
            plugins: [cap],
            draw(): void {
                blob ??= cap.png();
            },
            drawHud(): void {
                events.push("hud");
            },
        });
        await sketch.ready;
        sketch.pause();
        sketch.redraw();
        expect(events).toEqual(["hud", "read 400"]);
        await expect(blob).resolves.toBeInstanceOf(Blob);
    });

    it("draws again at another pixel ratio in the same task, then puts the canvas back", async () => {
        const resized: number[] = [];
        const { sketch, cap } = await started({
            resize(_w: number, _h: number, s: Sketch): void {
                resized.push(s.pixelRatio);
            },
        });
        const blob = cap.png({ pixelRatio: 4 });
        frame();
        await blob;
        expect(events).toEqual(["hud", "hud", "read 800", "hud"]);
        expect(resized).toEqual([4, 2]);
        expect([sketch.pixelRatio, sketch.pixelRatioSetting, sketch.canvas.width]).toEqual([2, 2, 400]);
    });

    it("gives back the 'auto' pixel ratio", async () => {
        const { sketch, cap } = await started({ pixelRatio: "auto" });
        sketch.pause();
        await cap.png({ pixelRatio: 3 });
        expect(events).toContain("read 600");
        expect(sketch.pixelRatioSetting).toBe("auto");
    });

    it("caps the pixel ratio to the largest canvas, with a warning", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const { sketch, cap } = await started();
        sketch.pause();
        await cap.png({ pixelRatio: 1000 });
        expect(events).toContain("read 16384");
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("pixelRatio 1000"));
        await expect(cap.png({ pixelRatio: -1 })).rejects.toThrow("positive");
    });

    it("paints a background under the picture on a copy", async () => {
        const { sketch, cap } = await started();
        sketch.pause();
        ctxLog.length = 0;
        await cap.png({ background: "#123456" });
        expect(ctxLog).toContainEqual(["fillStyle=", "#123456"]);
        expect(ctxLog).toContainEqual(["drawImage", sketch.canvas, 0, 0]);
    });

    it("rejects the pictures still waiting when it is removed", async () => {
        const { sketch, cap } = await started();
        const blob = cap.png();
        sketch.unuse("capture");
        await expect(blob).rejects.toThrow("removed");
        expect(() => cap.png()).toThrow("add the plugin");
    });

    it("refuses a second sketch", async () => {
        const { cap } = await started();
        expect(() => make({ plugins: [cap] })).toThrow("another sketch");
    });
});

describe("capture: files", () => {
    function catchDownloads(): { names: string[]; blobs: Blob[] } {
        const names: string[] = [];
        const blobs: Blob[] = [];
        vi.stubGlobal("URL", {
            createObjectURL: (blob: Blob): string => {
                blobs.push(blob);
                return "blob:test";
            },
            revokeObjectURL: (): void => undefined,
        });

        vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement): void {
            names.push(this.download);
        });

        return { names, blobs };
    }

    it("downloads a picture, PNG by default, JPEG on a white background", async () => {
        const files = catchDownloads();
        const { sketch, cap } = await started();
        sketch.pause();
        await cap.save("poster");
        ctxLog.length = 0;
        await cap.save("photo.JPG", { quality: 0.8 });
        expect(files.names).toEqual(["poster.png", "photo.JPG"]);
        expect(files.blobs.map((b: Blob) => b.type)).toEqual(["image/png", "image/jpeg"]);
        expect(ctxLog).toContainEqual(["fillStyle=", "#ffffff"]);
        await expect(cap.save("clip.gif")).rejects.toThrow('unknown extension ".gif"');
    });

    it("downloads an SVG document of the frame", async () => {
        const files = catchDownloads();
        const { cap } = await started({ background: "#202020" });
        await cap.save("art.svg");
        expect(files.names).toEqual(["art.svg"]);
        expect(files.blobs[0]?.type).toBe("image/svg+xml");
        await expect(files.blobs[0]?.text()).resolves.toContain('fill="#202020"');
    });

    it("downloads a text or a blob", () => {
        const files = catchDownloads();
        download("{}", "data.json");
        download(new Blob(["x"]), "x.bin");
        expect(files.names).toEqual(["data.json", "x.bin"]);
        expect(files.blobs[0]?.type).toBe("application/json");
    });
});

describe("capture: SVG", () => {
    it("draws the frame as it is now with every part of the sketch, without touching the canvas", async () => {
        const world = createWorld();
        world.spawn({ x: 0, y: 0, shape: { type: "circle", radius: 10 }, fill: "#ff0000" });
        const { sketch, cap } = await started({
            background: "#000000",
            draw(g: Graphics, alpha: number): void {
                world.draw(g, alpha);
                g.noStroke().fill("#00ff00").rect(-5, -5, 10, 10);
            },
            drawHud(g: Graphics): void {
                g.fill("#ffffff").text("score", 4, 4);
            },
        });
        sketch.use({
            name: "marker",
            afterDraw(g: Graphics): void {
                g.fill("#0000ff").circle(0, 0, 1);
            },
        });
        const frames = sketch.frameCount;
        ctxLog.length = 0;
        const doc = new DOMParser().parseFromString(cap.svg(), "image/svg+xml");
        expect(ctxLog).toEqual([]);
        expect(sketch.frameCount).toBe(frames);
        const names = [...doc.documentElement.children].map((e: Element) => e.tagName);
        expect(names).toEqual(["rect", "path", "rect", "circle", "text"]);
        expect(doc.documentElement.getAttribute("viewBox")).toBe("0 0 200 100");
        // the world is Y up, centered: (0, 0) is the middle of the canvas
        expect(doc.querySelector("path")?.getAttribute("transform")).toBe("matrix(1 0 0 -1 100 50)");
        expect(doc.querySelector("text")?.textContent).toBe("score");
    });
});

describe("capture: video", () => {
    class FakeRecorder {
        public static supported = ["video/webm;codecs=vp9", "video/webm"];
        public static last: FakeRecorder | null = null;
        public state = "inactive";
        public ondataavailable: ((event: { data: Blob }) => void) | null = null;
        public onstop: (() => void) | null = null;
        public onerror: ((event: Event) => void) | null = null;
        public readonly options: MediaRecorderOptions;

        public constructor(_stream: unknown, options: MediaRecorderOptions) {
            this.options = options;
            FakeRecorder.last = this;
        }

        public static isTypeSupported(type: string): boolean {
            return FakeRecorder.supported.includes(type);
        }

        public start(): void {
            this.state = "recording";
        }

        public stop(): void {
            this.state = "inactive";
            this.ondataavailable?.({ data: new Blob(["frames"]) });
            this.onstop?.();
        }
    }

    const tracks: { stopped: boolean; requested: number }[] = [];
    let fps: unknown[] = [];

    beforeEach(() => {
        tracks.length = 0;
        fps = [];
        vi.stubGlobal("MediaRecorder", FakeRecorder);
        HTMLCanvasElement.prototype.captureStream = (frameRate?: number): MediaStream => {
            fps.push(frameRate);
            const track = {
                stopped: false,
                requested: 0,
                stop(): void {
                    this.stopped = true;
                },
                requestFrame(): void {
                    this.requested++;
                },
            };
            tracks.push(track);
            return { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
        };
    });

    it("films an exact video one frame at a time, when each is due on the real clock", async () => {
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const { sketch, cap } = await started();
        frame();
        const rec = cap.record({ exact: true, frames: 3, fps: 30 });
        expect([rec.exact, rec.fps, fps]).toEqual([true, 30, [0]]);
        await flush();
        const steps = sketch.stepCount;

        for (let i = 0; i < 6 && rec.recording; i++) {
            frame();
            await flush();
        }

        await rec.result;
        // 60 Hz on screen, 30 frames per second in the file: one frame every other display frame
        expect([tracks[0]?.requested, sketch.stepCount - steps, sketch.ticker.running]).toEqual([3, 6, true]);
    });

    it("records the canvas for a number of seconds, in the first type the browser knows", async () => {
        vi.useFakeTimers();
        const { cap } = await started();
        const rec = cap.record({ seconds: 5, fps: 30 });
        expect([rec.mimeType, rec.extension, rec.recording, cap.recording]).toEqual([
            "video/webm;codecs=vp9",
            "webm",
            true,
            true,
        ]);
        expect(fps).toEqual([30]);
        expect(FakeRecorder.last?.options.videoBitsPerSecond).toBe(8_000_000);
        vi.advanceTimersByTime(2500);
        expect(rec.progress).toBeCloseTo(0.5, 1);
        vi.advanceTimersByTime(2500);
        const blob = await rec.result;
        expect([blob.type, rec.recording, cap.recording, tracks[0]?.stopped]).toEqual([
            "video/webm;codecs=vp9",
            false,
            false,
            true,
        ]);
        expect(rec.progress).toBe(1);
    });

    it("prefers MP4, and stops when asked or when the plugin is removed", async () => {
        FakeRecorder.supported = ["video/mp4;codecs=avc1", "video/webm"];
        const { sketch, cap } = await started();
        const rec = cap.record();
        expect(rec.extension).toBe("mp4");
        expect(rec.progress).toBe(0);
        sketch.unuse("capture");
        await expect(rec.result).resolves.toBeInstanceOf(Blob);
        expect(rec.recording).toBe(false);
    });

    it("says what is missing", async () => {
        const { cap } = await started();
        expect(() => cap.record({ format: "webp" as "video" })).toThrow('unknown format "webp"');
        vi.stubGlobal("MediaRecorder", undefined);
        expect(() => cap.record()).toThrow("no MediaRecorder");
    });
});

describe("capture: GIF and frames", () => {
    /** A sketch whose every step counts, and whose pixels are the count of the frame drawn. */
    async function counting(options: SketchOptions = {}): Promise<{ sketch: Sketch; cap: Capture }> {
        fakeCtx.getImageData = (_x: number, _y: number, w: number, h: number): ImageData =>
            ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(shown) }) as unknown as ImageData;
        let steps = 0;
        const made = await started({
            update(): void {
                steps++;
            },
            draw(): void {
                shown = steps;
            },
            drawHud(): void {
                events.push(made.cap.capturing ? "hidden" : "hud");
            },
            ...options,
        });
        return made;
    }

    /** Runs display frames until the recording is over. */
    async function until(recording: { recording: boolean }): Promise<void> {
        await flush();

        for (let i = 0; i < 20 && recording.recording; i++) {
            frame();
            await flush();
        }
    }

    it("steps the sketch itself for an exact GIF, then goes on without a time jump", async () => {
        // the frames drawn in one display frame stop after a budget of real time: on the clock of the test, it
        // does not run out, and the three frames are drawn in one display frame however loaded the machine is
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const { sketch, cap } = await counting();
        frame();
        const before = sketch.stepCount;
        const gif = cap.record({ format: "gif", frames: 3, fps: 30, width: 20 });
        expect([gif.exact, gif.fps, gif.mimeType, gif.extension]).toEqual([true, 30, "image/gif", "gif"]);
        await flush();
        expect(sketch.ticker.running).toBe(false);
        events.length = 0;
        frame();
        await flush();
        // three frames of two steps each, without the HUD, then the last one again for the screen
        expect(events).toEqual(["hidden", "hidden", "hidden", "hud"]);
        expect([gif.recording, gif.frameCount, gif.progress, gif.elapsed]).toEqual([false, 3, 1, 0.1]);
        const decoded = decodeGif(new Uint8Array(await (await gif.result).arrayBuffer()));
        expect([decoded.width, decoded.height]).toEqual([20, 10]);
        expect(decoded.frames.map(f => f.delay)).toEqual([3, 3, 4]);
        expect(decoded.frames.map(f => f.pixels[0])).toEqual([before + 2, before + 4, before + 6]);
        expect([sketch.ticker.running, cap.recording]).toEqual([true, false]);
        frame();
        frame();
        expect(sketch.stepCount).toBe(before + 7);
    });

    it("gives the same exact GIF on a slow machine, one frame per display frame", async () => {
        // each read of the clock is 20 ms later: the budget of a display frame runs out after one frame
        let clock = now;

        vi.spyOn(performance, "now").mockImplementation((): number => {
            clock = Math.max(clock + 20, now);
            return clock;
        });

        const { sketch, cap } = await counting();
        frame();
        const before = sketch.stepCount;
        const gif = cap.record({ format: "gif", frames: 3, fps: 30, width: 20 });
        events.length = 0;
        await until(gif);
        expect(events).toEqual(["hidden", "hud", "hidden", "hud", "hidden", "hud"]);
        const decoded = decodeGif(new Uint8Array(await (await gif.result).arrayBuffer()));
        expect(decoded.frames.map((f: DecodedFrame) => f.pixels[0])).toEqual([before + 2, before + 4, before + 6]);
    });

    it("gives the same file for the same seed", async () => {
        const run = async (seed: number): Promise<Uint8Array> => {
            const random = new Random(seed);
            let value = 0;
            const { sketch, cap } = await counting({
                update(): void {
                    value = random.int(0, 255);
                },
                draw(): void {
                    shown = value;
                },
            });
            const gif = cap.record({ format: "gif", seconds: 0.2, fps: 20, width: 8 });
            await until(gif);
            const bytes = new Uint8Array(await (await gif.result).arrayBuffer());
            sketch.destroy();
            return bytes;
        };

        const a = await run(3);
        const b = await run(3);
        const c = await run(4);
        expect(decodeGif(a).frames).toHaveLength(4);
        expect(a).toEqual(b);
        expect(a).not.toEqual(c);
    });

    it("zips numbered PNG frames, and hands each one over", async () => {
        const { cap } = await counting();
        const given: number[] = [];
        const zip = cap.record({
            format: "frames",
            frames: 2,
            onFrame: (_blob: Blob, index: number) => given.push(index),
        });
        await until(zip);
        const blob = await zip.result;
        const text = new TextDecoder().decode(await blob.arrayBuffer());
        expect([blob.type, zip.fps, given]).toEqual(["application/zip", 60, [0, 1]]);
        expect(text).toContain("frame-0000.png");
        expect(text).toContain("frame-0001.png");
        expect(text).not.toContain("frame-0002.png");
    });

    it("takes the frames that are due in real time, without stepping the sketch itself", async () => {
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const { sketch, cap } = await counting();
        const gif = cap.record({ format: "gif", exact: false, fps: 30, frames: 2, width: 4 });
        events.length = 0;
        frame();
        frame();
        frame();
        expect(events).toEqual(["hidden", "hud", "hidden"]);
        expect([gif.recording, sketch.ticker.running]).toEqual([false, true]);
        expect(decodeGif(new Uint8Array(await (await gif.result).arrayBuffer())).frames).toHaveLength(2);
    });

    it("records one exact recording at a time, and stops with an error of the sketch", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        let broken = false;
        const { cap } = await counting({
            update(): void {
                if (broken) {
                    throw new Error("broken");
                }
            },
        });
        const gif = cap.record({ format: "gif" });
        expect(() => cap.record({ format: "frames" })).toThrow("one at a time");
        broken = true;
        const failed = expect(gif.result).rejects.toThrow("draws no frame");
        await until(gif);
        await failed;
        expect(cap.recording).toBe(false);
    });

    it("records still frames of a paused sketch, and stops with the plugin", async () => {
        const { sketch, cap } = await counting();
        sketch.pause();
        const steps = sketch.stepCount;
        const gif = cap.record({ format: "gif", width: 4 });
        await flush();
        frame();
        await flush();
        expect(gif.frameCount).toBeGreaterThan(0);
        sketch.unuse("capture");
        const decoded = decodeGif(new Uint8Array(await (await gif.result).arrayBuffer()));
        expect(decoded.frames.length).toBe(gif.frameCount);
        expect([sketch.stepCount, sketch.running]).toEqual([steps + 2 * gif.frameCount, false]);
    });

    it("says when the frame being drawn goes into a picture", async () => {
        const { sketch, cap } = await counting();
        sketch.pause();
        events.length = 0;
        await cap.png();
        cap.svg();
        sketch.redraw();
        expect(events).toEqual(["hidden", "read 400", "hidden", "hud"]);
    });
});

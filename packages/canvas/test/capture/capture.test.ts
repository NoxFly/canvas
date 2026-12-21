/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Capture, capture, download } from "../../src/capture/index";
import { createSketch, type Graphics, type Sketch, type SketchOptions } from "../../src/index";
import { createWorld } from "../../src/world/index";
import { ctxLog } from "../helpers/env";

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

    const tracks: { stopped: boolean }[] = [];
    let fps: unknown[] = [];

    beforeEach(() => {
        tracks.length = 0;
        fps = [];
        vi.stubGlobal("MediaRecorder", FakeRecorder);
        HTMLCanvasElement.prototype.captureStream = (frameRate?: number): MediaStream => {
            fps.push(frameRate);
            const track = {
                stopped: false,
                stop(): void {
                    this.stopped = true;
                },
            };
            tracks.push(track);
            return { getTracks: () => [track] } as unknown as MediaStream;
        };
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
        expect(() => cap.record({ format: "gif" as "video" })).toThrow('unknown format "gif"');
        vi.stubGlobal("MediaRecorder", undefined);
        expect(() => cap.record()).toThrow("no MediaRecorder");
    });
});

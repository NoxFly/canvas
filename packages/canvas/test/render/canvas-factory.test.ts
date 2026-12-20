/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, describe, expect, it, vi } from "vitest";

type Factory = typeof import("../../src/render/canvas-factory");

/** What a fake `OffscreenCanvas` was asked for. */
interface ContextRequest {
    type: string;
    settings: unknown;
}

const requests: ContextRequest[] = [];

/** Stands for `OffscreenCanvas`, which neither happy-dom nor Node has. */
class FakeOffscreenCanvas {
    public width: number;
    public height: number;
    /** Keeps what is set on it; every method does nothing. */
    public readonly context = new Proxy({} as Record<string, unknown>, {
        get: (target: Record<string, unknown>, key: string): unknown => (key in target ? target[key] : (): void => {}),
    });

    public constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
    }

    public getContext(type: string, settings?: unknown): unknown {
        requests.push({ type, settings });
        return this.context;
    }

    public convertToBlob(options: ImageEncodeOptions): Promise<Blob> {
        return Promise.resolve(new Blob([JSON.stringify(options)], { type: options.type ?? "image/png" }));
    }
}

/** A fresh copy of the module: its shared measuring context is made again. */
async function freshFactory(): Promise<Factory> {
    vi.resetModules();
    return import("../../src/render/canvas-factory");
}

/** Takes the page away: no `document`, an `OffscreenCanvas`, and the font set of a worker on `self`. */
function asWorker(fonts: unknown = { add: (): void => {} }): void {
    vi.stubGlobal("document", undefined);
    vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);
    vi.stubGlobal("fonts", fonts);
}

afterEach(() => {
    requests.length = 0;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("canvas factory, on the page", () => {
    it("makes a DOM canvas of the size asked", async () => {
        const { createCanvas } = await freshFactory();
        const canvas = createCanvas(30, 20);
        expect(canvas).toBeInstanceOf(HTMLCanvasElement);
        expect([canvas.width, canvas.height]).toEqual([30, 20]);
    });

    it("passes the context settings to getContext, and throws without a 2D context", async () => {
        const { create2d } = await freshFactory();
        const context = { font: "" };
        const getContext = vi
            .spyOn(HTMLCanvasElement.prototype, "getContext")
            .mockImplementation((() => context) as unknown as HTMLCanvasElement["getContext"]);
        const made = create2d(8, 4, { willReadFrequently: true });
        expect(made.context).toBe(context);
        expect([made.canvas.width, made.canvas.height]).toEqual([8, 4]);
        expect(getContext).toHaveBeenCalledWith("2d", { willReadFrequently: true });
        getContext.mockImplementation((() => null) as unknown as HTMLCanvasElement["getContext"]);
        expect(() => create2d(1, 1)).toThrow("no 2D context");
    });

    it("shares one measuring context", async () => {
        const { measureContext } = await freshFactory();
        const getContext = vi
            .spyOn(HTMLCanvasElement.prototype, "getContext")
            .mockImplementation((() => ({})) as unknown as HTMLCanvasElement["getContext"]);
        const first = measureContext();
        expect(measureContext()).toBe(first);
        expect(getContext).toHaveBeenCalledTimes(1);
    });

    it("gives the font set of the document", async () => {
        const { fontSet } = await freshFactory();
        const fonts = { add: (): void => {} };
        Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
        expect(fontSet()).toBe(fonts);
    });

    it("encodes a DOM canvas with toBlob, and fails when it gives nothing", async () => {
        const { canvasToBlob, createCanvas } = await freshFactory();
        const canvas = createCanvas(2, 2) as HTMLCanvasElement;
        const blob = new Blob(["png"]);
        const toBlob = vi.fn((done: BlobCallback): void => done(blob));
        canvas.toBlob = toBlob as unknown as HTMLCanvasElement["toBlob"];
        await expect(canvasToBlob(canvas, "image/webp", 0.8)).resolves.toBe(blob);
        expect(toBlob).toHaveBeenCalledWith(expect.any(Function), "image/webp", 0.8);
        toBlob.mockImplementation((done: BlobCallback): void => done(null));
        await expect(canvasToBlob(canvas)).rejects.toThrow("cannot be encoded as image/png");
    });
});

describe("canvas factory, without a document (in a worker)", () => {
    it("makes an OffscreenCanvas", async () => {
        asWorker();
        const { createCanvas } = await freshFactory();
        const canvas = createCanvas(30, 20);
        expect(canvas).toBeInstanceOf(FakeOffscreenCanvas);
        expect([canvas.width, canvas.height]).toEqual([30, 20]);
    });

    it("passes the context settings to the OffscreenCanvas", async () => {
        asWorker();
        const { create2d } = await freshFactory();
        const { canvas, context } = create2d(16, 16, { willReadFrequently: true });
        expect(context).toBe((canvas as unknown as FakeOffscreenCanvas).context);
        expect(requests).toEqual([{ type: "2d", settings: { willReadFrequently: true } }]);
    });

    it("shares one measuring context", async () => {
        asWorker();
        const { measureContext } = await freshFactory();
        const first = measureContext();
        first.font = "12px serif";
        expect(measureContext()).toBe(first);
        expect(requests).toHaveLength(1);
    });

    it("gives the font set of the worker, or null without one", async () => {
        const fonts = { add: (): void => {} };
        asWorker(fonts);
        const { fontSet } = await freshFactory();
        expect(fontSet()).toBe(fonts);
        vi.stubGlobal("fonts", undefined);
        expect(fontSet()).toBeNull();
    });

    it("lets a RenderTexture and a tinted copy be made without a document", async () => {
        asWorker();
        vi.resetModules();
        const { RenderTexture } = await import("../../src/render/render-texture");
        const { TintCache } = await import("../../src/render/tint");
        const { Color } = await import("../../src/core/color/color");
        const texture = new RenderTexture(10, 5, { pixelRatio: 2 });
        expect(texture.canvas).toBeInstanceOf(FakeOffscreenCanvas);
        expect([texture.canvas.width, texture.canvas.height]).toEqual([20, 10]);
        const copy = new TintCache().tinted(texture.canvas, undefined, new Color(1, 0, 0));
        expect(copy).toBeInstanceOf(FakeOffscreenCanvas);
        expect([copy.width, copy.height]).toEqual([20, 10]);
    });

    it("encodes an OffscreenCanvas with convertToBlob", async () => {
        asWorker();
        const { canvasToBlob, createCanvas } = await freshFactory();
        const canvas = createCanvas(2, 2);
        const png = await canvasToBlob(canvas);
        expect(png.type).toBe("image/png");
        expect(JSON.parse(await png.text())).toEqual({ type: "image/png" });
        const jpeg = await canvasToBlob(canvas, "image/jpeg", 0.5);
        expect(JSON.parse(await jpeg.text())).toEqual({ type: "image/jpeg", quality: 0.5 });
    });
});

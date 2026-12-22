/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { loadImage } from "../../src/render/load-image";

/** What happened to the fake images, in order. */
const steps: string[] = [];

/** Stands for `Image`: loads when its address is not "missing.png", decodes when asked. */
class FakeImage {
    public onload: (() => void) | null = null;
    public onerror: (() => void) | null = null;
    public crossOrigin: string | null = null;
    public static decodeFails = false;

    public set src(value: string) {
        steps.push(`src ${value}`);
        queueMicrotask(() => (value === "missing.png" ? this.onerror?.() : this.onload?.()));
    }

    public decode(): Promise<void> {
        steps.push("decode");

        return new Promise((resolve, reject) => {
            setTimeout(() => {
                steps.push("decoded");

                if (FakeImage.decodeFails) {
                    reject(new Error("EncodingError"));
                } else {
                    resolve();
                }
            }, 5);
        });
    }
}

afterEach(() => {
    steps.length = 0;
    FakeImage.decodeFails = false;
    vi.unstubAllGlobals();
});

describe("loadImage with Image (on the page)", () => {
    it("resolves only once the image is decoded", async () => {
        vi.stubGlobal("Image", FakeImage);
        const image = await loadImage("hero.png", "anonymous");
        steps.push("resolved");
        expect(image).toBeInstanceOf(FakeImage);
        expect((image as unknown as FakeImage).crossOrigin).toBe("anonymous");
        expect(steps).toEqual(["src hero.png", "decode", "decoded", "resolved"]);
    });

    it("still gives the loaded image when decoding ahead fails", async () => {
        vi.stubGlobal("Image", FakeImage);
        FakeImage.decodeFails = true;
        const image = await loadImage("hero.png");
        expect(image).toBeInstanceOf(FakeImage);
        expect(steps).toEqual(["src hero.png", "decode", "decoded"]);
    });

    it("fails on a file that does not load", async () => {
        vi.stubGlobal("Image", FakeImage);
        await expect(loadImage("missing.png")).rejects.toThrow('loadImage: cannot load "missing.png"');
        expect(steps).not.toContain("decode");
    });
});

describe("loadImage without Image (in a worker)", () => {
    const bitmap = { width: 4, height: 2, close: (): void => {} };

    function stubNetwork(ok: boolean): ReturnType<typeof vi.fn> {
        const blob = new Blob(["pixels"]);
        const fetch = vi.fn(() => Promise.resolve({ ok, status: ok ? 200 : 404, blob: () => Promise.resolve(blob) }));
        vi.stubGlobal("Image", undefined);
        vi.stubGlobal("fetch", fetch);
        vi.stubGlobal(
            "createImageBitmap",
            vi.fn((source: Blob) => Promise.resolve(source === blob ? bitmap : null)),
        );
        return fetch;
    }

    it("fetches the file and decodes it into an ImageBitmap", async () => {
        const fetch = stubNetwork(true);
        await expect(loadImage("hero.png")).resolves.toBe(bitmap);
        expect(fetch).toHaveBeenCalledWith("hero.png", {});
    });

    it("sends the credentials when asked", async () => {
        const fetch = stubNetwork(true);
        await loadImage("hero.png", "use-credentials");
        expect(fetch).toHaveBeenCalledWith("hero.png", { credentials: "include" });
    });

    it("fails on a missing file", async () => {
        stubNetwork(false);
        await expect(loadImage("missing.png")).rejects.toThrow('loadImage: cannot load "missing.png" (404)');
    });
});

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import type { EmitterConfig, ParticleTexture } from "../../src/particles/config";
import { emitter } from "../../src/particles/system";
import { Graphics } from "../../src/render/graphics";
import type { ParticleRun, Renderer } from "../../src/render/renderer";
import { SpriteSheet } from "../../src/render/sprite";
import { createGraphics, record } from "../helpers/env";

function picture(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

const atlas = picture(64, 16);
const sheet = new SpriteSheet(atlas, {
    star: { x: 0, y: 0, width: 16, height: 16 },
    puff: { x: 16, y: 0, width: 32, height: 16 },
    dot: { x: 48, y: 0, width: 8, height: 8 },
});
const textures: Record<string, ParticleTexture> = { fx: sheet, glow: picture(20, 10) };
const base: EmitterConfig = { max: 10, rate: 0, life: 10, size: 8, seed: 1, texture: "fx" };

/** The run an emitter gives its renderer, caught on the way. */
function runOf(config: EmitterConfig, count: number): ParticleRun {
    const e = emitter(config, { textures });
    e.burst(count, 0, 0);
    let caught: ParticleRun | null = null;
    const g = createGraphics(100, 100);
    (g.renderer as Renderer).particles = (run: ParticleRun): void => {
        caught = { ...run, frames: run.frames?.slice(0, run.count) as Uint16Array };
    };
    e.draw(g);
    return caught as unknown as ParticleRun;
}

describe("textured particles", () => {
    it("draws the frames of a sprite sheet, chosen at random per particle, with their rectangles", () => {
        const run = runOf(base, 10);
        expect(run.shape).toBe("sprite");
        expect(run.image).toBe(atlas);
        expect(Array.from(run.rects ?? [])).toEqual([0, 0, 16, 16, 16, 0, 32, 16, 48, 0, 8, 8]);
        const seen = new Set(run.frames);
        expect(seen.size).toBeGreaterThan(1);
        expect([...seen].every((frame: number): boolean => frame < 3)).toBe(true);
    });

    it("picks the frames named, and plays them over the life with frameMode: life", () => {
        const named = runOf({ ...base, frames: ["dot", "star"] }, 5);
        expect(Array.from(named.rects ?? [])).toEqual([48, 0, 8, 8, 0, 0, 16, 16]);
        const e = emitter({ ...base, life: 1, frames: [0, 1, 2], frameMode: "life" }, { textures });
        e.burst(1, 0, 0);
        const frames: number[] = [];
        const g = createGraphics(100, 100);
        (g.renderer as Renderer).particles = (run: ParticleRun): void => {
            frames.push(run.frames?.[0] as number);
        };

        for (let i = 0; i < 3; i++) {
            e.draw(g);
            e.update(0.34);
        }

        expect(frames).toEqual([0, 1, 2]);
    });

    it("draws a whole picture, measured, and tells which way is up", () => {
        const run = runOf({ ...base, texture: "glow" }, 1);
        expect(Array.from(run.rects ?? [])).toEqual([0, 0, 20, 10]);
        expect(run.upright).toBe(false);
    });

    it("checks the texture and its frames", () => {
        expect(() => emitter(base)).toThrow(/no texture "fx"/);
        expect(() => emitter({ ...base, texture: "glow", frames: [0] }, { textures })).toThrow(/has no frames/);
        expect(() => emitter({ ...base, frames: ["nope"] }, { textures })).toThrow();
        expect(() => emitter({ ...base, shape: "circle" }, { textures })).toThrow(/goes with the shape "sprite"/);
        expect(() => emitter({ max: 1, life: 1, size: 1, shape: "sprite" })).toThrow(/sprite/);
        expect(() => emitter({ ...base, frameMode: "loop" as "life" }, { textures })).toThrow(/frameMode/);
        const rotated = new SpriteSheet(atlas, [{ x: 0, y: 0, width: 4, height: 4, rotated: true }]);
        expect(() => emitter(base, { textures: { fx: rotated } })).toThrow(/rotated/);
    });

    it("draws the picture itself in Canvas2D when white, tinted copies made once otherwise", () => {
        const g = createGraphics(100, 100);
        const white = emitter({ ...base, frames: ["puff"] }, { textures });
        white.burst(2, 10, 10);
        const plain = record(() => white.draw(g)).filter(([name]) => name === "drawImage");
        expect(plain).toHaveLength(2);
        // the frame of the picture, its longest side as long as the size
        expect(plain[0]?.slice(1)).toEqual([atlas, 16, 0, 32, 16, -4, -2, 8, 4]);
        const red = emitter({ ...base, color: "#ff0000", frames: ["star"] }, { textures });
        red.burst(3, 10, 10);
        const first = record(() => red.draw(g));
        expect(first.filter(([name, value]) => name === "fillStyle=" && value === "rgb(255 0 0)")).toHaveLength(1);
        expect(first.some(([name, value]) => name === "globalCompositeOperation=" && value === "multiply")).toBe(true);
        const again = record(() => red.draw(g));
        expect(again.some(([name]) => name === "fillRect")).toBe(false);
        expect(again.filter(([name]) => name === "drawImage")).toHaveLength(3);
    });

    it("draws image by image with a renderer that has no particles() and no 2D context", () => {
        const images: unknown[][] = [];
        const g = createGraphics(200, 100);
        const real = g.renderer;
        const fake = new Proxy(real, {
            get(target: Renderer, key: string | symbol): unknown {
                if (key === "kind") {
                    return "svg";
                }

                if (key === "particles") {
                    return undefined;
                }

                if (key === "image") {
                    return (...args: unknown[]): void => {
                        images.push(args);
                    };
                }

                const value = Reflect.get(target, key);
                return typeof value === "function" ? value.bind(target) : value;
            },
        });
        const other = new Graphics(fake, 200, 100).setViewport(200, 100, 1);
        const e = emitter({ ...base, color: "#00ff00", frames: ["puff"] }, { textures });
        e.burst(1, 50, 50);
        e.draw(other);
        expect(images).toHaveLength(1);
        const [image, x, y, width, height, , crop, tint] = images[0] as unknown[];
        expect([image, x, y, width, height]).toEqual([atlas, -4, -2, 8, 4]);
        expect(crop).toEqual({ x: 16, y: 0, width: 32, height: 16 });
        expect((tint as { g: number }).g).toBe(1);
    });
});

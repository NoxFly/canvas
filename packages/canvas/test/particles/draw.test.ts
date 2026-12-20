/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import type { EmitterConfig } from "../../src/particles/config";
import { emitter } from "../../src/particles/system";
import { Graphics } from "../../src/render/graphics";
import type { Renderer } from "../../src/render/renderer";
import { createGraphics, record } from "../helpers/env";

const base: EmitterConfig = { max: 10, rate: 0, life: 10, size: 10, seed: 1 };

describe("Canvas2D drawing", () => {
    it("draws each particle as a sprite of one image, with its opacity in globalAlpha", () => {
        const g = createGraphics(200, 100);
        g.context.globalAlpha = 1;
        const e = emitter({ ...base, color: "#ff000080" });
        e.burst(3, 50, 50);
        const log = record(() => e.draw(g));
        const images = log.filter(([name]) => name === "drawImage");
        expect(images).toHaveLength(3);
        // the sprite is 1 + 0.4 × softness, or one pixel more than the particle when sharp
        const [, , , , , , x, , width] = images[0] as unknown[];
        expect(width as number).toBeGreaterThan(10);
        expect(x as number).toBeCloseTo(50 - (width as number) / 2, 4);
        const alphas = log.filter(([name]) => name === "globalAlpha=").map(([, value]) => value);
        expect(alphas[0]).toBeCloseTo(128 / 255, 3);
        expect(log.some(([name]) => name === "putImageData")).toBe(true);
        expect(log.some(([name, value]) => name === "globalCompositeOperation=" && value === "source-over")).toBe(true);
    });

    it("makes its sprites once, again only when a particle shows larger", () => {
        const g = createGraphics(200, 100);
        const e = emitter(base);
        e.burst(1, 2, 2);
        e.draw(g);
        expect(record(() => e.draw(g)).some(([name]) => name === "putImageData")).toBe(false);
        // zoomed in 20 times: the fake context tells it so
        const ctx = g.context as unknown as Record<string, unknown>;
        ctx.getTransform = (): object => ({ a: 20, b: 0, c: 0, d: 20, e: 0, f: 0 });
        const log = record(() => e.draw(g));
        delete ctx.getTransform;
        expect(log.some(([name]) => name === "putImageData")).toBe(true);
    });

    it("turns the squares and draws a spark in three parts along its speed", () => {
        const g = createGraphics(200, 100);
        const square = emitter({ ...base, shape: "square", angle: 0.5 });
        square.burst(1, 50, 50);
        const turned = record(() => square.draw(g));
        expect(turned.filter(([name]) => name === "setTransform")).toHaveLength(2);
        const spark = emitter({ ...base, shape: "spark", speed: 200, direction: 0, size: 4, stretch: 0.2 });
        spark.burst(1, 50, 50);
        const streak = record(() => spark.draw(g));
        expect(streak.filter(([name]) => name === "drawImage")).toHaveLength(3);
    });

    it("draws shape by shape with a renderer that has no particles() and no 2D context", () => {
        const calls: string[] = [];
        const g = createGraphics(200, 100);
        const real = g.renderer;
        const fake = new Proxy(real, {
            get(target: Renderer, key: string | symbol): unknown {
                if (key === "kind") {
                    return "svg";
                }

                const value = Reflect.get(target, key);

                if (typeof value === "function" && typeof key === "string") {
                    return (...args: unknown[]): unknown => {
                        calls.push(key);
                        return (value as (...a: unknown[]) => unknown).apply(target, args);
                    };
                }

                return value;
            },
        });
        const other = new Graphics(fake, 200, 100).setViewport(200, 100, 1);

        for (const shape of ["circle", "square", "spark"] as const) {
            const e = emitter({ ...base, shape, speed: 100 });
            e.burst(1, 50, 50);
            e.draw(other);
        }

        expect(calls).toContain("circle");
        expect(calls).toContain("rect");
        expect(calls).toContain("line");
    });
});

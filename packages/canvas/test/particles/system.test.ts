/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import type { EmitterConfig, ParticleBackend } from "../../src/particles/config";
import { cpu, createParticles, defineEmitter, emitter } from "../../src/particles/system";
import type { Graphics } from "../../src/render/graphics";
import type { Camera } from "../../src/sketch/camera";
import type { Sketch } from "../../src/sketch/sketch";
import type { Ticker } from "../../src/sketch/ticker";
import { nameOfRef } from "../../src/world/registry";
import { createGraphics } from "../helpers/env";

const DT = 1 / 60;
const config: EmitterConfig = { max: 100, rate: 60, life: 10, size: 2, seed: 1 };

/** Just what the plugin reads of a sketch: its ticker. */
function sketchOn(ticker: { stepCount: number; alpha: number }): Sketch {
    return { ticker: ticker as unknown as Ticker } as unknown as Sketch;
}

describe("createParticles", () => {
    it("adds emitters and moves them once per step of the ticker, even shared by two sketches", () => {
        const particles = createParticles();
        const fountain = particles.add(config, { x: 10, y: 20 });
        expect(fountain.x).toBe(10);
        expect(particles.emitters).toEqual([fountain]);
        const ticker = { stepCount: 1, alpha: 0 };
        const a = sketchOn(ticker);
        const b = sketchOn(ticker);
        particles.afterUpdate?.(DT, a);
        particles.afterUpdate?.(DT, b);
        expect(fountain.count).toBe(1);
        ticker.stepCount = 2;
        particles.afterUpdate?.(DT, b);
        expect(particles.count).toBe(2);
    });

    it("pauses every emitter, and scales their time", () => {
        const particles = createParticles();
        const fountain = particles.add(config);
        particles.paused = true;
        particles.update(1);
        expect(fountain.count).toBe(0);
        particles.paused = false;
        particles.timeScale = 0.5;
        particles.update(1);
        expect(fountain.count).toBe(30);
    });

    it("throws a burst as an emitter of its own, taken away once its particles are dead", async () => {
        const particles = createParticles();
        const boom = particles.burst({ max: 20, life: 0.1, size: 1, seed: 1 }, 5, 5);
        expect(boom.count).toBe(20);
        expect(boom.emitting).toBe(false);
        particles.update(DT);
        expect(particles.emitters).toHaveLength(1);

        for (let i = 0; i < 10; i++) {
            particles.update(DT);
        }

        expect(particles.emitters).toHaveLength(0);
        await boom.finished;
        const few = particles.burst({ max: 20, life: 1, size: 1 }, 0, 0, 3);
        expect(few.count).toBe(3);
    });

    it("removes and clears emitters, disposing of them", () => {
        const particles = createParticles();
        const a = particles.add(config);
        const b = particles.add(config);
        particles.update(1);
        particles.remove(a);
        particles.remove(a);
        expect(a.count).toBe(0);
        expect(particles.emitters).toEqual([b]);
        particles.clear();
        expect(b.count).toBe(0);
        expect(particles.emitters).toEqual([]);
    });

    it("draws after draw by default, before it with layer: back, not at all with draw: false", () => {
        const drawn: string[] = [];
        const g = createGraphics(100, 100);
        const sketch = sketchOn({ stepCount: 0, alpha: 0.5 });
        const camera = {} as Camera;

        for (const options of [{}, { layer: "back" as const }, { draw: false }]) {
            const particles = createParticles(options);
            const fountain = particles.add(config);
            fountain.draw = (_g: Graphics, alpha?: number): void => {
                drawn.push(`${JSON.stringify(options)} ${alpha}`);
            };
            particles.beforeDraw?.(g, camera, sketch);
            drawn.push("draw");
            particles.afterDraw?.(g, camera, sketch);
        }

        expect(drawn).toEqual(["draw", "{} 0.5", '{"layer":"back"} 0.5', "draw", "draw"]);
    });

    it("tells the debug panel how many particles it holds", () => {
        const particles = createParticles();
        particles.add(config);
        particles.update(1);
        expect(particles.debugInfo?.(sketchOn({ stepCount: 0, alpha: 0 }))).toEqual(["particles: 60 in 1 emitters"]);
    });

    it("gives a description to the first backend that can run it", () => {
        const made: string[] = [];
        const picky: ParticleBackend = {
            kind: "gpu",
            unsupported: (c: EmitterConfig): string | null => (c.max > 10 ? "too many" : null),
            create: (c: EmitterConfig, o: object): ReturnType<ParticleBackend["create"]> => {
                made.push("gpu");
                return cpu.create(c, o);
            },
        };
        const particles = createParticles({ backends: [picky, cpu] });
        particles.add({ ...config, max: 5 });
        particles.add(config);
        expect(made).toEqual(["gpu"]);
        expect(cpu.unsupported(config, {})).toBeNull();
        const none = createParticles({ backends: [picky] });
        expect(() => none.add(config)).toThrow("no backend can run this emitter (too many)");
    });

    it("finds the emitters named by defineEmitter in the registry shared with save", () => {
        const spark: EmitterConfig = { max: 12, rate: 0, life: 1, size: 1, seed: 2 };
        expect(defineEmitter("test-spark", spark)).toBe(spark);
        expect(nameOfRef(spark)).toBe("particles/test-spark");
        const particles = createParticles();
        expect(particles.add("test-spark").config).toBe(spark);
        expect(particles.burst("test-spark", 0, 0).count).toBe(12);
        expect(emitter("test-spark").config).toBe(spark);
        expect(() => particles.add("nothing")).toThrow('particles: no emitter named "nothing" (defineEmitter)');
    });
});

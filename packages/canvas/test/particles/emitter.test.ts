/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import type { EmitterConfig, Particle } from "../../src/particles/config";
import { PoolEmitter } from "../../src/particles/emitter";
import { emitter } from "../../src/particles/system";
import { Graphics } from "../../src/render/graphics";
import type { ParticleRun } from "../../src/render/renderer";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { createFakeGl } from "../webgl/fake-gl";
import "../helpers/env";

const DT = 1 / 60;

function steps(e: { update(dt: number): void }, count: number, dt = DT): void {
    for (let i = 0; i < count; i++) {
        e.update(dt);
    }
}

/** A Graphics over a WebGL renderer that records the runs it is given, 200 × 100 pixels, identity transform. */
function recorder(): { g: Graphics; runs: ParticleRun[] } {
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    const renderer = new WebglRenderer(canvas, createFakeGl().gl);
    const runs: ParticleRun[] = [];
    renderer.particles = (run: ParticleRun): void => {
        runs.push({
            ...run,
            xs: run.xs.slice(0, run.count),
            ys: run.ys.slice(0, run.count),
            sizes: run.sizes.slice(0, run.count),
            colors: run.colors.slice(0, run.count),
            cos: run.cos.slice(0, run.count),
            sin: run.sin.slice(0, run.count),
            stretches: run.stretches.slice(0, run.count),
        });
    };
    const g = new Graphics(renderer, 200, 100).setViewport(200, 100, 1);
    return { g, runs };
}

const still: EmitterConfig = { max: 1000, rate: 0, life: 100, size: 2, seed: 1 };

describe("emission", () => {
    it("gives exactly the rate over one second, the fraction kept from a step to the next", () => {
        for (const rate of [30, 50, 120, 7]) {
            const e = emitter({ max: 1000, rate, life: 100, size: 1, seed: 3 });
            steps(e, 60);
            expect(e.count).toBe(rate);
        }
    });

    it("follows a rate curve over the duration", () => {
        const e = emitter({ max: 1000, rate: { from: 0, to: 120 }, duration: 1, life: 100, size: 1 });
        steps(e, 60);
        // the integral of a linear ramp from 0 to 120 over 1 s
        expect(e.count).toBeGreaterThanOrEqual(59);
        expect(e.count).toBeLessThanOrEqual(60);
    });

    it("fires bursts at their time, repeated at their interval", () => {
        const e = emitter({ ...still, bursts: [{ at: 0.5, count: 10, repeat: 2, interval: 0.25 }] });
        steps(e, 29);
        expect(e.count).toBe(0);
        steps(e, 1);
        expect(e.count).toBe(10);
        steps(e, 30);
        expect(e.count).toBe(30);
        steps(e, 60);
        expect(e.count).toBe(30);
    });

    it("draws the count of a burst in its interval", () => {
        const e = emitter({ ...still, bursts: [{ at: 0, count: [5, 7] }] });
        e.update(DT);
        expect(e.count).toBeGreaterThanOrEqual(5);
        expect(e.count).toBeLessThanOrEqual(7);
    });

    it("stops after its duration, and starts again with loop", () => {
        const once = emitter({ max: 1000, rate: 60, duration: 0.5, life: 100, size: 1 });
        steps(once, 120);
        expect(once.count).toBe(30);

        const looped = emitter({
            max: 1000,
            rate: 0,
            duration: 0.5,
            loop: true,
            bursts: [{ at: 0, count: 4 }],
            life: 100,
            size: 1,
        });
        steps(looped, 120);
        expect(looped.count).toBe(16);
    });

    it("emits nothing when not emitting, but moves the particles alive", () => {
        const e = emitter({ max: 100, rate: 60, life: 100, size: 1, speed: 60 });
        steps(e, 10);
        e.emitting = false;
        const y = e.particles.y[0] as number;
        steps(e, 10);
        expect(e.count).toBe(10);
        expect(e.particles.y[0]).toBeGreaterThan(y);
    });

    it("never holds more than max", () => {
        const e = emitter({ max: 5, rate: 600, life: 100, size: 1 });
        steps(e, 10);
        expect(e.count).toBe(5);
        e.burst(10);
        expect(e.count).toBe(5);
    });

    it("spreads the particles of a step along the way of moveTo(), each as old as the rest of the step", () => {
        const e = emitter({ max: 100, rate: 600, life: 100, size: 1, seed: 2 });
        e.moveTo(100, 0);
        e.update(0.01);
        expect(e.count).toBe(6);
        const born = Array.from(e.particles.prevX.subarray(0, 6));
        expect(born).toEqual(born.map((_x: number, i: number) => expect.closeTo(((i + 1) / 6) * 100, 3)));
        const ages = Array.from(e.particles.age.subarray(0, 6));
        expect(ages[0]).toBeCloseTo(0.01 * (5 / 6), 6);
        expect(ages[5]).toBeCloseTo(0, 6);
    });

    it("moves at once when x and y are set: nothing is born along the way", () => {
        const e = emitter({ max: 100, rate: 600, life: 100, size: 1 });
        e.x = 100;
        e.update(0.01);
        expect(Array.from(e.particles.prevX.subarray(0, e.count)).every((x: number) => x === 100)).toBe(true);
    });

    it("bursts at a point, and around it in its zone", () => {
        const e = emitter({ ...still, zone: { type: "circle", radius: 10, edge: true } });
        e.burst(20, 50, -20);
        const { x, y } = e.particles;

        for (let i = 0; i < 20; i++) {
            expect(Math.hypot((x[i] as number) - 50, (y[i] as number) + 20)).toBeCloseTo(10, 3);
        }
    });

    it("keeps its particles in a rectangle, on a line", () => {
        const rect = emitter({ ...still, zone: { type: "rect", width: 40, height: 10 } });
        rect.burst(50);
        const line = emitter({ ...still, zone: { type: "line", length: 30 } });
        line.burst(50);

        for (let i = 0; i < 50; i++) {
            expect(Math.abs(rect.particles.x[i] as number)).toBeLessThanOrEqual(20);
            expect(Math.abs(rect.particles.y[i] as number)).toBeLessThanOrEqual(5);
            expect(Math.abs(line.particles.x[i] as number)).toBeLessThanOrEqual(15);
            expect(line.particles.y[i]).toBe(0);
        }
    });

    it("puts the particles of a rectangle edge on its outline", () => {
        const e = emitter({ ...still, zone: { type: "rect", width: 40, height: 10, edge: true } });
        e.burst(50);

        for (let i = 0; i < 50; i++) {
            const x = Math.abs(e.particles.x[i] as number);
            const y = Math.abs(e.particles.y[i] as number);
            const onSide = Math.abs(x - 20) < 1e-4 || Math.abs(y - 5) < 1e-4;
            expect(onSide).toBe(true);
        }
    });

    it("aims in its cone, turned with the emitter, or away from the center when radial", () => {
        const cone = emitter({ ...still, speed: 10, direction: 0, spread: 0.2 }, { rotation: Math.PI / 2 });
        cone.burst(50);

        for (let i = 0; i < 50; i++) {
            const angle = Math.atan2(cone.particles.vy[i] as number, cone.particles.vx[i] as number);
            expect(Math.abs(angle - Math.PI / 2)).toBeLessThanOrEqual(0.1 + 1e-6);
        }

        const radial = emitter({ ...still, speed: 10, radial: true, zone: { type: "circle", radius: 5, edge: true } });
        radial.burst(20);

        for (let i = 0; i < 20; i++) {
            const out = (radial.particles.x[i] as number) * (radial.particles.vx[i] as number);
            const up = (radial.particles.y[i] as number) * (radial.particles.vy[i] as number);
            expect(out + up).toBeGreaterThan(0);
        }
    });

    it("gives its particles a share of its own speed with inherit", () => {
        const e = emitter({ max: 10, rate: 60, life: 100, size: 1, inherit: 0.5 });
        e.moveTo(60, 0);
        e.update(1);
        expect(e.particles.vx[0]).toBeCloseTo(30, 5);
    });
});

describe("simulation", () => {
    it("integrates gravity with semi-implicit Euler", () => {
        const e = emitter({ ...still, gravity: { x: 0, y: -100 } });
        e.burst(1, 0, 0);
        steps(e, 60);
        // v grows first, then x: y = -g dt² n (n + 1) / 2
        expect(e.particles.y[0]).toBeCloseTo((-100 * DT * DT * 60 * 61) / 2, 3);
        expect(e.particles.vy[0]).toBeCloseTo(-100, 3);
    });

    it("slows down exponentially with drag", () => {
        const e = emitter({ ...still, speed: 100, direction: 0, drag: 2 });
        e.burst(1, 0, 0);
        steps(e, 60);
        expect(e.particles.vx[0]).toBeCloseTo(100 * Math.exp(-2), 2);
    });

    it("turns with spin, or follows its speed with align", () => {
        const spun = emitter({ ...still, spin: 1, angle: 0.5 });
        spun.burst(1);
        steps(spun, 60);
        expect(spun.particles.angle[0]).toBeCloseTo(1.5, 4);

        const aligned = emitter({ ...still, speed: 10, direction: 1, align: true });
        aligned.burst(1);
        aligned.update(DT);
        expect(aligned.particles.angle[0]).toBeCloseTo(1, 4);
    });

    it("pulls toward an attractor, pushes away when negative, and turns around a vortex", () => {
        const pull = emitter({ ...still, forces: [{ type: "attract", x: 100, y: 0, strength: 50 }] });
        pull.burst(1, 0, 0);
        const push = emitter({ ...still, forces: [{ type: "attract", x: 100, y: 0, strength: -50 }] });
        push.burst(1, 0, 0);
        const swirl = emitter({ ...still, forces: [{ type: "vortex", x: 100, y: 0, strength: 50 }] });
        swirl.burst(1, 0, 0);
        const far = emitter({ ...still, forces: [{ type: "attract", x: 100, y: 0, strength: 50, radius: 50 }] });
        far.burst(1, 0, 0);
        steps(pull, 10);
        steps(push, 10);
        steps(swirl, 10);
        steps(far, 10);
        expect(pull.particles.vx[0]).toBeGreaterThan(0);
        expect(push.particles.vx[0]).toBeLessThan(0);
        // anticlockwise around (100, 0) from its left: down
        expect(swirl.particles.vy[0]).toBeLessThan(0);
        expect(far.particles.vx[0]).toBe(0);
    });

    it("moves the forces with the emitter", () => {
        const e = emitter({ ...still, forces: [{ type: "attract", x: 10, y: 0, strength: 50 }] }, { x: 100 });
        e.burst(1, 0, 0);
        e.update(DT);
        // the attractor is at (110, 0), far right of the particle
        expect(e.particles.vx[0]).toBeGreaterThan(0);
    });

    it("stirs with turbulence, the same way for the same seed", () => {
        const config: EmitterConfig = { ...still, forces: [{ type: "turbulence", strength: 100, scale: 20 }] };
        const a = emitter(config);
        const b = emitter(config);
        a.burst(20);
        b.burst(20);
        steps(a, 30);
        steps(b, 30);
        expect(Array.from(a.particles.x.subarray(0, 20))).toEqual(Array.from(b.particles.x.subarray(0, 20)));
        expect(Array.from(a.particles.vx.subarray(0, 20)).some((v: number) => v !== 0)).toBe(true);
    });

    it("gives the same particles for the same seed, others without one", () => {
        const config: EmitterConfig = { max: 100, rate: 60, life: [1, 2], speed: [10, 50], spread: 3, size: 1 };
        const a = emitter({ ...config, seed: 9 });
        const b = emitter({ ...config, seed: 9 });
        const c = emitter(config);
        steps(a, 30);
        steps(b, 30);
        steps(c, 30);
        expect(Array.from(a.particles.vx)).toEqual(Array.from(b.particles.vx));
        expect(Array.from(a.particles.vx)).not.toEqual(Array.from(c.particles.vx));
    });

    it("takes the dead out in place, keeping the order of the others (oldest first)", () => {
        const e = emitter({ max: 100, rate: 60, life: [0.2, 0.6], size: 1, seed: 4 });
        steps(e, 20);
        const before = Array.from(e.particles.seed.subarray(0, e.count));
        e.emitting = false;
        steps(e, 6);
        const after = Array.from(e.particles.seed.subarray(0, e.count));
        expect(after.length).toBeLessThan(before.length);
        expect(after.length).toBeGreaterThan(0);
        const positions = after.map((seed: number) => before.indexOf(seed));
        expect(positions.every((p: number, i: number) => p >= 0 && (i === 0 || p > (positions[i - 1] as number)))).toBe(
            true,
        );
    });

    it("prewarms: as if it had run before", () => {
        const e = emitter({ max: 1000, rate: 60, life: 100, size: 1, prewarm: 1 });
        expect(e.count).toBeGreaterThanOrEqual(59);
    });

    it("freezes when paused, runs slower with timeScale", () => {
        const e = emitter({ max: 1000, rate: 60, life: 100, size: 1 });
        e.paused = true;
        steps(e, 60);
        expect(e.count).toBe(0);
        e.paused = false;
        e.timeScale = 0.5;
        steps(e, 60);
        expect(e.count).toBe(30);
    });
});

describe("callbacks", () => {
    it("calls onSpawn, onUpdate and onDeath with a particle that reads and writes the columns", () => {
        const spawned: number[] = [];
        const dead: number[] = [];
        let updates = 0;
        const e = emitter(
            { max: 10, rate: 0, life: 0.1, size: { from: 4, to: 0 }, seed: 1 },
            {
                onSpawn(p: Particle): void {
                    spawned.push(p.index);
                    p.vx = 120;
                },
                onUpdate(p: Particle, dt: number): void {
                    updates++;
                    expect(dt).toBeCloseTo(DT);
                    expect(p.size).toBeLessThan(4);
                    expect(p.alpha).toBe(1);
                },
                onDeath(p: Particle): void {
                    dead.push(p.index);
                },
            },
        );
        e.burst(3);
        expect(spawned).toEqual([0, 1, 2]);
        e.update(DT);
        expect(e.particles.x[0]).toBeCloseTo(2, 5);
        steps(e, 10);
        expect(updates).toBeGreaterThan(0);
        expect(dead).toEqual([0, 1, 2]);
        expect(e.count).toBe(0);
    });

    it("kills a particle at the next step", () => {
        const e = emitter({ ...still });
        e.burst(3);
        let first = true;

        e.forEach((p: Particle) => {
            if (first) {
                p.kill();
                expect(p.age).toBeCloseTo(p.life, 4);
                first = false;
            }
        });

        e.update(DT);
        expect(e.count).toBe(2);
    });

    it("changes the life of a particle", () => {
        const e = emitter({ ...still });
        e.burst(1);

        e.forEach((p: Particle) => {
            p.life = 0.01;
            p.x = 5;
            p.y = 6;
            p.angle = 1;
            p.vy = 2;
        });

        expect(e.particles.x[0]).toBe(5);
        expect(e.particles.y[0]).toBe(6);
        expect(e.particles.vy[0]).toBe(2);
        expect(e.particles.angle[0]).toBe(1);
        e.update(DT);
        expect(e.count).toBe(0);
    });
});

describe("life of an emitter", () => {
    it("is done once its duration is over and its last particle dead, and resolves finished", async () => {
        const e = emitter({ max: 100, rate: 60, duration: 0.2, life: 0.1, size: 1 });
        const finished = vi.fn();
        void e.finished.then(finished);
        steps(e, 12);
        expect(e.done).toBe(false);
        steps(e, 12);
        expect(e.done).toBe(true);
        await e.finished;
        expect(finished).toHaveBeenCalled();
    });

    it("is never done without a duration", () => {
        const e = emitter({ max: 10, rate: 0, life: 0.1, size: 1 });
        steps(e, 30);
        expect(e.done).toBe(false);
    });

    it("clears, resets (seed, bursts, prewarm) and disposes", async () => {
        const e = emitter({ max: 100, rate: 0, bursts: [{ at: 0, count: 5 }], life: 100, size: 1, seed: 5 });
        e.update(DT);
        const first = Array.from(e.particles.seed.subarray(0, 5));
        e.clear();
        expect(e.count).toBe(0);
        e.update(DT);
        expect(e.count).toBe(0);
        e.reset();
        e.update(DT);
        expect(Array.from(e.particles.seed.subarray(0, 5))).toEqual(first);
        e.dispose();
        expect(e.count).toBe(0);
        expect(e.done).toBe(true);
        await e.finished;
        e.update(DT);
        expect(e.count).toBe(0);
    });

    it("changes its description while it runs; another max keeps the youngest particles", () => {
        const e = emitter({ max: 100, rate: 60, life: 100, size: 1, seed: 1 });
        steps(e, 30);
        const youngest = Array.from(e.particles.seed.subarray(20, 30));
        e.set({ max: 10, color: "#f00" });
        expect(e.count).toBe(10);
        expect(Array.from(e.particles.seed.subarray(0, 10))).toEqual(youngest);
        expect(e.config.max).toBe(10);
        expect(e.toJSON()).toEqual({ max: 10, rate: 60, life: 100, size: 1, seed: 1, color: "#f00" });
        expect(() => e.set({ max: -1 })).toThrow('"max"');
        expect(e.config.max).toBe(10);
    });

    it("says it is a CPU emitter", () => {
        expect(emitter(still).backend).toBe("cpu");
        expect(emitter(still)).toBeInstanceOf(PoolEmitter);
    });
});

describe("drawing", () => {
    it("draws between the last two steps, with the sizes and colors of the curves", () => {
        const { g, runs } = recorder();
        const e = emitter({
            max: 10,
            rate: 0,
            life: 1,
            speed: 60,
            direction: 0,
            size: { from: 10, to: 0 },
            color: ["#ff0000", "#0000ff"],
            seed: 1,
        });
        e.burst(1, 50, 50);
        steps(e, 30);
        const x = e.particles.x[0] as number;
        const prev = e.particles.prevX[0] as number;
        e.draw(g, 0.5);
        const run = runs[0] as ParticleRun;
        expect(run.count).toBe(1);
        expect(run.xs[0]).toBeCloseTo((x + prev) / 2, 4);
        // half a step younger than its age: 0.5 - 1/120 of its life
        const t = 30 * DT - DT / 2;
        expect(run.sizes[0]).toBeCloseTo(10 * (1 - t), 1);
        const color = run.colors[0] as number;
        expect(color >>> 24).toBe(255);
        expect(color & 255).toBeGreaterThan(100);
        expect((color >>> 16) & 255).toBeGreaterThan(100);
    });

    it("leaves out the particles that cannot be seen: no size, no opacity", () => {
        const { g, runs } = recorder();
        const e = emitter({ max: 10, rate: 0, life: 1, size: [0, 0], seed: 1 });
        e.burst(3, 50, 50);
        e.update(DT);
        e.draw(g);
        expect(runs).toHaveLength(0);
        const faded = emitter({ max: 10, rate: 0, life: 1, size: 1, alpha: 0 });
        faded.burst(3, 50, 50);
        faded.draw(g);
        expect(runs).toHaveLength(0);
    });

    it("does not draw an emitter whose particles are all out of view", () => {
        const { g, runs } = recorder();
        const e = emitter({ ...still });
        e.burst(5, 5000, 5000);
        e.draw(g);
        expect(runs).toHaveLength(0);
        e.burst(1, 50, 50);
        e.draw(g);
        expect(runs).toHaveLength(1);
    });

    it("stretches a spark along its speed, its head on the particle", () => {
        const { g, runs } = recorder();
        const e = emitter({ ...still, speed: 100, direction: 0, size: 4, shape: "spark", stretch: 0.2 });
        e.burst(1, 50, 50);
        e.draw(g, 1);
        const run = runs[0] as ParticleRun;
        expect(run.shape).toBe("spark");
        expect(run.stretches[0]).toBeCloseTo(20, 4);
        expect([run.cos[0], run.sin[0]]).toEqual([1, 0]);
        expect(run.xs[0]).toBeCloseTo(50 - 8, 4);
    });

    it("draws a local space with the emitter, in its blend mode", () => {
        const { g, runs } = recorder();
        const blends: GlobalCompositeOperation[] = [];
        const renderer = g.renderer;
        const setBlendMode = renderer.setBlendMode.bind(renderer);
        renderer.setBlendMode = (mode: GlobalCompositeOperation): void => {
            blends.push(mode);
            setBlendMode(mode);
        };
        const e = emitter({ ...still, space: "local", blend: "add" }, { x: 50, y: 40 });
        e.burst(1, 60, 40);
        expect(e.particles.x[0]).toBeCloseTo(10, 5);
        e.draw(g, 1);
        expect(runs).toHaveLength(1);
        expect(blends).toContain("lighter");
    });

    it("draws at the last step when paused, whatever alpha", () => {
        const { g, runs } = recorder();
        const e = emitter({ ...still, speed: 60, direction: 0 });
        e.burst(1, 50, 50);
        e.update(DT);
        e.paused = true;
        e.draw(g, 0);
        expect(runs[0]?.xs[0]).toBeCloseTo(e.particles.x[0] as number, 5);
    });
});

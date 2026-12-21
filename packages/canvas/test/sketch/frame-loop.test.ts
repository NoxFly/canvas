/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { FrameLoop, type FrameLoopOptions } from "../../src/index";

/** What a simulated run asked of the loop. */
interface SimulationResult {
    simulated: number;
    real: number;
    renders: number;
    steps: number;
    stepsPerRender: number[];
    maxAlpha: number;
    minAlpha: number;
}

/** Runs `seconds` of frames at `hz` (with ±0.05 ms jitter) and sums what the loop asked for. */
function simulate(options: FrameLoopOptions, hz: number, seconds: number): SimulationResult {
    const loop = new FrameLoop(options);
    const period = 1000 / hz;
    let simulated = 0;
    let renders = 0;
    let steps = 0;
    const stepsPerRender: number[] = [];
    let maxAlpha = 0;
    let minAlpha = 1;

    const frames = Math.round(seconds * hz);

    for (let i = 0; i <= frames; i++) {
        const jitter = i % 2 === 0 ? 0.05 : -0.05;
        const now = 1000 + i * period + jitter;
        const tick = loop.advance(now);

        if (!tick) {
            continue;
        }

        renders++;
        steps += tick.steps;
        simulated += tick.steps * tick.dt;
        stepsPerRender.push(tick.steps);
        maxAlpha = Math.max(maxAlpha, tick.alpha);
        minAlpha = Math.min(minAlpha, tick.alpha);
    }

    const real = (frames * period) / 1000;
    return { simulated, real, renders, steps, stepsPerRender, maxAlpha, minAlpha };
}

describe("FrameLoop", () => {
    it("renders the first frame without stepping", () => {
        const loop = new FrameLoop();
        expect(loop.advance(500)).toEqual({ steps: 0, dt: 1 / 60, alpha: 0, frameTime: 0 });
        expect(loop.advance(500 + 1000 / 60)?.steps).toBe(1);
    });

    it("runs exactly one step per frame at 60 Hz despite the timestamp jitter", () => {
        const { stepsPerRender } = simulate({}, 60, 10);
        expect(stepsPerRender.slice(1).every(n => n === 1)).toBe(true);
    });

    it("runs two steps per frame at 30 Hz", () => {
        const { stepsPerRender } = simulate({}, 30, 5);
        expect(stepsPerRender.slice(1).every(n => n === 2)).toBe(true);
    });

    it("interpolates between steps on a 144 Hz display", () => {
        const { stepsPerRender, minAlpha, maxAlpha } = simulate({}, 144, 5);
        expect(stepsPerRender).toContain(0);
        expect(stepsPerRender).toContain(1);
        expect(minAlpha).toBeGreaterThanOrEqual(0);
        expect(maxAlpha).toBeLessThanOrEqual(1);
        expect(maxAlpha).toBeGreaterThan(0.5);
    });

    // B13: v1 integrated update(delta) on every animation frame with a delta measured from the last drawn frame.
    describe.each([
        [60, null],
        [60, 30],
        [60, 15],
        [60, 5],
        [144, null],
        [144, 60],
        [144, 24],
    ])("at %i Hz with frameRate %s", (hz, frameRate) => {
        it.each([[1 / 60], [1 / 10], [null]])("keeps the simulated time on the real clock (fixedStep %s)", step => {
            const { simulated, real } = simulate({ fixedStep: step, frameRate }, hz, 20);
            // behind by at most one step plus the time since the last rendered frame
            const slack = (step ?? 0) + 1 / (frameRate ?? hz);
            expect(Math.abs(simulated - real)).toBeLessThanOrEqual(slack + 1e-9);
        });
    });

    it("caps the render rate", () => {
        expect(simulate({ frameRate: 30 }, 60, 10).renders).toBeCloseTo(301, -1);
        expect(simulate({ frameRate: 60 }, 144, 10).renders).toBeCloseTo(601, -1);
        expect(simulate({ frameRate: 120 }, 60, 10).renders).toBe(601);
    });

    it("caps a long frame at maxFrameTime", () => {
        const loop = new FrameLoop({ maxFrameTime: 0.25 });
        loop.advance(0);
        const tick = loop.advance(5000);
        expect(tick?.frameTime).toBe(0.25);
        expect(tick?.steps).toBe(15);
    });

    it("gives the frame time as dt in variable-step mode", () => {
        const loop = new FrameLoop({ fixedStep: null });
        expect(loop.advance(0)).toEqual({ steps: 0, dt: 0, alpha: 1, frameTime: 0 });
        expect(loop.advance(40)).toEqual({ steps: 1, dt: 0.04, alpha: 1, frameTime: 0.04 });
    });

    it("restarts without a time jump after reset()", () => {
        const loop = new FrameLoop();
        loop.advance(0);
        loop.advance(1000 / 60);
        loop.reset();
        expect(loop.advance(60_000)?.steps).toBe(0);
        expect(loop.advance(60_000 + 1000 / 60)?.steps).toBe(1);
    });

    it("changes its settings on the fly", () => {
        const loop = new FrameLoop();
        loop.fixedStep = 0.1;
        loop.frameRate = 10;
        loop.maxFrameTime = 1;
        expect([loop.fixedStep, loop.frameRate, loop.maxFrameTime]).toEqual([0.1, 10, 1]);
        loop.advance(0);
        expect(loop.advance(50)).toBeNull();
        expect(loop.advance(100)?.steps).toBe(1);
    });

    it("rejects invalid settings", () => {
        expect(() => new FrameLoop({ fixedStep: 0 })).toThrow(RangeError);
        expect(() => new FrameLoop({ fixedStep: Number.POSITIVE_INFINITY })).toThrow(RangeError);
        expect(() => new FrameLoop({ frameRate: -1 })).toThrow(RangeError);
    });

    it("advances by a frame time without a timestamp, beyond the cap and maxFrameTime", () => {
        const loop = new FrameLoop({ frameRate: 30, maxFrameTime: 0.1 });
        loop.advance(1000);
        expect(loop.advanceBy(1 / 24)).toEqual({
            steps: 2,
            dt: 1 / 60,
            alpha: expect.closeTo(0.5, 9),
            frameTime: 1 / 24,
        });
        expect(loop.advanceBy(1 / 24).steps).toBe(3);
        expect(loop.advanceBy(0.5).steps).toBe(30);
        // the clock goes on from its own last timestamp
        expect(loop.advance(1000 + 1000 / 30)?.steps).toBe(2);
        const variable = new FrameLoop({ fixedStep: null });
        expect(variable.advanceBy(0.04)).toEqual({ steps: 1, dt: 0.04, alpha: 1, frameTime: 0.04 });
        expect(variable.advanceBy(0).steps).toBe(0);
    });
});

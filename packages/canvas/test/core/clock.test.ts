/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Clock } from "../../src/index";

beforeEach(() => vi.useFakeTimers({ toFake: ["performance"] }));
afterEach(() => vi.useRealTimers());

describe("Clock", () => {
    it("counts milliseconds and seconds", () => {
        const c = new Clock();
        vi.advanceTimersByTime(1500);
        expect([c.elapsed, c.elapsedSeconds, c.running]).toEqual([1500, 1.5, true]);
    });

    it("restart returns the elapsed time and starts again", () => {
        const c = new Clock();
        vi.advanceTimersByTime(40);
        expect(c.restart()).toBe(40);
        vi.advanceTimersByTime(10);
        expect(c.elapsed).toBe(10);
    });

    it("pause freezes, resume goes on without the pause", () => {
        const c = new Clock();
        vi.advanceTimersByTime(100);
        expect(c.pause().pause()).toBe(c);
        vi.advanceTimersByTime(500);
        expect([c.elapsed, c.running]).toEqual([100, false]);
        c.resume().resume();
        vi.advanceTimersByTime(50);
        expect(c.elapsed).toBe(150);
    });

    it("a paused clock stays paused after restart; autoStart false waits", () => {
        const c = new Clock().pause();
        vi.advanceTimersByTime(30);
        expect(c.restart()).toBe(0);
        vi.advanceTimersByTime(30);
        expect([c.elapsed, c.running]).toEqual([0, false]);

        const waiting = new Clock(false);
        vi.advanceTimersByTime(30);
        expect(waiting.elapsed).toBe(0);
        waiting.resume();
        vi.advanceTimersByTime(20);
        expect(waiting.elapsed).toBe(20);
    });
});

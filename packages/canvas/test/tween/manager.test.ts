/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Camera, createSketch, type Sketch, Vec2 } from "../../src/index";
import type { Ticker } from "../../src/sketch/ticker";
import { tweens } from "../../src/tween/manager";
import { component } from "../../src/tween/targets";
import { createWorld, defineComponent, Transform } from "../../src/world/index";
// a 2D context for the sketch
import "../helpers/env";

const LINEAR = { easing: "linear" } as const;

/** Just what the plugins read of a sketch: its ticker. */
function sketchOn(ticker: { stepCount: number; alpha: number }): Sketch {
    return { ticker: ticker as unknown as Ticker } as unknown as Sketch;
}

describe("smoothing between two steps", () => {
    it("writes the value at the time of the frame, then puts the exact value back before the next step", () => {
        const tw = tweens();
        const o = { x: 0 };
        tw.to(o, { x: 8 }, { duration: 1, ...LINEAR });
        tw.update(0.125);
        expect(o.x).toBe(1);
        tw.beforeFrame(0.5);
        expect(o.x).toBe(0.5);
        tw.beforeFrame(0.75);
        expect(o.x).toBe(0.75);
        tw.beforeUpdate();
        expect(o.x).toBe(1);
        tw.update(0.125);
        expect(o.x).toBe(2);
    });

    it("smooths a vector in place, and puts it back", () => {
        const tw = tweens();
        const p = new Vec2(0, 0);
        tw.to({ p }, { p: new Vec2(8, 0) }, { duration: 1, ...LINEAR });
        tw.update(0.25);
        tw.smooth(0.5);
        expect(p.x).toBe(1);
        tw.update(0.25);
        expect(p.x).toBe(4);
    });

    it("smooths across two children of a timeline, the one that has just started undone first", () => {
        const tw = tweens();
        const o = { x: 0 };
        tw.timeline()
            .to(o, { x: 1 }, { duration: 0.125, ...LINEAR })
            .to(o, { x: 0 }, { duration: 0.125, ...LINEAR });
        tw.update(0.125);
        expect(o.x).toBe(1);
        tw.update(0.0625);
        expect(o.x).toBe(0.5);
        tw.smooth(0);
        expect(o.x).toBe(1);
        tw.smooth(-1);
        expect(o.x).toBe(0.5);
        tw.smooth(1);
        expect(o.x).toBe(0.5);
        tw.restore();
        expect(o.x).toBe(0.5);
    });

    it("smooths the end of a tween that finished at the last step", () => {
        const tw = tweens();
        const o = { x: 0 };
        tw.to(o, { x: 4 }, { duration: 0.25, ...LINEAR });
        tw.update(0.125);
        tw.update(0.125);
        expect(tw.count).toBe(0);
        tw.smooth(0.5);
        expect(o.x).toBe(3);
        tw.restore();
        expect(o.x).toBe(4);
    });

    it("does not smooth with smooth: false, nor while paused", () => {
        const tw = tweens();
        const a = { x: 0 };
        const b = { x: 0 };
        tw.to(a, { x: 8 }, { duration: 1, smooth: false, ...LINEAR });
        tw.to(b, { x: 8 }, { duration: 1, ...LINEAR });
        tw.update(0.125);
        tw.smooth(0);
        expect([a.x, b.x]).toEqual([1, 0]);
        tw.paused = true;
        tw.update(0.125);
        tw.smooth(0);
        expect(b.x).toBe(1);
    });

    it("puts the values back before a seek between two frames", () => {
        const tw = tweens();
        const o = { x: 0, y: 0 };
        tw.to(o, { y: 8 }, { duration: 1, ...LINEAR });
        const t = tw.to(o, { x: 8 }, { duration: 1, ...LINEAR });
        tw.update(0.25);
        tw.smooth(0);
        t.seek(0.5);
        expect(o).toEqual({ x: 4, y: 2 });
        tw.smooth(0);
        expect(o.x).toBe(4);
    });

    it("smooths a camera like any object", () => {
        const tw = tweens();
        const camera = new Camera();
        tw.to(camera, { zoom: 3, x: 100 }, { duration: 1, ...LINEAR });
        tw.update(0.5);
        tw.smooth(0.5);
        expect([camera.zoom, camera.x]).toEqual([1.5, 25]);
        tw.restore();
        expect([camera.zoom, camera.x]).toEqual([2, 50]);
    });
});

describe("the World", () => {
    it("moves an entity after the step: the World interpolates it from prevX, the tween does not smooth it", () => {
        const world = createWorld();
        const tw = tweens();
        const entity = world.spawn({ x: 0, y: 0 });
        tw.to(entity, { x: 80, alpha: 0 }, { duration: 1, ...LINEAR });
        const ticker = { stepCount: 0, alpha: 0 };
        const sketch = sketchOn(ticker);

        for (let i = 0; i < 2; i++) {
            ticker.stepCount++;
            world.beforeUpdate(0.125, sketch);
            tw.beforeUpdate();
            tw.afterUpdate(0.125, sketch);
        }

        expect(entity.x).toBe(20);
        expect(world.fields(Transform).prevX[entity.index]).toBe(10);
        tw.beforeFrame(0.5);
        expect(entity.x).toBe(20);
        expect(entity.alpha).toBe(0.75);
    });

    it("animates a component of an entity, and stops when the entity is destroyed", () => {
        const world = createWorld();
        const Health = defineComponent("TweenHealth", { hp: "f32" });
        const tw = tweens();
        const enemy = world.spawn();
        enemy.add(Health, { hp: 100 });
        const health = component(world, enemy.index, Health);
        expect(component(world, enemy, Health)).toBe(health);
        const t = tw.to(health, { hp: 0 }, { duration: 1, ...LINEAR });
        tw.update(0.25);
        expect(enemy.get(Health).hp).toBe(75);
        tw.smooth(0);
        expect(health.hp).toBe(75);
        enemy.destroy();
        tw.update(0.25);
        expect(t.stopped).toBe(true);
        expect(tw.count).toBe(0);
    });
});

describe("as a plugin", () => {
    it("moves once per step of the ticker, even shared by two sketches", () => {
        const tw = tweens();
        const o = { x: 0 };
        tw.to(o, { x: 8 }, { duration: 1, ...LINEAR });
        const ticker = { stepCount: 1, alpha: 0 };
        tw.afterUpdate(0.125, sketchOn(ticker));
        tw.afterUpdate(0.125, sketchOn(ticker));
        expect(o.x).toBe(1);
        ticker.stepCount = 2;
        tw.afterUpdate(0.125, sketchOn(ticker));
        expect(o.x).toBe(2);
        expect(tw.debugInfo()).toEqual(["tweens: 1 animations"]);
    });

    describe("in a sketch", () => {
        const callbacks = new Map<number, FrameRequestCallback>();
        let nextId = 1;
        let now = 1000;
        let sketch: Sketch | null = null;

        beforeEach(() => {
            window.requestAnimationFrame = (cb: FrameRequestCallback): number => {
                callbacks.set(nextId, cb);
                return nextId++;
            };
        });

        afterEach(() => {
            sketch?.destroy();
            callbacks.clear();
        });

        function frame(ms: number): void {
            now += ms;
            const pending = [...callbacks.values()];
            callbacks.clear();

            for (const cb of pending) {
                cb(now);
            }
        }

        it("gives update the exact value and draw the smoothed one, the promise resolved at the end", async () => {
            const tw = tweens();
            const o = { x: 0 };
            const seen: string[] = [];
            const t = tw.to(o, { x: 1 }, { duration: 0.1, ...LINEAR });
            sketch = createSketch({
                size: { width: 100, height: 100 },
                fixedStep: 0.05,
                plugins: [tw],
                update(): void {
                    seen.push(`update ${o.x.toFixed(2)}`);
                },
                draw(_g: unknown, alpha: number): void {
                    seen.push(`draw ${alpha.toFixed(2)} ${o.x.toFixed(2)}`);
                },
            });
            await sketch.ready;
            frame(1);
            seen.length = 0;
            // 75 ms: one step of 50 ms, half of the next one elapsed
            frame(75);
            expect(seen).toEqual(["update 0.00", "draw 0.50 0.25"]);
            seen.length = 0;
            frame(50);
            expect(seen).toEqual(["update 0.50", "draw 0.50 0.75"]);
            frame(50);
            await t.finished;
            expect(o.x).toBe(1);
        });
    });
});

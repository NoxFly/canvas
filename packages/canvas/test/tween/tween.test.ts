/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { Color, easeOutQuad, Vec2 } from "../../src/index";
import { tweens } from "../../src/tween/manager";

/** Steps of 1/8 s: exact in binary. */
function run(tw: ReturnType<typeof tweens>, steps: number, dt = 0.125): void {
    for (let i = 0; i < steps; i++) {
        tw.update(dt);
    }
}

describe("tween values", () => {
    it("interpolates numbers with the easing, and stops exactly on the end value", () => {
        const tw = tweens();
        const ball = { x: 0, y: 10 };
        tw.to(ball, { x: 100, y: 20 }, { duration: 1, easing: "linear" });
        run(tw, 2);
        expect(ball).toEqual({ x: 25, y: 12.5 });
        run(tw, 6);
        expect(ball).toEqual({ x: 100, y: 20 });
        expect(tw.count).toBe(0);
    });

    it("eases with a name or a function, inOutQuad by default", () => {
        const tw = tweens();
        const a = { x: 0 };
        const b = { x: 0 };
        const c = { x: 0 };
        tw.to(a, { x: 1 }, 1);
        tw.to(b, { x: 1 }, { duration: 1, easing: "outQuad" });
        tw.to(c, { x: 1 }, { duration: 1, easing: easeOutQuad });
        run(tw, 2);
        expect(a.x).toBeCloseTo(0.125);
        expect(b.x).toBeCloseTo(easeOutQuad(0.25));
        expect(c.x).toBe(b.x);
        expect(() => tw.to(a, { x: 1 }, { easing: "nope" as "linear" })).toThrow('unknown easing "nope"');
    });

    it("reads relative values against the value at the start, not at the creation", () => {
        const tw = tweens();
        const p = { x: 10 };
        tw.to(p, { x: "+=20" }, { duration: 0.25, delay: 0.25, easing: "linear" });
        p.x = 50;
        run(tw, 4);
        expect(p.x).toBe(70);
        tw.to(p, { x: "-=5" }, { duration: 0.125 });
        run(tw, 1);
        expect(p.x).toBe(65);
    });

    it("interpolates CSS colors channel by channel, and Color objects in place", () => {
        const tw = tweens();
        const look = { fill: "#000000", tint: new Color(0, 0, 0) };
        const tint = look.tint;
        tw.to(look, { fill: "#ffffff", tint: "#ff0000" }, { duration: 1, easing: "linear" });
        run(tw, 4);
        expect(look.fill).toBe("#808080");
        expect(look.tint).toBe(tint);
        expect(tint.r).toBeCloseTo(0.5);
        run(tw, 4);
        expect(look.fill).toBe("#ffffff");
        expect(tint.toHex()).toBe("#ff0000");
    });

    it("interpolates objects with copy and lerp in place (Vec2)", () => {
        const tw = tweens();
        const body = { position: new Vec2(0, 0) };
        const position = body.position;
        tw.to(body, { position: new Vec2(10, 20) }, { duration: 1, easing: "linear" });
        run(tw, 4);
        expect(body.position).toBe(position);
        expect([position.x, position.y]).toEqual([5, 10]);
    });

    it("switches the other values at the end", () => {
        const tw = tweens();
        const label = { text: "a", visible: false };
        tw.to(label, { text: "b", visible: true }, 0.25);
        run(tw, 1);
        expect(label).toEqual({ text: "a", visible: false });
        run(tw, 1);
        expect(label).toEqual({ text: "b", visible: true });
    });

    it("tells what is wrong with a value", () => {
        const tw = tweens();
        const o = { x: 0, name: "n" } as Record<string, unknown>;
        tw.to(o, { missing: 3 }, 0.1);
        expect(() => tw.update(0.05)).toThrow('"missing" is undefined, not a number');
        tw.clear();
        tw.to(o, { name: "+=2" }, 0.1);
        expect(() => tw.update(0.05)).toThrow('"+=2" needs a number in "name"');
        expect(() => tw.to(3 as unknown as object, { x: 1 })).toThrow("a target must be an object");
    });
});

describe("tween timing", () => {
    it("waits for its delay, repeats with a delay between, and plays back on yoyo", () => {
        const tw = tweens();
        const o = { x: 0 };
        const t = tw.to(
            o,
            { x: 8 },
            { duration: 0.5, delay: 0.25, repeat: 2, repeatDelay: 0.25, yoyo: true, easing: "linear" },
        );
        expect(t.totalDuration).toBe(2);
        run(tw, 2);
        expect(o.x).toBe(0);
        run(tw, 2);
        expect(o.x).toBe(4);
        run(tw, 2);
        expect(o.x).toBe(8);
        // second play, backwards: 0.125 s into it
        run(tw, 3);
        expect(o.x).toBe(6);
        expect(t.iteration).toBe(1);
        run(tw, 7);
        expect(o.x).toBe(4);
        run(tw, 2);
        expect(o.x).toBe(8);
        expect(t.done).toBe(true);
    });

    it("runs its callbacks: start after the delay, update, repeat, complete", async () => {
        const tw = tweens();
        const events: string[] = [];
        const t = tw.to(
            { x: 0 },
            { x: 1 },
            {
                duration: 0.25,
                delay: 0.125,
                repeat: 1,
                onStart: (): void => {
                    events.push("start");
                },
                onRepeat: (i: number): void => {
                    events.push(`repeat ${i}`);
                },
                onUpdate: (p: number): void => {
                    events.push(`update ${p}`);
                },
                onComplete: (): void => {
                    events.push("complete");
                },
            },
        );
        const done = vi.fn();
        void t.finished.then(done);
        run(tw, 5);
        expect(events).toEqual([
            "start",
            "update 0",
            "update 0.25",
            "repeat 1",
            "update 0.5",
            "update 0.75",
            "update 1",
            "complete",
        ]);
        await Promise.resolve();
        expect(done).toHaveBeenCalledTimes(1);
    });

    it("pauses, resumes, seeks, sets its progress, and stops", async () => {
        const tw = tweens();
        const o = { x: 0 };
        const t = tw.to(o, { x: 10 }, { duration: 1, easing: "linear" });
        run(tw, 2);
        t.pause();
        run(tw, 2);
        expect(o.x).toBe(2.5);
        t.seek(0.5);
        expect(o.x).toBe(5);
        t.progress = 0.75;
        expect(o.x).toBe(7.5);
        expect(t.progress).toBe(0.75);
        t.resume();
        run(tw, 1);
        expect(o.x).toBe(8.75);
        t.stop();
        await t.finished;
        run(tw, 4);
        expect(o.x).toBe(8.75);
        expect(tw.count).toBe(0);
    });

    it("plays backwards with reverse(), then ends at the start", async () => {
        const tw = tweens();
        const o = { x: 0 };
        const t = tw.to(o, { x: 10 }, { duration: 0.5, easing: "linear" });
        run(tw, 4);
        expect(o.x).toBe(10);
        expect(tw.count).toBe(0);
        t.reverse();
        expect(tw.count).toBe(1);
        run(tw, 1);
        expect(o.x).toBe(7.5);
        run(tw, 3);
        expect(o.x).toBe(0);
        expect(t.done).toBe(true);
        await t.finished;
        expect(tw.count).toBe(0);
    });

    it("restarts from the start values", () => {
        const tw = tweens();
        const o = { x: 0 };
        const t = tw.to(o, { x: 4 }, { duration: 0.25, easing: "linear" });
        run(tw, 2);
        t.restart();
        expect(o.x).toBe(0);
        run(tw, 1);
        expect(o.x).toBe(2);
    });

    it("scales its time and the manager's", () => {
        const tw = tweens({ timeScale: 2 });
        const o = { x: 0 };
        const t = tw.to(o, { x: 8 }, { duration: 1, easing: "linear" });
        t.timeScale = 0.5;
        run(tw, 2);
        expect(o.x).toBe(2);
        tw.paused = true;
        run(tw, 2);
        expect(o.x).toBe(2);
    });
});

describe("from, fromTo, set and stagger", () => {
    it("from() shows its values at once, even during its delay, and ends on the current values", () => {
        const tw = tweens();
        const title = { alpha: 1, y: 0 };
        tw.from(title, { alpha: 0, y: "-=40" }, { duration: 0.5, delay: 0.25, easing: "linear" });
        expect(title).toEqual({ alpha: 0, y: -40 });
        run(tw, 4);
        expect(title).toEqual({ alpha: 0.5, y: -20 });
        run(tw, 2);
        expect(title).toEqual({ alpha: 1, y: 0 });
    });

    it("fromTo() goes between two given ends", () => {
        const tw = tweens();
        const o = { x: 100 };
        tw.fromTo(o, { x: 0 }, { x: 10 }, { duration: 0.5, easing: "linear" });
        expect(o.x).toBe(0);
        run(tw, 2);
        expect(o.x).toBe(5);
    });

    it("set() writes now, or after its delay", () => {
        const tw = tweens();
        const o = { x: 0, label: "a" };
        tw.set(o, { x: 3, label: "b" });
        expect(o).toEqual({ x: 3, label: "b" });
        expect(tw.count).toBe(0);
        tw.set(o, { x: 5 }, { delay: 0.25 });
        run(tw, 1);
        expect(o.x).toBe(3);
        run(tw, 1);
        expect(o.x).toBe(5);
    });

    it("staggers the targets of an array, from the start, the end, the center, or by amount", () => {
        const tw = tweens();
        const dots = [{ y: 0 }, { y: 0 }, { y: 0 }];
        const t = tw.to(dots, { y: 1 }, { duration: 0.25, stagger: 0.125, easing: "linear" });
        expect(t.duration).toBe(0.5);
        run(tw, 1);
        expect(dots.map((d: { y: number }): number => d.y)).toEqual([0.5, 0, 0]);
        run(tw, 2);
        expect(dots.map((d: { y: number }): number => d.y)).toEqual([1, 1, 0.5]);

        const row = [{ y: 0 }, { y: 0 }, { y: 0 }];
        const fromCenter = tw.to(row, { y: 1 }, { duration: 0.25, stagger: { amount: 0.5, from: "center" } });
        expect(fromCenter.duration).toBe(0.75);
        run(tw, 1);
        expect(row[1]?.y).toBeGreaterThan(0);
        expect(row[0]?.y).toBe(0);
        expect(row[2]?.y).toBe(0);
    });
});

describe("overwrite and kill", () => {
    it("lets the newest tween take a property, and only that one", () => {
        const tw = tweens();
        const o = { x: 0, y: 0 };
        const first = tw.to(o, { x: 100, y: 100 }, { duration: 1, easing: "linear" });
        run(tw, 2);
        tw.to(o, { x: 0 }, { duration: 0.25, easing: "linear" });
        run(tw, 2);
        expect(o.x).toBe(0);
        expect(o.y).toBe(50);
        expect(first.animates(o)).toBe(true);
        run(tw, 4);
        expect(o.x).toBe(0);
        expect(o.y).toBe(100);
    });

    it("keeps both with overwrite: false, the last one written winning", () => {
        const tw = tweens();
        const o = { x: 0 };
        tw.to(o, { x: 100 }, { duration: 1, easing: "linear" });
        tw.to(o, { x: -100 }, { duration: 1, easing: "linear", overwrite: false });
        run(tw, 2);
        // the second read 12.5 when it started, in the same step as the first
        expect(o.x).toBe(-15.625);
        expect(tw.count).toBe(2);
    });

    it("stops a tween once its last property is taken", async () => {
        const tw = tweens();
        const o = { x: 0 };
        const first = tw.to(o, { x: 100 }, 1);
        run(tw, 1);
        tw.to(o, { x: 5 }, 1);
        run(tw, 1);
        await first.finished;
        expect(tw.animations).toHaveLength(1);
    });

    it("kills the tweens of a target, on every property or some", () => {
        const tw = tweens();
        const o = { x: 0, y: 0 };
        tw.to(o, { x: 8, y: 8 }, { duration: 1, easing: "linear" });
        run(tw, 2);
        tw.killTweensOf(o, "x");
        expect(tw.isTweening(o)).toBe(true);
        run(tw, 2);
        expect(o).toEqual({ x: 2, y: 4 });
        tw.killTweensOf(o);
        expect(tw.isTweening(o)).toBe(false);
        expect(tw.count).toBe(0);
    });
});

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { type TweenManager, tweens } from "../../src/tween/manager";

const LINEAR = { easing: "linear" } as const;

function run(tw: TweenManager, steps: number, dt = 0.125): void {
    for (let i = 0; i < steps; i++) {
        tw.update(dt);
    }
}

describe("timeline layout", () => {
    it("puts the children in sequence, or at a position", () => {
        const tw = tweens();
        const a = { x: 0 };
        const tl = tw
            .timeline()
            .to(a, { x: 1 }, 0.5)
            .to(a, { x: 2 }, { duration: 1, delay: 0.25 })
            .to(a, { x: 3 }, { duration: 0.25, at: "<" })
            .to(a, { x: 4 }, { duration: 0.25, at: ">" })
            .to(a, { x: 5 }, { duration: 0.25, at: "+=0.5" })
            .to(a, { x: 6 }, { duration: 0.25, at: 0.125 })
            .label("here", "-=1")
            .to(a, { x: 7 }, { duration: 0.25, at: "here+=0.25" });
        expect(tl.duration).toBe(2.5);
        expect(tl.labels.get("here")).toBe(1.5);
        expect(tl.children).toHaveLength(7);
        // in the order they start: x: 6 (0.125) comes second
        expect(tl.children[1]?.duration).toBe(0.25);
    });

    it("waits, and holds at the end", () => {
        const tw = tweens();
        const tl = tw.timeline().to({ x: 0 }, { x: 1 }, 0.5).wait(1).to({ y: 0 }, { y: 1 }, 0.5).wait(0.5);
        expect(tl.duration).toBe(2.5);
    });

    it("refuses an unknown label or a label that reads as a position", () => {
        const tl = tweens().timeline();
        expect(() => tl.to({ x: 0 }, { x: 1 }, { at: "nowhere" })).toThrow('no label "nowhere"');
        expect(() => tl.label("a+=1")).toThrow("cannot be a label");
        expect(() => tl.to({ x: 0 }, { x: 1 }, { at: "+=x" })).toThrow('cannot read the position "+=x"');
    });
});

describe("timeline playback", () => {
    it("plays its children in order, each starting from the value the previous one left", () => {
        const tw = tweens();
        const logo = { y: 0 };
        tw.timeline()
            .to(logo, { y: 40 }, { duration: 0.5, ...LINEAR })
            .to(logo, { y: 0 }, { duration: 0.5, ...LINEAR });
        run(tw, 2);
        expect(logo.y).toBe(20);
        run(tw, 3);
        expect(logo.y).toBe(30);
        run(tw, 3);
        expect(logo.y).toBe(0);
        expect(tw.count).toBe(0);
    });

    it("seeks backwards to a label, putting back the values recorded at the start of each child", () => {
        const tw = tweens();
        const a = { x: 0, y: 0 };
        const tl = tw
            .timeline()
            .to(a, { x: "+=10" }, { duration: 0.5, ...LINEAR })
            .label("second")
            .to(a, { y: 5 }, { duration: 0.5, ...LINEAR })
            .to(a, { x: "+=10" }, { duration: 0.5, ...LINEAR });
        run(tw, 12);
        expect(a).toEqual({ x: 20, y: 5 });
        tl.seek("second");
        expect(a).toEqual({ x: 10, y: 0 });
        tl.seek(0.25);
        expect(a).toEqual({ x: 5, y: 0 });
        tl.seek(1.25);
        expect(a).toEqual({ x: 15, y: 5 });
        tl.progress = 0;
        expect(a).toEqual({ x: 0, y: 0 });
    });

    it("runs a call when the playhead passes it going forwards, not on seek", () => {
        const tw = tweens();
        const fn = vi.fn();
        const tl = tw.timeline().wait(0.25).call(fn).wait(0.25);
        run(tw, 1);
        expect(fn).not.toHaveBeenCalled();
        run(tw, 1);
        expect(fn).toHaveBeenCalledTimes(1);
        tl.seek(0);
        tl.seek(0.5);
        expect(fn).toHaveBeenCalledTimes(1);
    });

    it("plays a parallel group as one child, its children together", () => {
        const tw = tweens();
        const a = { x: 0 };
        const b = { x: 0 };
        const c = { x: 0 };
        const tl = tw
            .timeline()
            .parallel((p: ReturnType<TweenManager["timeline"]>): void => {
                p.to(a, { x: 100 }, { duration: 0.5, ...LINEAR });
                p.to(b, { x: -100 }, { duration: 1, ...LINEAR });
            })
            .to(c, { x: 1 }, 0.5);
        expect(tl.duration).toBe(1.5);
        run(tw, 2);
        expect([a.x, b.x, c.x]).toEqual([50, -25, 0]);
    });

    it("nests a timeline, which leaves its manager", () => {
        const tw = tweens();
        const a = { x: 0 };
        const inner = tw.timeline().to(a, { x: 8 }, { duration: 0.5, ...LINEAR });
        expect(tw.count).toBe(1);
        const outer = tw.timeline().wait(0.25).add(inner);
        expect(tw.animations).toEqual([outer]);
        expect(outer.duration).toBe(0.75);
        run(tw, 4);
        expect(a.x).toBe(4);
    });

    it("plays backwards with reverse(), and scales its time", async () => {
        const tw = tweens();
        const a = { x: 0 };
        const tl = tw.timeline().to(a, { x: 10 }, { duration: 1, ...LINEAR });
        tl.timeScale = 2;
        run(tw, 2);
        expect(a.x).toBe(5);
        tl.reverse();
        run(tw, 1);
        expect(a.x).toBe(2.5);
        run(tw, 1);
        expect(a.x).toBe(0);
        await tl.finished;
        expect(tw.count).toBe(0);
    });

    it("repeats as a whole: the children start again from their start values, the calls run again", () => {
        const tw = tweens();
        const a = { x: 0 };
        const fn = vi.fn();
        tw.timeline({ repeat: 1 })
            .call(fn)
            .to(a, { x: 4 }, { duration: 0.5, ...LINEAR });
        run(tw, 3);
        expect(a.x).toBe(3);
        // at 0.5 s the second play starts: the end of the first is written, then the start of the second
        run(tw, 1);
        expect(a.x).toBe(0);
        expect(fn).toHaveBeenCalledTimes(2);
        run(tw, 4);
        expect(a.x).toBe(4);
        expect(tw.count).toBe(0);
    });

    it("yoyos as a whole", () => {
        const tw = tweens();
        const a = { x: 0 };
        tw.timeline({ repeat: 1, yoyo: true }).to(a, { x: 4 }, { duration: 0.5, ...LINEAR });
        run(tw, 5);
        expect(a.x).toBe(3);
        run(tw, 3);
        expect(a.x).toBe(0);
    });

    it("waits for play() when created paused, and sets values with set()", () => {
        const tw = tweens();
        const a = { x: 0, label: "off" };
        const tl = tw
            .timeline({ paused: true })
            .to(a, { x: 1 }, { duration: 0.25, ...LINEAR })
            .set(a, { label: "on" });
        run(tw, 2);
        expect(a).toEqual({ x: 0, label: "off" });
        tl.play();
        run(tw, 1);
        expect(a).toEqual({ x: 0.5, label: "off" });
        run(tw, 1);
        expect(a).toEqual({ x: 1, label: "on" });
        tl.seek(0.125);
        expect(a).toEqual({ x: 0.5, label: "off" });
    });

    it("lets a child tween take the property of a loose tween", () => {
        const tw = tweens();
        const a = { x: 0 };
        const loose = tw.to(a, { x: 100 }, 1);
        run(tw, 1);
        tw.timeline().to(a, { x: 0 }, 0.25);
        run(tw, 1);
        expect(loose.stopped).toBe(true);
    });
});

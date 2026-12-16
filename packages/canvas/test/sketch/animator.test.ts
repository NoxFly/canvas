/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { SpriteAnimation, SpriteAnimator } from "../../src/index";
import { SpriteSheet } from "../../src/render/sprite";
import { createWorld, Sprite } from "../../src/world/index";

interface Hero {
    speed: number;
    grounded: boolean;
}

function states(): Record<string, SpriteAnimation> {
    return {
        idle: new SpriteAnimation([0, 1], { fps: 10 }),
        run: new SpriteAnimation([2, 3, 4], { fps: 10 }),
        jump: new SpriteAnimation([5, 6], { fps: 10, loop: false }),
    };
}

describe("SpriteAnimator", () => {
    it("starts in its state, on its first frame", () => {
        const animator = new SpriteAnimator({ start: "run", states: states() });
        expect(animator.state).toBe("run");
        expect(animator.frame).toBe(2);
    });

    it("refuses a state without animation", () => {
        expect(() => new SpriteAnimator({ start: "x", states: states() })).toThrow(RangeError);
        expect(
            () => new SpriteAnimator({ start: "idle", states: states(), transitions: [{ from: "idle", to: "fly" }] }),
        ).toThrow("fly");
        expect(() => new SpriteAnimator({ start: "idle", states: states() }).set("fly")).toThrow(RangeError);
    });

    it("takes the first transition that applies, from the state or from any", () => {
        const animator = new SpriteAnimator({
            start: "idle",
            states: states(),
            params: { speed: 0, grounded: true } as Hero,
            transitions: [
                { from: "*", to: "jump", when: (p: Hero) => !p.grounded },
                { from: "idle", to: "run", when: (p: Hero) => p.speed > 10 },
                { from: "run", to: "idle", when: (p: Hero) => p.speed <= 10 },
            ],
        });
        animator.update(0.05);
        expect(animator.state).toBe("idle");
        animator.params.speed = 50;
        animator.update(0.05);
        expect(animator.state).toBe("run");
        animator.params.grounded = false;
        animator.update(0.05);
        expect(animator.state).toBe("jump");
        // "*" never re-enters the state it is in
        animator.time = 0.15;
        animator.update(0.05);
        expect(animator.state).toBe("jump");
        expect(animator.time).toBeCloseTo(0.2);
    });

    it("takes one transition per update, and restarts the animation of the new state", () => {
        const animator = new SpriteAnimator({
            start: "idle",
            states: states(),
            transitions: [
                { from: "idle", to: "run", when: () => true },
                { from: "run", to: "jump", when: () => true },
            ],
        });
        animator.update(0.25);
        expect(animator.state).toBe("run");
        expect(animator.time).toBeCloseTo(0.25);
        expect(animator.frame).toBe(4);
        animator.update(0.01);
        expect(animator.state).toBe("jump");
        expect(animator.time).toBeCloseTo(0.01);
    });

    it("waits for the end of the animation with `exitTime`", () => {
        const animator = new SpriteAnimator({
            start: "jump",
            states: states(),
            params: { speed: 0, grounded: true } as Hero,
            transitions: [{ from: "jump", to: "idle", exitTime: true, when: (p: Hero) => p.grounded }],
        });
        animator.update(0.1);
        expect(animator.state).toBe("jump");
        animator.update(0.15);
        // the play (0.2 s) is over now: the transition is taken at the next update
        expect(animator.state).toBe("jump");
        animator.update(0.01);
        expect(animator.state).toBe("idle");
    });

    it("takes an `exitTime` transition without condition once the animation is over", () => {
        const animator = new SpriteAnimator({
            start: "jump",
            states: states(),
            transitions: [{ from: "jump", to: "idle", exitTime: true }],
        });
        animator.update(0.1);
        expect(animator.state).toBe("jump");
        animator.update(0.2);
        animator.update(0.01);
        expect(animator.state).toBe("idle");
    });

    it("fires the events of a frame, and of the end of a play", () => {
        const animator = new SpriteAnimator({ start: "run", states: states() });
        const log: string[] = [];
        animator.onFrame("run", 3, () => log.push("step"));
        animator.onEnd("run", () => log.push("end"));
        animator.update(0.05);
        animator.update(0.1);
        expect(log).toEqual(["step"]);
        animator.update(0.1);
        animator.update(0.1);
        expect(log).toEqual(["step", "end"]);
        animator.update(0.1);
        animator.update(0.1);
        expect(log).toEqual(["step", "end", "step"]);
    });

    it("fires the end of a play that does not loop once, and can be cancelled", () => {
        const animator = new SpriteAnimator({ start: "jump", states: states() });
        let ends = 0;
        const cancel = animator.onEnd("jump", () => ends++);
        animator.update(0.15);
        animator.update(0.1);
        animator.update(0.5);
        expect(ends).toBe(1);
        animator.set("jump", true);
        cancel();
        animator.update(0.5);
        expect(ends).toBe(1);
    });

    it("goes to a state now with `set`, and does not restart the one it is in", () => {
        const animator = new SpriteAnimator({ start: "idle", states: states() });
        animator.update(0.15);
        animator.set("idle");
        expect(animator.time).toBeCloseTo(0.15);
        animator.set("run");
        expect(animator.state).toBe("run");
        expect(animator.time).toBe(0);
        animator.update(0.1);
        animator.set("run", true);
        expect(animator.time).toBe(0);
    });
});

describe("SpriteAnimator in a World", () => {
    it("is updated by the world and sets the frame of the sprite", () => {
        const sheet = SpriteSheet.grid(Object.assign(document.createElement("canvas"), { width: 64, height: 32 }), {
            frameWidth: 16,
            frameHeight: 16,
        });
        const animator = new SpriteAnimator({
            start: "idle",
            states: states(),
            params: { speed: 0, grounded: true } as Hero,
            transitions: [{ from: "idle", to: "run", when: (p: Hero) => p.speed > 0 }],
        });
        const world = createWorld();
        const hero = world.spawn({ sprite: { sheet, animator } });
        world.step(0.05);
        expect(world.get(hero.index, Sprite).frame).toBe(0);
        animator.params.speed = 1;
        world.step(0.05);
        expect(animator.state).toBe("run");
        expect(world.get(hero.index, Sprite).frame).toBe(2);
    });
});

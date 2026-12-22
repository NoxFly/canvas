/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { beforeEach, describe, expect, it } from "vitest";
import { type Graphics, SpriteAnimation, SpriteSheet } from "../../src/index";
import { createWorld, Shape, ShapeKind, Sprite } from "../../src/world/index";
import { createGraphics, record } from "../helpers/env";

function picture(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

describe("SpriteSheet", () => {
    it("cuts a grid, row by row", () => {
        const sheet = SpriteSheet.grid(picture(64, 32), { frameWidth: 16, frameHeight: 16 });
        expect(sheet.count).toBe(8);
        expect(sheet.frame(0)).toEqual({ x: 0, y: 0, width: 16, height: 16 });
        expect(sheet.frame(5)).toEqual({ x: 16, y: 16, width: 16, height: 16 });
    });

    it("leaves the margin and the spacing out, and keeps `count` frames", () => {
        const sheet = SpriteSheet.grid(picture(40, 20), {
            frameWidth: 8,
            frameHeight: 8,
            margin: 2,
            spacing: 2,
            count: 3,
        });
        expect(sheet.count).toBe(3);
        expect(sheet.frame(1)).toEqual({ x: 12, y: 2, width: 8, height: 8 });
    });

    it("refuses a size of 0 and an image that is not loaded", () => {
        expect(() => SpriteSheet.grid(picture(10, 10), { frameWidth: 0, frameHeight: 4 })).toThrow(RangeError);
        expect(() => SpriteSheet.grid(picture(0, 0), { frameWidth: 4, frameHeight: 4 })).toThrow("not loaded");
    });

    it("names the frames of an atlas, given as an object or as an array", () => {
        const rect = { x: 1, y: 2, w: 3, h: 4 };
        const asObject = SpriteSheet.atlas(picture(10, 10), {
            frames: { idle: { frame: rect }, run: { frame: rect } },
        });
        const asArray = SpriteSheet.atlas(picture(10, 10), {
            frames: [
                { filename: "idle", frame: rect },
                { filename: "run", frame: { ...rect, x: 5 } },
            ],
        });
        expect(asObject.names).toEqual(["idle", "run"]);
        expect(asObject.frame("idle")).toEqual({ x: 1, y: 2, width: 3, height: 4 });
        expect(asArray.frame("run").x).toBe(5);
        expect(asArray.indexOf("run")).toBe(1);
        expect(asArray.frame(1)).toBe(asArray.frame("run"));
    });

    it("throws for a frame that does not exist", () => {
        const sheet = SpriteSheet.grid(picture(32, 16), { frameWidth: 16, frameHeight: 16 });
        expect(sheet.has(1)).toBe(true);
        expect(sheet.has(2)).toBe(false);
        expect(sheet.has("x")).toBe(false);
        expect(() => sheet.frame(2)).toThrow(RangeError);
        expect(() => sheet.frame("x")).toThrow(RangeError);
        expect(() => sheet.frame(-1)).toThrow(RangeError);
        expect(() => sheet.frame(0.5)).toThrow(RangeError);
    });
});

describe("SpriteSheet.atlas, packed and exported", () => {
    const rect = (x: number, y: number, w: number, h: number): { x: number; y: number; w: number; h: number } => ({
        x,
        y,
        w,
        h,
    });

    it("keeps the whole picture of a trimmed frame, its pivot and its duration", () => {
        const sheet = SpriteSheet.atlas(picture(64, 64), {
            frames: {
                idle: {
                    frame: rect(10, 20, 8, 12),
                    trimmed: true,
                    spriteSourceSize: rect(3, 2, 8, 12),
                    sourceSize: { w: 16, h: 16 },
                    pivot: { x: 0.5, y: 1 },
                    duration: 120,
                },
                plain: {
                    frame: rect(0, 0, 16, 16),
                    sourceSize: { w: 16, h: 16 },
                    spriteSourceSize: rect(0, 0, 16, 16),
                },
            },
        });
        expect(sheet.frame("idle")).toEqual({
            x: 10,
            y: 20,
            width: 8,
            height: 12,
            sourceWidth: 16,
            sourceHeight: 16,
            offsetX: 3,
            offsetY: 2,
            pivotX: 0.5,
            pivotY: 1,
            duration: 0.12,
        });
        expect(Object.keys(sheet.frame("plain")).sort()).toEqual(["height", "width", "x", "y"]);
    });

    it("stands a rotated frame up: its width and height come swapped", () => {
        const sheet = SpriteSheet.atlas(picture(64, 64), {
            frames: { turned: { frame: rect(4, 4, 60, 42), rotated: true, sourceSize: { w: 42, h: 60 } } },
        });
        expect(sheet.frame("turned")).toMatchObject({ x: 4, y: 4, width: 42, height: 60, rotated: true });
    });

    it("turns the tags of an Aseprite file into animations with their durations", () => {
        const sheet = SpriteSheet.atlas(picture(64, 64), {
            frames: [0, 1, 2, 3].map(i => ({
                filename: `hero ${i}`,
                frame: rect(i * 16, 0, 16, 16),
                duration: 100 * (i + 1),
            })),
            meta: {
                frameTags: [
                    { name: "walk", from: 0, to: 2, direction: "forward" },
                    { name: "back", from: 1, to: 3, direction: "reverse" },
                    { name: "wave", from: 0, to: 1, direction: "pingpong", repeat: "1" },
                ],
            },
        });
        const walk = sheet.animations.walk as SpriteAnimation;
        const back = sheet.animations.back as SpriteAnimation;
        const wave = sheet.animations.wave as SpriteAnimation;
        expect(walk.frames).toEqual([0, 1, 2]);
        expect(walk.loop).toBe(true);
        expect([0, 0.05, 0.1, 0.29, 0.31, 0.59, 0.61].map(time => walk.frameAt(time))).toEqual([0, 0, 1, 1, 2, 2, 0]);
        expect(walk.duration).toBeCloseTo(0.6);
        expect(back.frames).toEqual([3, 2, 1]);
        expect(wave.loop).toBe(false);
        expect(wave.pingPong).toBe(true);
    });

    it("finds the slices in the pixels of the image, with the borders of a stretchable center", () => {
        const sheet = SpriteSheet.atlas(picture(64, 64), {
            frames: [{ filename: "ui", frame: rect(32, 16, 24, 24) }],
            meta: {
                slices: [
                    {
                        name: "button",
                        keys: [
                            { frame: 0, bounds: rect(2, 3, 20, 10), center: rect(4, 3, 12, 4), pivot: { x: 10, y: 5 } },
                        ],
                    },
                ],
            },
        });
        expect(sheet.slice("button")).toEqual({
            name: "button",
            x: 34,
            y: 19,
            width: 20,
            height: 10,
            borders: { left: 4, right: 4, top: 3, bottom: 3 },
            pivotX: 0.5,
            pivotY: 0.5,
        });
        expect(() => sheet.slice("nope")).toThrow(RangeError);
    });
});

describe("SpriteAnimation", () => {
    it("plays its frames at its rate, and loops", () => {
        const walk = new SpriteAnimation([4, 5, 6], { fps: 10 });
        expect([0, 0.05, 0.1, 0.25, 0.3, 0.35].map(time => walk.frameAt(time))).toEqual([4, 4, 5, 6, 4, 4]);
        expect(walk.duration).toBeCloseTo(0.3);
        expect(walk.finished(100)).toBe(false);
    });

    it("stops on the last frame when it does not loop", () => {
        const once = new SpriteAnimation(["a", "b"], { fps: 2, loop: false });
        expect(once.frameAt(0)).toBe("a");
        expect(once.frameAt(0.5)).toBe("b");
        expect(once.frameAt(99)).toBe("b");
        expect(once.finished(0.9)).toBe(false);
        expect(once.finished(1)).toBe(true);
    });

    it("goes back down in ping-pong, without repeating the ends", () => {
        const wave = new SpriteAnimation([0, 1, 2, 3], { fps: 1, pingPong: true });
        expect([0, 1, 2, 3, 4, 5, 6, 7].map(time => wave.frameAt(time))).toEqual([0, 1, 2, 3, 2, 1, 0, 1]);
        expect(wave.duration).toBe(6);
    });

    it("makes a range, upwards or downwards", () => {
        expect(SpriteAnimation.range(2, 4).frames).toEqual([2, 3, 4]);
        expect(SpriteAnimation.range(3, 1).frames).toEqual([3, 2, 1]);
        expect(SpriteAnimation.range(5, 5).frames).toEqual([5]);
    });

    it("plays the duration of each frame when it has them", () => {
        const slow = new SpriteAnimation(["a", "b", "c"], { durations: [0.1, 0.3, 0.1] });
        expect([0, 0.09, 0.1, 0.39, 0.4, 0.49, 0.5, 0.55].map(time => slow.frameAt(time))).toEqual([
            "a",
            "a",
            "b",
            "b",
            "c",
            "c",
            "a",
            "a",
        ]);
        expect(slow.duration).toBeCloseTo(0.5);
    });

    it("holds the last frame of a play with durations that does not loop, and goes back down in ping-pong", () => {
        const once = new SpriteAnimation([0, 1], { durations: [0.2, 0.2], loop: false });
        expect([0, 0.3, 5].map(time => once.frameAt(time))).toEqual([0, 1, 1]);
        expect(once.finished(0.39)).toBe(false);
        expect(once.finished(0.4)).toBe(true);
        const wave = new SpriteAnimation([0, 1, 2], { durations: [1, 2, 3], pingPong: true });
        // the way back shows the middle frame for its own duration (2 s): 0, 1, 2, 1 end at 1, 3, 6, 8
        expect([0.5, 1.5, 3.5, 5.5, 6.5, 8.5].map(time => wave.frameAt(time))).toEqual([0, 1, 2, 2, 1, 0]);
    });

    it("refuses durations that do not fit the frames", () => {
        expect(() => new SpriteAnimation([0, 1], { durations: [0.1] })).toThrow(RangeError);
        expect(() => new SpriteAnimation([0, 1], { durations: [0.1, 0] })).toThrow(RangeError);
    });

    it("refuses no frame and a rate that is not positive", () => {
        expect(() => new SpriteAnimation([])).toThrow(RangeError);
        expect(() => new SpriteAnimation([0], { fps: 0 })).toThrow(RangeError);
    });
});

describe("Graphics.sprite", () => {
    let g: Graphics;
    let sheet: SpriteSheet;

    beforeEach(() => {
        g = createGraphics(200, 100, 1);
        sheet = SpriteSheet.grid(picture(64, 32), { frameWidth: 16, frameHeight: 16 });
    });

    it("draws the frame centered on the point, from the part of the image it is", () => {
        const calls = record(() => g.sprite(sheet, 5, 50, 40));
        expect(calls).toEqual([["drawImage", sheet.image, 16, 16, 16, 16, 42, 32, 16, 16]]);
    });

    it("takes the size from `width` and `height`, or from `scale`", () => {
        expect(record(() => g.sprite(sheet, 0, 0, 0, { scale: 2 }))[0]).toEqual([
            "drawImage",
            sheet.image,
            0,
            0,
            16,
            16,
            -16,
            -16,
            32,
            32,
        ]);
        expect(record(() => g.sprite(sheet, 0, 0, 0, { width: 10, height: 4 }))[0]).toEqual([
            "drawImage",
            sheet.image,
            0,
            0,
            16,
            16,
            -5,
            -2,
            10,
            4,
        ]);
    });

    it("holds the frame by its anchor", () => {
        const call = record(() => g.sprite(sheet, 0, 10, 10, { anchorX: 0, anchorY: 1 }))[0];
        expect(call).toEqual(["drawImage", sheet.image, 0, 0, 16, 16, 10, -6, 16, 16]);
    });

    it("turns and flips round the anchor", () => {
        const calls = record(() => g.sprite(sheet, 0, 10, 20, { rotation: 0.5, flipX: true }));
        expect(calls).toEqual([
            ["save"],
            ["translate", 10, 20],
            ["rotate", 0.5],
            ["scale", -1, 1],
            ["drawImage", sheet.image, 0, 0, 16, 16, -8, -8, 16, 16],
            ["restore"],
        ]);
    });

    it("draws a trimmed frame inside the box of its whole picture, held by its pivot", () => {
        const trimmed = SpriteSheet.atlas(picture(64, 64), {
            frames: {
                feet: {
                    frame: { x: 20, y: 10, w: 8, h: 4 },
                    spriteSourceSize: { x: 4, y: 12, w: 8, h: 4 },
                    sourceSize: { w: 16, h: 16 },
                    pivot: { x: 0, y: 1 },
                },
            },
        });
        // Y down: the pivot (left, bottom) is on the point, so the picture's top is 16 above it; the trimmed pixels
        // sit 4 right and 12 down from the picture's top-left
        const calls = record(() => g.sprite(trimmed, "feet", 10, 10));
        expect(calls).toEqual([["drawImage", trimmed.image, 20, 10, 8, 4, 14, 6, 8, 4]]);
    });

    it("stretches a trimmed frame with the size asked for the whole picture", () => {
        const trimmed = SpriteSheet.atlas(picture(64, 64), {
            frames: {
                feet: {
                    frame: { x: 20, y: 10, w: 8, h: 4 },
                    spriteSourceSize: { x: 4, y: 12, w: 8, h: 4 },
                    sourceSize: { w: 16, h: 16 },
                },
            },
        });
        const calls = record(() => g.sprite(trimmed, "feet", 0, 0, { scale: 2, anchorX: 0, anchorY: 0 }));
        expect(calls).toEqual([["drawImage", trimmed.image, 20, 10, 8, 4, 8, 24, 16, 8]]);
    });

    it("stands a rotated frame up by turning it back round its center", () => {
        const turned = SpriteSheet.atlas(picture(64, 64), {
            frames: { door: { frame: { x: 4, y: 6, w: 20, h: 10 }, rotated: true, sourceSize: { w: 10, h: 20 } } },
        });
        // the frame is 10 wide and 20 tall once upright; stored, it is 20 wide and 10 tall
        const calls = record(() => g.sprite(turned, "door", 50, 40));
        expect(calls).toEqual([
            ["save"],
            ["translate", 50, 40],
            ["rotate", -Math.PI / 2],
            ["drawImage", turned.image, 4, 6, 20, 10, -10, -5, 20, 10],
            ["restore"],
        ]);
    });

    it("throws for a frame the sheet does not have", () => {
        expect(() => g.sprite(sheet, 99, 0, 0)).toThrow(RangeError);
    });
});

describe("World sprites", () => {
    const sheet = SpriteSheet.grid(picture(64, 32), { frameWidth: 16, frameHeight: 16 });

    it("gives the entity a sprite shape, as large as the biggest frame, in its layer", () => {
        const world = createWorld();
        const hero = world.spawn({ x: 5, sprite: { sheet, frame: 2 }, layer: 3 });
        const shape = world.fields(Shape);
        expect(shape.kind[hero.index]).toBe(ShapeKind.Sprite);
        expect(shape.radius[hero.index]).toBeCloseTo(Math.hypot(16, 16) / 2);
        expect(shape.layer[hero.index]).toBe(3);
        expect(world.get(hero.index, Sprite).frame).toBe(2);
    });

    it("advances its animation at each step", () => {
        const world = createWorld();
        const coin = world.spawn({ sprite: { sheet, animation: new SpriteAnimation([0, 1, 2, 3], { fps: 10 }) } });
        world.step(0.05);
        expect(world.get(coin.index, Sprite).frame).toBe(0);
        world.step(0.1);
        expect(world.get(coin.index, Sprite).frame).toBe(1);
        world.step(0.2);
        expect(world.get(coin.index, Sprite).frame).toBe(3);
    });

    it("draws the frame in the space of the entity, then the custom drawing", () => {
        const world = createWorld();
        const order: string[] = [];
        world.spawn({
            x: 30,
            y: 10,
            sprite: { sheet, frame: 1, flipX: true },
            onDraw: () => order.push("custom"),
        });
        const g = createGraphics(200, 100, 1);
        const calls = record(() => world.draw(g));
        const image = calls.find(call => call[0] === "drawImage");
        expect(image).toEqual(["drawImage", sheet.image, 16, 0, 16, 16, -8, -8, 16, 16]);
        expect(calls).toContainEqual(["scale", -1, 1]);
        expect(order).toEqual(["custom"]);
    });

    it("skips the sprites out of the view", () => {
        const world = createWorld();
        world.spawn({ x: 0, sprite: { sheet } });
        world.spawn({ x: 5000, sprite: { sheet } });
        const g = createGraphics(200, 100, 1);
        const camera = { visibleBounds: () => ({ x: -100, y: -50, width: 200, height: 100 }) };
        const calls = record(() => world.draw(g, 1, camera as never));
        expect(calls.filter(call => call[0] === "drawImage")).toHaveLength(1);
    });
});

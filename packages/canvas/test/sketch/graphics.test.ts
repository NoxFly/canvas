/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Color, Gradient, Graphics, Mat3, Pattern } from "../../src/index";
import { Canvas2dRenderer } from "../../src/render/canvas2d-renderer";
import { createGraphics, fakeCtx, record } from "../helpers/env";

class RecordingPath2D {
    public calls: unknown[][] = [];

    public moveTo(...args: unknown[]): void {
        this.calls.push(["moveTo", ...args]);
    }

    public lineTo(...args: unknown[]): void {
        this.calls.push(["lineTo", ...args]);
    }

    public closePath(): void {
        this.calls.push(["closePath"]);
    }
}

let g: Graphics;

beforeAll(() => {
    vi.stubGlobal("Path2D", RecordingPath2D);
});

beforeEach(() => {
    g = createGraphics(200, 100, 2);
});

describe("Graphics", () => {
    it("sets readable defaults", () => {
        expect(record(() => new Graphics(new Canvas2dRenderer(document.createElement("canvas"))))).toEqual([
            ["fillStyle=", "#ffffff"],
            ["strokeStyle=", "#000000"],
            ["lineWidth=", 1],
            ["font=", "normal 14px sans-serif"],
        ]);
    });

    it("fills then strokes, according to noFill / noStroke", () => {
        expect(record(() => g.circle(1, 2, -3))).toEqual([
            ["beginPath"],
            ["arc", 1, 2, 3, 0, Math.PI * 2],
            ["fill"],
            ["stroke"],
        ]);
        expect(record(() => g.noFill().rect(0, 0, 4, 5))).toEqual([["beginPath"], ["rect", 0, 0, 4, 5], ["stroke"]]);
        expect(record(() => g.fill("red").noStroke().rect(0, 0, 4, 5, 2))).toEqual([
            ["fillStyle=", "#ff0000"],
            ["beginPath"],
            ["roundRect", 0, 0, 4, 5, 2],
            ["fill"],
        ]);
    });

    it("parses p5-like color arguments and Color instances", () => {
        expect(record(() => g.fill(255, 0, 0, 0.5).stroke(Color.rgb(0, 0, 255)))).toEqual([
            ["fillStyle=", "rgba(255, 0, 0, 0.5)"],
            ["strokeStyle=", "#0000ff"],
        ]);
    });

    it("restores the fill / stroke flags and the font on pop()", () => {
        g.push().noFill().noStroke().textSize(30).textFont("serif");
        expect(record(() => g.pop())).toEqual([["restore"]]);
        expect(record(() => g.circle(0, 0, 1)).map(([name]) => name)).toEqual(["beginPath", "arc", "fill", "stroke"]);
        expect(record(() => g.textStyle("bold"))).toEqual([["font=", "bold 14px sans-serif"]]);
    });

    it("ignores a pop() on an empty stack and rebalances with popTo()", () => {
        expect(record(() => g.pop())).toEqual([]);
        g.push().push().push();
        expect(g.stackDepth).toBe(3);
        expect(record(() => g.popTo(1))).toEqual([["restore"], ["restore"]]);
        expect(g.stackDepth).toBe(1);
    });

    it("draws arcs open, as a chord or as a pie", () => {
        expect(record(() => g.noStroke().arc(5, 6, 10, 0, 1, "pie"))).toEqual([
            ["beginPath"],
            ["moveTo", 5, 6],
            ["arc", 5, 6, 10, 0, 1],
            ["closePath"],
            ["fill"],
        ]);
        expect(record(() => g.arc(5, 6, 10, 0, 1, "chord")).at(-2)).toEqual(["closePath"]);
        expect(record(() => g.arc(5, 6, 10, 0, 1)).map(([name]) => name)).toEqual(["beginPath", "arc", "fill"]);
    });

    it("takes points as objects or as flat coordinates", () => {
        const objects = record(() =>
            g.polygon([
                { x: 0, y: 0 },
                { x: 1, y: 0 },
                { x: 1, y: 1 },
            ]),
        );
        const flat = record(() => g.polygon([0, 0, 1, 0, 1, 1]));
        expect(flat).toEqual(objects);
        expect(objects).toEqual([
            ["beginPath"],
            ["moveTo", 0, 0],
            ["lineTo", 1, 0],
            ["lineTo", 1, 1],
            ["closePath"],
            ["fill"],
            ["stroke"],
        ]);
        expect(record(() => g.polyline(new Float32Array([0, 0, 2, 2])))).toEqual([
            ["beginPath"],
            ["moveTo", 0, 0],
            ["lineTo", 2, 2],
            ["stroke"],
        ]);
        expect(() => g.polygon([0, 0, 1])).toThrow(RangeError);
        expect(record(() => g.polygon([]))).toEqual([["beginPath"]]);
    });

    it("draws a point with the stroke color and weight", () => {
        (fakeCtx as Record<string, unknown>).fillStyle = "#fff";
        (fakeCtx as Record<string, unknown>).strokeStyle = "#f00";
        (fakeCtx as Record<string, unknown>).lineWidth = 6;
        expect(record(() => g.point(1, 2))).toEqual([
            ["fillStyle=", "#f00"],
            ["beginPath"],
            ["arc", 1, 2, 3, 0, Math.PI * 2],
            ["fill"],
            ["fillStyle=", "#fff"],
        ]);
        expect(record(() => g.noStroke().point(1, 2))).toEqual([]);
    });

    it("paints and clears the whole surface in device pixels, whatever the transform", () => {
        expect(record(() => g.background("#123"))).toEqual([
            ["save"],
            ["setTransform", 1, 0, 0, 1, 0, 0],
            ["globalAlpha=", 1],
            ["globalCompositeOperation=", "source-over"],
            ["fillStyle=", "#112233"],
            ["fillRect", 0, 0, 400, 200],
            ["restore"],
        ]);
        expect(record(() => g.clear())).toEqual([
            ["save"],
            ["setTransform", 1, 0, 0, 1, 0, 0],
            ["clearRect", 0, 0, 400, 200],
            ["restore"],
        ]);
    });

    it("resets to the base transform of the current space", () => {
        const base = new Mat3().scale(2).translate(100, 50).scale(1, -1);
        expect(record(() => g.setBaseTransform(base, true))).toEqual([["setTransform", 2, 0, -0, -2, 200, 100]]);
        expect(g.yUp).toBe(true);
        expect(record(() => g.translate(1, 2).rotate(0.5).scale(3).resetTransform())).toEqual([
            ["translate", 1, 2],
            ["rotate", 0.5],
            ["scale", 3, 3],
            ["setTransform", 2, 0, -0, -2, 200, 100],
        ]);
        expect(record(() => g.transform(Mat3.fromTranslation(4, 5)))).toEqual([["transform", 1, 0, 0, 1, 4, 5]]);
    });

    it("draws text upright in a Y-up space, lines going down the screen", () => {
        g.setBaseTransform(new Mat3(), true);
        expect(record(() => g.textSize(10).text("a\nb", 5, 6))).toEqual([
            ["font=", "normal 10px sans-serif"],
            ["save"],
            ["translate", 5, 6],
            ["scale", 1, -1],
            ["fillText", "a", 0, 0],
            ["fillText", "b", 0, 12],
            ["restore"],
        ]);
        g.setBaseTransform(new Mat3(), false);
        expect(record(() => g.textLeading(20).text("a\nb", 5, 6))).toEqual([
            ["fillText", "a", 5, 6],
            ["fillText", "b", 5, 26],
        ]);
        expect(record(() => g.noFill().text("hidden", 0, 0))).toEqual([]);
    });

    it("strokes text with the stroke paint, only when there is a stroke", () => {
        g.setBaseTransform(new Mat3(), true).textSize(10);
        expect(record(() => g.strokeText("a\nb", 5, 6))).toEqual([
            ["save"],
            ["translate", 5, 6],
            ["scale", 1, -1],
            ["strokeText", "a", 0, 0],
            ["strokeText", "b", 0, 12],
            ["restore"],
        ]);
        g.setBaseTransform(new Mat3(), false);
        expect(record(() => g.noStroke().strokeText("hidden", 0, 0))).toEqual([]);
    });

    it("lets an object draw itself as a text, with its anchor on the point", () => {
        const calls: unknown[][] = [];
        const drawable = {
            draw(graphics: Graphics, x: number, y: number): void {
                calls.push([graphics, x, y]);
            },
        };
        expect(record(() => g.text(drawable, 3, 4))).toEqual([]);
        expect(calls).toEqual([[g, 3, 4]]);
    });

    it("measures the widest line", () => {
        expect(g.textWidth("ab\nabcd")).toBe(24);
        expect(g.measureText(42).width).toBe(12);
    });

    it("draws images upright in a Y-up space", () => {
        const image = Object.assign(document.createElement("canvas"), { width: 30, height: 20 });
        g.setBaseTransform(new Mat3(), true);
        expect(record(() => g.image(image, 1, 2))).toEqual([
            ["save"],
            ["translate", 1, 22],
            ["scale", 1, -1],
            ["drawImage", image, 0, 0, 30, 20],
            ["restore"],
        ]);
        g.setBaseTransform(new Mat3(), false);
        expect(record(() => g.image(image, 1, 2, 10, 5))).toEqual([["drawImage", image, 1, 2, 10, 5]]);
    });

    it("scales the shadow to device pixels and clamps the alpha", () => {
        expect(record(() => g.shadow("#000", 4, 1, 2).alpha(3))).toEqual([
            ["shadowColor=", "#000000"],
            ["shadowBlur=", 8],
            ["shadowOffsetX=", 2],
            ["shadowOffsetY=", 4],
            ["globalAlpha=", 1],
        ]);
    });

    it("moves the shadow along the Y axis of the current space", () => {
        g.setBaseTransform(new Mat3().scale(3), true);
        const yUp = record(() => g.shadow("#000", 0, 1, 2));
        expect(yUp).toContainEqual(["shadowOffsetX=", 2]);
        expect(yUp).toContainEqual(["shadowOffsetY=", -4]);
        g.setBaseTransform(new Mat3(), false);
        expect(record(() => g.shadow("#000", 0, 1, 2))).toContainEqual(["shadowOffsetY=", 4]);
    });

    it("describes gradients and patterns as data, created on the context when used", () => {
        const stops = [
            [0, "red"],
            [1, Color.rgb(0, 0, 255)],
        ] as const;
        const gradient = g.linearGradient(0, 0, 10, 0, stops);
        expect(gradient).toBeInstanceOf(Gradient);
        expect([gradient.type, gradient.coords]).toEqual(["linear", [0, 0, 10, 0]]);
        expect(g.radialGradient(1, 2, 3, 4, 5, 6, stops).coords).toEqual([1, 2, 3, 4, 5, 6]);
        expect(g.conicGradient(1, 2, 3, stops).type).toBe("conic");

        const log = record(() => g.fill(gradient).stroke(gradient));
        expect(log.map(([name]) => name)).toEqual(["createLinearGradient", "fillStyle=", "strokeStyle="]);
        expect(log[0]).toEqual(["createLinearGradient", 0, 0, 10, 0]);
        const native = (log[1] as unknown[])[1] as { stops: unknown[] };
        expect(native.stops).toEqual([
            [0, "#ff0000"],
            [1, "#0000ff"],
        ]);
        expect((log[2] as unknown[])[1]).toBe(native);

        const image = document.createElement("canvas");
        expect(g.pattern(image)).toBeInstanceOf(Pattern);
        expect(g.pattern(image, "repeat-x").repetition).toBe("repeat-x");
        const patternLog = record(() => g.fill(g.pattern(image, "no-repeat")));
        expect(patternLog[0]).toEqual(["createPattern", image, "no-repeat"]);
    });

    it("draws SVG path strings, Path builders and Path2D", () => {
        const log = record(() => g.path("M0 0 L10 0 Z"));
        expect(log.map(([name]) => name)).toEqual(["fill", "stroke"]);
        expect(((log[0] as unknown[])[1] as RecordingPath2D).calls).toEqual([
            ["moveTo", 0, 0],
            ["lineTo", 10, 0],
            ["closePath"],
        ]);
        expect(() => g.path("M0 0 X")).toThrow(SyntaxError);
    });

    it("reads and writes the pixels in device pixels, whatever the transform", () => {
        g.translate(10, 10).scale(3);
        const log = record(() => {
            const pixels = g.loadPixels();
            expect([pixels.width, pixels.height]).toEqual([400, 200]);
            g.updatePixels(pixels, 5, 6);
        });
        expect(log).toEqual([
            ["getImageData", 0, 0, 400, 200],
            ["putImageData", expect.anything(), 5, 6],
        ]);
        const blank = g.createImageData(2.4, 0);
        expect([blank.width, blank.height]).toEqual([2, 1]);
    });
});

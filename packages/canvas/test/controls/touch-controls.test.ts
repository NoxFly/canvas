/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
    type ActionMap,
    actionMap,
    type TouchControlsOptions,
    touchControls,
    vector,
    WASD,
} from "../../src/controls/index";
import { Camera, domPlatform, Input } from "../../src/index";
import type { Sketch } from "../../src/sketch/sketch";
import { createGraphics, record } from "../helpers/env";

let canvas: HTMLCanvasElement;
let input: Input;
let sketch: Sketch;
let actions: ActionMap<"move" | "jump" | "fire">;

/** The canvas is 400 x 200, at the top-left of the page. */
function finger(type: string, id: number, x: number, y: number, pointerType = "touch"): void {
    const init = { clientX: x, clientY: y, pointerId: id, pointerType, isPrimary: id === 1, buttons: 1, bubbles: true };
    canvas.dispatchEvent(new PointerEvent(type, init));
}

function install(options: TouchControlsOptions = {}): ReturnType<typeof touchControls> {
    const touch = touchControls(actions, {
        stick: { action: "move" },
        buttons: [
            { action: "jump", label: "A" },
            { action: "fire", label: "B", x: "50%", y: -40 },
        ],
        ...options,
    });
    actions.install(sketch);
    touch.install(sketch);
    return touch;
}

function step(touch: ReturnType<typeof touchControls>): void {
    touch.beforeUpdate(1 / 60, sketch);
    actions.beforeUpdate(1 / 60, sketch);
}

/** Circles drawn by the controls. */
function circles(touch: ReturnType<typeof touchControls>): number {
    const g = createGraphics(400, 200);
    const drawn = record(() => touch.drawHud(g, sketch));
    const arcs = drawn.filter(entry => entry[0] === "arc");
    return arcs.length;
}

beforeEach(() => {
    canvas = document.createElement("canvas");
    document.body.append(canvas);
    canvas.getBoundingClientRect = (): DOMRect => ({ left: 0, top: 0, width: 400, height: 200 }) as DOMRect;
    canvas.setPointerCapture = (): void => {};
    const camera = new Camera().setScreen(400, 200, true, "center");
    input = new Input({ platform: domPlatform({ canvas }), camera, cameraAt: () => camera });
    sketch = { canvas, input, camera, width: 400, height: 200, yUp: true } as unknown as Sketch;
    actions = actionMap({ move: vector(WASD), jump: ["Space"], fire: ["f"] });
});

afterEach(() => {
    input.destroy();
    canvas.remove();
});

describe("touchControls", () => {
    it("presses the action of the button under a finger, and claims the finger", () => {
        const touch = install();
        // the first button sits 70 px from the right and 90 px from the bottom
        finger("pointerdown", 1, 330, 110);
        expect(input.owner(1)).toBe(touch);
        step(touch);
        expect([actions.isDown("jump"), actions.justPressed("jump")]).toEqual([true, true]);
        finger("pointerup", 1, 330, 110);
        step(touch);
        expect([actions.isDown("jump"), actions.justReleased("jump")]).toEqual([false, true]);
        // "50%" and -40: in the middle, 40 px from the bottom
        finger("pointerdown", 2, 200, 160);
        step(touch);
        expect(actions.isDown("fire")).toBe(true);
    });

    it("makes the stick appear under a finger on its side, the knob driving the vector", () => {
        const touch = install();
        finger("pointerdown", 1, 100, 100);
        expect(input.owner(1)).toBe(touch);
        finger("pointermove", 1, 130, 100);
        step(touch);
        expect(actions.vector("move").x).toBeCloseTo(0.5);
        // up on screen is up in the action, past the rim it stays at full length
        finger("pointermove", 1, 100, -100);
        step(touch);
        expect(actions.vector("move").x).toBeCloseTo(0);
        expect(actions.vector("move").y).toBeCloseTo(1);
        finger("pointerup", 1, 100, -100);
        step(touch);
        expect(actions.vector("move").magnitude).toBe(0);
        // the other half has no stick
        finger("pointerdown", 2, 250, 60);
        expect(input.owner(2)).toBeNull();
    });

    it("keeps the stick in its zone, leaving the rest of the canvas to a menu", () => {
        const touch = install({ stick: { action: "move", zone: { x: 50, y: "50%", width: 100 } } });
        finger("pointerdown", 1, 100, 50);
        finger("pointerdown", 2, 20, 150);
        expect([input.owner(1), input.owner(2)]).toEqual([null, null]);
        finger("pointerdown", 3, 100, 150);
        expect(input.owner(3)).toBe(touch);
    });

    it("leaves fingers claimed by others, and the mouse unless always visible", () => {
        input.on("pointerdown", e => {
            input.claim(e.pointerId, "other");
        });

        install();
        finger("pointerdown", 1, 330, 110);
        expect(input.owner(1)).toBe("other");
        finger("pointerup", 1, 330, 110);

        input.destroy();
        input = new Input({ platform: domPlatform({ canvas }), camera: sketch.camera, cameraAt: () => sketch.camera });
        sketch = { ...sketch, input } as unknown as Sketch;
        const hidden = install();
        finger("pointerdown", 1, 330, 110, "mouse");
        expect(input.owner(1)).toBeNull();
        finger("pointerup", 1, 330, 110, "mouse");
        hidden.visible = true;
        finger("pointerdown", 1, 330, 110, "mouse");
        expect(input.owner(1)).toBe(hidden);
    });

    it("is drawn while the fingers are in use, or always, or never", () => {
        const touch = install();
        expect(circles(touch)).toBe(0);
        finger("pointerdown", 1, 20, 20);
        // stick base and knob, two buttons
        expect(circles(touch)).toBe(4);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW", key: "w" }));
        expect(circles(touch)).toBe(0);
        touch.visible = true;
        expect(circles(touch)).toBe(4);
        touch.visible = false;
        expect(circles(touch)).toBe(0);
    });

    it("lets go when the input loses the finger, and refuses an unknown action", () => {
        const touch = install();
        finger("pointerdown", 1, 330, 110);
        window.dispatchEvent(new Event("blur"));
        step(touch);
        expect(actions.isDown("jump")).toBe(false);
        expect(() => touchControls(actions, { buttons: [{ action: "dash" }] })).toThrow(/dash/);
    });
});

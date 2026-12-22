/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    Camera,
    domPlatform,
    Input,
    type InputOptions,
    type SketchPinchEvent,
    type SketchPointerEvent,
} from "../../src/index";

let canvas: HTMLCanvasElement;
let camera: Camera;
let input: Input;

/** The camera under a screen point: the only one, when the point is inside its viewport. */
function cameraAt(x: number, y: number): Camera | null {
    if (camera.containsScreen(x, y)) {
        return camera;
    }

    return null;
}

function make(options: InputOptions = {}): Input {
    input = new Input({ platform: domPlatform({ canvas }), camera, cameraAt }, options);
    return input;
}

/** happy-dom has no layout: the canvas sits at (10, 20) of the page. */
function pointer(type: string, x: number, y: number, init: PointerEventInit = {}): boolean {
    const event = new PointerEvent(type, {
        clientX: x + 10,
        clientY: y + 20,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        bubbles: true,
        ...init,
    });
    return canvas.dispatchEvent(event);
}

function key(type: "keydown" | "keyup", code: string, key = code, init: KeyboardEventInit = {}): boolean {
    const event = new KeyboardEvent(type, { code, key, ...init });
    return window.dispatchEvent(event);
}

beforeEach(() => {
    canvas = document.createElement("canvas");
    document.body.append(canvas);
    canvas.getBoundingClientRect = (): DOMRect => ({ left: 10, top: 20, width: 200, height: 100 }) as DOMRect;
    canvas.setPointerCapture = (): void => {};
    camera = new Camera().setScreen(200, 100, true, "center");
});

afterEach(() => {
    input.destroy();
    canvas.remove();
});

describe("Input: keyboard", () => {
    it("tracks held keys by code and by key, with edges until consumed", () => {
        make();
        key("keydown", "KeyW", "w");
        expect([input.isDown("KeyW"), input.isDown("w"), input.justPressed("KeyW")]).toEqual([true, true, true]);
        input.consume();
        expect([input.isDown("KeyW"), input.justPressed("KeyW")]).toEqual([true, false]);
        key("keydown", "KeyW", "w", { repeat: true });
        expect(input.justPressed("KeyW")).toBe(false);
        key("keyup", "KeyW", "w");
        expect([input.isDown("KeyW"), input.isDown("w"), input.justReleased("w")]).toEqual([false, false, true]);
    });

    it("releases the key pressed with a code, even if Shift changed it", () => {
        make();
        key("keydown", "KeyA", "a");
        key("keyup", "KeyA", "A");
        expect(input.isDown("a")).toBe(false);
    });

    it("tracks characters in lower case", () => {
        make();
        key("keydown", "KeyM", "M", { shiftKey: true });
        expect([input.isDown("m"), input.justPressed("m"), input.isDown("M")]).toEqual([true, true, false]);
        key("keyup", "KeyM", "m");
        expect(input.isDown("m")).toBe(false);
    });

    it("labels key positions in the QWERTY layout until it learns better", () => {
        make();
        expect(["KeyW", "Digit1", "ArrowUp", "Space", "Numpad8", "F5"].map(c => input.keyLabel(c))).toEqual([
            "W",
            "1",
            "↑",
            "Space",
            "Num 8",
            "F5",
        ]);
        // an AZERTY keyboard: the key at the W position types z, the one at Digit1 types &
        key("keydown", "KeyW", "z");
        key("keydown", "Digit1", "&");
        key("keydown", "KeyQ", "A", { shiftKey: true });
        key("keydown", "Semicolon", ".", { shiftKey: true });
        key("keydown", "Space", " ");
        expect(["KeyW", "KeyQ", "Digit1", "Semicolon", "Space"].map(c => input.keyLabel(c))).toEqual([
            "Z",
            "A",
            "1",
            "Semicolon",
            "Space",
        ]);
    });

    it("reads the layout from the Keyboard Layout Map API when there is one", async () => {
        vi.stubGlobal("navigator", {
            keyboard: {
                getLayoutMap: async () =>
                    new Map([
                        ["KeyW", "z"],
                        ["KeyM", ","],
                    ]),
            },
        });
        make();
        await Promise.resolve();
        await Promise.resolve();
        expect([input.keyLabel("KeyW"), input.keyLabel("KeyM")]).toEqual(["Z", ","]);
        vi.unstubAllGlobals();
    });

    it("reads an axis from two keys", () => {
        make();
        key("keydown", "KeyD", "d");
        expect(input.axis("KeyA", "KeyD")).toBe(1);
        key("keydown", "KeyA", "a");
        expect(input.axis("KeyA", "KeyD")).toBe(0);
    });

    it("releases everything when the window loses the focus", () => {
        make();
        key("keydown", "Space", " ");
        window.dispatchEvent(new Event("blur"));
        expect([input.isDown("Space"), input.justReleased("Space")]).toEqual([false, true]);
    });

    it("only listens to the canvas in 'focus' mode", () => {
        make({ keyboard: "focus" });
        expect(canvas.tabIndex).toBe(0);
        key("keydown", "KeyQ");
        expect(input.isDown("KeyQ")).toBe(false);
        canvas.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyQ", key: "q" }));
        expect(input.isDown("KeyQ")).toBe(true);
    });

    it("changes its settings after creation, the keyboard target included", () => {
        make();
        key("keydown", "KeyQ");
        expect(input.configure({ keyboard: "focus", dragThreshold: 50 })).toBe(input);
        // the keys held are released when the target changes
        expect([input.isDown("KeyQ"), input.justReleased("KeyQ")]).toEqual([false, true]);
        expect(canvas.tabIndex).toBe(0);
        key("keydown", "KeyE");
        expect(input.isDown("KeyE")).toBe(false);
        canvas.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE", key: "e" }));
        expect(input.isDown("KeyE")).toBe(true);

        const dragstart = vi.fn();
        input.on("dragstart", dragstart);
        pointer("pointerdown", 100, 50);
        pointer("pointermove", 120, 50);
        pointer("pointerup", 120, 50);
        expect(dragstart).not.toHaveBeenCalled();

        input.configure({ keyboard: "window", contextMenu: false });
        key("keydown", "KeyR");
        expect(input.isDown("KeyR")).toBe(true);
        const menu = new MouseEvent("contextmenu", { cancelable: true });
        canvas.dispatchEvent(menu);
        expect(menu.defaultPrevented).toBe(true);
    });

    it("emits key events, and unsubscribes", () => {
        make();
        const listener = vi.fn();
        const off = input.on("keydown", listener);
        key("keydown", "KeyE");
        off();
        key("keydown", "KeyR");
        expect(listener).toHaveBeenCalledTimes(1);
    });
});

describe("Input: pointers", () => {
    it("knows when the pointer is over the canvas", () => {
        make();
        expect(input.pointer.over).toBe(false);
        pointer("pointermove", 50, 40);
        expect(input.pointer.over).toBe(true);
        pointer("pointerleave", 250, 40);
        expect(input.pointer.over).toBe(false);
        // a captured drag going outside is not over the canvas
        pointer("pointermove", 50, 40);
        pointer("pointermove", -5, 40, { buttons: 1 });
        expect(input.pointer.over).toBe(false);
    });

    it("gives canvas and world coordinates", () => {
        make();
        pointer("pointermove", 150, 25);
        expect([input.pointer.x, input.pointer.y]).toEqual([150, 25]);
        expect(input.pointer.world.toArray()).toEqual([50, 25]);
        expect(input.pointer.camera).toBe(camera);
        expect(input.pointers.size).toBe(1);
    });

    it("turns mouse buttons into keys", () => {
        make();
        pointer("pointerdown", 0, 0, { button: 2, buttons: 2 });
        expect([input.isDown("Mouse2"), input.justPressed("Mouse2")]).toEqual([true, true]);
        pointer("pointerup", 0, 0, { button: 2 });
        expect([input.isDown("Mouse2"), input.justReleased("Mouse2")]).toEqual([false, true]);
    });

    it("emits a click for a press without a drag", () => {
        make();
        const events: string[] = [];

        for (const type of ["pointerdown", "pointerup", "click", "dragstart", "drag", "dragend"] as const) {
            input.on(type, e => events.push(`${type} ${e.x},${e.y} → ${e.world.x},${e.world.y}`));
        }

        pointer("pointerdown", 100, 50);
        pointer("pointermove", 102, 51);
        pointer("pointerup", 102, 51);
        expect(events).toEqual(["pointerdown 100,50 → 0,0", "pointerup 102,51 → 2,-1", "click 102,51 → 2,-1"]);
    });

    it("emits drag events past the threshold, with their movement", () => {
        make({ dragThreshold: 5 });
        const events: string[] = [];

        for (const type of ["click", "dragstart", "drag", "dragend"] as const) {
            input.on(type, e => {
                const movement = "dx" in e ? `${e.dx},${e.dy}` : "";
                events.push(`${type} ${movement}`);
            });
        }

        pointer("pointerdown", 100, 50);
        pointer("pointermove", 103, 50);
        pointer("pointermove", 110, 50);
        pointer("pointermove", 115, 48);
        pointer("pointerup", 115, 48);
        expect(events).toEqual(["dragstart 10,0", "drag 5,-2", "dragend 0,0"]);
    });

    it("detects swipes", () => {
        make();
        const swipe = vi.fn();
        input.on("swipe", swipe);
        pointer("pointerdown", 100, 90, { pointerType: "touch" });
        pointer("pointermove", 100, 30, { pointerType: "touch" });
        pointer("pointerup", 100, 30, { pointerType: "touch" });
        expect(swipe.mock.calls[0]?.[0]).toMatchObject({ direction: "up", distance: 60 });
        expect(input.pointers.size).toBe(0);
    });

    it("normalizes the wheel, and prevents the page scroll when listened to", () => {
        make();
        const wheel = new WheelEvent("wheel", { clientX: 110, clientY: 70, deltaY: 3, deltaMode: 1, cancelable: true });
        canvas.dispatchEvent(wheel);
        expect(wheel.defaultPrevented).toBe(false);
        const listener = vi.fn();
        input.on("wheel", listener);
        const listened = new WheelEvent("wheel", { deltaY: 3, deltaMode: 1, cancelable: true });
        // happy-dom's WheelEvent ignores the mouse fields of its init
        Object.defineProperties(listened, { clientX: { value: 110 }, clientY: { value: 70 } });
        canvas.dispatchEvent(listened);
        expect(listened.defaultPrevented).toBe(true);
        expect(listener.mock.calls[0]?.[0]).toMatchObject({ x: 100, y: 50, deltaY: 48 });
    });

    it("can block the context menu", () => {
        make({ contextMenu: false });
        const event = new MouseEvent("contextmenu", { cancelable: true });
        canvas.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
    });

    it("hands the listener errors to onError", () => {
        const onError = vi.fn();
        make({ onError });

        input.on("pointerdown", () => {
            throw new Error("listener");
        });

        pointer("pointerdown", 0, 0);
        expect(onError).toHaveBeenCalledWith(new Error("listener"));
    });
});

describe("Input: gamepads", () => {
    it("polls the gamepads, with a deadzone and latched edges", () => {
        const pad = {
            id: "pad",
            connected: true,
            axes: [0.1, -0.8],
            buttons: [
                { pressed: true, value: 1 },
                { pressed: false, value: 0.2 },
            ],
        };
        const pads: (typeof pad | null)[] = [pad];
        vi.stubGlobal("navigator", { getGamepads: () => pads });
        make();
        expect(input.gamepad(0)).toBeNull();
        input.poll();
        const state = input.gamepad(0);
        expect(state?.axes).toEqual([0, -0.8]);
        expect(state?.rawAxes).toEqual([0.1, -0.8]);
        expect(state?.buttons).toEqual([1, 0.2]);
        expect([state?.isDown(0), state?.justPressed(0)]).toEqual([true, true]);
        input.consume();
        expect(state?.justPressed(0)).toBe(false);
        pad.buttons[0] = { pressed: false, value: 0 };
        input.poll();
        expect([state?.isDown(0), state?.justReleased(0)]).toEqual([false, true]);
        pads[0] = null;
        input.poll();
        expect(input.gamepad(0)).toBeNull();
        vi.unstubAllGlobals();
    });
});

describe("Input: claims", () => {
    it("reserves a pressed pointer for one owner until its release", () => {
        make();
        expect(input.claim(1, "a")).toBe(false);
        pointer("pointerdown", 50, 40, { buttons: 1 });
        expect(input.claim(1, "a")).toBe(true);
        expect(input.claim(1, "a")).toBe(true);
        expect(input.claim(1, "b")).toBe(false);
        expect(input.owner(1)).toBe("a");
        const seen: unknown[] = [];

        input.on("click", (e: SketchPointerEvent) => {
            seen.push(input.owner(e.pointerId));
        });

        pointer("pointerup", 50, 40);
        // still claimed while the release is sent, free after
        expect(seen).toEqual(["a"]);
        expect(input.owner(1)).toBeNull();
    });

    it("frees the claims when the window loses the focus", () => {
        make();
        pointer("pointerdown", 50, 40, { buttons: 1 });
        input.claim(1, "a");
        window.dispatchEvent(new Event("blur"));
        expect(input.owner(1)).toBeNull();
    });
});

describe("Input: pinch", () => {
    function finger(type: string, id: number, x: number, y: number): void {
        pointer(type, x, y, { pointerId: id, pointerType: "touch", isPrimary: id === 1, buttons: 1 });
    }

    function pinches(): SketchPinchEvent[] {
        const events: SketchPinchEvent[] = [];

        input.on("pinch", (e: SketchPinchEvent) => {
            events.push(e);
        });

        return events;
    }

    it("starts with the second finger, tells the scale, turn and move of the middle, ends with a lift", () => {
        make();
        const events = pinches();
        finger("pointerdown", 1, 80, 50);
        expect(events).toEqual([]);
        finger("pointerdown", 2, 120, 50);
        expect(events.map(e => e.phase)).toEqual(["start"]);
        expect([events[0]?.x, events[0]?.y, events[0]?.camera]).toEqual([100, 50, camera]);
        expect(events[0]?.world.toArray()).toEqual([0, 0]);
        // the second finger moves 20 px away: distance 40 → 60, the middle moves 10 px
        finger("pointermove", 2, 140, 50);
        const spread = events[1] as SketchPinchEvent;
        expect(spread.phase).toBe("move");
        expect(spread.scale).toBeCloseTo(1.5);
        expect(spread.rotation).toBeCloseTo(0);
        expect([spread.dx, spread.dy]).toEqual([10, 0]);
        // the pair turns a quarter anticlockwise on screen: the second finger above the first
        finger("pointermove", 2, 80, -10);
        const turn = events[2] as SketchPinchEvent;
        expect(turn.rotation).toBeCloseTo(Math.PI / 2);
        expect(turn.scale).toBeCloseTo(1);
        finger("pointerup", 1, 80, 50);
        expect(events.map(e => e.phase)).toEqual(["start", "move", "move", "end"]);
        expect(events[3]?.pointerIds).toEqual([1, 2]);
    });

    it("leaves out the mouse and the claimed fingers, and ends when a finger gets claimed", () => {
        make();
        const events = pinches();
        pointer("pointerdown", 20, 20, { buttons: 1 });
        finger("pointerdown", 2, 120, 50);
        expect(events).toEqual([]);
        input.claim(2, "stick");
        finger("pointerdown", 3, 150, 50);
        expect(events).toEqual([]);
        finger("pointerdown", 4, 160, 50);
        expect(events.map(e => e.phase)).toEqual(["start"]);
        input.claim(4, "button");
        expect(events.map(e => e.phase)).toEqual(["start", "end"]);
    });

    it("lets a third finger take over the lifted one", () => {
        make();
        const events = pinches();
        finger("pointerdown", 1, 80, 50);
        finger("pointerdown", 2, 120, 50);
        finger("pointerdown", 3, 150, 50);
        finger("pointerup", 1, 80, 50);
        expect(events.map(e => e.phase)).toEqual(["start", "end", "start"]);
        expect(events[2]?.pointerIds).toEqual([2, 3]);
    });
});

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    type ActionMap,
    type ActionTable,
    ARROWS,
    actionMap,
    axis,
    DPAD,
    LEFT_STICK,
    vector,
    WASD,
} from "../../src/controls/index";
import { Camera, domPlatform, Input } from "../../src/index";
import type { Sketch } from "../../src/sketch/sketch";

interface FakePad {
    id: string;
    index: number;
    connected: boolean;
    axes: number[];
    buttons: { pressed: boolean; value: number }[];
}

let canvas: HTMLCanvasElement;
let input: Input;
let pads: (FakePad | null)[];
let yUp: boolean;

function key(type: "keydown" | "keyup", code: string, keyName = code): void {
    window.dispatchEvent(new KeyboardEvent(type, { code, key: keyName }));
}

function mouse(type: string, button: number): void {
    const init = { clientX: 10, clientY: 10, pointerId: 1, pointerType: "mouse", isPrimary: true, button };
    canvas.dispatchEvent(new PointerEvent(type, init));
}

function makePad(index: number, id = "Xbox Wireless Controller"): FakePad {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    const pad = { id, index, connected: true, axes: [0, 0, 0, 0], buttons };
    pads[index] = pad;
    return pad;
}

function press(pad: FakePad, button: number, value = 1): void {
    pad.buttons[button] = { pressed: value > 0.5, value };
}

function install<T extends ActionTable>(table: T, options = {}): ActionMap<Extract<keyof T, string>> {
    const actions = actionMap(table, options);
    const sketch = {
        input,
        get yUp(): boolean {
            return yUp;
        },
    } as unknown as Sketch;
    actions.install(sketch);
    return actions;
}

/** One frame with one update step: gamepads polled, actions evaluated, then the input edges forgotten. */
function step(actions: ActionMap<string>, read: () => void = (): void => {}): void {
    input.poll();
    const sketch = { input, yUp } as unknown as Sketch;
    actions.beforeUpdate(1 / 60, sketch);
    read();
    input.consume();
}

beforeEach(() => {
    canvas = document.createElement("canvas");
    document.body.append(canvas);
    canvas.getBoundingClientRect = (): DOMRect => ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect;
    canvas.setPointerCapture = (): void => {};
    const camera = new Camera().setScreen(200, 100, true, "center");
    input = new Input({ platform: domPlatform({ canvas }), camera, cameraAt: () => camera });
    pads = [];
    yUp = true;
    vi.stubGlobal("navigator", { getGamepads: () => pads });
});

afterEach(() => {
    input.destroy();
    canvas.remove();
    vi.unstubAllGlobals();
});

describe("actionMap: buttons", () => {
    it("is pressed by its first source and released by its last", () => {
        const actions = install({ jump: ["Space", "KeyW"] });

        const edges = (): string => {
            const state = [actions.isDown("jump"), actions.justPressed("jump"), actions.justReleased("jump")];
            return state.map(Number).join("");
        };

        const log: string[] = [];
        key("keydown", "Space");
        step(actions, () => log.push(edges()));
        step(actions, () => log.push(edges()));
        key("keydown", "KeyW");
        step(actions, () => log.push(edges()));
        key("keyup", "Space");
        step(actions, () => log.push(edges()));
        key("keyup", "KeyW");
        step(actions, () => log.push(edges()));
        expect(log).toEqual(["110", "100", "100", "100", "001"]);
    });

    it("keeps both edges of a key tapped between two steps", () => {
        const actions = install({ fire: ["f"] });
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyF", key: "f" }));
        window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyF", key: "f" }));

        step(actions, () => {
            expect([actions.isDown("fire"), actions.justPressed("fire"), actions.justReleased("fire")]).toEqual([
                false,
                true,
                true,
            ]);
        });
    });

    it("reads mouse buttons and analog triggers", () => {
        const pad = makePad(0);
        const actions = install({ fire: ["Mouse0", "PadR2"] });
        mouse("pointerdown", 0);
        step(actions, () => expect(actions.value("fire")).toBe(1));
        mouse("pointerup", 0);
        press(pad, 7, 0.3);

        step(actions, () => {
            expect(actions.value("fire")).toBeCloseTo(0.3);
            expect(actions.isDown("fire")).toBe(false);
        });

        press(pad, 7, 0.8);
        step(actions, () => expect(actions.justPressed("fire")).toBe(true));
    });
});

describe("actionMap: axes and vectors", () => {
    it("gives positive minus negative on an axis", () => {
        const actions = install({ zoom: axis(["q", "PadL1"], ["e", "PadR1"]) });
        key("keydown", "KeyQ", "q");
        step(actions, () => expect(actions.axis("zoom")).toBe(-1));
        key("keydown", "KeyE", "e");
        step(actions, () => expect(actions.axis("zoom")).toBe(0));
        key("keyup", "KeyQ", "q");
        step(actions, () => expect(actions.axis("zoom")).toBe(1));
    });

    it("caps a keyboard diagonal to a length of 1, and follows the sketch's Y axis", () => {
        const actions = install({ move: vector(WASD, ARROWS) });
        key("keydown", "KeyW");
        key("keydown", "ArrowRight");

        step(actions, () => {
            const move = actions.vector("move");
            expect(move.x).toBeCloseTo(Math.SQRT1_2);
            expect(move.y).toBeCloseTo(Math.SQRT1_2);
            expect(actions.value("move")).toBeCloseTo(1);
        });

        yUp = false;
        step(actions, () => expect(actions.vector("move").y).toBeCloseTo(-Math.SQRT1_2));
    });

    it("applies a radial deadzone to the sticks, rescaled, and keeps them analog", () => {
        const pad = makePad(0);
        const actions = install({ move: vector(LEFT_STICK) }, { deadzone: 0.2 });
        pad.axes = [0.15, 0];
        step(actions, () => expect(actions.value("move")).toBe(0));
        // halfway between the deadzone and the rim; the stick's Y grows downwards
        pad.axes = [0, -0.6];

        step(actions, () => {
            const move = actions.vector("move");
            expect(move.x).toBeCloseTo(0);
            expect(move.y).toBeCloseTo(0.5);
        });

        // a stick slightly off its axis is not snapped onto it
        pad.axes = [0.3, -0.9];

        step(actions, () => {
            const move = actions.vector("move");
            expect(move.x).toBeGreaterThan(0.2);
            expect(move.magnitude).toBeLessThanOrEqual(1);
        });
    });

    it("reads one gamepad per map when given an index", () => {
        const first = makePad(0);
        makePad(1);
        const p2 = install({ jump: ["PadSouth"] }, { gamepad: 1 });
        press(first, 0);
        step(p2, () => expect(p2.isDown("jump")).toBe(false));
        press(pads[1] as FakePad, 0);
        step(p2, () => expect(p2.justPressed("jump")).toBe(true));
    });
});

describe("actionMap: labels and device", () => {
    it("labels the sources of the device in use", () => {
        const pad = makePad(0, "DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)");
        const actions = install({
            jump: ["Space", "PadSouth"],
            fire: ["Mouse0", "f", "PadR2"],
            move: vector(WASD, ARROWS, LEFT_STICK, DPAD),
            zoom: axis(["q", "PadL1"], ["e", "PadR1"]),
        });
        expect(actions.device).toBe("keyboard");
        expect(actions.label("jump")).toBe("Space");
        expect(actions.label("fire")).toBe("LMB / F");
        expect(actions.label("move")).toBe("WASD / ↑←↓→");
        expect(actions.label("zoom")).toBe("Q E");
        // pairs are matched once split by device: a pad source listed first does not shift the keys
        actions.bind("zoom", axis(["PadL1", "q"], ["e", "PadR1"]));
        expect(actions.label("zoom")).toBe("Q E");
        press(pad, 3);
        step(actions);
        expect([actions.device, actions.gamepadFamily]).toEqual(["gamepad", "playstation"]);
        expect(actions.label("jump")).toBe("✕");
        expect(actions.label("move")).toBe("L stick / D-pad");
        expect(actions.label("zoom")).toBe("L1 R1");
        expect(actions.label("jump", "keyboard")).toBe("Space");
        expect([actions.labelOf("PadEast"), actions.labelOf("KeyW"), actions.labelOf("Pad20")]).toEqual([
            "○",
            "W",
            "Pad20",
        ]);
        mouse("pointerdown", 0);
        expect(actions.device).toBe("mouse");
    });
});

describe("actionMap: enabled", () => {
    it("reads 0 while disabled, and makes no edge when enabled again over a held key", () => {
        const actions = install({ jump: ["Space"] });
        key("keydown", "Space");
        step(actions);
        actions.enabled = false;
        step(actions, () => expect([actions.isDown("jump"), actions.justReleased("jump")]).toEqual([false, false]));
        actions.enabled = true;
        step(actions, () => expect([actions.isDown("jump"), actions.justPressed("jump")]).toEqual([true, false]));
    });
});

describe("actionMap: remapping", () => {
    it("binds, resets, saves only what changed and loads it back", () => {
        const table = { jump: ["Space"], move: vector(WASD) };
        const actions = install(table);
        actions.bind("jump", ["KeyK", "PadSouth"]);
        expect(actions.bindings("jump")).toEqual(["KeyK", "PadSouth"]);
        const saved = JSON.parse(JSON.stringify(actions)) as unknown;
        expect(saved).toEqual({ jump: ["KeyK", "PadSouth"] });
        actions.reset();
        expect(actions.toJSON()).toEqual({});
        actions.load(saved);
        expect(actions.bindings("jump")).toEqual(["KeyK", "PadSouth"]);
        key("keydown", "KeyK");
        step(actions, () => expect(actions.isDown("jump")).toBe(true));
    });

    it("refuses another kind or an unknown gamepad source, and skips invalid saved data", () => {
        const actions = install({ jump: ["Space"], move: vector(WASD) });
        expect(() => actions.bind("jump", vector(ARROWS))).toThrow(/button action/);
        expect(() => actions.bind("jump", ["PadSouht"])).toThrow(/unknown gamepad source/);
        actions.load({ jump: { up: [] }, move: ["Space"], nope: ["x"], other: 3 });
        actions.load({ jump: ["PadFoo"] });
        actions.load("garbage");
        expect(actions.toJSON()).toEqual({});
    });

    it("throws on unknown actions and on reading the wrong kind", () => {
        const actions = install({ jump: ["Space"] });
        const loose = actions as unknown as ActionMap<string>;
        expect(() => loose.isDown("jmup")).toThrow(/unknown action "jmup"/);
        expect(() => actions.axis("jump")).toThrow(/not a axis/);
        expect(() => actionMap({ bad: { left: [] } } as unknown as ActionTable)).toThrow(/neither/);
    });
});

describe("actionMap: listen", () => {
    it("resolves with the next key position, mouse button or gamepad source", async () => {
        const pad = makePad(0);
        const actions = install({ jump: ["Space"] });

        const keyPromise = actions.listen();
        expect(actions.listening).toBe(true);
        key("keydown", "KeyK", "k");
        await expect(keyPromise).resolves.toBe("KeyK");

        const mousePromise = actions.listen();
        mouse("pointerdown", 2);
        await expect(mousePromise).resolves.toBe("Mouse2");

        const buttonPromise = actions.listen({ devices: ["gamepad"] });
        key("keydown", "KeyJ");
        press(pad, 1);
        step(actions);
        await expect(buttonPromise).resolves.toBe("PadEast");

        const stickPromise = actions.listen();
        pad.axes = [0, 0, -0.9, 0];
        step(actions);
        await expect(stickPromise).resolves.toBe("PadRightStickLeft");
    });

    it("resolves to null on Escape, when replaced, or when removed", async () => {
        const actions = install({ jump: ["Space"] });
        const escaped = actions.listen();
        key("keydown", "Escape");
        await expect(escaped).resolves.toBeNull();

        const replaced = actions.listen();
        const second = actions.listen({ cancel: null });
        await expect(replaced).resolves.toBeNull();
        key("keydown", "Escape");
        await expect(second).resolves.toBe("Escape");

        const removed = actions.listen();
        actions.dispose();
        await expect(removed).resolves.toBeNull();
        expect(actions.listening).toBe(false);
    });
});

describe("actionMap: driven by a control of your own", () => {
    it("adds a driven value to the sources, with its edges, even for a tap between two steps", () => {
        const actions = install({ jump: ["Space"], throttle: axis(["q"], ["e"]), move: vector(WASD) });
        actions.drive("jump", 1);

        step(actions, () => {
            expect([actions.isDown("jump"), actions.justPressed("jump")]).toEqual([true, true]);
        });

        actions.drive("jump", 0);

        step(actions, () => {
            expect([actions.isDown("jump"), actions.justReleased("jump")]).toEqual([false, true]);
        });

        actions.drive("jump", 1);
        actions.drive("jump", 0);

        step(actions, () => {
            expect([actions.justPressed("jump"), actions.justReleased("jump")]).toEqual([true, true]);
        });

        key("keydown", "KeyE", "e");
        actions.drive("throttle", 0.5);

        step(actions, () => {
            expect(actions.axis("throttle")).toBe(1);
        });
    });

    it("drives a vector with y up on screen, whatever the axis of the sketch, capped to 1", () => {
        const actions = install({ move: vector(WASD) });
        actions.drive("move", 0.6, 0.8);

        step(actions, () => {
            expect(actions.vector("move").toArray()).toEqual([0.6, 0.8]);
        });

        yUp = false;
        key("keydown", "KeyD", "d");

        step(actions, () => {
            const move = actions.vector("move");
            expect(move.y).toBeLessThan(0);
            expect(move.magnitude).toBeCloseTo(1);
        });
    });
});

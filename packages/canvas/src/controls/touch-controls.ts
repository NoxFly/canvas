/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Graphics } from "../render/graphics";
import type { SketchPointerEvent } from "../sketch/input";
import type { Plugin } from "../sketch/plugin";
import type { Sketch } from "../sketch/sketch";
import type { ActionMap } from "./action-map";

/**
 * A place on the canvas: CSS pixels from the left or top, from the right or bottom when negative,
 * or a share of the canvas size as a string (`"85%"`).
 */
export type TouchPosition = number | `${number}%`;

/** A part of the canvas. */
export interface TouchZone {
    x?: TouchPosition;
    y?: TouchPosition;
    width?: TouchPosition;
    height?: TouchPosition;
}

/** A floating joystick, driving a vector action (or an axis one, with its horizontal part). */
export interface TouchStickOptions {
    action: string;
    /** Half of the canvas where a finger makes it appear. Default `"left"`. */
    side?: "left" | "right";
    /** Where a finger makes it appear, to keep a menu free: default the half of `side`. */
    zone?: TouchZone;
    /** Reach of the knob, CSS pixels. Default 60. */
    radius?: number;
}

/** A button, driving a button action. */
export interface TouchButtonOptions {
    action: string;
    /** Text on the button. */
    label?: string;
    /** Default: in a row from the bottom-right corner. */
    x?: TouchPosition;
    y?: TouchPosition;
    /** CSS pixels. Default 36. */
    radius?: number;
}

/** Colors of the controls. */
export interface TouchStyle {
    /** Default `"#ffffff"`. */
    color?: string;
    /** Opacity when idle and when pressed. Default 0.3 and 0.6. */
    opacity?: number;
    activeOpacity?: number;
}

/** Settings of {@link touchControls}. */
export interface TouchControlsOptions {
    /** Plugin name, unique within a sketch. Default `"touchControls"`. */
    name?: string;
    stick?: TouchStickOptions | null;
    buttons?: readonly TouchButtonOptions[];
    /**
     * `"touch"` (default): drawn while the fingers are the device in use, and answering fingers and pens only;
     * `true`: always drawn, the mouse presses them too; `false`: never drawn, fingers only.
     */
    visible?: boolean | "touch";
    style?: TouchStyle;
}

interface Button {
    readonly options: TouchButtonOptions;
    readonly radius: number;
    /** Screen position, set at each draw and press. */
    x: number;
    y: number;
    pointer: number | null;
}

/** Room left around a button to press it with a finger. */
const REACH = 1.25;
const MARGIN = 100;

function place(position: TouchPosition | undefined, fallback: TouchPosition, size: number): number {
    const value = position ?? fallback;

    if (typeof value === "string") {
        return (Number.parseFloat(value) / 100) * size;
    }

    const placed = value < 0 ? size + value : value;
    return placed;
}

/**
 * On-screen controls for touch screens: a floating joystick and buttons that drive an {@link ActionMap}.
 * The game reads its actions as usual: `actions.vector("move")` follows the keys, the gamepad and the stick.
 *
 * The stick appears under the finger that touches its half of the canvas; the buttons sit in the bottom-right
 * corner. They claim their fingers (`input.claim`): add this plugin before `interaction` and `selection`.
 * Drawn in screen space, in `drawHud`.
 *
 * ```js
 * const touch = touchControls(actions, { stick: { action: "move" }, buttons: [{ action: "jump", label: "A" }] });
 * createSketch({ plugins: [actions, touch] });
 * ```
 */
export class TouchControls implements Plugin {
    public readonly name: string;
    public readonly actions: ActionMap;
    public visible: boolean | "touch";
    public readonly style: Required<TouchStyle>;
    readonly #stick: Required<Omit<TouchStickOptions, "zone">> | null;
    readonly #zone: Required<TouchZone>;
    readonly #buttons: Button[];
    #sketch: Sketch | null = null;
    #stickPointer: number | null = null;
    /** Where the stick was pressed, and where the knob is (screen). */
    #baseX = 0;
    #baseY = 0;
    #knobX = 0;
    #knobY = 0;

    public constructor(actions: ActionMap, options: TouchControlsOptions = {}) {
        this.name = options.name ?? "touchControls";
        this.actions = actions;
        this.visible = options.visible ?? "touch";
        this.style = { color: "#ffffff", opacity: 0.3, activeOpacity: 0.6, ...options.style };
        const stick = options.stick;
        this.#stick = stick ? { side: "left", radius: 60, ...stick } : null;
        const right = stick?.side === "right";
        this.#zone = { x: right ? "50%" : 0, y: 0, width: "50%", height: "100%", ...stick?.zone };
        this.#buttons = (options.buttons ?? []).map(button => ({
            options: button,
            radius: button.radius ?? 36,
            x: 0,
            y: 0,
            pointer: null,
        }));

        // a misspelt action fails here, not at the first touch
        for (const action of [this.#stick?.action, ...this.#buttons.map(b => b.options.action)]) {
            if (action !== undefined) {
                actions.bindings(action);
            }
        }
    }

    /** True while drawn. */
    public get shown(): boolean {
        const shown = this.visible === true || (this.visible === "touch" && this.actions.device === "touch");
        return shown;
    }

    // ── plugin ───────────────────────────────────────────────────────────

    /** @internal */
    public install(sketch: Sketch): () => void {
        this.#sketch = sketch;
        const input = sketch.input;
        const offs = [
            input.on("pointerdown", this.#onDown),
            input.on("pointermove", this.#onMove),
            input.on("pointerup", this.#onUp),
        ];

        return (): void => {
            for (const off of offs) {
                off();
            }

            this.#releaseAll();
            this.#sketch = null;
        };
    }

    /** Lets go of the fingers the input no longer sees pressed (the window lost the focus). @internal */
    public beforeUpdate(_dt: number, sketch: Sketch): void {
        const held = (id: number | null): boolean => id !== null && sketch.input.pointers.get(id)?.down === true;

        if (this.#stickPointer !== null && !held(this.#stickPointer)) {
            this.#releaseStick();
        }

        for (const button of this.#buttons) {
            if (button.pointer !== null && !held(button.pointer)) {
                this.#releaseButton(button);
            }
        }
    }

    /** @internal */
    public drawHud(g: Graphics, sketch: Sketch): void {
        this.#layout(sketch);

        if (!this.shown) {
            return;
        }

        const { color, opacity, activeOpacity } = this.style;
        const stick = this.#stick;
        g.noStroke().fill(color).textAlign("center", "middle");

        if (stick) {
            const active = this.#stickPointer !== null;
            let x = this.#baseX;
            let y = this.#baseY;

            // at rest, in the bottom corner of its zone
            if (!active) {
                const zone = this.#area(sketch);
                x = stick.side === "left" ? zone.x + MARGIN + 20 : zone.x + zone.width - MARGIN - 20;
                y = zone.y + zone.height - MARGIN - 20;
            }

            const knobX = active ? this.#knobX : x;
            const knobY = active ? this.#knobY : y;
            g.alpha(opacity).circle(x, y, stick.radius);
            g.alpha(active ? activeOpacity : opacity).circle(knobX, knobY, stick.radius * 0.45);
        }

        for (const button of this.#buttons) {
            const pressed = button.pointer !== null;
            g.alpha(pressed ? activeOpacity : opacity).circle(button.x, button.y, button.radius);

            if (button.options.label) {
                const textSize = button.radius * 0.8;
                g.alpha(1).textSize(textSize).text(button.options.label, button.x, button.y);
            }
        }
    }

    /** @internal */
    public dispose(): void {
        this.#releaseAll();
    }

    // ── internals ────────────────────────────────────────────────────────

    /** Places the buttons on the canvas: in a row from the bottom-right corner unless told. */
    #layout(sketch: Sketch): void {
        this.#buttons.forEach((button, i) => {
            const defaultX = -MARGIN + 30 - i * 90;
            const defaultY = -MARGIN + 10 - (i % 2) * 60;
            button.x = place(button.options.x, defaultX, sketch.width);
            button.y = place(button.options.y, defaultY, sketch.height);
        });
    }

    /** The stick zone in canvas pixels. */
    #area(sketch: Sketch): { x: number; y: number; width: number; height: number } {
        const z = this.#zone;
        const x = place(z.x, 0, sketch.width);
        const y = place(z.y, 0, sketch.height);
        const width = place(z.width, 0, sketch.width);
        const height = place(z.height, 0, sketch.height);
        return { x, y, width, height };
    }

    #answers(e: SketchPointerEvent): boolean {
        const answers = this.visible === true || e.pointerType !== "mouse";
        return answers;
    }

    readonly #onDown = (e: SketchPointerEvent): void => {
        const sketch = this.#sketch;

        if (!sketch || !this.#answers(e) || sketch.input.owner(e.pointerId) !== null) {
            return;
        }

        this.#layout(sketch);

        for (const button of this.#buttons) {
            const reach = button.radius * REACH;
            const hit = Math.hypot(e.x - button.x, e.y - button.y) <= reach;

            if (hit && button.pointer === null && sketch.input.claim(e.pointerId, this)) {
                button.pointer = e.pointerId;
                this.actions.drive(button.options.action, 1);
                return;
            }
        }

        const zone = this.#area(sketch);
        const inZone = e.x >= zone.x && e.x < zone.x + zone.width && e.y >= zone.y && e.y < zone.y + zone.height;

        if (this.#stick && inZone && this.#stickPointer === null && sketch.input.claim(e.pointerId, this)) {
            this.#stickPointer = e.pointerId;
            this.#baseX = e.x;
            this.#baseY = e.y;
            this.#knobX = e.x;
            this.#knobY = e.y;
        }
    };

    readonly #onMove = (e: SketchPointerEvent): void => {
        const stick = this.#stick;

        if (!stick || e.pointerId !== this.#stickPointer) {
            return;
        }

        let dx = e.x - this.#baseX;
        let dy = e.y - this.#baseY;
        const length = Math.hypot(dx, dy);

        // the knob stays on the rim; a finger far past it keeps full speed
        if (length > stick.radius) {
            dx *= stick.radius / length;
            dy *= stick.radius / length;
        }

        this.#knobX = this.#baseX + dx;
        this.#knobY = this.#baseY + dy;
        // the screen Y goes down, the action's y up
        this.actions.drive(stick.action, dx / stick.radius, -dy / stick.radius);
    };

    readonly #onUp = (e: SketchPointerEvent): void => {
        if (e.pointerId === this.#stickPointer) {
            this.#releaseStick();
        }

        for (const button of this.#buttons) {
            if (button.pointer === e.pointerId) {
                this.#releaseButton(button);
            }
        }
    };

    #releaseStick(): void {
        this.#stickPointer = null;

        if (this.#stick) {
            this.actions.drive(this.#stick.action, 0);
        }
    }

    #releaseButton(button: Button): void {
        button.pointer = null;
        this.actions.drive(button.options.action, 0);
    }

    #releaseAll(): void {
        this.#releaseStick();

        for (const button of this.#buttons) {
            this.#releaseButton(button);
        }
    }
}

/**
 * On-screen joystick and buttons that drive an {@link ActionMap} (see {@link TouchControls}).
 *
 * ```js
 * const touch = touchControls(actions, { stick: { action: "move" }, buttons: [{ action: "jump", label: "A" }] });
 * createSketch({ plugins: [actions, touch] });
 * ```
 */
export function touchControls(actions: ActionMap, options: TouchControlsOptions = {}): TouchControls {
    return new TouchControls(actions, options);
}

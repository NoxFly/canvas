/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Vec2 } from "../core/geometry/vec2";
import type { Camera } from "./camera";

/** Pointer data in canvas CSS pixels, with the world point under it. */
export interface SketchPointerEvent {
    /** Canvas CSS pixels, from the top-left. */
    x: number;
    y: number;
    /** World point under the pointer, through `camera`. */
    world: Vec2;
    /** Camera whose viewport holds the pointer (the main camera when none does). */
    camera: Camera;
    pointerId: number;
    pointerType: string;
    button: number;
    buttons: number;
    original: PointerEvent;
}

export interface SketchDragEvent extends SketchPointerEvent {
    /** Where the drag started, canvas CSS pixels. */
    startX: number;
    startY: number;
    /** Movement since the previous drag event, canvas CSS pixels. */
    dx: number;
    dy: number;
}

export type SwipeDirection = "left" | "right" | "up" | "down";

export interface SketchSwipeEvent {
    /** On screen: `'up'` is towards the top of the canvas. */
    direction: SwipeDirection;
    /** CSS pixels. */
    distance: number;
    /** Seconds. */
    duration: number;
    original: PointerEvent;
}

export interface SketchWheelEvent {
    x: number;
    y: number;
    world: Vec2;
    camera: Camera;
    /** In CSS pixels, whatever the device's delta mode. */
    deltaX: number;
    deltaY: number;
    original: WheelEvent;
}

export type PinchPhase = "start" | "move" | "end";

/** Two fingers (or pens) pressed on the canvas, not claimed (see {@link Input.claim}). */
export interface SketchPinchEvent {
    /** Middle of the two pointers, canvas CSS pixels. */
    x: number;
    y: number;
    world: Vec2;
    /** Camera under the middle when the pinch began. */
    camera: Camera;
    /** Distance ratio since the previous pinch event: above 1 when the fingers part. */
    scale: number;
    /** Angle turned since the previous pinch event, radians, anticlockwise on screen. */
    rotation: number;
    /** Movement of the middle since the previous pinch event, CSS pixels. */
    dx: number;
    dy: number;
    phase: PinchPhase;
    pointerIds: readonly [number, number];
    /** `null` when the pinch ends because the window lost the focus. */
    original: PointerEvent | null;
}

interface Pinch {
    readonly a: PointerState;
    readonly b: PointerState;
    readonly camera: Camera;
    x: number;
    y: number;
    distance: number;
    angle: number;
}

/** Events of {@link Input.on}. */
export interface InputEventMap {
    pointerdown: SketchPointerEvent;
    pointerup: SketchPointerEvent;
    pointermove: SketchPointerEvent;
    /** A press and release without a drag. */
    click: SketchPointerEvent;
    dragstart: SketchDragEvent;
    drag: SketchDragEvent;
    dragend: SketchDragEvent;
    swipe: SketchSwipeEvent;
    wheel: SketchWheelEvent;
    /** Two unclaimed pointers pressed: `phase` start, move (each time one moves), end. */
    pinch: SketchPinchEvent;
    keydown: KeyboardEvent;
    keyup: KeyboardEvent;
}

/** What the input needs from its sketch. */
export interface InputHost {
    readonly canvas: HTMLCanvasElement;
    /** The main camera, used when no viewport holds the pointer. */
    readonly camera: Camera;
    cameraAt(x: number, y: number): Camera | null;
}

/** Settings of {@link Input}. */
export interface InputOptions {
    /** `'window'` (default): every key of the page; `'focus'`: only while the canvas has the focus. */
    keyboard?: "window" | "focus";
    /** Shows the context menu on right click. Default `true`. */
    contextMenu?: boolean;
    /** Distance (CSS pixels) before a press becomes a drag. Default 4. */
    dragThreshold?: number;
    /** Shortest swipe, CSS pixels. Default 50. */
    swipeDistance?: number;
    /** Longest swipe, seconds. Default 0.5. */
    swipeDuration?: number;
    /** Axis values below it read 0. Default 0.15. */
    gamepadDeadzone?: number;
    /** Receives the errors thrown by event listeners. Default: rethrown. */
    onError?: (error: unknown) => void;
}

/** State of one pointer (mouse, pen or finger), in canvas CSS pixels. */
export class PointerState {
    public readonly id: number;
    public readonly type: string;
    public x = 0;
    public y = 0;
    /** Position of the last press. */
    public startX = 0;
    public startY = 0;
    /** Timestamp of the last press, ms. */
    public startTime = 0;
    public down = false;
    public dragging = false;
    public buttons = 0;
    /** True while the pointer is over the canvas (false before it first enters). */
    public over = false;
    readonly #host: InputHost;
    readonly #world = new Vec2();

    public constructor(id: number, type: string, host: InputHost) {
        this.id = id;
        this.type = type;
        this.#host = host;
    }

    /** Camera whose viewport holds the pointer (the main one when none does). */
    public get camera(): Camera {
        return this.#host.cameraAt(this.x, this.y) ?? this.#host.camera;
    }

    /** World point under the pointer, computed on read (the vector is reused). */
    public get world(): Vec2 {
        return this.camera.screenToWorld(this.x, this.y, this.#world);
    }
}

/** One gamepad, polled once per frame. Buttons and axes follow the standard mapping. */
export class GamepadState {
    public readonly index: number;
    public id = "";
    public connected = false;
    /** Axis values in [-1, 1], deadzone applied. */
    public readonly axes: number[] = [];
    /** Axis values as the browser gives them, without the deadzone: for a radial deadzone of your own. */
    public readonly rawAxes: number[] = [];
    /** Button values in [0, 1]. */
    public readonly buttons: number[] = [];
    readonly #down = new Set<number>();
    readonly #pressed = new Set<number>();
    readonly #released = new Set<number>();

    public constructor(index: number) {
        this.index = index;
    }

    public isDown(button: number): boolean {
        return this.#down.has(button);
    }

    public justPressed(button: number): boolean {
        return this.#pressed.has(button);
    }

    public justReleased(button: number): boolean {
        return this.#released.has(button);
    }

    /** Reads the browser gamepad: runtime use. */
    public read(pad: Gamepad | null, deadzone: number): void {
        this.connected = pad?.connected ?? false;

        if (!pad || !this.connected) {
            for (const b of this.#down) {
                this.#released.add(b);
            }

            this.#down.clear();
            return;
        }

        this.id = pad.id;
        this.axes.length = pad.axes.length;
        this.rawAxes.length = pad.axes.length;

        pad.axes.forEach((value, i) => {
            this.axes[i] = Math.abs(value) < deadzone ? 0 : value;
            this.rawAxes[i] = value;
        });

        this.buttons.length = pad.buttons.length;

        pad.buttons.forEach((button, i) => {
            this.buttons[i] = button.value;

            if (button.pressed && !this.#down.has(i)) {
                this.#down.add(i);
                this.#pressed.add(i);
            } else if (!button.pressed && this.#down.has(i)) {
                this.#down.delete(i);
                this.#released.add(i);
            }
        });
    }

    /** Forgets the edges once the simulation has seen them: runtime use. */
    public consume(): void {
        this.#pressed.clear();
        this.#released.clear();
    }
}

type Listener<K extends keyof InputEventMap> = (event: InputEventMap[K]) => void;

const DELTA_LINE = 16;

/** Labels of the codes that do not name a character. */
const CODE_LABELS: Record<string, string> = {
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    Space: "Space",
    Enter: "Enter",
    Escape: "Esc",
    ShiftLeft: "Shift",
    ShiftRight: "Shift",
    ControlLeft: "Ctrl",
    ControlRight: "Ctrl",
    AltLeft: "Alt",
    AltRight: "Alt Gr",
    Tab: "Tab",
    Backspace: "Backspace",
};

/** Single characters are tracked in lower case: Shift or Caps Lock do not change the key. */
function normalizeKey(key: string): string {
    const normalized = key.length === 1 ? key.toLowerCase() : key;
    return normalized;
}

/** Adds an event listener; returns the function that removes it. */
function listenTo<E extends Event>(
    target: EventTarget,
    type: string,
    handler: (event: E) => void,
    options?: AddEventListenerOptions,
): () => void {
    const listener = handler as EventListener;
    target.addEventListener(type, listener, options);
    return (): void => target.removeEventListener(type, listener, options);
}

/** Keyboard Layout Map API (Chromium): code → character of the user's layout. */
type LayoutNavigator = Navigator & { keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> } };

/**
 * Keyboard, pointers, wheel and gamepads of a sketch.
 *
 * Polling (`isDown`, `justPressed`, `justReleased`) suits `update`: an edge stays visible until the
 * end of the next update step, so a fixed step never misses or doubles a press. Mouse buttons are
 * keys too: `'Mouse0'` (left), `'Mouse1'` (middle), `'Mouse2'` (right).
 *
 * Keys are named two ways, whatever the keyboard layout:
 * - by **character** (`'m'`, `'?'`), what the key types: for shortcuts named by a letter;
 * - by **position** (`'KeyW'`, the `KeyboardEvent.code`): for movement keys, so WASD on a QWERTY
 *   keyboard is ZQSD on an AZERTY one. `keyLabel('KeyW')` tells what to display (`'Z'` in AZERTY).
 *
 * Events (`on('pointerdown', …)`) fire right away, with canvas and world coordinates.
 */
export class Input {
    /**
     * The keys held, and those pressed and released since the last update step (codes and characters, as
     * {@link isDown} reads them): read-only views, to copy them (a simulation in a worker reads them so).
     */
    public readonly keys: {
        readonly down: ReadonlySet<string>;
        readonly pressed: ReadonlySet<string>;
        readonly released: ReadonlySet<string>;
    };
    readonly #host: InputHost;
    readonly #options: Required<Omit<InputOptions, "onError">>;
    #onError: ((error: unknown) => void) | undefined;
    readonly #down = new Set<string>();
    readonly #pressed = new Set<string>();
    readonly #released = new Set<string>();
    /** `key` pressed with each `code`: Shift may change the key before the release. */
    readonly #keyOf = new Map<string, string>();
    /** Character of each code in the user's layout: from the Keyboard Layout Map API, then from the keys typed. */
    readonly #layout = new Map<string, string>();
    readonly #pointers = new Map<number, PointerState>();
    readonly #owners = new Map<number, object | string>();
    #pinch: Pinch | null = null;
    readonly #gamepads: GamepadState[] = [];
    readonly #listeners = new Map<keyof InputEventMap, Set<(event: never) => void>>();
    readonly #cleanup: (() => void)[] = [];
    /** Removes the keyboard listeners, which depend on the `keyboard` option. */
    #unbindKeys: (() => void) | null = null;
    #primary: PointerState;

    public constructor(host: InputHost, options: InputOptions = {}) {
        this.#host = host;
        this.#onError = options.onError;
        this.#options = {
            keyboard: options.keyboard ?? "window",
            contextMenu: options.contextMenu ?? true,
            dragThreshold: options.dragThreshold ?? 4,
            swipeDistance: options.swipeDistance ?? 50,
            swipeDuration: options.swipeDuration ?? 0.5,
            gamepadDeadzone: options.gamepadDeadzone ?? 0.15,
        };
        this.#primary = new PointerState(1, "mouse", host);
        this.keys = { down: this.#down, pressed: this.#pressed, released: this.#released };
        void this.#loadLayout();

        const canvas = host.canvas;
        canvas.style.touchAction = "none";
        this.#bindKeys();

        this.#listen(canvas, "pointerdown", this.#onPointerDown);
        this.#listen(canvas, "pointermove", this.#onPointerMove);
        this.#listen(canvas, "pointerup", this.#onPointerUp);
        this.#listen(canvas, "pointercancel", this.#onPointerUp);
        this.#listen(canvas, "pointerleave", this.#onPointerLeave);
        this.#listen(canvas, "wheel", this.#onWheel, { passive: false });
        this.#listen(canvas, "contextmenu", this.#onContextMenu);
        this.#listen(window, "blur", this.#onBlur);
    }

    /**
     * Changes some settings after creation (the others are kept): `input.configure({ keyboard: "focus" })`.
     * Changing `keyboard` releases the keys held, as a blur does.
     */
    public configure(options: InputOptions): this {
        const keyboard = this.#options.keyboard;
        const o = this.#options;
        o.keyboard = options.keyboard ?? o.keyboard;
        o.contextMenu = options.contextMenu ?? o.contextMenu;
        o.dragThreshold = options.dragThreshold ?? o.dragThreshold;
        o.swipeDistance = options.swipeDistance ?? o.swipeDistance;
        o.swipeDuration = options.swipeDuration ?? o.swipeDuration;
        o.gamepadDeadzone = options.gamepadDeadzone ?? o.gamepadDeadzone;

        if (options.onError !== undefined) {
            this.#onError = options.onError;
        }

        if (o.keyboard !== keyboard && this.#unbindKeys) {
            this.#onBlur();
            this.#bindKeys();
        }

        return this;
    }

    // ── polling ──────────────────────────────────────────────────────────

    /** Key held: position (`'KeyW'`, `'Space'`, `'ArrowUp'`), character (`'w'`, lower case) or `'Mouse0'`–`'Mouse2'`. */
    public isDown(code: string): boolean {
        return this.#down.has(code);
    }

    /** Pressed since the last update step. */
    public justPressed(code: string): boolean {
        return this.#pressed.has(code);
    }

    /** Released since the last update step. */
    public justReleased(code: string): boolean {
        return this.#released.has(code);
    }

    /** -1, 0 or 1 from two keys: `axis('KeyA', 'KeyD')`. */
    public axis(negative: string, positive: string): number {
        const positiveValue = this.#down.has(positive) ? 1 : 0;
        const negativeValue = this.#down.has(negative) ? 1 : 0;
        return positiveValue - negativeValue;
    }

    /**
     * What to display for a key position, in the user's layout: `keyLabel('KeyW')` is `'W'` in QWERTY
     * and `'Z'` in AZERTY, `keyLabel('ArrowUp')` is `'↑'`. Without the Keyboard Layout Map API
     * (Firefox, Safari), the layout is learnt from the keys typed: QWERTY until then.
     */
    public keyLabel(code: string): string {
        // digit keycaps always show the digit (on AZERTY, the unshifted character is a symbol)
        if (code.startsWith("Digit")) {
            return code.slice(5);
        }

        const key = this.#layout.get(code);

        if (key) {
            const label = key.length === 1 ? key.toUpperCase() : key;
            return label;
        }

        if (code in CODE_LABELS) {
            return CODE_LABELS[code] as string;
        }

        if (code.startsWith("Key")) {
            return code.slice(3);
        }

        if (code.startsWith("Numpad")) {
            return `Num ${code.slice(6)}`;
        }

        return code;
    }

    /** The mouse, or the last finger or pen that touched the canvas. */
    public get pointer(): PointerState {
        return this.#primary;
    }

    /** Pointers over the canvas or pressed on it, by pointer id. */
    public get pointers(): ReadonlyMap<number, PointerState> {
        return this.#pointers;
    }

    /**
     * Reserves a pressed pointer until its release, so that other plugins leave it alone: an entity
     * dragged by `interaction` does not pan the camera, a claimed finger makes no pinch.
     * Returns `false` when the pointer is not pressed or has another owner.
     */
    public claim(pointerId: number, owner: object | string): boolean {
        const current = this.#owners.get(pointerId);

        if (current !== undefined || !this.#pointers.get(pointerId)?.down) {
            return current === owner;
        }

        this.#owners.set(pointerId, owner);
        const pinch = this.#pinch;

        if (pinch && (pinch.a.id === pointerId || pinch.b.id === pointerId)) {
            this.#endPinch(null);
        }

        return true;
    }

    /** Owner of a pressed pointer (see {@link claim}), `null` when none. */
    public owner(pointerId: number): object | string | null {
        return this.#owners.get(pointerId) ?? null;
    }

    /** Gamepad `index`, or `null` when none is plugged there. */
    public gamepad(index = 0): GamepadState | null {
        const state = this.#gamepads[index];
        const connectedPad = state?.connected ? state : null;
        return connectedPad;
    }

    // ── events ───────────────────────────────────────────────────────────

    /** Listens to an input event; returns the function that unsubscribes it. */
    public on<K extends keyof InputEventMap>(type: K, listener: Listener<K>): () => void {
        let set = this.#listeners.get(type);

        if (!set) {
            set = new Set();
            this.#listeners.set(type, set);
        }

        set.add(listener as (event: never) => void);
        return (): boolean => set.delete(listener as (event: never) => void);
    }

    // ── runtime ──────────────────────────────────────────────────────────

    /** Reads the gamepads: once per frame, before the update steps. */
    public poll(): void {
        const pads = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
        const count = Math.max(pads.length, this.#gamepads.length);

        for (let i = 0; i < count; i++) {
            this.#gamepads[i] ??= new GamepadState(i);
            this.#gamepads[i]?.read(pads[i] ?? null, this.#options.gamepadDeadzone);
        }
    }

    /** Forgets the pressed / released edges: after an update step. */
    public consume(): void {
        this.#pressed.clear();
        this.#released.clear();

        for (const pad of this.#gamepads) {
            pad.consume();
        }
    }

    public destroy(): void {
        this.#unbindKeys?.();
        this.#unbindKeys = null;

        for (const undo of this.#cleanup) {
            undo();
        }

        this.#cleanup.length = 0;
        this.#listeners.clear();
        this.#down.clear();
        this.#pointers.clear();
        this.#owners.clear();
        this.#pinch = null;
    }

    // ── handlers ─────────────────────────────────────────────────────────

    async #loadLayout(): Promise<void> {
        const keyboard = typeof navigator !== "undefined" ? (navigator as LayoutNavigator).keyboard : undefined;

        if (!keyboard?.getLayoutMap) {
            return;
        }

        try {
            const map = await keyboard.getLayoutMap();

            for (const [code, key] of map) {
                if (!this.#layout.has(code) && key.trim() !== "") {
                    this.#layout.set(code, normalizeKey(key));
                }
            }
        } catch {
            // not allowed here (iframe without permission…): the typed keys teach the layout instead
        }
    }

    #listen<E extends Event>(
        target: EventTarget,
        type: string,
        handler: (event: E) => void,
        options?: AddEventListenerOptions,
    ): void {
        this.#cleanup.push(listenTo(target, type, handler, options));
    }

    /** Listens to the keys of the window, or of the canvas only (`keyboard: "focus"`). */
    #bindKeys(): void {
        this.#unbindKeys?.();
        const canvas = this.#host.canvas;
        const focus = this.#options.keyboard === "focus";
        const keyTarget: EventTarget = focus ? canvas : window;

        if (focus && canvas.tabIndex < 0) {
            canvas.tabIndex = 0;
        }

        const offDown = listenTo(keyTarget, "keydown", this.#onKeyDown);
        const offUp = listenTo(keyTarget, "keyup", this.#onKeyUp);
        this.#unbindKeys = (): void => {
            offDown();
            offUp();
        };
    }

    #emit<K extends keyof InputEventMap>(type: K, event: InputEventMap[K]): void {
        const set = this.#listeners.get(type);

        if (!set) {
            return;
        }

        for (const listener of set) {
            try {
                (listener as Listener<K>)(event);
            } catch (error) {
                if (this.#onError) {
                    this.#onError(error);
                } else {
                    throw error;
                }
            }
        }
    }

    #press(code: string): void {
        if (this.#down.has(code)) {
            return;
        }

        this.#down.add(code);
        this.#pressed.add(code);
    }

    #release(code: string): void {
        if (!this.#down.delete(code)) {
            return;
        }

        this.#released.add(code);
    }

    #pointer(e: PointerEvent): PointerState {
        let state = this.#pointers.get(e.pointerId);

        if (!state) {
            state = new PointerState(e.pointerId, e.pointerType, this.#host);
            this.#pointers.set(e.pointerId, state);
        }

        const rect = this.#host.canvas.getBoundingClientRect();
        state.x = e.clientX - rect.left;
        state.y = e.clientY - rect.top;
        state.over = state.x >= 0 && state.y >= 0 && state.x < rect.width && state.y < rect.height;
        state.buttons = e.buttons;

        if (e.isPrimary || e.pointerType === "mouse") {
            this.#primary = state;
        }

        return state;
    }

    #pointerEvent(state: PointerState, e: PointerEvent): SketchPointerEvent {
        const camera = state.camera;
        return {
            x: state.x,
            y: state.y,
            world: camera.screenToWorld(state.x, state.y),
            camera,
            pointerId: e.pointerId,
            pointerType: e.pointerType,
            button: e.button,
            buttons: e.buttons,
            original: e,
        };
    }

    #dragEvent(state: PointerState, e: PointerEvent, dx: number, dy: number): SketchDragEvent {
        return { ...this.#pointerEvent(state, e), startX: state.startX, startY: state.startY, dx, dy };
    }

    readonly #onPointerDown = (e: PointerEvent): void => {
        const state = this.#pointer(e);
        state.down = true;
        state.dragging = false;
        state.startX = state.x;
        state.startY = state.y;
        state.startTime = e.timeStamp;
        this.#host.canvas.setPointerCapture?.(e.pointerId);

        if (e.pointerType === "mouse") {
            this.#press(`Mouse${e.button}`);
        }

        this.#emit("pointerdown", this.#pointerEvent(state, e));
        this.#startPinch(e);
    };

    readonly #onPointerMove = (e: PointerEvent): void => {
        const state = this.#pointers.get(e.pointerId);
        const px = state?.x ?? 0;
        const py = state?.y ?? 0;
        const current = this.#pointer(e);
        this.#emit("pointermove", this.#pointerEvent(current, e));
        this.#movePinch(current, e);

        if (!current.down) {
            return;
        }

        if (!current.dragging) {
            const fromStartX = current.x - current.startX;
            const fromStartY = current.y - current.startY;
            const distance = Math.hypot(fromStartX, fromStartY);

            if (distance < this.#options.dragThreshold) {
                return;
            }

            current.dragging = true;
            this.#emit("dragstart", this.#dragEvent(current, e, fromStartX, fromStartY));
            return;
        }

        const dx = current.x - px;
        const dy = current.y - py;
        this.#emit("drag", this.#dragEvent(current, e, dx, dy));
    };

    readonly #onPointerUp = (e: PointerEvent): void => {
        const state = this.#pointer(e);
        const wasDown = state.down;
        state.down = false;
        const pinch = this.#pinch;

        if (pinch && (pinch.a === state || pinch.b === state)) {
            this.#endPinch(e);
        }

        if (e.pointerType === "mouse") {
            this.#release(`Mouse${e.button}`);
        } else if (e.type === "pointerup" || e.type === "pointercancel") {
            this.#pointers.delete(e.pointerId);
        }

        if (!wasDown) {
            return;
        }

        this.#emit("pointerup", this.#pointerEvent(state, e));

        if (state.dragging) {
            state.dragging = false;
            this.#emit("dragend", this.#dragEvent(state, e, 0, 0));
        } else if (e.type === "pointerup") {
            this.#emit("click", this.#pointerEvent(state, e));
        }

        const dx = state.x - state.startX;
        const dy = state.y - state.startY;
        const distance = Math.hypot(dx, dy);
        const duration = (e.timeStamp - state.startTime) / 1000;

        if (distance >= this.#options.swipeDistance && duration <= this.#options.swipeDuration) {
            let direction: SwipeDirection;

            if (Math.abs(dx) > Math.abs(dy)) {
                direction = dx > 0 ? "right" : "left";
            } else {
                direction = dy > 0 ? "down" : "up";
            }

            this.#emit("swipe", { direction, distance, duration, original: e });
        }

        this.#owners.delete(e.pointerId);
        // a third finger may take over the one lifted
        this.#startPinch(e);
    };

    readonly #onPointerLeave = (e: PointerEvent): void => {
        const state = this.#pointers.get(e.pointerId);

        if (state) {
            state.over = false;
        }

        if (state && !state.down && e.pointerType !== "mouse") {
            this.#pointers.delete(e.pointerId);
        }
    };

    readonly #onWheel = (e: WheelEvent): void => {
        if (this.#listeners.get("wheel")?.size) {
            e.preventDefault();
        }

        const rect = this.#host.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        // deltaMode: 0 pixels, 1 lines, 2 pages (one page = the canvas height)
        let scale = 1;

        if (e.deltaMode === 1) {
            scale = DELTA_LINE;
        } else if (e.deltaMode === 2) {
            scale = rect.height;
        }

        const camera = this.#host.cameraAt(x, y) ?? this.#host.camera;
        this.#emit("wheel", {
            x,
            y,
            world: camera.screenToWorld(x, y),
            camera,
            deltaX: e.deltaX * scale,
            deltaY: e.deltaY * scale,
            original: e,
        });
    };

    readonly #onContextMenu = (e: Event): void => {
        if (!this.#options.contextMenu) {
            e.preventDefault();
        }
    };

    readonly #onKeyDown = (e: KeyboardEvent): void => {
        const key = e.key ? normalizeKey(e.key) : "";

        // learn the layout from plain presses (Shift changes the symbols, not the letters); a space is not a label
        const printable = key.length === 1 && key.trim() !== "";

        if (printable && e.code && !e.altKey && !e.ctrlKey && (!e.shiftKey || /\p{L}/u.test(key))) {
            this.#layout.set(e.code, key);
        }

        if (!e.repeat) {
            this.#press(e.code);

            if (key && key !== e.code) {
                this.#keyOf.set(e.code, key);
                this.#press(key);
            }
        }

        this.#emit("keydown", e);
    };

    readonly #onKeyUp = (e: KeyboardEvent): void => {
        this.#release(e.code);
        const key = this.#keyOf.get(e.code) ?? (e.key ? normalizeKey(e.key) : "");
        this.#keyOf.delete(e.code);

        if (key && key !== e.code) {
            this.#release(key);
        }

        this.#emit("keyup", e);
    };

    readonly #onBlur = (): void => {
        for (const code of this.#down) {
            this.#released.add(code);
        }

        this.#down.clear();
        this.#keyOf.clear();

        for (const state of this.#pointers.values()) {
            state.down = false;
            state.dragging = false;
        }

        this.#endPinch(null);
        this.#owners.clear();
    };

    // ── pinch ────────────────────────────────────────────────────────────

    #startPinch(e: PointerEvent): void {
        if (this.#pinch) {
            return;
        }

        const pair: PointerState[] = [];

        for (const state of this.#pointers.values()) {
            if (state.down && state.type !== "mouse" && !this.#owners.has(state.id)) {
                pair.push(state);
            }
        }

        const [a, b] = pair;

        if (!a || !b) {
            return;
        }

        const x = (a.x + b.x) / 2;
        const y = (a.y + b.y) / 2;
        const camera = this.#host.cameraAt(x, y) ?? this.#host.camera;
        const distance = Math.hypot(b.x - a.x, b.y - a.y);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        this.#pinch = { a, b, camera, x, y, distance, angle };
        this.#emitPinch("start", 1, 0, 0, 0, e);
    }

    #movePinch(state: PointerState, e: PointerEvent): void {
        const p = this.#pinch;

        if (!p || (p.a !== state && p.b !== state)) {
            return;
        }

        const { a, b } = p;
        const x = (a.x + b.x) / 2;
        const y = (a.y + b.y) / 2;
        const distance = Math.hypot(b.x - a.x, b.y - a.y);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        const scale = p.distance > 0 ? distance / p.distance : 1;
        // the screen Y goes down: an anticlockwise turn lowers the angle; wrapped to [-π, π]
        const turn = p.angle - angle;
        const rotation = Math.atan2(Math.sin(turn), Math.cos(turn));
        const dx = x - p.x;
        const dy = y - p.y;
        p.x = x;
        p.y = y;
        p.distance = distance;
        p.angle = angle;
        this.#emitPinch("move", scale, rotation, dx, dy, e);
    }

    #endPinch(e: PointerEvent | null): void {
        if (this.#pinch) {
            this.#emitPinch("end", 1, 0, 0, 0, e);
            this.#pinch = null;
        }
    }

    #emitPinch(
        phase: PinchPhase,
        scale: number,
        rotation: number,
        dx: number,
        dy: number,
        e: PointerEvent | null,
    ): void {
        const { a, b, camera, x, y } = this.#pinch as Pinch;
        this.#emit("pinch", {
            x,
            y,
            world: camera.screenToWorld(x, y),
            camera,
            scale,
            rotation,
            dx,
            dy,
            phase,
            pointerIds: [a.id, b.id],
            original: e,
        });
    }
}

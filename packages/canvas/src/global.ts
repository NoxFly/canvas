/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Global mode (p5-like), for a classic `<script>` (IIFE build) or `import '@noxfly/canvas/global'`.
 *
 * - Every export of the library becomes a global (`Vec2`, `Color`, `random`, `createSketch`…),
 *   `@noxfly/canvas/world` included (`createWorld`, `Transform`…).
 * - When the page defines `setup`, `update` or `draw` as globals, a default sketch is created once
 *   the document is parsed: it fills the window, and `createCanvas()` in `setup` resizes it.
 * - The drawing methods of its `Graphics` are globals (`fill`, `circle`, `push`…), and so are live
 *   values (`width`, `mouseX`, `frameCount`…) and controls (`pause`, `frameRate`, `isKeyDown`…).
 * - The other hooks are looked up by name: `drawHud`, `drawCameraHud`, `resize`, `resizeEnd`,
 *   `keyDown`, `keyUp`, `pointerDown`, `pointerUp`, `pointerMove`, `click`, `dragStart`, `drag`,
 *   `dragEnd`, `wheel`, `swipe`.
 */
import * as lib from "./index";
import { Graphics } from "./render/graphics";
import type { Paint } from "./render/paint";
import type { Camera } from "./sketch/camera";
import type { InputEventMap } from "./sketch/input";
import type { Plugin } from "./sketch/plugin";
import type { WorldOrigin } from "./sketch/sketch";
import { createSketch, type Sketch, type SketchOptions } from "./sketch/sketch";
import * as world from "./world/index";

/** Settings of the default sketch that `createCanvas` can change. */
export interface GlobalCanvasOptions {
    background?: Paint | null;
    yUp?: boolean;
    origin?: WorldOrigin;
    pixelRatio?: number | "auto";
    frameRate?: number | null;
    fixedStep?: number | null;
    plugins?: readonly Plugin[];
}

// biome-ignore lint/suspicious/noExplicitAny: the hooks are the page's own functions
type Hook = (...args: any[]) => unknown;

const scope = globalThis as unknown as Record<string, unknown>;

function hook(name: string): Hook | undefined {
    const fn = scope[name];
    const found = typeof fn === "function" ? (fn as Hook) : undefined;
    return found;
}

function call(name: string, ...args: unknown[]): unknown {
    return hook(name)?.(...args);
}

let sketch: Sketch | null = null;
let pending: (() => void)[] = [];

function current(): Sketch {
    if (!sketch) {
        throw new Error("[canvas] no global sketch yet: define setup(), update() or draw(), and draw from them");
    }

    return sketch;
}

/** Runs `fn` on the default sketch now, or as soon as it exists. */
function withSketch(fn: (s: Sketch) => void): void {
    if (sketch) {
        fn(sketch);
    } else {
        pending.push(() => fn(sketch as Sketch));
    }
}

// ── library ──────────────────────────────────────────────────────────────

for (const [name, value] of [...Object.entries(lib), ...Object.entries(world)]) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true, enumerable: true });
}

// ── drawing: the methods of the default sketch's Graphics ────────────────

const INTERNAL = new Set(["constructor", "setViewport", "setBaseTransform", "popTo"]);

for (const name of Object.getOwnPropertyNames(Graphics.prototype)) {
    const descriptor = Object.getOwnPropertyDescriptor(Graphics.prototype, name);

    if (INTERNAL.has(name) || typeof descriptor?.value !== "function") {
        continue;
    }

    const method = descriptor.value as Hook;
    Object.defineProperty(globalThis, name, {
        value: (...args: unknown[]) => method.apply(current().graphics, args),
        writable: true,
        configurable: true,
        enumerable: true,
    });
}

// ── live values ──────────────────────────────────────────────────────────

const live: Record<string, () => unknown> = {
    sketch: () => sketch,
    canvas: () => sketch?.canvas ?? null,
    graphics: () => sketch?.graphics ?? null,
    context: () => sketch?.graphics.context ?? null,
    camera: () => sketch?.camera ?? null,
    input: () => sketch?.input ?? null,
    width: () => sketch?.width ?? 0,
    height: () => sketch?.height ?? 0,
    pixelRatio: () => sketch?.pixelRatio ?? 1,
    frameCount: () => sketch?.frameCount ?? 0,
    fps: () => sketch?.fps ?? 0,
    time: () => sketch?.time ?? 0,
    deltaTime: () => sketch?.deltaTime ?? 0,
    /** World coordinates of the pointer (Y up by default). */
    mouseX: () => sketch?.input.pointer.world.x ?? 0,
    mouseY: () => sketch?.input.pointer.world.y ?? 0,
    /** Screen coordinates of the pointer: CSS pixels from the top-left of the canvas. */
    mouseScreenX: () => sketch?.input.pointer.x ?? 0,
    mouseScreenY: () => sketch?.input.pointer.y ?? 0,
    mouseIsPressed: () => sketch?.input.pointer.down ?? false,
    mouseIsOver: () => sketch?.input.pointer.over ?? false,
};

for (const [name, get] of Object.entries(live)) {
    Object.defineProperty(globalThis, name, { get, configurable: true, enumerable: true });
}

// ── controls ─────────────────────────────────────────────────────────────

const controls = {
    /**
     * Sizes the canvas in CSS pixels (`null` / nothing: it fills the window) and changes the
     * settings of the default sketch. Call it in `setup`, or before.
     */
    createCanvas(width?: number | null, height?: number | null, options: GlobalCanvasOptions = {}): void {
        withSketch(s => {
            const size = width && height ? { width, height } : "fill";
            s.setSize(size);

            if (options.background !== undefined) {
                s.background = options.background;
            }

            if (options.yUp !== undefined) {
                s.yUp = options.yUp;
            }

            if (options.origin !== undefined) {
                s.origin = options.origin;
            }

            if (options.pixelRatio !== undefined) {
                s.setPixelRatio(options.pixelRatio);
            }

            if (options.frameRate !== undefined) {
                s.frameRate = options.frameRate;
            }

            if (options.fixedStep !== undefined) {
                s.fixedStep = options.fixedStep;
            }

            for (const plugin of options.plugins ?? []) {
                s.use(plugin);
            }
        });
    },
    pause: (): Sketch => current().pause(),
    resume: (): Sketch => current().resume(),
    redraw: (): Sketch => current().redraw(),
    /** Caps the frame rate (`null`: the display rate); without argument, gives the cap. */
    frameRate(rate?: number | null): number | null {
        if (rate !== undefined) {
            current().frameRate = rate;
        }

        return current().frameRate;
    },
    isKeyDown: (key: string): boolean => current().input.isDown(key),
    justPressed: (key: string): boolean => current().input.justPressed(key),
    justReleased: (key: string): boolean => current().input.justReleased(key),
    keyLabel: (code: string): string => current().input.keyLabel(code),
    use(plugin: Plugin): void {
        withSketch(s => s.use(plugin));
    },
};

for (const [name, value] of Object.entries(controls)) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true, enumerable: true });
}

// ── default sketch ───────────────────────────────────────────────────────

const EVENTS: [string, keyof InputEventMap][] = [
    ["keyDown", "keydown"],
    ["keyUp", "keyup"],
    ["pointerDown", "pointerdown"],
    ["pointerUp", "pointerup"],
    ["pointerMove", "pointermove"],
    ["click", "click"],
    ["dragStart", "dragstart"],
    ["drag", "drag"],
    ["dragEnd", "dragend"],
    ["wheel", "wheel"],
    ["swipe", "swipe"],
];

function start(): void {
    if (sketch || !(hook("setup") || hook("update") || hook("draw"))) {
        return;
    }

    // a callback is given only when the page defines it: the sketch behaves differently without
    // update (input edges reach draw) and only blocks the wheel when someone listens to it
    const options: SketchOptions = {
        setup: () => call("setup") as void | Promise<void>,
    };

    if (hook("update")) {
        options.update = (dt: number): void => {
            call("update", dt);
        };
    }

    if (hook("draw")) {
        options.draw = (_g: Graphics, alpha: number, camera: Camera): void => {
            call("draw", alpha, camera);
        };
    }

    if (hook("drawCameraHud")) {
        options.drawCameraHud = (_g: Graphics, camera: Camera): void => {
            call("drawCameraHud", camera);
        };
    }

    if (hook("drawHud")) {
        options.drawHud = (): void => {
            call("drawHud");
        };
    }

    if (hook("resize")) {
        options.resize = (w: number, h: number): void => {
            call("resize", w, h);
        };
    }

    if (hook("resizeEnd")) {
        options.resizeEnd = (w: number, h: number): void => {
            call("resizeEnd", w, h);
        };
    }

    sketch = createSketch({ ...options, autoStart: false });

    for (const [name, event] of EVENTS) {
        if (hook(name)) {
            sketch.input.on(event, e => call(name, e));
        }
    }

    const queued = pending;
    pending = [];

    for (const fn of queued) {
        fn();
    }

    void sketch.start();
}

if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start, { once: true });
    } else {
        setTimeout(start);
    }
}

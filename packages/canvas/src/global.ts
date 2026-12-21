/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import * as assets from "./assets/index";
import { captureOf, type SaveOptions } from "./capture/capture";
import { withExtension } from "./capture/download";
import * as captureModule from "./capture/index";
import type { RecordOptions } from "./capture/recorder";
import * as characterModule from "./character/index";
import * as controlsModule from "./controls/index";
import * as filtersModule from "./filters/index";
/**
 * Global mode (p5-like), for a classic `<script>` (IIFE build) or `import '@noxfly/canvas/global'`.
 *
 * - Every export of the library becomes a global (`Vec2`, `Color`, `random`, `createSketch`…),
 *   `@noxfly/canvas/world` (`createWorld`, `Transform`…) `@noxfly/canvas/assets` (`loadAssets`…) `@noxfly/canvas/tilemap` (`Tilemap`…), `@noxfly/canvas/scene` (`createScene`…)
 *   `@noxfly/canvas/controls` (`actionMap`…), `@noxfly/canvas/physics` (`createPhysics`), `@noxfly/canvas/text`
 *   (`textBlock`, `textTemplate`…), `@noxfly/canvas/pathfinding` (`NavGrid`, `findPath`…), `@noxfly/canvas/steering`
 *   (`Crowd`, `seek`, `flock`…), `@noxfly/canvas/capture` (`capture`, `download`…), `@noxfly/canvas/character`
 *   (`createCharacter`, `Character`), `@noxfly/canvas/filters` (`grayscale`, `dropShadow`…; `blurFilter` and
 *   `pixelateFilter` for `blur` and `pixelate`) and `@noxfly/canvas/vehicle` (`createVehicle`, `createCar`…) included.
 * - When the page defines `setup`, `update` or `draw` as globals, a default sketch is created once
 *   the document is parsed: it fills the window, and `createCanvas()` in `setup` resizes it.
 * - The drawing methods of its `Graphics` are globals (`fill`, `circle`, `push`…), and so are live
 *   values (`width`, `mouseX`, `frameCount`…) and controls (`pause`, `frameRate`, `isKeyDown`, `keyAxis`…).
 * - The other hooks are looked up by name: `drawHud`, `drawCameraHud`, `loading(g, sketch, done)` (a loading
 *   screen: `window.loading = loadingScreen(assets)`), `resize`, `resizeEnd`, then
 *   the events `keyDown`, `keyUp`, `pointerDown`, `pointerUp`, `pointerMove`, `click`, `dragStart`,
 *   `drag`, `dragEnd`, `wheel`, `swipe`, `pinch`. An event hook may be defined at any time (in `setup` too);
 *   `wheel` must exist once `setup` has finished: the page scroll is blocked over the canvas only
 *   when it does.
 */
import * as lib from "./index";
import * as particlesModule from "./particles/index";
import * as pathfindingModule from "./pathfinding/index";
import * as physicsModule from "./physics/index";
import { Canvas2dRenderer } from "./render/canvas2d-renderer";
import { Graphics } from "./render/graphics";
import type { PaintValue } from "./render/paint";
import * as scene from "./scene/index";
import type { Camera } from "./sketch/camera";
import type { InputEventMap, InputOptions } from "./sketch/input";
import type { Plugin } from "./sketch/plugin";
import type { WorldOrigin } from "./sketch/sketch";
import { createSketch, type Sketch, type SketchOptions } from "./sketch/sketch";
import type { SurfaceSize } from "./sketch/surface";
import * as steeringModule from "./steering/index";
import * as text from "./text/index";
import * as tilemap from "./tilemap/index";
import * as tweenModule from "./tween/index";
import * as vehicleModule from "./vehicle/index";
import * as world from "./world/index";

/** Settings of the default sketch that `createCanvas` can change. */
export interface GlobalCanvasOptions {
    /** Element (or CSS selector) the canvas moves into; without a size, it fills it. Default `document.body`. */
    container?: HTMLElement | string;
    /** As `background(...)` takes it: `"#123"`, `30`, `[30, 30, 40]`; `null` clears to transparent. */
    background?: PaintValue | null;
    yUp?: boolean;
    origin?: WorldOrigin;
    pixelRatio?: number | "auto";
    frameRate?: number | null;
    fixedStep?: number | null;
    /** Settings of `input` (see `Input.configure`). */
    input?: InputOptions;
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

/** The filters whose names the window or the effects of WebGL already have. */
const FILTER_NAMES: Readonly<Record<string, string>> = { blur: "blurFilter", pixelate: "pixelateFilter" };

for (const [name, value] of [
    ...Object.entries(lib),
    ...Object.entries(world),
    ...Object.entries(assets),
    ...Object.entries(tilemap),
    ...Object.entries(scene),
    ...Object.entries(controlsModule),
    ...Object.entries(physicsModule),
    ...Object.entries(particlesModule),
    ...Object.entries(text),
    ...Object.entries(pathfindingModule),
    ...Object.entries(tweenModule),
    ...Object.entries(steeringModule),
    ...Object.entries(captureModule),
    ...Object.entries(characterModule),
    // blur() of the window blurs the window, and the effects of WebGL have a pixelate(): renamed
    ...Object.entries(filtersModule).map(([name, value]: [string, unknown]): [string, unknown] => [
        FILTER_NAMES[name] ?? name,
        value,
    ]),
    ...Object.entries(vehicleModule),
]) {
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
    context: () => (sketch?.renderer instanceof Canvas2dRenderer ? sketch.renderer.context : null),
    renderer: () => sketch?.renderer ?? null,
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

/** `"fill"` without width and height, or a size; throws a RangeError when only one is given or one is invalid. */
function canvasSize(width: number | null | undefined, height: number | null | undefined): SurfaceSize {
    const noWidth = width === null || width === undefined;
    const noHeight = height === null || height === undefined;

    if (noWidth && noHeight) {
        return "fill";
    }

    if (noWidth || noHeight) {
        throw new RangeError(
            `createCanvas: give both the width and the height, or neither to fill the page (got ${width} × ${height})`,
        );
    }

    if (!(Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0)) {
        throw new RangeError(`createCanvas: the size must be positive and finite, got ${width} × ${height}`);
    }

    return { width, height };
}

const controls = {
    /**
     * Sizes the canvas in CSS pixels and changes the settings of the default sketch. Without width
     * and height (`createCanvas()`, or `null` for both), the canvas fills the page, or its
     * `container`. Throws a RangeError when only one of them is given, or when one is not a positive
     * finite number. Call it in `setup`, or before.
     */
    createCanvas(width?: number | null, height?: number | null, options: GlobalCanvasOptions = {}): void {
        const size = canvasSize(width, height);

        withSketch(s => {
            if (options.container !== undefined) {
                s.setContainer(options.container);
            }

            s.setSize(size);

            if (options.input !== undefined) {
                s.input.configure(options.input);
            }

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
    /** -1, 0 or 1 from two keys: `keyAxis("KeyA", "KeyD")` (see `input.axis`). */
    keyAxis: (negative: string, positive: string): number => current().input.axis(negative, positive),
    justPressed: (key: string): boolean => current().input.justPressed(key),
    justReleased: (key: string): boolean => current().input.justReleased(key),
    keyLabel: (code: string): string => current().input.keyLabel(code),
    use(plugin: Plugin): void {
        withSketch(s => s.use(plugin));
    },
    /** Downloads a picture of the next frame: `.png` unless `name` ends with `.jpg` or `.webp` (see `capture().save`). */
    saveCanvas: (name = "canvas", options?: SaveOptions): Promise<void> =>
        captureOf(current()).save(withExtension(name, "png"), options),
    /** Downloads the frame as it is now, as an SVG document. */
    saveSvg: (name = "canvas"): Promise<void> => captureOf(current()).save(withExtension(name, "svg")),
    /** Records `seconds` of the sketch as an animated GIF, frame by frame, then downloads it (see `capture().record`). */
    saveGif: (name = "canvas", seconds = 3, options: RecordOptions = {}): Promise<void> =>
        captureOf(current())
            .record({ ...options, format: "gif", seconds })
            .save(withExtension(name, "gif")),
    /** Records `frames` frames of the sketch as PNG files, frame by frame, then downloads them in a zip. */
    saveFrames: (name = "frames", frames = 60, options: RecordOptions = {}): Promise<void> =>
        captureOf(current())
            .record({ ...options, format: "frames", frames })
            .save(withExtension(name, "zip")),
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
    ["pinch", "pinch"],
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

    if (hook("loading")) {
        options.loading = (g: Graphics, sketch: Sketch, done: boolean): boolean | undefined =>
            call("loading", g, sketch, done) as boolean | undefined;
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

    const created = createSketch({ ...options, autoStart: false });
    sketch = created;
    const listened = new Set<string>();

    // the listeners look the hook up at each event: it may be defined later (in setup…), but a wheel
    // listener blocks the page scroll, so the wheel is listened to only once the page defines it
    const listen = (): void => {
        for (const [name, event] of EVENTS) {
            if (listened.has(name) || (event === "wheel" && !hook(name))) {
                continue;
            }

            listened.add(name);
            created.input.on(event, e => call(name, e));
        }
    };

    listen();
    void created.ready.then(listen);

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

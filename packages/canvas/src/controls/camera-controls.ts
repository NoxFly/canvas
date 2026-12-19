/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Camera } from "../sketch/camera";
import type { Input, SketchDragEvent, SketchPinchEvent, SketchPointerEvent, SketchWheelEvent } from "../sketch/input";
import type { Plugin } from "../sketch/plugin";
import type { Sketch } from "../sketch/sketch";

/** Drag to move the view. */
export interface PanOptions {
    enabled?: boolean;
    /** Mouse buttons that pan, when not claimed by another plugin. Default `[0, 1, 2]` (the right one rotates with `rotate`). */
    buttons?: readonly number[];
    /** Time constant in seconds of the glide after release; 0 stops at once. Default 0.15. */
    inertia?: number;
}

/** Wheel and pinch zoom, around the pointer. */
export interface ZoomOptions {
    enabled?: boolean;
    /** Default 0.1. */
    min?: number;
    /** Default 10. */
    max?: number;
    /** Wheel sensitivity factor. Default 1. */
    speed?: number;
    /** Time constant in seconds of the wheel zoom; 0 zooms at once. Default 0.08. */
    smooth?: number;
}

/** Right drag and two-finger turn. */
export interface RotateOptions {
    enabled?: boolean;
    /** Mouse button that rotates. Default 2 (right). */
    button?: number;
    /** Radians per CSS pixel of horizontal drag. Default 0.01. */
    speed?: number;
}

/** Arrows pan, `+` and `-` zoom (by character). */
export interface KeysOptions {
    enabled?: boolean;
    /** Screen pixels per second. Default 600. */
    panSpeed?: number;
    /** Zoom factor per second is `e^zoomSpeed`. Default 1.5. */
    zoomSpeed?: number;
}

/** Settings of {@link cameraControls}. */
export interface CameraControlsOptions {
    /** Plugin name, unique within a sketch. Default `"cameraControls"`. */
    name?: string;
    /** Default on. */
    pan?: boolean | PanOptions;
    /** Default on. */
    zoom?: boolean | ZoomOptions;
    /** Default off. */
    rotate?: boolean | RotateOptions;
    /** Default off. */
    keys?: boolean | KeysOptions;
    /** Cameras moved; `null` (default): the camera under the pointer, whichever it is. */
    cameras?: readonly Camera[] | null;
}

/** What one camera is doing. */
interface CameraState {
    /** Wheel zoom on its way to `targetZoom`, around the screen point `anchorX`, `anchorY`. */
    zooming: boolean;
    targetZoom: number;
    anchorX: number;
    anchorY: number;
    /** Zoom as left by the last step: changed by someone else, the wheel zoom stops. */
    lastZoom: number;
    /** Glide after a pan, world units per second. */
    vx: number;
    vy: number;
    /** Position as left by the last glide step: moved back by the bounds, the glide stops on that axis. */
    lastX: number;
    lastY: number;
}

interface Gesture {
    readonly kind: "pan" | "rotate";
    readonly camera: Camera;
    /** Rotation pivot, screen. */
    readonly x: number;
    readonly y: number;
    /** Camera positions of the last moves, for the glide: time (ms), x, y. */
    readonly samples: number[];
}

/** Wheel pixels → zoom exponent. A trackpad pinch comes as a wheel with Ctrl, with smaller deltas. */
const WHEEL_RATE = 0.002;
const PINCH_WHEEL_RATE = 0.01;
/** The glide uses the moves of the last 100 ms, none when the pointer stood still for 60 ms. */
const SAMPLE_SPAN = 100;
const STILL = 60;
/** Shortest time the glide speed is measured on: two events too close in time would make a jump. */
const MIN_SPAN = 16;
/** Glide speed under which it stops, screen pixels per second. */
const STOP_SPEED = 4;

function settings<T extends object>(value: boolean | T | undefined, on: boolean, defaults: Required<T>): Required<T> {
    if (typeof value === "object") {
        return { ...defaults, enabled: true, ...value };
    }

    return { ...defaults, enabled: value ?? on };
}

/**
 * Pan, zoom and rotation of the cameras with the mouse, the fingers and the keys, with nothing to code:
 * the 2D `MapControls` of Three.js. A plugin of the sketch.
 *
 * - Drag pans (inertia on release); a pan stops `camera.follow`.
 * - The wheel and a pinch zoom around the pointer: the world point under it stays there.
 * - With `rotate`, a right drag and a two-finger turn rotate the view.
 * - With `keys`, the arrows pan, `+` and `-` zoom.
 *
 * A pointer claimed by another plugin (`input.claim`) never pans: `interaction` claims the entity
 * pressed, `selection` the left button, so the view moves with the empty space or the other buttons.
 * `camera.bounds` still applies.
 *
 * ```js
 * createSketch({ plugins: [cameraControls({ zoom: { min: 0.5, max: 4 } })] });
 * ```
 */
export class CameraControls implements Plugin {
    public readonly name: string;
    /** Live settings: `controls.pan.enabled = false`. */
    public readonly pan: Required<PanOptions>;
    public readonly zoom: Required<ZoomOptions>;
    public readonly rotate: Required<RotateOptions>;
    public readonly keys: Required<KeysOptions>;
    /** Cameras moved; `null`: the camera under the pointer. */
    public cameras: readonly Camera[] | null;
    #enabled = true;
    #sketch: Sketch | null = null;
    readonly #states = new Map<Camera, CameraState>();
    /** Button pressed, by pointer id. */
    readonly #buttons = new Map<number, number>();
    readonly #gestures = new Map<number, Gesture>();
    /** Pointers of the pinch under way. */
    #pinching: readonly number[] = [];

    public constructor(options: CameraControlsOptions = {}) {
        this.name = options.name ?? "cameraControls";
        this.pan = settings<PanOptions>(options.pan, true, { enabled: true, buttons: [0, 1, 2], inertia: 0.15 });
        this.zoom = settings<ZoomOptions>(options.zoom, true, {
            enabled: true,
            min: 0.1,
            max: 10,
            speed: 1,
            smooth: 0.08,
        });
        this.rotate = settings<RotateOptions>(options.rotate, false, { enabled: true, button: 2, speed: 0.01 });
        this.keys = settings<KeysOptions>(options.keys, false, { enabled: true, panSpeed: 600, zoomSpeed: 1.5 });
        this.cameras = options.cameras ?? null;
    }

    /** `false` stops every control, and the glides and zooms under way. */
    public get enabled(): boolean {
        return this.#enabled;
    }

    public set enabled(enabled: boolean) {
        this.#enabled = enabled;

        if (!enabled) {
            this.stop();
        }
    }

    /** Stops the drags, glides and wheel zooms under way. */
    public stop(): this {
        this.#gestures.clear();
        this.#states.clear();
        return this;
    }

    // ── plugin ───────────────────────────────────────────────────────────

    /** @internal */
    public install(sketch: Sketch): () => void {
        this.#sketch = sketch;
        const input = sketch.input;
        const offs = [
            input.on("pointerdown", this.#onDown),
            input.on("pointerup", this.#onUp),
            input.on("dragstart", this.#onDragStart),
            input.on("drag", this.#onDrag),
            input.on("dragend", this.#onDragEnd),
            input.on("pinch", this.#onPinch),
        ];

        // a wheel listener blocks the page scroll: only when the wheel zooms
        if (this.zoom.enabled) {
            offs.push(input.on("wheel", this.#onWheel));
        }

        return (): void => {
            for (const off of offs) {
                off();
            }

            this.stop();
            this.#sketch = null;
        };
    }

    /** @internal */
    public beforeUpdate(dt: number, sketch: Sketch): void {
        if (!this.#enabled) {
            return;
        }

        if (this.keys.enabled) {
            this.#readKeys(dt, sketch.input);
        }

        for (const [camera, state] of this.#states) {
            this.#glide(camera, state, dt);
            this.#smoothZoom(camera, state, dt);
            const idle = !state.zooming && state.vx === 0 && state.vy === 0;

            if (idle) {
                this.#states.delete(camera);
            }
        }
    }

    // ── moves ────────────────────────────────────────────────────────────

    /** Moves the camera so that the world point under screen (fromX, fromY) comes under (toX, toY). */
    #panBy(camera: Camera, fromX: number, fromY: number, toX: number, toY: number): void {
        const from = camera.screenToWorld(fromX, fromY);
        const fx = from.x;
        const fy = from.y;
        const to = camera.screenToWorld(toX, toY, from);
        camera.position.add(fx - to.x, fy - to.y);
    }

    /** Zoom and turn around a screen point, which keeps its world point. */
    #transformAround(camera: Camera, zoom: number, turn: number, x: number, y: number): void {
        const before = camera.screenToWorld(x, y);
        const bx = before.x;
        const by = before.y;
        camera.zoom = zoom;
        camera.rotation += turn;
        const after = camera.screenToWorld(x, y, before);
        camera.position.add(bx - after.x, by - after.y);
    }

    #clampZoom(zoom: number): number {
        return Math.min(Math.max(zoom, this.zoom.min), this.zoom.max);
    }

    /** Camera turn that makes the scene turn by `screenTurn` (anticlockwise on screen). */
    #turn(screenTurn: number): number {
        const yUp = this.#sketch?.yUp ?? true;
        const turn = yUp ? -screenTurn : screenTurn;
        return turn;
    }

    #state(camera: Camera): CameraState {
        let state = this.#states.get(camera);

        if (!state) {
            state = {
                zooming: false,
                targetZoom: camera.zoom,
                anchorX: 0,
                anchorY: 0,
                lastZoom: camera.zoom,
                vx: 0,
                vy: 0,
                lastX: camera.x,
                lastY: camera.y,
            };
            this.#states.set(camera, state);
        }

        return state;
    }

    /** The camera moved, if it is one of {@link cameras}. */
    #accept(camera: Camera): Camera | null {
        const accepted = !this.cameras || this.cameras.includes(camera) ? camera : null;
        return accepted;
    }

    /** Stops the glide of a camera the user grabs again. */
    #hold(camera: Camera): void {
        const state = this.#states.get(camera);

        if (state) {
            state.vx = 0;
            state.vy = 0;
        }
    }

    #glide(camera: Camera, state: CameraState, dt: number): void {
        if (state.vx === 0 && state.vy === 0) {
            return;
        }

        // moved back since the last step (bounds, or someone else): the glide stops on that axis
        if (Math.abs(camera.x - state.lastX) > 1e-9) {
            state.vx = 0;
        }

        if (Math.abs(camera.y - state.lastY) > 1e-9) {
            state.vy = 0;
        }

        camera.position.add(state.vx * dt, state.vy * dt);
        const decay = this.pan.inertia > 0 ? Math.exp(-dt / this.pan.inertia) : 0;
        state.vx *= decay;
        state.vy *= decay;
        const screenSpeed = Math.hypot(state.vx, state.vy) * camera.zoom;

        if (screenSpeed < STOP_SPEED) {
            state.vx = 0;
            state.vy = 0;
        }

        state.lastX = camera.x;
        state.lastY = camera.y;
    }

    #smoothZoom(camera: Camera, state: CameraState, dt: number): void {
        if (!state.zooming) {
            return;
        }

        // zoomed by someone else (zoomTo, fit…): theirs wins
        if (camera.zoom !== state.lastZoom) {
            state.zooming = false;
            return;
        }

        // eased in log space: each step covers the same share of the remaining zoom ratio
        const k = 1 - Math.exp(-dt / this.zoom.smooth);
        const ratio = state.targetZoom / camera.zoom;
        let zoom = camera.zoom * ratio ** k;

        if (Math.abs(Math.log(state.targetZoom / zoom)) < 1e-3) {
            zoom = state.targetZoom;
            state.zooming = false;
        }

        this.#transformAround(camera, zoom, 0, state.anchorX, state.anchorY);
        state.lastZoom = camera.zoom;
        state.lastX = camera.x;
        state.lastY = camera.y;
    }

    /** Zooms by `factor` around a screen point: at once, or eased by `zoom.smooth`. */
    #zoomBy(camera: Camera, factor: number, x: number, y: number, smooth: boolean): void {
        const state = this.#states.get(camera);
        const from = state?.zooming ? state.targetZoom : camera.zoom;
        const target = this.#clampZoom(from * factor);

        if (!smooth || this.zoom.smooth <= 0) {
            this.#transformAround(camera, target, 0, x, y);

            if (state) {
                state.zooming = false;
                state.lastX = camera.x;
                state.lastY = camera.y;
            }

            return;
        }

        const next = this.#state(camera);
        next.zooming = true;
        next.targetZoom = target;
        next.anchorX = x;
        next.anchorY = y;
        next.lastZoom = camera.zoom;
        next.lastX = camera.x;
        next.lastY = camera.y;
    }

    #readKeys(dt: number, input: Input): void {
        const pan = input.axis("ArrowLeft", "ArrowRight");
        const lift = input.axis("ArrowDown", "ArrowUp");
        const zoomIn = input.isDown("+") || input.isDown("=") || input.isDown("NumpadAdd");
        const zoomOut = input.isDown("-") || input.isDown("NumpadSubtract");
        const zoom = Number(zoomIn) - Number(zoomOut);

        if (pan === 0 && lift === 0 && zoom === 0) {
            return;
        }

        const camera = this.#accept(input.pointer.camera) ?? this.cameras?.[0] ?? this.#sketch?.camera;

        if (!camera) {
            return;
        }

        const view = camera.screenViewport();
        const cx = view.x + view.width / 2;
        const cy = view.y + view.height / 2;

        if (pan !== 0 || lift !== 0) {
            const step = this.keys.panSpeed * dt;
            const toX = cx - pan * step;
            const toY = cy + lift * step;
            camera.follow(null);
            this.#hold(camera);
            this.#panBy(camera, cx, cy, toX, toY);
        }

        if (zoom !== 0) {
            const factor = Math.exp(zoom * this.keys.zoomSpeed * dt);
            this.#zoomBy(camera, factor, cx, cy, false);
        }
    }

    // ── pointer ──────────────────────────────────────────────────────────

    readonly #onDown = (e: SketchPointerEvent): void => {
        this.#buttons.set(e.pointerId, e.button);
    };

    readonly #onUp = (e: SketchPointerEvent): void => {
        this.#buttons.delete(e.pointerId);
    };

    readonly #onDragStart = (e: SketchDragEvent): void => {
        const input = this.#sketch?.input;
        const camera = this.#accept(e.camera);

        if (!this.#enabled || !input || !camera || input.owner(e.pointerId) !== null) {
            return;
        }

        const button = this.#buttons.get(e.pointerId) ?? 0;
        const mouse = e.pointerType === "mouse";
        let kind: Gesture["kind"] | null = null;

        if (this.rotate.enabled && mouse && button === this.rotate.button) {
            kind = "rotate";
        } else if (this.pan.enabled && (!mouse || this.pan.buttons.includes(button))) {
            kind = "pan";
            camera.follow(null);
        }

        if (kind) {
            this.#hold(camera);
            this.#gestures.set(e.pointerId, { kind, camera, x: e.startX, y: e.startY, samples: [] });
            // the move that crossed the drag threshold counts too
            this.#onDrag(e);
        }
    };

    readonly #onDrag = (e: SketchDragEvent): void => {
        const gesture = this.#gestures.get(e.pointerId);
        const owner = this.#sketch?.input.owner(e.pointerId) ?? null;

        // a pinched finger moves the view through the pinch; its drag goes on once the other one is lifted
        if (!gesture || this.#pinching.includes(e.pointerId)) {
            return;
        }

        // claimed since: the pointer is someone else's now
        if (owner !== null) {
            this.#gestures.delete(e.pointerId);
            return;
        }

        const camera = gesture.camera;

        if (gesture.kind === "rotate") {
            const turn = this.#turn(-e.dx * this.rotate.speed);
            this.#transformAround(camera, camera.zoom, turn, gesture.x, gesture.y);
            return;
        }

        const fromX = e.x - e.dx;
        const fromY = e.y - e.dy;
        this.#panBy(camera, fromX, fromY, e.x, e.y);
        const time = e.original.timeStamp;
        const samples = gesture.samples;
        samples.push(time, camera.x, camera.y);

        while (samples.length > 6 && time - (samples[0] as number) > SAMPLE_SPAN) {
            samples.splice(0, 3);
        }
    };

    readonly #onDragEnd = (e: SketchDragEvent): void => {
        const gesture = this.#gestures.get(e.pointerId);
        this.#gestures.delete(e.pointerId);

        if (gesture?.kind !== "pan" || this.pan.inertia <= 0) {
            return;
        }

        const samples = gesture.samples;
        const count = samples.length / 3;
        const last = (count - 1) * 3;
        const release = e.original.timeStamp;
        const elapsed = Math.max(release - (samples[0] ?? 0), MIN_SPAN) / 1000;
        const still = release - (samples[last] ?? 0) > STILL;

        if (count < 2 || still) {
            return;
        }

        const state = this.#state(gesture.camera);
        state.vx = ((samples[last + 1] ?? 0) - (samples[1] ?? 0)) / elapsed;
        state.vy = ((samples[last + 2] ?? 0) - (samples[2] ?? 0)) / elapsed;
        state.lastX = gesture.camera.x;
        state.lastY = gesture.camera.y;
    };

    readonly #onWheel = (e: SketchWheelEvent): void => {
        const camera = this.#accept(e.camera);

        if (!this.#enabled || !this.zoom.enabled || !camera || e.deltaY === 0) {
            return;
        }

        const rate = e.original.ctrlKey ? PINCH_WHEEL_RATE : WHEEL_RATE;
        const factor = Math.exp(-e.deltaY * rate * this.zoom.speed);
        this.#zoomBy(camera, factor, e.x, e.y, true);
    };

    readonly #onPinch = (e: SketchPinchEvent): void => {
        if (e.phase === "end") {
            this.#pinching = [];
            return;
        }

        const camera = this.#accept(e.camera);

        if (!this.#enabled || !camera) {
            return;
        }

        if (e.phase === "start") {
            this.#pinching = e.pointerIds;
            this.#hold(camera);

            // the pinch moves the view too: the glide of a finger left alone measures what follows only
            for (const id of e.pointerIds) {
                const gesture = this.#gestures.get(id);

                if (gesture) {
                    gesture.samples.length = 0;
                }
            }

            return;
        }

        const fromX = e.x - e.dx;
        const fromY = e.y - e.dy;
        const zoom = this.zoom.enabled ? this.#clampZoom(camera.zoom * e.scale) : camera.zoom;
        const turn = this.rotate.enabled ? this.#turn(e.rotation) : 0;
        const state = this.#states.get(camera);

        if (state) {
            state.zooming = false;
        }

        this.#transformAround(camera, zoom, turn, fromX, fromY);

        if (this.pan.enabled) {
            camera.follow(null);
            this.#panBy(camera, fromX, fromY, e.x, e.y);
        }
    };
}

/**
 * Pan, zoom and rotation of the cameras with nothing to code (see {@link CameraControls}).
 *
 * ```js
 * const controls = cameraControls({ rotate: true });
 * createSketch({ plugins: [controls] });
 * ```
 */
export function cameraControls(options: CameraControlsOptions = {}): CameraControls {
    return new CameraControls(options);
}

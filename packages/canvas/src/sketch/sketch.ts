/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Mat3 } from "../core/geometry/mat3";
import { Rect } from "../core/geometry/rect";
import type { Vec2 } from "../core/geometry/vec2";
import { Graphics } from "../render/graphics";
import { type PaintValue, paintArgs } from "../render/paint";
import type { Renderer, RendererFactory } from "../render/renderer";
import { collectShaders } from "../render/shader";
import { Camera, type CameraAnchor, type CameraOptions } from "./camera";
import { applyErrorPolicy, type ErrorOutcome, type ErrorPolicy } from "./error-policy";
import { Input, type InputOptions } from "./input";
import { domPlatform, type Platform } from "./platform";
import type { Plugin } from "./plugin";
import { Simulation, type SimulationOption } from "./simulation";
import { Surface, type SurfaceSize } from "./surface";
import { Ticker, type TickerClient } from "./ticker";

/** The user callback that threw. */
export type SketchPhase = "setup" | "update" | "draw" | "drawCameraHud" | "drawHud" | "resize" | "input" | "plugin";

/** Where the world origin (the camera position) sits in each viewport. */
export type WorldOrigin = CameraAnchor;

/** Settings and callbacks of {@link createSketch}. */
export interface SketchOptions {
    /** Element (or CSS selector) the canvas is appended to. Default `document.body`. */
    container?: HTMLElement | string;
    /** Existing canvas to draw on, instead of creating one. */
    canvas?: HTMLCanvasElement;
    /**
     * Where the sketch lives: its canvas, sizes, events, gamepads and cursor. Default `domPlatform({ container,
     * canvas })`, the page; `container` and `canvas` are unused when it is given. The sketch destroys it.
     */
    platform?: Platform;
    /** `'fill'` (default) follows the container; or a fixed size in CSS pixels. */
    size?: SurfaceSize;
    /** Default `'auto'` (`devicePixelRatio`, followed when it changes). */
    pixelRatio?: number | "auto";
    /** What draws on the canvas: `canvas2d()`, or `webgl()` from `@noxfly/canvas/webgl`. Default: see `setDefaultRenderer()`. */
    renderer?: RendererFactory;
    /** World Y axis pointing up. Default `true`. */
    yUp?: boolean;
    /** Default `'center'`. */
    origin?: WorldOrigin;
    /**
     * Painted before each frame, as `background(...)` takes it (`"#123"`, `30`, `[30, 30, 40]`); `null`
     * (default) clears to transparent.
     */
    background?: PaintValue | null;
    /** Settings of the main camera. */
    camera?: CameraOptions;
    /** Settings of `sketch.input`. */
    input?: InputOptions;
    /** Plugins added right away, in order (see `use`). */
    plugins?: readonly Plugin[];
    /**
     * Loop shared with other sketches (see `createTicker`). Without it the sketch gets its own,
     * set by `fixedStep`, `maxFrameTime`, `frameRate` and `autoPause`.
     */
    ticker?: Ticker;
    /** Simulation step in seconds, `null` for one variable step per frame. Default 1/60. */
    fixedStep?: number | null;
    /** Longest frame time taken into account, in seconds. Default 0.25. */
    maxFrameTime?: number;
    /** Render cap in frames per second, `null` for the display rate. Default `null`. */
    frameRate?: number | null;
    /** Pauses while the page is hidden, then resumes without a time jump. Default `true`. */
    autoPause?: boolean;
    /** Runs `setup` then the loop right away. Default `true`; otherwise call `start()`. */
    autoStart?: boolean;
    /** Default `'stop'`. */
    onError?: ErrorPolicy<SketchPhase>;
    /**
     * Runs the simulation of the World of `plugins` in a worker: the file that exports `simulation({ setup, update })`
     * of `@noxfly/canvas/worker` (`"./sim.js"`, resolved against the page), a factory of its worker, or settings. The
     * World of the page becomes a copy drawn one step behind; `sketch.simulation` sends and receives messages. The
     * sketch starts once the simulation is ready.
     */
    simulation?: SimulationOption;

    /** Once, before the first frame; the loop waits for a returned promise (assets loading). */
    setup?(sketch: Sketch): void | Promise<void>;
    /**
     * Screen drawing (CSS pixels, Y down) while an asynchronous `setup` is pending: a loading screen. It is called
     * at each frame with `done` false, then, once `setup` has finished, over the running sketch with `done` true
     * until it returns `false` (a fade out). A `setup` that is not asynchronous never calls it.
     */
    loading?(g: Graphics, sketch: Sketch, done: boolean): boolean | undefined;
    /** Simulation step: `dt` is `fixedStep` (seconds), or the frame time in variable-step mode. */
    update?(dt: number, sketch: Sketch): void;
    /** World drawing, once per camera, clipped to its viewport; `alpha` in [0, 1] interpolates between steps. */
    draw?(g: Graphics, alpha: number, camera: Camera, sketch: Sketch): void;
    /** Screen drawing of each camera: CSS pixels from the top-left of its viewport, clipped to it. */
    drawCameraHud?(g: Graphics, camera: Camera, sketch: Sketch): void;
    /** Screen drawing over everything (CSS pixels, Y down). */
    drawHud?(g: Graphics, sketch: Sketch): void;
    /** After the canvas size changed (CSS pixels): on every change, while the window is dragged. */
    resize?(width: number, height: number, sketch: Sketch): void;
    /** Once the size has stopped changing for `resizeEndDelay`: the place for heavy work (regenerating a map). */
    resizeEnd?(width: number, height: number, sketch: Sketch): void;
    /** Quiet time before `resizeEnd`, in ms. Default 150. */
    resizeEndDelay?: number;
}

/**
 * A canvas with its own surface, drawing state, cameras and input: several sketches can live
 * on the same page, each with its own loop or sharing one (`ticker`). Created by {@link createSketch}.
 */
export class Sketch {
    public readonly canvas: HTMLCanvasElement;
    /** Where the sketch lives: the only way to the page (sizes, events, gamepads, cursor). */
    public readonly platform: Platform;
    public readonly graphics: Graphics;
    /** What draws on the canvas: its `kind` is `'2d'` or `'webgl'`. */
    public readonly renderer: Renderer;
    public readonly input: Input;
    public readonly ticker: Ticker;
    /** Resolves once `setup` has finished (or failed): the sketch then runs. */
    public readonly ready: Promise<void>;
    /** The simulation in a worker (option `simulation`), or `null`. */
    public readonly simulation: Simulation | null;

    readonly #options: SketchOptions;
    readonly #surface: Surface;
    readonly #ownsTicker: boolean;
    readonly #cameras: Camera[];
    readonly #matrix = new Mat3();
    readonly #view = new Mat3();
    readonly #viewport = new Rect();
    readonly #cleanup: (() => void)[] = [];
    readonly #logged = new Set<string>();
    readonly #client: TickerClient;
    readonly #plugins: { plugin: Plugin; uninstall: (() => void) | undefined }[] = [];
    #resolveReady!: () => void;

    #yUp: boolean;
    #origin: WorldOrigin;
    #background: PaintValue | null;
    #onError: ErrorPolicy<SketchPhase>;

    #started = false;
    #setupDone = false;
    #loadingRaf = 0;
    /** The loading screen is still drawn over the running sketch (it has not said it is finished). */
    #loadingOver = false;
    #active = false;
    #destroyed = false;
    #error: unknown = null;
    #frameCount = 0;
    /** Update time (ms) and steps since the last frame, then of the last frame. */
    #pendingUpdateTime = 0;
    #pendingSteps = 0;
    #updateTime = 0;
    #frameSteps = 0;
    #drawTime = 0;
    #resizeEndTimer: ReturnType<typeof setTimeout> | undefined;
    /** Those that wait for the next frame drawn: see {@link compiled}. */
    readonly #frameWaiters: (() => void)[] = [];
    /** A paused sketch waits for its programs to draw again: see `#redrawWhenCompiled`. */
    #waitingCompiles = false;

    public constructor(options: SketchOptions = {}) {
        this.#options = options;
        this.#yUp = options.yUp ?? true;
        this.#origin = options.origin ?? "center";
        this.#background = options.background ?? null;
        this.#onError = options.onError ?? "stop";

        const { container, canvas } = options;
        this.platform =
            options.platform
            ?? domPlatform({ ...(container === undefined ? {} : { container }), ...(canvas ? { canvas } : {}) });
        this.#surface = new Surface({
            platform: this.platform,
            size: options.size ?? "fill",
            pixelRatio: options.pixelRatio ?? "auto",
            ...(options.renderer ? { renderer: options.renderer } : {}),
        });
        this.canvas = this.#surface.canvas;
        this.renderer = this.#surface.renderer;
        this.graphics = new Graphics(this.renderer);
        // a WebGL2 canvas is empty after a lost context: a paused sketch has to draw once more
        this.renderer.onRestore = (): void => {
            this.redraw();
        };
        this.graphics.setViewport(this.#surface.width, this.#surface.height, this.#surface.pixelRatio);
        // the shaders follow the simulated time: they stop with the sketch, and an offline capture steps them
        this.renderer.setClock?.(this.#clock);

        this.#cameras = [this.#screen(new Camera(options.camera))];
        this.input = new Input(this, {
            ...options.input,
            onError: options.input?.onError ?? ((error: unknown): ErrorOutcome => this.#fail(error, "input")),
        });
        this.#cleanup.push(() => this.input.destroy());
        this.#cleanup.push(this.#surface.onResize(this.#onResize));

        this.#ownsTicker = !options.ticker;
        const fixedStep = options.fixedStep === undefined ? 1 / 60 : options.fixedStep;
        this.ticker =
            options.ticker
            ?? new Ticker({
                fixedStep,
                maxFrameTime: options.maxFrameTime ?? 0.25,
                frameRate: options.frameRate ?? null,
                autoPause: options.autoPause ?? true,
                autoStart: false,
            });
        this.#client = {
            beginFrame: (): boolean => this.#beginFrame(),
            step: (dt: number): boolean => this.#step(dt),
            render: (alpha: number): void => this.#renderFrame(alpha),
        };
        this.ticker.add(this.#client);
        this.#cleanup.push(this.platform.onVisibility((hidden: boolean): void => this.ticker.setHidden(hidden)));
        this.simulation = options.simulation === undefined ? null : new Simulation();

        for (const plugin of options.plugins ?? []) {
            this.use(plugin);
        }

        this.ready = new Promise(resolve => {
            this.#resolveReady = resolve;
        });

        if (options.autoStart ?? true) {
            void this.start();
        }
    }

    // ── state ────────────────────────────────────────────────────────────

    /** Width in CSS pixels. */
    public get width(): number {
        return this.#surface.width;
    }

    /** Height in CSS pixels. */
    public get height(): number {
        return this.#surface.height;
    }

    public get pixelRatio(): number {
        return this.#surface.pixelRatio;
    }

    /** Simulated time in seconds (of the ticker, shared or not). */
    public get time(): number {
        return this.ticker.time;
    }

    /** Number of frames this sketch rendered. */
    public get frameCount(): number {
        return this.#frameCount;
    }

    /** Number of update steps of the ticker. */
    public get stepCount(): number {
        return this.ticker.stepCount;
    }

    /** Real duration of the last frame, in seconds (capped at `maxFrameTime`). */
    public get deltaTime(): number {
        return this.ticker.deltaTime;
    }

    /** Frames per second of the ticker. */
    public get fps(): number {
        return this.ticker.fps;
    }

    /**
     * Time spent in the update steps that led to the last frame, in ms: the whole phase, plugins
     * included (`beforeUpdate`, `update`, `afterUpdate` of every step).
     */
    public get updateTime(): number {
        return this.#updateTime;
    }

    /** Number of update steps that led to the last frame. */
    public get frameSteps(): number {
        return this.#frameSteps;
    }

    /**
     * Duration of the last complete render, in ms: background, cameras, HUD, plugins included. Read
     * during a render, it is the one of the previous frame.
     */
    public get drawTime(): number {
        return this.#drawTime;
    }

    /**
     * Resolves once the sketch is {@link ready}, has drawn its first frame, and its renderer has no shader program
     * left compiling: the frames then show every shader paint and effect met so far as they should. With WebGL, the
     * programs compile without blocking the page when the browser can (`KHR_parallel_shader_compile`), and the frames
     * before go without what is not built yet (the guide of WebGL tells what each one shows); a loading screen can
     * wait for it. Otherwise it resolves with the first frame. Read it when needed: it waits for what compiles at
     * that moment. A sketch paused or stopped before its first frame does not wait for one.
     */
    public get compiled(): Promise<void> {
        return this.ready
            .then((): Promise<void> => this.#firstFrame())
            .then((): Promise<void> | undefined => this.renderer.whenCompiled?.());
    }

    /** False when paused, stopped by an error, destroyed, or before `setup` has finished. */
    public get running(): boolean {
        return this.#active && this.ticker.running;
    }

    /** The error that stopped the sketch, if any. */
    public get error(): unknown {
        return this.#error;
    }

    public get destroyed(): boolean {
        return this.#destroyed;
    }

    /** The main camera (the first one). */
    public get camera(): Camera {
        return this.#cameras[0] as Camera;
    }

    /** Cameras in drawing order. */
    public get cameras(): readonly Camera[] {
        return this.#cameras;
    }

    // ── settings ─────────────────────────────────────────────────────────

    /** Render cap of the ticker: shared by every sketch of a shared ticker. */
    public get frameRate(): number | null {
        return this.ticker.frameRate;
    }

    public set frameRate(rate: number | null) {
        this.ticker.frameRate = rate;
    }

    /** Simulation step of the ticker: shared by every sketch of a shared ticker. */
    public get fixedStep(): number | null {
        return this.ticker.fixedStep;
    }

    public set fixedStep(step: number | null) {
        this.ticker.fixedStep = step;
    }

    public get yUp(): boolean {
        return this.#yUp;
    }

    public set yUp(yUp: boolean) {
        this.#yUp = yUp;

        for (const camera of this.#cameras) {
            this.#screen(camera);
        }
    }

    public get origin(): WorldOrigin {
        return this.#origin;
    }

    public set origin(origin: WorldOrigin) {
        this.#origin = origin;

        for (const camera of this.#cameras) {
            this.#screen(camera);
        }
    }

    /** Painted before each frame (see `SketchOptions.background`); `null` clears to transparent. */
    public get background(): PaintValue | null {
        return this.#background;
    }

    public set background(background: PaintValue | null) {
        this.#background = background;
    }

    /** Element the canvas is in. */
    public get container(): HTMLElement {
        return this.#surface.container;
    }

    /**
     * Moves the canvas into another element (or the one a CSS selector matches); with the `'fill'`
     * size, the canvas then follows the size of that element.
     */
    public setContainer(container: HTMLElement | string): this {
        this.#surface.setContainer(container);
        return this;
    }

    /** CSS cursor over the canvas (`"pointer"`, `"grab"`…); `""` for the default one. */
    public get cursor(): string {
        return this.platform.cursor;
    }

    public set cursor(cursor: string) {
        this.platform.cursor = cursor;
    }

    /** `'fill'` or a fixed size in CSS pixels. */
    public setSize(size: SurfaceSize): this {
        this.#surface.setSize(size);
        return this;
    }

    public setPixelRatio(pixelRatio: number | "auto"): this {
        this.#surface.setPixelRatio(pixelRatio);
        return this;
    }

    /** What the pixel ratio was set to (option or `setPixelRatio`): a number, or `'auto'` (follows the device). */
    public get pixelRatioSetting(): number | "auto" {
        return this.#surface.pixelRatioSetting;
    }

    // ── cameras ──────────────────────────────────────────────────────────

    /** Adds a camera, drawn after the others: split screen, minimap, zoom… */
    public addCamera(camera: Camera | CameraOptions = {}): Camera {
        const added = camera instanceof Camera ? camera : new Camera(camera);
        this.#cameras.push(this.#screen(added));
        return added;
    }

    /** Removes a camera; the last one left stays. */
    public removeCamera(camera: Camera): this {
        const i = this.#cameras.indexOf(camera);

        if (i >= 0 && this.#cameras.length > 1) {
            this.#cameras.splice(i, 1);
        }

        return this;
    }

    /** Topmost camera whose viewport holds the canvas point (CSS pixels), or `null`. */
    public cameraAt(x: number, y: number): Camera | null {
        for (let i = this.#cameras.length - 1; i >= 0; i--) {
            const camera = this.#cameras[i] as Camera;

            if (camera.containsScreen(x, y)) {
                return camera;
            }
        }

        return null;
    }

    /** Canvas CSS pixels → world, through the camera under the point (or the main one). */
    public screenToWorld(x: number, y: number, out?: Vec2): Vec2 {
        const camera = this.cameraAt(x, y) ?? this.camera;
        return camera.screenToWorld(x, y, out);
    }

    // ── plugins ──────────────────────────────────────────────────────────

    /** Adds a plugin; throws if its name is taken or a dependency is missing. */
    public use(plugin: Plugin): this {
        if (this.plugin(plugin.name)) {
            throw new Error(`Sketch: the plugin "${plugin.name}" is already used`);
        }

        const missing = (plugin.dependsOn ?? []).filter(name => !this.plugin(name));

        if (missing.length > 0) {
            const missingNames = missing.map(n => `"${n}"`).join(", ");
            throw new Error(`Sketch: the plugin "${plugin.name}" needs ${missingNames} first`);
        }

        const uninstall = plugin.install?.(this) ?? undefined;
        this.#plugins.push({ plugin, uninstall });
        return this;
    }

    /** Removes a plugin; throws if another plugin depends on it. */
    public unuse(name: string): this {
        const i = this.#plugins.findIndex(entry => entry.plugin.name === name);

        if (i < 0) {
            return this;
        }

        const dependent = this.#plugins.find(entry => entry.plugin.dependsOn?.includes(name));

        if (dependent) {
            throw new Error(`Sketch: the plugin "${dependent.plugin.name}" depends on "${name}"`);
        }

        const [entry] = this.#plugins.splice(i, 1);
        entry?.uninstall?.();
        entry?.plugin.dispose?.(this);
        return this;
    }

    /** The plugin named `name`, if used. */
    public plugin<T extends Plugin = Plugin>(name: string): T | undefined {
        const found = this.#plugins.find(entry => entry.plugin.name === name);
        return found?.plugin as T | undefined;
    }

    /** Plugins in hook order. */
    public get plugins(): readonly Plugin[] {
        return this.#plugins.map(entry => entry.plugin);
    }

    // ── lifecycle ────────────────────────────────────────────────────────

    /** Runs `setup`, then starts the sketch. Called by the constructor unless `autoStart` is false. */
    public start(): Promise<void> {
        if (this.#started || this.#destroyed) {
            return this.ready;
        }

        this.#started = true;

        const finish = (): void => {
            this.#setupDone = true;
            this.#loadingOver = this.#loadingRaf !== 0;
            cancelAnimationFrame(this.#loadingRaf);
            this.#loadingRaf = 0;

            if (this.#error === null) {
                this.resume();
            }

            this.#resolveReady();
        };

        let result: void | Promise<void>;
        const screenTransform = this.#matrix.identity().scale(this.pixelRatio);
        this.graphics.setBaseTransform(screenTransform, false);
        // the shader paints setup makes start compiling now, side by side, rather than at their first frame
        const renderer = this.renderer;
        const stopCollecting = renderer.precompile ? collectShaders(shader => renderer.precompile?.(shader)) : null;

        try {
            result = this.#options.setup?.(this);
        } catch (error) {
            this.#fail(error, "setup");
            finish();
            return this.ready;
        } finally {
            stopCollecting?.();
        }

        const { simulation } = this;
        const option = this.#options.simulation;

        if (simulation && option !== undefined) {
            // loaded on demand: a sketch without a simulation never loads the code of the workers
            const started = import("../worker/remote-world").then(module =>
                module.startSimulation(this, option, simulation),
            );
            result = Promise.all([result, started]).then((): void => {});
        }

        if (result instanceof Promise) {
            const loading = this.#options.loading;

            if (loading && typeof requestAnimationFrame === "function") {
                this.#loadingLoop(loading);
            }

            result.then(finish, (error: unknown) => {
                this.#fail(error, "setup");
                finish();
            });
        } else {
            finish();
        }

        return this.ready;
    }

    /** Draws the loading screen at each frame until `setup` has finished. */
    #loadingLoop(loading: NonNullable<SketchOptions["loading"]>): void {
        const frame = (): void => {
            if (this.#destroyed || this.#setupDone) {
                return;
            }

            this.#loadingRaf = requestAnimationFrame(frame);

            if (this.renderer.beginFrame()) {
                try {
                    this.#drawLoading(loading, false);
                } finally {
                    this.renderer.endFrame();
                }
            }
        };

        this.#loadingRaf = requestAnimationFrame(frame);
    }

    /** One frame of the loading screen, on its own over the background. */
    #drawLoading(loading: NonNullable<SketchOptions["loading"]>, done: boolean): void {
        const g = this.graphics;
        const background = this.#background;

        if (background === null) {
            g.clear();
        } else {
            g.background(...paintArgs(background));
        }

        g.push().setBaseTransform(this.#matrix.identity().scale(this.pixelRatio), false);
        this.#guard("drawHud", () => loading(g, this, done));
        g.popTo(0);
    }

    /** Stops this sketch (and its own ticker); `resume()` continues without a time jump. */
    public pause(): this {
        this.#active = false;

        if (this.#ownsTicker) {
            this.ticker.pause();
        }

        return this;
    }

    /** Restarts after `pause()` (or after an error, once fixed). */
    public resume(): this {
        if (this.#destroyed || !this.#setupDone) {
            return this;
        }

        this.#error = null;
        this.#active = true;

        if (this.#ownsTicker) {
            this.ticker.resume();
        }

        return this;
    }

    /** Renders one frame without stepping the simulation (useful while paused). */
    public redraw(): this {
        if (!this.#destroyed && this.#setupDone) {
            this.#render(this.ticker.alpha, 0);
        }

        return this;
    }

    /**
     * Draws the current frame with another renderer, at the canvas size (CSS pixels × `pixelRatio`): the background,
     * the cameras, `draw`, the HUD and the plugins, as they are now (nothing is stepped). An SVG export, a thumbnail
     * in a 2D canvas… The renderer is resized first. Call it outside the drawing callbacks.
     */
    public renderTo(renderer: Renderer, pixelRatio = 1): this {
        const pixelWidth = Math.max(1, Math.round(this.width * pixelRatio));
        const pixelHeight = Math.max(1, Math.round(this.height * pixelRatio));
        renderer.resize(pixelWidth, pixelHeight);

        if (!renderer.beginFrame()) {
            return this;
        }

        const g = new Graphics(renderer).setViewport(this.width, this.height, pixelRatio);

        try {
            this.#drawFrame(g, this.ticker.alpha, 0, pixelRatio);
        } finally {
            renderer.endFrame();
        }

        return this;
    }

    /** Stops, removes the listeners and the canvas the sketch created. */
    public destroy(): void {
        if (this.#destroyed) {
            return;
        }

        this.#active = false;
        this.#destroyed = true;
        this.ticker.remove(this.#client);

        if (this.#ownsTicker) {
            this.ticker.destroy();
        }

        for (const { plugin, uninstall } of this.#plugins.splice(0).reverse()) {
            uninstall?.();
            plugin.dispose?.(this);
        }

        clearTimeout(this.#resizeEndTimer);

        for (const undo of this.#cleanup) {
            undo();
        }

        this.#cleanup.length = 0;
        this.#surface.destroy();
        this.#resolveFrameWaiters();
    }

    /** The next frame drawn; at once when there was one, or when none is coming (paused, stopped, destroyed). */
    #firstFrame(): Promise<void> {
        if (this.#frameCount > 0 || !this.running) {
            return Promise.resolve();
        }

        return new Promise((resolve: () => void): void => {
            this.#frameWaiters.push(resolve);
        });
    }

    /**
     * A frame drawn while programs compile went without them: a running sketch draws them at its next frames, a paused
     * one draws again once they are built, as after a lost context.
     */
    #redrawWhenCompiled(): void {
        const renderer = this.renderer;

        if (this.#waitingCompiles || this.running || !renderer.whenCompiled || (renderer.compiling ?? 0) === 0) {
            return;
        }

        this.#waitingCompiles = true;

        void renderer.whenCompiled().then((): void => {
            this.#waitingCompiles = false;

            if (!this.running) {
                this.redraw();
            }
        });
    }

    #resolveFrameWaiters(): void {
        for (const resolve of this.#frameWaiters.splice(0)) {
            resolve();
        }
    }

    // ── frame ────────────────────────────────────────────────────────────

    /** The time of what a frame shows: one step behind, between the last two steps, as the World interpolates. */
    readonly #clock = (): number => {
        const step = this.ticker.fixedStep ?? 0;
        const behind = (1 - this.ticker.alpha) * step;
        return Math.max(0, this.ticker.time - behind);
    };

    #beginFrame(): boolean {
        if (!this.#active || !this.#setupDone || this.#error !== null) {
            return false;
        }

        this.input.poll();
        return true;
    }

    #step(dt: number): boolean {
        const update = this.#options.update;
        const start = performance.now();

        try {
            if (!this.#updateHooks("beforeUpdate", dt)) {
                return false;
            }

            if (update && !this.#guard("update", () => update(dt, this))) {
                return false;
            }

            return this.#updateHooks("afterUpdate", dt);
        } finally {
            if (update) {
                this.input.consume();
            }

            this.#pendingUpdateTime += performance.now() - start;
            this.#pendingSteps++;
        }
    }

    /** The hooks that take a number and the sketch: `dt` for the update hooks, `alpha` for `beforeFrame`. */
    #updateHooks(hook: "beforeUpdate" | "afterUpdate" | "beforeFrame", value: number): boolean {
        for (const { plugin } of this.#plugins) {
            const fn = plugin[hook];

            if (fn && !this.#guard("plugin", () => fn.call(plugin, value, this))) {
                return false;
            }
        }

        return true;
    }

    /** Runs a drawing hook of every plugin, each in its own push / pop. */
    #drawHooks(g: Graphics, run: (plugin: Plugin) => (() => void) | undefined): boolean {
        for (const { plugin } of this.#plugins) {
            const call = run(plugin);

            if (!call) {
                continue;
            }

            const depth = g.stackDepth;
            g.push();
            const ok = this.#guard("plugin", call);
            g.popTo(depth);

            if (!ok) {
                return false;
            }
        }

        return true;
    }

    #renderFrame(alpha: number): void {
        this.#updateTime = this.#pendingUpdateTime;
        this.#frameSteps = this.#pendingSteps;
        this.#pendingUpdateTime = 0;
        this.#pendingSteps = 0;
        this.#render(alpha, this.ticker.deltaTime);

        // without update, the edges are for draw: forget them once drawn
        if (!this.#options.update) {
            this.input.consume();
        }
    }

    #render(alpha: number, frameTime: number): void {
        if (!this.renderer.beginFrame()) {
            return;
        }

        const start = performance.now();

        try {
            if (this.#updateHooks("beforeFrame", alpha)) {
                this.#drawFrame(this.graphics, alpha, frameTime, this.pixelRatio);
                this.#frameCount++;
            }
        } finally {
            this.renderer.endFrame();
            this.#drawTime = performance.now() - start;
        }

        this.#resolveFrameWaiters();
        this.#redrawWhenCompiled();

        // the image is finished and still readable in this task, even from WebGL without `preserveDrawingBuffer`
        for (const { plugin } of this.#plugins) {
            const fn = plugin.afterFrame;

            if (this.#error === null && fn && !this.#guard("plugin", () => fn.call(plugin, this))) {
                return;
            }
        }
    }

    /** One frame through `g` (the sketch's graphics, or another renderer's for `renderTo`), `ratio` pixels per CSS pixel. */
    #drawFrame(g: Graphics, alpha: number, frameTime: number, ratio: number): void {
        const renderer = g.renderer;
        const { draw, drawCameraHud, drawHud } = this.#options;

        if (this.#background === null) {
            g.clear();
        } else {
            g.background(...paintArgs(this.#background));
        }

        for (const camera of this.#cameras) {
            this.#screen(camera).update(frameTime);
            const vp = camera.screenViewport(this.#viewport);
            const full = vp.x <= 0 && vp.y <= 0 && vp.width >= this.width && vp.height >= this.height;

            const screenTransform = this.#matrix.identity().scale(ratio);
            g.push().setBaseTransform(screenTransform, false);

            if (!full) {
                renderer.clipRect(vp.x, vp.y, vp.width, vp.height);
            }

            if (camera.background !== null) {
                const cameraBackground = paintArgs(camera.background);
                g.push()
                    .noStroke()
                    .fill(...cameraBackground)
                    .rect(vp.x, vp.y, vp.width, vp.height)
                    .pop();
            }

            const worldTransform = this.#matrix.identity().scale(ratio).multiply(camera.viewMatrix(this.#view));
            g.push().setBaseTransform(worldTransform, this.#yUp);
            let ok =
                this.#drawHooks(g, p => p.beforeDraw && ((): void => p.beforeDraw?.(g, camera, this)))
                && (!draw
                    || this.#guard("draw", () => {
                        const depth = g.stackDepth;
                        g.push();
                        draw(g, alpha, camera, this);
                        g.popTo(depth);
                    }))
                && this.#drawHooks(g, p => p.afterDraw && ((): void => p.afterDraw?.(g, camera, this)));
            g.popTo(1);

            if (ok && drawCameraHud) {
                const viewportTransform = this.#matrix.identity().scale(ratio).translate(vp.x, vp.y);
                g.push().setBaseTransform(viewportTransform, false);
                ok = this.#guard("drawCameraHud", () => drawCameraHud(g, camera, this));
            }

            g.popTo(0);

            if (!ok) {
                return;
            }
        }

        // the effects of the renderer apply to what is drawn so far: the HUD is drawn over their result
        renderer.endScene?.();
        const hudTransform = this.#matrix.identity().scale(ratio);
        g.push().setBaseTransform(hudTransform, false);

        if (!drawHud || this.#guard("drawHud", () => drawHud(g, this))) {
            this.#drawHooks(g, p => p.drawHud && ((): void => p.drawHud?.(g, this)));
        }

        const loading = this.#options.loading;

        if (loading && this.#loadingOver) {
            this.#guard("drawHud", () => {
                this.#loadingOver = loading(g, this, true) !== false;
            });
        }

        g.popTo(0);
    }

    /** Runs a drawing callback; returns whether the frame may go on. */
    #guard(phase: SketchPhase, fn: () => void): boolean {
        try {
            fn();
            return true;
        } catch (error) {
            return this.#fail(error, phase) === "continue";
        }
    }

    /** Gives the camera the canvas size, axis and anchor. */
    #screen(camera: Camera): Camera {
        return camera.setScreen(this.#surface.width, this.#surface.height, this.#yUp, this.#origin);
    }

    // ── events ───────────────────────────────────────────────────────────

    readonly #onResizeEnd = (): void => {
        if (this.#destroyed) {
            return;
        }

        const { width, height } = this;
        const resizeEnd = this.#options.resizeEnd;

        if (resizeEnd) {
            this.#guard("resize", () => resizeEnd(width, height, this));
        }

        for (const { plugin } of this.#plugins) {
            const fn = plugin.resizeEnd;

            if (fn) {
                this.#guard("plugin", () => fn.call(plugin, width, height, this));
            }
        }

        this.redraw();
    };

    readonly #onResize = (width: number, height: number, pixelRatio: number): void => {
        this.graphics.setViewport(width, height, pixelRatio);

        for (const camera of this.#cameras) {
            this.#screen(camera);
        }

        if (!this.#setupDone) {
            return;
        }

        const resize = this.#options.resize;

        if (resize) {
            this.#guard("resize", () => resize(width, height, this));
        }

        for (const { plugin } of this.#plugins) {
            const fn = plugin.resize;

            if (fn) {
                this.#guard("plugin", () => fn.call(plugin, width, height, this));
            }
        }

        if (this.#options.resizeEnd || this.#plugins.some(({ plugin }) => plugin.resizeEnd)) {
            clearTimeout(this.#resizeEndTimer);
            this.#resizeEndTimer = setTimeout(this.#onResizeEnd, this.#options.resizeEndDelay ?? 150);
        }

        // a resize erases the canvas: repaint now (ResizeObserver runs before the paint, so no empty frame
        // shows up), whether the next frame is far away (frame-rate cap) or never comes (paused)
        this.redraw();
    };

    /** Applies the error policy. */
    #fail(error: unknown, phase: SketchPhase): ErrorOutcome {
        const outcome = applyErrorPolicy(this.#onError, error, phase, this.#logged);

        if (outcome === "stop") {
            this.#error = error;
            this.#active = false;

            if (this.#ownsTicker) {
                this.ticker.pause();
            }
        }

        return outcome;
    }
}

/**
 * Creates a sketch: a canvas with its own loop, size, pixel ratio, cameras, input and drawing state.
 * ```
 * const sketch = createSketch({
 *     container: "#app",
 *     update(dt) { angle += dt; },
 *     draw(g) { g.fill("tomato").circle(Math.cos(angle) * 100, Math.sin(angle) * 100, 20); },
 * });
 * ```
 */
export function createSketch(options: SketchOptions = {}): Sketch {
    return new Sketch(options);
}

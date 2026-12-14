import { Mat3 } from '../core/geometry/mat3';
import type { Paint } from '../render/canvas2d/paint';
import { Graphics } from '../render/graphics';
import { FrameLoop, type FrameTick } from './frame-loop';
import { Surface, type SurfaceSize } from './surface';

/** The user callback that threw. */
export type SketchPhase = 'setup' | 'update' | 'draw' | 'drawHud' | 'resize';

/**
 * What happens when a callback throws:
 * - `'stop'`: logs the error and stops the sketch (default);
 * - `'log'`: logs each distinct error once and carries on;
 * - `'skip-frame'`: same, but skips the rest of the frame;
 * - a function: receives the error, then the rest of the frame is skipped.
 */
export type ErrorPolicy = 'stop' | 'log' | 'skip-frame' | ((error: unknown, phase: SketchPhase) => void);

/** Where the world origin sits on the canvas. */
export type WorldOrigin = 'center' | 'top-left' | 'bottom-left';

/** Settings and callbacks of {@link createSketch}. */
export interface SketchOptions {
	/** Element (or CSS selector) the canvas is appended to. Default `document.body`. */
	container?: HTMLElement | string;
	/** Existing canvas to draw on, instead of creating one. */
	canvas?: HTMLCanvasElement;
	/** `'fill'` (default) follows the container; or a fixed size in CSS pixels. */
	size?: SurfaceSize;
	/** Default `'auto'` (`devicePixelRatio`, followed when it changes). */
	pixelRatio?: number | 'auto';
	/** World Y axis pointing up. Default `true`. */
	yUp?: boolean;
	/** Default `'center'`. */
	origin?: WorldOrigin;
	/** Painted before each frame; `null` (default) clears to transparent. */
	background?: Paint | null;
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
	onError?: ErrorPolicy;

	/** Once, before the first frame; the loop waits for a returned promise (assets loading). */
	setup?(sketch: Sketch): void | Promise<void>;
	/** Simulation step: `dt` is `fixedStep` (seconds), or the frame time in variable-step mode. */
	update?(dt: number, sketch: Sketch): void;
	/** World space drawing; `alpha` in [0, 1] interpolates between the last two steps. */
	draw?(g: Graphics, alpha: number, sketch: Sketch): void;
	/** Screen space drawing (CSS pixels, Y down), over the world. */
	drawHud?(g: Graphics, sketch: Sketch): void;
	/** After the canvas size changed (CSS pixels). */
	resize?(width: number, height: number, sketch: Sketch): void;
}

const resolveContainer = (container: HTMLElement | string | undefined): HTMLElement | undefined => {
	if (typeof container !== 'string') return container;
	const element = document.querySelector<HTMLElement>(container);
	if (!element) throw new Error(`createSketch: no element matches the container selector "${container}"`);
	return element;
};

/** Frames per second are measured over windows of this duration (ms). */
const FPS_WINDOW = 500;

/**
 * A canvas with its own loop, surface and drawing state: several sketches can live on the
 * same page. Created by {@link createSketch}.
 */
export class Sketch {
	readonly canvas: HTMLCanvasElement;
	readonly graphics: Graphics;
	/** Resolves once `setup` has finished (or failed): the loop is then running. */
	readonly ready: Promise<void>;

	readonly #options: SketchOptions;
	readonly #surface: Surface;
	readonly #loop: FrameLoop;
	readonly #world = new Mat3();
	readonly #screen = new Mat3();
	readonly #cleanup: (() => void)[] = [];
	readonly #logged = new Set<string>();
	#resolveReady!: () => void;

	#yUp: boolean;
	#origin: WorldOrigin;
	#background: Paint | null;
	#onError: ErrorPolicy;

	#started = false;
	#setupDone = false;
	#running = false;
	#autoPaused = false;
	#destroyed = false;
	#raf = 0;
	#error: unknown = null;

	#time = 0;
	#frameCount = 0;
	#stepCount = 0;
	#deltaTime = 0;
	#fps = 0;
	#fpsFrames = 0;
	#fpsStart = Number.NaN;

	constructor(options: SketchOptions = {}) {
		this.#options = options;
		this.#yUp = options.yUp ?? true;
		this.#origin = options.origin ?? 'center';
		this.#background = options.background ?? null;
		this.#onError = options.onError ?? 'stop';
		this.#loop = new FrameLoop({
			fixedStep: options.fixedStep === undefined ? 1 / 60 : options.fixedStep,
			maxFrameTime: options.maxFrameTime ?? 0.25,
			frameRate: options.frameRate ?? null,
		});

		const container = resolveContainer(options.container);
		this.#surface = new Surface({
			...(container ? { container } : {}),
			...(options.canvas ? { canvas: options.canvas } : {}),
			size: options.size ?? 'fill',
			pixelRatio: options.pixelRatio ?? 'auto',
		});
		this.canvas = this.#surface.canvas;
		this.graphics = new Graphics(this.#surface.context);
		this.graphics.setViewport(this.#surface.width, this.#surface.height, this.#surface.pixelRatio);

		this.#cleanup.push(this.#surface.onResize(this.#onResize));

		if (options.autoPause ?? true) {
			document.addEventListener('visibilitychange', this.#onVisibility);
			this.#cleanup.push(() => document.removeEventListener('visibilitychange', this.#onVisibility));
		}

		this.ready = new Promise((resolve) => {
			this.#resolveReady = resolve;
		});

		if (options.autoStart ?? true) void this.start();
	}

	// ── state ────────────────────────────────────────────────────────────

	/** Width in CSS pixels. */
	get width(): number {
		return this.#surface.width;
	}

	/** Height in CSS pixels. */
	get height(): number {
		return this.#surface.height;
	}

	get pixelRatio(): number {
		return this.#surface.pixelRatio;
	}

	/** Simulated time in seconds: the sum of the `dt` given to `update`. */
	get time(): number {
		return this.#time;
	}

	/** Number of rendered frames. */
	get frameCount(): number {
		return this.#frameCount;
	}

	/** Number of `update` calls. */
	get stepCount(): number {
		return this.#stepCount;
	}

	/** Real duration of the last frame, in seconds (capped at `maxFrameTime`). */
	get deltaTime(): number {
		return this.#deltaTime;
	}

	/** Rendered frames per second, measured every half second. */
	get fps(): number {
		return this.#fps;
	}

	/** False when paused, stopped by an error, destroyed, or before `setup` has finished. */
	get running(): boolean {
		return this.#running;
	}

	/** The error that stopped the sketch, if any. */
	get error(): unknown {
		return this.#error;
	}

	get destroyed(): boolean {
		return this.#destroyed;
	}

	// ── settings ─────────────────────────────────────────────────────────

	get frameRate(): number | null {
		return this.#loop.frameRate;
	}

	set frameRate(rate: number | null) {
		this.#loop.frameRate = rate;
	}

	get fixedStep(): number | null {
		return this.#loop.fixedStep;
	}

	set fixedStep(step: number | null) {
		this.#loop.fixedStep = step;
	}

	get yUp(): boolean {
		return this.#yUp;
	}

	set yUp(yUp: boolean) {
		this.#yUp = yUp;
	}

	get origin(): WorldOrigin {
		return this.#origin;
	}

	set origin(origin: WorldOrigin) {
		this.#origin = origin;
	}

	get background(): Paint | null {
		return this.#background;
	}

	set background(background: Paint | null) {
		this.#background = background;
	}

	/** `'fill'` or a fixed size in CSS pixels. */
	setSize(size: SurfaceSize): this {
		this.#surface.setSize(size);
		return this;
	}

	setPixelRatio(pixelRatio: number | 'auto'): this {
		this.#surface.setPixelRatio(pixelRatio);
		return this;
	}

	// ── lifecycle ────────────────────────────────────────────────────────

	/** Runs `setup`, then starts the loop. Called by the constructor unless `autoStart` is false. */
	start(): Promise<void> {
		if (this.#started || this.#destroyed) return this.ready;
		this.#started = true;

		const finish = () => {
			this.#setupDone = true;
			if (this.#error === null) this.resume();
			this.#resolveReady();
		};

		let result: void | Promise<void>;
		this.graphics.setBaseTransform(this.#screenMatrix(), false);
		try {
			result = this.#options.setup?.(this);
		} catch (error) {
			this.#fail(error, 'setup');
			finish();
			return this.ready;
		}

		if (result instanceof Promise) {
			result.then(finish, (error: unknown) => {
				this.#fail(error, 'setup');
				finish();
			});
		} else {
			finish();
		}
		return this.ready;
	}

	/** Stops the loop; `resume()` continues without a time jump. */
	pause(): this {
		this.#autoPaused = false;
		this.#stop();
		return this;
	}

	/** Restarts the loop after `pause()` (or after an error, once fixed). */
	resume(): this {
		if (this.#running || this.#destroyed || !this.#setupDone) return this;
		this.#error = null;
		this.#running = true;
		this.#loop.reset();
		this.#fpsStart = Number.NaN;
		this.#raf = requestAnimationFrame(this.#frame);
		return this;
	}

	/** Renders one frame without stepping the simulation (useful while paused). */
	redraw(): this {
		if (!this.#destroyed && this.#setupDone) this.#render(this.#loop.alpha);
		return this;
	}

	/** Stops the loop, removes the listeners and the canvas the sketch created. */
	destroy(): void {
		if (this.#destroyed) return;
		this.#stop();
		this.#destroyed = true;
		for (const undo of this.#cleanup) undo();
		this.#cleanup.length = 0;
		this.#surface.destroy();
	}

	// ── loop ─────────────────────────────────────────────────────────────

	#stop(): void {
		this.#running = false;
		cancelAnimationFrame(this.#raf);
	}

	readonly #frame = (now: number): void => {
		this.#raf = requestAnimationFrame(this.#frame);
		const tick = this.#loop.advance(now);
		if (tick) this.#runFrame(tick, now);
	};

	#runFrame(tick: FrameTick, now: number): void {
		this.#deltaTime = tick.frameTime;
		const update = this.#options.update;

		for (let i = 0; i < tick.steps; i++) {
			if (update) {
				try {
					update(tick.dt, this);
				} catch (error) {
					if (!this.#fail(error, 'update')) return;
				}
			}
			this.#time += tick.dt;
			this.#stepCount++;
		}

		this.#render(tick.alpha);
		this.#countFps(now);
	}

	#render(alpha: number): void {
		const g = this.graphics;
		const { draw, drawHud } = this.#options;

		if (this.#background === null) g.clear();
		else g.background(this.#background);

		g.push().setBaseTransform(this.#worldMatrix(), this.#yUp);
		let ok = true;
		try {
			draw?.(g, alpha, this);
		} catch (error) {
			ok = this.#fail(error, 'draw');
		}
		g.popTo(0);

		if (ok && drawHud) {
			g.push().setBaseTransform(this.#screenMatrix(), false);
			try {
				drawHud(g, this);
			} catch (error) {
				this.#fail(error, 'drawHud');
			}
			g.popTo(0);
		}

		this.#frameCount++;
	}

	#countFps(now: number): void {
		if (Number.isNaN(this.#fpsStart)) {
			this.#fpsStart = now;
			this.#fpsFrames = 0;
			return;
		}
		this.#fpsFrames++;
		const elapsed = now - this.#fpsStart;
		if (elapsed >= FPS_WINDOW) {
			this.#fps = (this.#fpsFrames * 1000) / elapsed;
			this.#fpsStart = now;
			this.#fpsFrames = 0;
		}
	}

	/** Device transform of the world: pixel ratio, origin, then the Y flip. */
	#worldMatrix(): Mat3 {
		const { width, height, pixelRatio } = this.#surface;
		const m = this.#world.identity().scale(pixelRatio);
		if (this.#origin === 'center') m.translate(width / 2, height / 2);
		else if (this.#origin === 'bottom-left') m.translate(0, height);
		if (this.#yUp) m.scale(1, -1);
		return m;
	}

	#screenMatrix(): Mat3 {
		return this.#screen.identity().scale(this.#surface.pixelRatio);
	}

	// ── events ───────────────────────────────────────────────────────────

	readonly #onResize = (width: number, height: number, pixelRatio: number): void => {
		this.graphics.setViewport(width, height, pixelRatio);
		if (!this.#setupDone) return;
		if (this.#options.resize) {
			try {
				this.#options.resize(width, height, this);
			} catch (error) {
				this.#fail(error, 'resize');
			}
		}
		// a resize erases the canvas: repaint now (ResizeObserver runs before the paint, so no empty frame
		// shows up), whether the next frame is far away (frame-rate cap) or never comes (paused)
		this.redraw();
	};

	readonly #onVisibility = (): void => {
		if (document.hidden) {
			if (this.#running) {
				this.#stop();
				this.#autoPaused = true;
			}
		} else if (this.#autoPaused) {
			this.#autoPaused = false;
			this.resume();
		}
	};

	/** Applies the error policy; returns whether the frame may go on. */
	#fail(error: unknown, phase: SketchPhase): boolean {
		const policy = this.#onError;

		if (typeof policy === 'function') {
			try {
				policy(error, phase);
			} catch (handlerError) {
				console.error('[canvas] the onError handler threw:', handlerError);
			}
			return false;
		}

		if (policy === 'stop') {
			console.error(`[canvas] ${phase}() threw: the sketch is stopped.`, error);
			this.#error = error;
			this.#stop();
			return false;
		}

		const key = `${phase}:${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`;
		if (!this.#logged.has(key)) {
			this.#logged.add(key);
			console.error(`[canvas] ${phase}() threw (logged once):`, error);
		}
		return policy === 'log';
	}
}

/**
 * Creates a sketch: a canvas with its own loop, size, pixel ratio and drawing state.
 * ```
 * const sketch = createSketch({
 *     container: '#app',
 *     update(dt) { angle += dt; },
 *     draw(g) { g.fill('tomato').circle(Math.cos(angle) * 100, Math.sin(angle) * 100, 20); },
 * });
 * ```
 */
export const createSketch = (options: SketchOptions = {}): Sketch => new Sketch(options);

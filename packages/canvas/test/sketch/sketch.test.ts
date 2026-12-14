import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSketch, type Graphics, type Sketch, type SketchOptions } from '../../src/index';
import { ctxLog, record } from '../helpers/env';

/** requestAnimationFrame stepped by hand. */
const callbacks = new Map<number, FrameRequestCallback>();
let nextId = 1;
let now = 1000;

const frame = (ms = 1000 / 60) => {
	now += ms;
	const pending = [...callbacks.values()];
	callbacks.clear();
	for (const cb of pending) cb(now);
};

const frames = (count: number, ms?: number) => {
	for (let i = 0; i < count; i++) frame(ms);
};

const sketches: Sketch[] = [];
const make = (options: SketchOptions = {}) => {
	const sketch = createSketch({ size: { width: 200, height: 100 }, pixelRatio: 2, ...options });
	sketches.push(sketch);
	return sketch;
};

const setHidden = (hidden: boolean) => {
	Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
	document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => {
	window.requestAnimationFrame = (cb) => {
		callbacks.set(nextId, cb);
		return nextId++;
	};
	window.cancelAnimationFrame = (id) => {
		callbacks.delete(id);
	};
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
	for (const sketch of sketches.splice(0)) sketch.destroy();
	callbacks.clear();
	vi.restoreAllMocks();
});

describe('createSketch', () => {
	it('creates its own canvas at the given size and pixel ratio', () => {
		const sketch = make();
		expect(sketch.canvas.parentElement).toBe(document.body);
		expect([sketch.width, sketch.height, sketch.pixelRatio]).toEqual([200, 100, 2]);
		expect([sketch.canvas.width, sketch.canvas.height]).toEqual([400, 200]);
		expect([sketch.canvas.style.width, sketch.canvas.style.height]).toEqual(['200px', '100px']);
	});

	it('runs setup, then fixed steps and a draw per frame', async () => {
		const calls: string[] = [];
		const sketch = make({
			setup: () => {
				calls.push('setup');
			},
			update: (dt) => {
				calls.push(`update ${dt.toFixed(4)}`);
			},
			draw: (_g, alpha) => {
				calls.push(`draw ${alpha.toFixed(2)}`);
			},
			drawHud: () => {
				calls.push('hud');
			},
		});
		await sketch.ready;
		expect(sketch.running).toBe(true);
		frame();
		frame();
		frame(1000 / 30);
		expect(calls).toEqual([
			'setup',
			'draw 0.00',
			'hud',
			'update 0.0167',
			'draw 0.00',
			'hud',
			'update 0.0167',
			'update 0.0167',
			'draw 0.00',
			'hud',
		]);
		expect([sketch.frameCount, sketch.stepCount]).toEqual([3, 3]);
		expect(sketch.time).toBeCloseTo(3 / 60);
		expect(sketch.deltaTime).toBeCloseTo(1 / 30);
	});

	it('draws the world Y-up around the center, and the HUD in screen pixels', async () => {
		let world: unknown[] = [];
		let hud: unknown[] = [];
		const sketch = make({
			draw: () => {
				world = ctxLog.at(-1) ?? [];
			},
			drawHud: () => {
				hud = ctxLog.at(-1) ?? [];
			},
		});
		await sketch.ready;
		record(() => frame());
		expect(world).toEqual(['setTransform', 2, 0, -0, -2, 200, 100]);
		expect(hud).toEqual(['setTransform', 2, 0, 0, 2, 0, 0]);

		sketch.yUp = false;
		sketch.origin = 'top-left';
		record(() => frame());
		expect(world).toEqual(['setTransform', 2, 0, 0, 2, 0, 0]);

		sketch.yUp = true;
		sketch.origin = 'bottom-left';
		record(() => frame());
		expect(world).toEqual(['setTransform', 2, 0, -0, -2, 0, 200]);
	});

	it('clears each frame, or paints the background', async () => {
		const sketch = make();
		await sketch.ready;
		expect(record(() => frame())).toContainEqual(['clearRect', 0, 0, 400, 200]);
		sketch.background = '#000';
		expect(record(() => frame())).toContainEqual(['fillRect', 0, 0, 400, 200]);
	});

	it('keeps setup styles across frames, but not the ones set in draw', async () => {
		const sketch = make({
			setup: (s) => {
				s.graphics.noStroke();
			},
			draw: (g, _alpha, s) => {
				if (s.frameCount === 0) g.noFill().push().push();
				else g.rect(0, 0, 1, 1);
			},
		});
		await sketch.ready;
		frame();
		expect(sketch.graphics.stackDepth).toBe(0);
		const log = record(() => frame());
		expect(log).toContainEqual(['fill']);
		expect(log).not.toContainEqual(['stroke']);
	});

	it('waits for an async setup', async () => {
		let release!: () => void;
		const update = vi.fn();
		const sketch = make({ setup: () => new Promise<void>((resolve) => (release = resolve)), update });
		frames(3);
		expect(sketch.running).toBe(false);
		release();
		await sketch.ready;
		frames(3);
		expect(sketch.running).toBe(true);
		expect(update).toHaveBeenCalledTimes(2);
	});

	it('starts on demand with autoStart: false', async () => {
		const setup = vi.fn();
		const sketch = make({ autoStart: false, setup });
		expect(setup).not.toHaveBeenCalled();
		await sketch.start();
		await sketch.start();
		expect(setup).toHaveBeenCalledTimes(1);
		expect(sketch.running).toBe(true);
	});

	it('pauses and resumes without a time jump', async () => {
		const sketch = make();
		await sketch.ready;
		frames(11);
		const time = sketch.time;
		sketch.pause();
		frames(100);
		expect(sketch.time).toBe(time);
		sketch.resume();
		frame(5000);
		expect(sketch.time).toBe(time);
		frame();
		expect(sketch.time).toBeCloseTo(time + 1 / 60);
	});

	it('pauses while the page is hidden', async () => {
		const sketch = make();
		await sketch.ready;
		setHidden(true);
		expect(sketch.running).toBe(false);
		setHidden(false);
		expect(sketch.running).toBe(true);

		sketch.pause();
		setHidden(true);
		setHidden(false);
		expect(sketch.running).toBe(false);
	});

	it('caps the frame rate without changing the simulated time', async () => {
		const draw = vi.fn();
		const sketch = make({ frameRate: 20, draw });
		await sketch.ready;
		frames(61);
		expect(draw.mock.calls.length).toBeGreaterThanOrEqual(20);
		expect(draw.mock.calls.length).toBeLessThanOrEqual(22);
		expect(sketch.time).toBeCloseTo(1, 1);
	});

	it('runs independent sketches side by side', async () => {
		const a = make({ fixedStep: 1 / 60 });
		const b = make({ fixedStep: null, size: { width: 50, height: 50 } });
		await Promise.all([a.ready, b.ready]);
		expect(a.canvas).not.toBe(b.canvas);
		frames(6);
		a.pause();
		frames(6);
		expect(a.frameCount).toBe(6);
		expect(b.frameCount).toBe(12);
		expect(b.time).toBeCloseTo(11 / 60);
	});

	it('repaints on resize, after the resize callback', async () => {
		const calls: string[] = [];
		const sketch = make({
			resize: (w, h) => {
				calls.push(`resize ${w}×${h}`);
			},
			draw: () => {
				calls.push('draw');
			},
		});
		await sketch.ready;
		sketch.pause();
		sketch.setSize({ width: 300, height: 150 });
		expect(calls).toEqual(['resize 300×150', 'draw']);
		expect(sketch.canvas.width).toBe(600);
		expect(sketch.graphics.width).toBe(300);
	});

	it('removes its canvas and stops on destroy', async () => {
		const sketch = make();
		await sketch.ready;
		sketch.destroy();
		expect(sketch.canvas.isConnected).toBe(false);
		expect(sketch.running).toBe(false);
		expect(callbacks.size).toBe(0);
		sketch.resume();
		expect(sketch.running).toBe(false);
	});

	it('resolves its container from a selector', () => {
		const div = document.createElement('div');
		div.id = 'app';
		document.body.append(div);
		const sketch = make({ container: '#app' });
		expect(sketch.canvas.parentElement).toBe(div);
		expect(() => make({ container: '#missing' })).toThrow('#missing');
		div.remove();
	});
});

describe('error policies', () => {
	const boom = () => {
		throw new Error('boom');
	};

	it("'stop' logs and stops the sketch", async () => {
		const sketch = make({ update: boom });
		await sketch.ready;
		frames(3);
		expect(sketch.running).toBe(false);
		expect((sketch.error as Error).message).toBe('boom');
		expect(console.error).toHaveBeenCalledTimes(1);
		expect(callbacks.size).toBe(0);
	});

	it("'stop' in setup never starts the loop", async () => {
		const sketch = make({ setup: boom });
		await sketch.ready;
		expect(sketch.running).toBe(false);
		const failing = make({ setup: () => Promise.reject(new Error('later')) });
		await failing.ready;
		expect((failing.error as Error).message).toBe('later');
	});

	it("'log' logs each distinct error once and carries on", async () => {
		const draw = vi.fn();
		const sketch = make({ onError: 'log', update: boom, draw });
		await sketch.ready;
		frames(5);
		expect(sketch.running).toBe(true);
		expect(draw).toHaveBeenCalledTimes(5);
		expect(console.error).toHaveBeenCalledTimes(1);
	});

	it("'skip-frame' skips the rest of the frame", async () => {
		const draw = vi.fn();
		const sketch = make({ onError: 'skip-frame', update: boom, draw });
		await sketch.ready;
		frames(5);
		expect(sketch.running).toBe(true);
		expect(draw).toHaveBeenCalledTimes(1);
	});

	it('a handler receives the error and its phase', async () => {
		const handler = vi.fn();
		const drawHud = vi.fn();
		const sketch = make({ onError: handler, draw: boom, drawHud });
		await sketch.ready;
		frames(2);
		expect(handler).toHaveBeenCalledTimes(2);
		expect(handler.mock.calls[0]?.[1]).toBe('draw');
		expect(drawHud).not.toHaveBeenCalled();
	});

	it('rebalances push() / pop() after a throw in draw', async () => {
		const sketch = make({
			onError: 'log',
			draw: (g: Graphics) => {
				g.push().push();
				boom();
			},
		});
		await sketch.ready;
		frame();
		expect(sketch.graphics.stackDepth).toBe(0);
	});
});

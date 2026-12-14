/**
 * Characterization of the v1 bootstrap: on window `load`, the library runs the user's global
 * callbacks (setup, draw, update, inputs, resize…) and starts the draw loop.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as L from '../../src/index';
import { probe, setPixelRatio } from '../helpers/env';

const g = globalThis as Record<string, unknown>;
const calls: unknown[][] = [];
const raf = vi.fn();

/** Events are reduced to what matters for the snapshot. */
const summarize = (arg: unknown) => {
	if (arg instanceof KeyboardEvent) return { type: arg.type, code: arg.code };
	if (arg instanceof Event) return { type: arg.type };
	return arg;
};

const USER_CALLBACKS = [
	'drawHUD',
	'mouseDown',
	'mouseUp',
	'mouseMove',
	'onDrag',
	'onSwipe',
	'onClick',
	'mouseEnter',
	'mouseLeave',
	'mouseWheel',
	'onContextmenu',
	'onDblClick',
	'keyPress',
	'keyDown',
	'keyUp',
	'onResize',
	'onResizeEnd',
	'onBlur',
	'onFocus',
	'onOnline',
	'onOffline',
];

beforeAll(() => {
	vi.useFakeTimers({ now: 1_700_000_000_000, toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'] });
	window.requestAnimationFrame = raf;
	setPixelRatio(1);
	Object.defineProperty(document.documentElement, 'clientWidth', { value: 800, configurable: true });
	Object.defineProperty(document.documentElement, 'clientHeight', { value: 600, configurable: true });
	HTMLCanvasElement.prototype.setPointerCapture = (id: number) => calls.push(['setPointerCapture', id]);
	HTMLCanvasElement.prototype.releasePointerCapture = (id: number) => calls.push(['releasePointerCapture', id]);

	g.setup = () => {
		calls.push(['setup', 'inSetup' in L.NOX_PV, 'notSetup' in L.NOX_PV]);
		L.createCanvas(200, 100);
		L.setAutoResize(true, false);
	};
	g.draw = () => calls.push(['draw']);
	g.update = (delta: number) => calls.push(['update', delta]);
	for (const name of USER_CALLBACKS) g[name] = (...args: unknown[]) => calls.push([name, ...args.map(summarize)]);

	vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterAll(() => {
	for (const name of ['setup', 'draw', 'update', ...USER_CALLBACKS]) delete g[name];
	vi.useRealTimers();
	vi.restoreAllMocks();
});

/** Calls made by `fn`, then emptied. */
const during = (fn: () => void) => {
	calls.length = 0;
	fn();
	return [...calls];
};

const pointer = (type: string, x: number, y: number, init: PointerEventInit = {}) =>
	L.canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 7, bubbles: true, ...init }));

describe('bootstrap', () => {
	it('window load runs setup, registers callbacks and starts the loop', () => {
		L.NOX_PV.then = Date.now() - 20;
		const onLoad = during(() => window.dispatchEvent(new Event('load')));
		expect({
			onLoad,
			minDocSize: L.MIN_DOC_SIZE,
			notSetup: 'notSetup' in L.NOX_PV,
			canvas: [L.width, L.height],
			rafCalls: raf.mock.calls.length,
			timerStarted: L.NOX_PV.timer instanceof L.Clock,
			secondLoad: during(() => window.dispatchEvent(new Event('load'))),
		}).toMatchSnapshot();
	});

	it('pointer events: down, move, drag, swipe, up', () => {
		const out = {
			move: during(() => pointer('pointermove', 30, 40, { movementX: 2, movementY: -1 })),
			afterMove: { mouse: [L.mouseX, L.mouseY], direction: { ...L.mouseDirection } },
			down: during(() => pointer('pointerdown', 50, 50)),
			afterDown: { dragPoint: L.dragPoint, isMouseDown: L.NOX_PV.isMouseDown },
			dragLeft: during(() => pointer('pointermove', 10, 45)),
			dragDown: during(() => pointer('pointermove', 48, 90)),
			swipe: L.getSwipe(),
			up: during(() => pointer('pointerup', 48, 90)),
			afterUp: { dragPoint: L.dragPoint, isMouseDown: L.NOX_PV.isMouseDown },
			secondUp: during(() => pointer('pointerup', 48, 90)),
		};
		expect(out).toMatchSnapshot();
	});

	it('other canvas events', () => {
		const events = ['click', 'mouseenter', 'mouseleave', 'wheel', 'contextmenu', 'dblclick'];
		expect(events.map((type) => [type, during(() => L.canvas.dispatchEvent(new Event(type)))])).toMatchSnapshot();
	});

	it('keyboard events and blur', () => {
		const key = (type: string, code: string) => window.dispatchEvent(new KeyboardEvent(type, { code }));
		const out = {
			keydown: during(() => key('keydown', 'KeyA')),
			keypress: during(() => key('keypress', 'KeyB')),
			pressed: { ...L.NOX_PV.keys },
			keyup: during(() => key('keyup', 'KeyA')),
			afterUp: { ...L.NOX_PV.keys },
			blur: during(() => window.dispatchEvent(new Event('blur'))),
			afterBlur: { ...L.NOX_PV.keys },
		};
		expect(out).toMatchSnapshot();
	});

	it('window resize, focus, online, offline', () => {
		Object.defineProperty(document.documentElement, 'clientWidth', { value: 640, configurable: true });
		Object.defineProperty(document.documentElement, 'clientHeight', { value: 480, configurable: true });
		L.NOX_PV.loop = false;
		const resize = during(() => {
			window.dispatchEvent(new Event('resize'));
			window.dispatchEvent(new Event('resize'));
		});
		const immediate = { size: [L.width, L.height], loop: L.NOX_PV.loop };
		const ended = during(() => vi.advanceTimersByTime(100));
		const afterEnd = { size: [L.width, L.height], loop: L.NOX_PV.loop, minDocSize: L.MIN_DOC_SIZE };
		const others = ['focus', 'online', 'offline'].map((type) => [
			type,
			during(() => window.dispatchEvent(new Event(type))),
		]);
		expect({ resize, immediate, ended, afterEnd, others }).toMatchSnapshot();
	});

	it('an uncaught error stops the draw loop', () => {
		window.dispatchEvent(new ErrorEvent('error', { message: 'boom' }));
		L.NOX_PV.then = Date.now() - 20;
		expect({
			hasErrorThrown: L.NOX_PV.hasErrorThrown,
			drawAfterError: during(() => probe(() => L.drawLoop())),
		}).toMatchSnapshot();
	});
});

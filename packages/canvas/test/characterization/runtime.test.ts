/**
 * Characterization of the v1 runtime: canvas surface, camera, draw loop, modules and inputs.
 * The draw loop is stepped by hand: requestAnimationFrame is captured and Date is faked.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setMouseX, setMouseY } from '../../src/bindings';
import * as L from '../../src/index';
import { ctxLog, probe, record, setPixelRatio } from '../helpers/env';

const raf = vi.fn();
const NOW = 1_700_000_000_000;

beforeAll(() => {
	window.requestAnimationFrame = raf;
	// happy-dom lays nothing out: give the document a viewport size
	Object.defineProperty(document.documentElement, 'clientWidth', { value: 1024, configurable: true });
	Object.defineProperty(document.documentElement, 'clientHeight', { value: 768, configurable: true });
	setPixelRatio(1);
	L.NOX_PV.inSetup = true;
});

beforeEach(() => {
	raf.mockClear();
	vi.useFakeTimers({ now: NOW, toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'] });
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const canvasState = () => ({
	width: L.width,
	height: L.height,
	canvas: L.canvas && {
		id: L.canvas.id,
		width: L.canvas.width,
		height: L.canvas.height,
		style: { width: L.canvas.style.width, height: L.canvas.style.height, background: L.canvas.style.background },
		parent: L.canvas.parentElement?.tagName ?? null,
	},
	cameraSize: L.camera.size.array(),
	inDocument: document.querySelectorAll('#nox-canvas').length,
});

describe('surface', () => {
	it('createCanvas', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const out: Record<string, unknown> = {};

		const inSetup = L.NOX_PV.inSetup;
		delete L.NOX_PV.inSetup;
		out.outsideSetup = { returned: L.createCanvas(10, 10) ?? null, warn: warn.mock.calls.at(-1) };
		L.NOX_PV.inSetup = inSetup ?? true;

		out.nullContainer = {
			returned: L.createCanvas(10, 10, '#000', false, null as unknown as HTMLElement) ?? null,
			warn: warn.mock.calls.at(-1),
		};
		out.zeroSize = { returned: L.createCanvas(0, 10) ?? null, warn: warn.mock.calls.at(-1) };
		out.documentSize = { returned: L.createCanvas() === L.canvas, state: canvasState() };

		const log = record(() => L.createCanvas(100, 50, 'rgb(1, 2, 3)'));
		out.sized = { log, state: canvasState() };

		setPixelRatio(2);
		out.hiDpi = { log: record(() => L.createCanvas(100, 50, L.Color.hex('#ff0000'))), state: canvasState() };
		setPixelRatio(1);

		const container = document.createElement('div');
		Object.defineProperty(container, 'clientWidth', { value: 320 });
		Object.defineProperty(container, 'clientHeight', { value: 240 });
		document.body.appendChild(container);
		L.createCanvas(null, null, 'bad color!', false, container);
		out.inContainer = canvasState();

		out.onlyWidth = probe(() => ({
			returned: L.createCanvas(40) ?? null,
			warn: warn.mock.calls.at(-1),
			state: canvasState(),
		}));
		out.warnings = warn.mock.calls.length;

		L.createCanvas(200, 100);
		expect(out).toMatchSnapshot();
	});

	it('setCanvasSize, setAutoResize, showGuideLines', () => {
		L.createCanvas(200, 100);
		const resize = record(() => L.setCanvasSize(300, 150));
		const state = canvasState();
		const autoResize = (
			[
				[true, true],
				[true, false],
				[false, true],
			] as const
		).map(([e, o]) => {
			L.setAutoResize(e, o);
			return L.NOX_PV.autoResize;
		});
		L.setAutoResize(true);
		const autoResizeDefault = L.NOX_PV.autoResize;
		const guideLines = [true, false, 'true', 1].map((v) => {
			L.showGuideLines(v as boolean);
			return L.NOX_PV.bGuideLines;
		});
		L.setAutoResize(false);
		L.createCanvas(200, 100);
		expect({ resize, state, autoResize, autoResizeDefault, guideLines }).toMatchSnapshot();
	});
});

describe('camera', () => {
	beforeEach(() => {
		L.createCanvas(200, 100);
		L.camera.stop().stopFollow();
		L.camera.position.set(0, 0);
		L.camera.setMoveType('quadInOut');
	});

	it('position, bounds, follow', () => {
		const target = new L.Vector(30, 40);
		const out = {
			initial: { x: L.camera.x, y: L.camera.y, bounds: L.camera.getBounds(), following: L.camera.following },
			fromVector: new L.Camera(new L.Vector(5, 5)).position.array(),
			fromOther: new L.Camera({} as L.Vector).position.array(),
			follow: L.camera.follow(target).followPoint === target,
			followObject: L.camera.follow({ position: target }).followPoint === target,
			followBad: probe(() => L.camera.follow({} as L.Vector)),
			stopFollow: L.camera.stopFollow().following,
			setMoveType: [L.camera.setMoveType('linear').moveType, L.camera.setMoveType('nope' as 'linear').moveType],
			isNoxCam: L.NOX_PV.cam === L.camera,
		};
		expect(out).toMatchSnapshot();
	});

	it('move and moveTo are animated by the draw loop', () => {
		L.camera.setMoveType('linear');
		const frames: number[][] = [];
		const step = (ms: number) => {
			vi.advanceTimersByTime(ms);
			L.NOX_PV.then = Date.now() - 20;
			L.drawLoop();
			frames.push([...L.camera.position.array(), L.camera.moving ? 1 : 0]);
		};

		const moveReturn = L.camera.move(100, 50, 1000) === L.camera;
		const moveWhileMoving = L.camera.move(1, 1) ?? null;
		const move = L.NOX_PV.camera.move;
		const planned = move && { from: move.from.array(), length: move.length.array(), duration: move.duration };
		for (const ms of [0, 250, 500, 1000]) step(ms);

		L.camera.moveTo(new L.Vector(0, 0), 400);
		const plannedTo = L.NOX_PV.camera.move && {
			length: L.NOX_PV.camera.move.length.array(),
			duration: L.NOX_PV.camera.move.duration,
		};
		for (const ms of [200, 200]) step(ms);

		L.camera.move(new L.Vector(10, 0), 0);
		const vectorMoveDuration = L.NOX_PV.camera.move?.duration;
		L.camera.stop();

		const follower = new L.Vector(7, 8);
		L.camera.follow(follower);
		L.camera.move(5, 5);
		const followStoppedByMove = L.camera.following;
		L.camera.stop();
		L.camera.follow(follower);
		step(20);
		follower.set(9, 9);
		step(20);

		L.camera.setMoveType('linear');
		L.camera.moveType = 'nope';
		L.camera.move(1, 1);
		const badEasing = probe(() => L.drawLoop());
		L.camera.stop();
		L.camera.setMoveType('quadInOut');

		expect({
			moveReturn,
			moveWhileMoving,
			planned,
			plannedTo,
			vectorMoveDuration,
			followStoppedByMove,
			frames,
			badEasing,
		}).toMatchSnapshot();
	});
});

describe('draw loop', () => {
	beforeEach(() => {
		L.createCanvas(200, 100);
		L.camera.stop().stopFollow();
		L.camera.position.set(0, 0);
		L.camera.rotation = 0;
		L.camera.zoom = 1;
		L.NOX_PV.loop = true;
		L.NOX_PV.hasErrorThrown = false;
		L.NOX_PV.drawCond = () => true;
		L.NOX_PV.drawFunc = () => L.fillRect(1, 2, 3, 4);
		L.NOX_PV.drawHUDFunc = () => L.text('hud');
		L.NOX_PV.updateFunc = () => {};
		L.NOX_PV.bGuideLines = false;
		L.frameRate(60);
		L.NOX_PV.then = Date.now() - 20;
		L.NOX_PV.firstThen = Date.now() - 1000;
		L.NOX_PV.counter = 0;
		ctxLog.length = 0;
	});

	it('one frame', () => {
		const update = vi.fn();
		L.NOX_PV.updateFunc = update;
		const log = record(() => L.drawLoop());
		expect({
			log,
			rafCalls: raf.mock.calls.length,
			updateDelta: update.mock.calls,
			fps: L.fps,
			then: L.NOX_PV.then - NOW,
			counter: L.NOX_PV.counter,
			time_el: L.NOX_PV.time_el,
		}).toMatchSnapshot();
	});

	it('camera transform, guide lines, modules', () => {
		L.camera.position.set(10, 20);
		L.camera.rotation = 45;
		L.camera.zoom = 2;
		L.showGuideLines(true);
		setMouseX(150);
		setMouseY(20);

		const calls: string[] = [];
		class Mod extends L.NoxCanvasModule {
			override update = (delta: number) => calls.push(`update ${delta}`);
			override render = () => calls.push('render');
			override hud = () => calls.push('hud');
		}
		class UpdateOnly extends L.NoxCanvasModule {
			override update = () => calls.push('update-only');
		}
		const modules = [new Mod(), new UpdateOnly()];
		for (const m of modules) L.addModule(m);
		const registered = {
			modules: L.NOX_PV.modules.length,
			update: L.NOX_PV.updateModules.length,
			render: L.NOX_PV.renderingModules.length,
			hud: L.NOX_PV.hudModules.length,
		};

		const log = record(() => L.drawLoop());
		const mouseWorld = L.mouseWorldPos.array();

		for (const list of [L.NOX_PV.modules, L.NOX_PV.updateModules, L.NOX_PV.renderingModules, L.NOX_PV.hudModules]) {
			list.length = 0;
		}
		setMouseX(0);
		setMouseY(0);

		expect({
			log,
			mouseWorld,
			calls,
			registered,
			abstract: probe(() => new L.NoxCanvasModule()),
			notAModule: probe(() => L.addModule({} as L.NoxCanvasModule)),
		}).toMatchSnapshot();
	});

	it('throttling, draw condition, noLoop, error stop', () => {
		L.NOX_PV.then = Date.now() - 5;
		const throttled = record(() => L.drawLoop());

		L.NOX_PV.then = Date.now() - 20;
		L.setDrawCondition(() => false);
		const condFalse = record(() => L.drawLoop());
		L.setDrawCondition(null);
		const condKept = L.NOX_PV.drawCond();

		L.NOX_PV.drawCond = () => true;
		L.noLoop();
		raf.mockClear();
		L.NOX_PV.then = Date.now() - 20;
		const noLoopLog = record(() => L.drawLoop()).length;
		const rafAfterNoLoop = raf.mock.calls.length;

		L.NOX_PV.hasErrorThrown = true;
		const afterError = record(() => L.drawLoop());

		L.frameRate(-1);
		const intervalAfterNegative = L.NOX_PV.interval;
		L.frameRate(0);
		const intervalAtZero = L.NOX_PV.interval;
		L.frameRate(30);

		L.NOX_PV.timer = new L.Clock();
		vi.advanceTimersByTime(1500);
		const timer = [L.getSecondsPassed(), L.getMSPassed()];

		expect({
			throttled,
			condFalse,
			condKept,
			noLoopLog,
			rafAfterNoLoop,
			afterError,
			intervalAfterNegative,
			intervalAtZero,
			interval30: L.NOX_PV.interval,
			timer,
		}).toMatchSnapshot();
	});

	it('logPerformances prints a table every 720 frames', () => {
		const table = vi.spyOn(console, 'table').mockImplementation(() => {});
		L.logPerformances();
		L.NOX_PV.drawLoopInfo.it = 0;
		for (let i = 0; i < 720; i++) {
			L.NOX_PV.then = Date.now() - 20;
			L.drawLoop();
		}
		const printed = table.mock.calls.map(([data]) => Object.keys(data as object));
		L.NOX_PV.logPerfs = false;
		expect({ printed, it: L.NOX_PV.drawLoopInfo.it }).toMatchSnapshot();
	});
});

describe('inputs', () => {
	it('keyboard, mouse direction, swipe', () => {
		L.NOX_PV.keys = { KeyA: true, KeyB: false };
		const keys = ['KeyA', 'KeyB', 'KeyC'].map((k) => [k, L.isKeyDown(k) ?? null, L.isKeyUp(k)]);
		L.NOX_PV.keys = {};

		const dirs: unknown[] = [];
		L.NOX_PV.oldMouseX = 10;
		L.NOX_PV.oldMouseY = 10;
		for (const [x, y] of [
			[20, 20],
			[20, 0],
			[0, 0],
			[0, 20],
			[20, 10],
			[10, 20],
			[10, 0],
			[0, 10],
			[10, 10],
		] as const) {
			setMouseX(x);
			setMouseY(y);
			dirs.push(L.mouseDir());
		}
		L.NOX_PV.isPointerLocked = true;
		L.mouseDirection.x = 3;
		L.mouseDirection.y = -4;
		const locked = L.mouseDir();
		L.NOX_PV.isPointerLocked = false;
		setMouseX(0);
		setMouseY(0);

		L.NOX_PV.lastSwipe = 'left';
		const swipe = L.getSwipe();
		L.NOX_PV.lastSwipe = null;

		expect({ keys, dirs, locked, swipe, noSwipe: L.getSwipe() }).toMatchSnapshot();
	});

	it('browser helpers', () => {
		expect({
			isDevice: L.isDevice,
			frozen: Object.isFrozen(L.isDevice),
			documentSize: [L.documentWidth(), L.documentHeight()],
		}).toMatchSnapshot();
	});
});

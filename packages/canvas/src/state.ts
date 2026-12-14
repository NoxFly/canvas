import { fps } from './bindings';
import { colorTreatment } from './core/color/color';
import type { Vector } from './core/geometry/vector';
import {
	type EaseFunction,
	easeElastic,
	easeInBack,
	easeInCirc,
	easeInCubic,
	easeInElastic,
	easeInExpo,
	easeInOutBack,
	easeInOutCirc,
	easeInOutCubic,
	easeInOutElastic,
	easeInOutExpo,
	easeInOutQuad,
	easeInOutQuart,
	easeInOutQuint,
	easeInOutSine,
	easeInQuad,
	easeInQuart,
	easeInQuint,
	easeInSine,
	easeLinear,
	easeOutBack,
	easeOutCirc,
	easeOutCubic,
	easeOutElastic,
	easeOutExpo,
	easeOutQuad,
	easeOutQuart,
	easeOutQuint,
	easeOutSine,
} from './core/math/easing.helper';
import { type PerlinState, perlinState } from './core/noise/perlin';
import type { Time } from './core/time/time';
import type { Camera } from './runtime/camera';
import type { NoxCanvasModule } from './runtime/plugin';

/** Shape of the library's private state. */
export interface NoxPrivateState {
	updateFunc: (delta: number) => void;
	drawFunc: () => void;
	drawHUDFunc: () => void;
	hasErrorThrown: boolean;
	modules: NoxCanvasModule[];
	updateModules: NoxCanvasModule[];
	renderingModules: NoxCanvasModule[];
	hudModules: NoxCanvasModule[];
	notSetup?: boolean;
	inSetup?: boolean;
	logPerfs: boolean;
	drawLoopInfo: { it: number; t0: number; t1: number; t2: number; freq: number; start?: number };
	drawCond: () => boolean;
	camera: {
		enabled: boolean;
		move: { from: Vector; length: Vector; duration: number; start: Time } | null;
	};
	cam: Camera | null;
	lut: string[];
	bFill: boolean;
	bStroke: boolean;
	/** flat stack, 5 values per entry: bFill, bStroke, fontSize, fontFamily, offsetLineBlur */
	stateStack: (boolean | string | number)[];
	keys: Record<string, boolean>;
	isMouseDown: boolean;
	oldMouseX: number;
	oldMouseY: number;
	isPointerLocked: boolean;
	swipexDown: number | null;
	swipeyDown: number | null;
	/** 0: disabled, 1: on every resize, 2: once the resize ended */
	autoResize: number;
	lastSwipe: 'left' | 'right' | 'up' | 'down' | null;
	bGuideLines: boolean;
	fontSize: string;
	fontFamily: string;
	offsetLineBlur: number;
	loop: boolean;
	/** a number until the page has loaded, then a Time */
	timer: Time;
	now: number;
	then: number;
	firstThen: number;
	interval: number;
	delta: number;
	counter: number;
	time_el: number;
	pixels?: ImageData;
	resizeEndedCallback?: ReturnType<typeof setTimeout>;
	easeFuncMap?: Record<string, EaseFunction>;
	colorTreatment: (...oColor: any[]) => string | CanvasGradient | CanvasPattern;
	perlin: PerlinState;
	easeElastic: (type: string, t: number, b: number, c: number, d: number) => number;
}

// private vars
export const NOX_PV: NoxPrivateState = {
	updateFunc: () => {},
	drawFunc: () => {},
	drawHUDFunc: () => {},

	hasErrorThrown: false,

	modules: [],
	updateModules: [],
	renderingModules: [],
	hudModules: [],

	notSetup: true,
	logPerfs: false,
	drawLoopInfo: {
		it: 0,
		t0: 0, // start
		t1: 0, // update time
		t2: 0, // draw time
		freq: 720,
	},
	/**
	 * Default draw condition - run in every cases
	 * Do not use it. Use setDrawCondition instead.
	 */
	drawCond: () => true,

	camera: {
		enabled: true,
		move: null,
	},

	cam: null,

	lut: [],

	// either the fill | stroke is enable
	bFill: true,
	bStroke: true,
	// saved library state for push()/pop()
	stateStack: [],

	// pressed keys
	keys: {},
	// boolean - mouse down
	isMouseDown: false,
	// last frame mouse's position to know the mouse direction
	oldMouseX: 0,
	oldMouseY: 0,

	// boolean - pointer lock
	isPointerLocked: false,

	// swipe direction
	swipexDown: null,
	swipeyDown: null,
	// automatic canvas resizing
	autoResize: 0,
	// swipe direction
	lastSwipe: null,

	// guide lines (cyan)
	bGuideLines: false,

	// default text size & font-family
	fontSize: '12px',
	fontFamily: 'Monospace',

	offsetLineBlur: 0.5,

	loop: true,

	timer: 0 as unknown as Time,
	now: 0,
	then: Date.now(),
	firstThen: Date.now(),
	interval: 1000 / fps,
	delta: 0,
	counter: 0,
	time_el: 0,

	colorTreatment,

	perlin: perlinState,

	easeElastic,
};

for (let i = 0; i < 256; i++) {
	NOX_PV.lut[i] = (i < 16 ? '0' : '') + i.toString(16);
}

NOX_PV.easeFuncMap = {
	linear: easeLinear,
	quadIn: easeInQuad,
	quadOut: easeOutQuad,
	quadInOut: easeInOutQuad,
	sineIn: easeInSine,
	sineOut: easeOutSine,
	sineInOut: easeInOutSine,
	expoIn: easeInExpo,
	expoOut: easeOutExpo,
	expoInOut: easeInOutExpo,
	circIn: easeInCirc,
	circOut: easeOutCirc,
	circInOut: easeInOutCirc,
	cubicIn: easeInCubic,
	cubicOut: easeOutCubic,
	cubicInOut: easeInOutCubic,
	quartIn: easeInQuart,
	quartOut: easeOutQuart,
	quartInOut: easeInOutQuart,
	quintIn: easeInQuint,
	quintOut: easeOutQuint,
	quintInOut: easeInOutQuint,
	backIn: easeInBack,
	backOut: easeOutBack,
	backInOut: easeInOutBack,
	elasticIn: easeInElastic,
	elasticOut: easeOutElastic,
	elasticInOut: easeInOutElastic,
};

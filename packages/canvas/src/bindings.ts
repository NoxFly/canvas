/**
 * Public mutable bindings of the library (v1 globals: ctx, canvas, width, mouseX…).
 * They are read live by consumers; only this module assigns them, through the setters below.
 */

/**
 * @vars CANVAS PUBLIC VARS
 * read-only, do not modify it
 */
/** @type {CanvasRenderingContext2D} */
export let ctx: CanvasRenderingContext2D = null!;

/** @type {HTMLCanvasElement} */
export let canvas: HTMLCanvasElement = null!;

export let width = 0,
	height = 0,
	mouseX = 0,
	mouseY = 0,
	fps = 60;

/** @type {{ x: number, y: number }} */
export let dragPoint: { x: number; y: number } | null = null;

/** @type {Uint8ClampedArray} */
export var pixels: Uint8ClampedArray | undefined = undefined;

// the minimum between document width & document height
export let MIN_DOC_SIZE: number;

// Internal setters: an ES module cannot assign a binding it imports.
// Not exported by the package entry points.
export const setCtx = (value: CanvasRenderingContext2D) => {
	ctx = value;
};
export const setCanvas = (value: HTMLCanvasElement) => {
	canvas = value;
};
export const setWidth = (value: number) => {
	width = value;
};
export const setHeight = (value: number) => {
	height = value;
};
export const setMouseX = (value: number) => {
	mouseX = value;
};
export const setMouseY = (value: number) => {
	mouseY = value;
};
export const setFps = (value: number) => {
	fps = value;
};
export const setDragPoint = (value: { x: number; y: number } | null) => {
	dragPoint = value;
};
export const setPixels = (value: Uint8ClampedArray | undefined) => {
	pixels = value;
};
export const setMinDocSize = (value: number) => {
	MIN_DOC_SIZE = value;
};

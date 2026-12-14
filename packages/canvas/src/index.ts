/**
 * ES module entry: every public binding of the library.
 * Importing it has side effects (the page load listener that runs `setup()`).
 * Internal helpers (binding setters, NOX_PV parts) are not exported.
 */
export { canvas, ctx, dragPoint, fps, height, MIN_DOC_SIZE, mouseX, mouseY, pixels, width } from './bindings';
export type { HslaObject, RgbaObject } from './core/color/color';
export { Color } from './core/color/color';
export { hslToRgb, rgbToHsl } from './core/color/convert.helper';
export { NAMED_COLORS } from './core/color/named-colors';
export { Delaunay } from './core/geometry/delaunay';
export {
	circleCircle,
	circleRect,
	closestPointOnSegment,
	distanceToSegment,
	raySegment,
	segmentIntersection,
} from './core/geometry/intersect.helper';
export type { CanvasTransform, Matrix2DLike } from './core/geometry/mat3';
export { Mat3 } from './core/geometry/mat3';
export { Matrix } from './core/geometry/matrix';
export type { PoissonDiskOptions } from './core/geometry/poisson.helper';
export { poissonDisk } from './core/geometry/poisson.helper';
export { convexHull, pointInPolygon, polygonArea, polygonCentroid } from './core/geometry/polygon.helper';
export type { RectLike } from './core/geometry/rect';
export { Rect } from './core/geometry/rect';
export type { ArcCenter, PathCommand, PathSource, Polyline } from './core/geometry/svg-path';
export {
	arcToCenter,
	flattenPath,
	parseSvgPath,
	pathBounds,
	pathLength,
	pointAtLength,
	serializePath,
} from './core/geometry/svg-path';
export type {
	Swizzles,
	Vec,
	Vec2Like,
	Vec2Swizzles,
	Vec3Like,
	Vec3Swizzles,
	Vec4Like,
	Vec4Swizzles,
	VecLike,
} from './core/geometry/vec';
export { VEC_EPSILON, Vec2, Vec3, Vec4 } from './core/geometry/vec';
export { Vector } from './core/geometry/vector';
export { angleBetweenVectors, angleToVector, dist, mag, vectorToAngle } from './core/geometry/vector.helper';
export { angleDifference, HALF_PI, normalizeAngle, PI, TAU, toDegrees, toRadians } from './core/math/angle.helper';
export type { EaseFunction, EasingName } from './core/math/easing.helper';
export {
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
	easings,
} from './core/math/easing.helper';
export {
	defaultRandom,
	Random,
	random,
	randomGaussian,
	randomInt,
	randomSeed,
} from './core/math/random.helper';
export {
	abs,
	approxEqual,
	ceil,
	clamp,
	exp,
	floor,
	inverseLerp,
	lerp,
	log,
	log10,
	max,
	min,
	pow,
	remap,
	round,
	smoothstep,
	sqrt,
	trunc,
	wrap,
} from './core/math/scalar.helper';
export type { VarianceOptions } from './core/math/stats.helper';
export { mean, median, mode, std, sum, variance } from './core/math/stats.helper';
export { acos, asin, atan, atan2, cos, cosh, sin, sinh, tan } from './core/math/trigonometry.helper';
export type { FbmOptions, NoiseFunction2D } from './core/noise/noise';
export { fbm, noiseSeed, perlin, simplex } from './core/noise/noise';
export { PerlinNoise } from './core/noise/perlin';
export type { NoiseSeed } from './core/noise/permutation.helper';
export { SimplexNoise } from './core/noise/simplex';
export type { QuadtreeNodeInfo, QuadtreeOptions } from './core/spatial/quadtree';
export { Quadtree } from './core/spatial/quadtree';
export { SpatialHash } from './core/spatial/spatial-hash';
export { Clock } from './core/time/clock';
export { generateUUID } from './core/utils/uuid.helper';
export { documentHeight, documentWidth, isDevice } from './platform/browser';
export type { DebugPlugin, DebugPluginOptions } from './plugins/debug';
export { debugPlugin } from './plugins/debug';
export {
	createImageData,
	drawImage,
	getImageData,
	loadPixels,
	putImageData,
	updatePixels,
} from './render/canvas2d/image';
export type { Paint } from './render/canvas2d/paint';
export {
	arcTo,
	beginPath,
	bezierCurveTo,
	clip,
	closePath,
	commandsToPath2D,
	drawFocusIfNeeded,
	isPointInPath,
	isPointInStroke,
	lineTo,
	moveTo,
	path,
	quadraticCurveTo,
	svgPath2D,
} from './render/canvas2d/path';
export {
	arc,
	circle,
	clearRect,
	fillRect,
	line,
	polyline,
	rect,
	roundRect,
	strokeRect,
} from './render/canvas2d/shapes';
export {
	background,
	createLinearGradient,
	createPattern,
	disableSmoothing,
	enableSmoothing,
	fill,
	getLineDash,
	globalAlpha,
	globalCompositeOperation,
	linecap,
	lineDashOffset,
	lineJoin,
	makeLinearGradient,
	noFill,
	noStroke,
	removeShadow,
	setLineDash,
	setShadow,
	setSmoothingQuality,
	stroke,
	strokeWeight,
} from './render/canvas2d/style';
export { alignText, fontFamily, fontSize, measureText, setFont, text } from './render/canvas2d/text';
export { getTransform, resetTransform, rotate, scale, setTransform, translate } from './render/canvas2d/transform';
export type { ArcMode, ColorStop, PaintArgs, Points } from './render/graphics';
export { Graphics } from './render/graphics';
export { loadImage } from './render/load-image';
export { Path } from './render/path';
export { pop, push } from './render/render-state';
export { Camera, camera, mouseWorldPos } from './runtime/camera';
export { isKeyDown, isKeyUp } from './runtime/input/keyboard';
export { getSwipe, mouseDir, mouseDirection } from './runtime/input/pointer';
export {
	drawLoop,
	frameRate,
	getMSPassed,
	getSecondsPassed,
	logPerformances,
	noLoop,
	setDrawCondition,
} from './runtime/loop';
export { addModule, NoxCanvasModule } from './runtime/plugin';
export { createCanvas, setAutoResize, setCanvasSize, showGuideLines } from './runtime/surface';
export type { CameraAnchor, CameraOptions, CameraTween, FollowOptions } from './sketch/camera';
export { Camera as SketchCamera } from './sketch/camera';
export type { ErrorOutcome, ErrorPolicy } from './sketch/error-policy';
export type { FrameLoopOptions, FrameTick } from './sketch/frame-loop';
export { FrameLoop } from './sketch/frame-loop';
export type {
	InputEventMap,
	InputHost,
	InputOptions,
	SketchDragEvent,
	SketchPointerEvent,
	SketchSwipeEvent,
	SketchWheelEvent,
	SwipeDirection,
} from './sketch/input';
export { GamepadState, Input, PointerState } from './sketch/input';
export type { Plugin } from './sketch/plugin';
export type { SketchOptions, SketchPhase, WorldOrigin } from './sketch/sketch';
export { createSketch, Sketch } from './sketch/sketch';
export type { SurfaceOptions, SurfaceResizeListener, SurfaceSize } from './sketch/surface';
export { Surface } from './sketch/surface';
export type { TickerClient, TickerOptions } from './sketch/ticker';
export { createTicker, Ticker } from './sketch/ticker';
export type { NoxPrivateState } from './state';
export { NOX_PV } from './state';

import './runtime/bootstrap';

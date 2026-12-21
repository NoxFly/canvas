/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * ES module entry: every public binding of the library, without side effects.
 * The global mode (`@noxfly/canvas/global`) is a separate entry.
 */
export type { HslaObject, RgbaObject } from "./core/color/color";
export { Color } from "./core/color/color";
export { hslToRgb, rgbToHsl } from "./core/color/convert.helper";
export { NAMED_COLORS } from "./core/color/named-colors";
export { Delaunay } from "./core/geometry/delaunay";
export {
    circleCircle,
    circleRect,
    closestPointOnSegment,
    distanceToSegment,
    raySegment,
    segmentIntersection,
} from "./core/geometry/intersect.helper";
export type { CanvasTransform, Matrix2DLike } from "./core/geometry/mat3";
export { Mat3 } from "./core/geometry/mat3";
export { Mat4 } from "./core/geometry/mat4";
export { Matrix } from "./core/geometry/matrix";
export type { PoissonDiskOptions } from "./core/geometry/poisson.helper";
export { poissonDisk } from "./core/geometry/poisson.helper";
export { convexHull, pointInPolygon, polygonArea, polygonCentroid } from "./core/geometry/polygon.helper";
export type { AxisAngle, EulerOrder, QuatLike } from "./core/geometry/quat";
export { Quat } from "./core/geometry/quat";
export type { RectLike } from "./core/geometry/rect";
export { Rect } from "./core/geometry/rect";
export type { ArcCenter, PathCommand, PathSource, Polyline } from "./core/geometry/svg-path";
export {
    arcToCenter,
    flattenPath,
    parseSvgPath,
    pathBounds,
    pathLength,
    pointAtLength,
    serializePath,
} from "./core/geometry/svg-path";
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
} from "./core/geometry/vec";
export { VEC_EPSILON, Vec2, Vec3, Vec4 } from "./core/geometry/vec";
export { angleDifference, HALF_PI, normalizeAngle, PI, TAU, toDegrees, toRadians } from "./core/math/angle.helper";
export type { EaseFunction, EasingName } from "./core/math/easing.helper";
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
} from "./core/math/easing.helper";
export {
    defaultRandom,
    Random,
    random,
    randomGaussian,
    randomInt,
    randomSeed,
} from "./core/math/random.helper";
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
} from "./core/math/scalar.helper";
export type { VarianceOptions } from "./core/math/stats.helper";
export { mean, median, mode, std, sum, variance } from "./core/math/stats.helper";
export { acos, asin, atan, atan2, cos, cosh, sin, sinh, tan } from "./core/math/trigonometry.helper";
export type { FbmOptions, NoiseFunction2D } from "./core/noise/noise";
export { fbm, noiseSeed, perlin, simplex, worley } from "./core/noise/noise";
export { PerlinNoise } from "./core/noise/perlin";
export type { NoiseSeed } from "./core/noise/permutation.helper";
export { SimplexNoise } from "./core/noise/simplex";
export type { WorleyCell, WorleyDistance, WorleyOptions } from "./core/noise/worley";
export { WorleyNoise } from "./core/noise/worley";
export type { QuadtreeNodeInfo, QuadtreeOptions } from "./core/spatial/quadtree";
export { Quadtree } from "./core/spatial/quadtree";
export { SpatialHash } from "./core/spatial/spatial-hash";
export { Clock } from "./core/time/clock";
export { generateUUID } from "./core/utils/uuid.helper";
export type { DebugPlugin, DebugPluginOptions } from "./plugins/debug";
export { debugPlugin } from "./plugins/debug";
export type { Animatable, AnimatorParams, AnimatorTransition, SpriteAnimatorOptions } from "./render/animator";
export { SpriteAnimator } from "./render/animator";
export { canvas2d } from "./render/canvas2d-renderer";
export { setDefaultRenderer } from "./render/default-renderer";
export type {
    BlendMode,
    Canvas2dFilter,
    FilterChain,
    FilterContext,
    FilterInput,
    FilterMargin,
    FilterPass,
    FilterSource,
} from "./render/filter";
export type { ColorStop, GradientType, PatternRepetition } from "./render/gradient";
export { Gradient, Pattern } from "./render/gradient";
export type { SpriteOptions, TextDrawable } from "./render/graphics";
export { Graphics } from "./render/graphics";
export type { ImageSource } from "./render/image-source";
export { loadImage } from "./render/load-image";
export type { MeshData } from "./render/mesh";
export type { NineSliceBorders, NineSliceOptions, NineSlicePiece } from "./render/nine-slice";
export { NineSlice } from "./render/nine-slice";
export type { Paint, PaintArgs, PaintValue } from "./render/paint";
export { Path } from "./render/path";
export { commandsToPath2D, svgPath2D } from "./render/path2d";
export type { RenderTextureOptions } from "./render/render-texture";
export { createRenderTexture, RenderTexture } from "./render/render-texture";
export type {
    ArcMode,
    GlyphField,
    GlyphRun,
    ParticleRun,
    ParticleShape,
    Points,
    Renderer,
    RendererFactory,
    RendererKind,
    ShapeColumns,
    ShapeRun,
} from "./render/renderer";
export type { ShaderOptions, UniformValue } from "./render/shader";
export { Shader, shader } from "./render/shader";
export type {
    AtlasData,
    AtlasFrameData,
    AtlasSlice,
    AtlasTag,
    FrameRef,
    GridOptions,
    SheetSlice,
    SpriteAnimationOptions,
    SpriteFrame,
    SpriteSheetExtras,
} from "./render/sprite";
export { SpriteAnimation, SpriteSheet } from "./render/sprite";
export type { CameraAnchor, CameraOptions, CameraTween, FitOptions, FollowOptions } from "./sketch/camera";
export { Camera } from "./sketch/camera";
export type { ErrorOutcome, ErrorPolicy } from "./sketch/error-policy";
export type { FrameLoopOptions, FrameTick } from "./sketch/frame-loop";
export { FrameLoop } from "./sketch/frame-loop";
export type {
    InputEventMap,
    InputHost,
    InputOptions,
    PinchPhase,
    SketchDragEvent,
    SketchPinchEvent,
    SketchPointerEvent,
    SketchSwipeEvent,
    SketchWheelEvent,
    SwipeDirection,
} from "./sketch/input";
export { GamepadState, Input, PointerState } from "./sketch/input";
export type { DomPlatformOptions, Platform, PlatformEventMap, PlatformHandler } from "./sketch/platform";
export { domPlatform } from "./sketch/platform";
export type { Plugin } from "./sketch/plugin";
export type { Simulation, SimulationFile, SimulationOption, SimulationSettings } from "./sketch/simulation";
export type { SketchOptions, SketchPhase, WorldOrigin } from "./sketch/sketch";
export { createSketch, Sketch } from "./sketch/sketch";
export type { SurfaceOptions, SurfaceResizeListener, SurfaceSize } from "./sketch/surface";
export { Surface } from "./sketch/surface";
export type { TickerClient, TickerOptions } from "./sketch/ticker";
export { createTicker, Ticker } from "./sketch/ticker";

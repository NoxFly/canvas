/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/capture`: pictures and videos of a sketch. `capture()` is the plugin that reads the canvas right
 * after a frame (WebGL included, without `preserveDrawingBuffer`): `png()` (high resolution with `pixelRatio`),
 * `save()` (PNG, JPEG, WebP, SVG), `svg()` (the frame drawn again by an {@link SvgRenderer}), `record()` (a video in
 * real time). `download()` saves a file. Without side effects.
 */
export type { CaptureOptions, ImageOptions, SaveOptions } from "./capture";
export { Capture, capture } from "./capture";
export { download } from "./download";
export type { RecordFormat, RecordOptions } from "./recorder";
export { Recorder } from "./recorder";
export type { SvgRendererOptions } from "./svg-renderer";
export { SvgRenderer } from "./svg-renderer";

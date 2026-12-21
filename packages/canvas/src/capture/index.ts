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
 * `save()` (PNG, JPEG, WebP, SVG), `svg()` (the frame drawn again by an {@link SvgRenderer}), `record()` (a video, an
 * animated GIF or a zip of PNG frames, in real time or frame-perfect). `download()` saves a file, `encodeGif()` and
 * `zipFiles()` make one. Without side effects.
 */
export type { CaptureOptions, ImageOptions, SaveOptions } from "./capture";
export { Capture, capture } from "./capture";
export { download } from "./download";
export type { GifFrame, GifOptions } from "./gif";
export { encodeGif } from "./gif";
export type { RecordFormat, RecordOptions } from "./recorder";
export { Recorder } from "./recorder";
export type { SvgRendererOptions } from "./svg-renderer";
export { SvgRenderer } from "./svg-renderer";
export type { ZipEntry, ZipOptions } from "./zip";
export { zipFiles } from "./zip";

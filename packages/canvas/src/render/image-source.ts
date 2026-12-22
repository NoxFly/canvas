/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { RenderTexture } from "./render-texture";

/** Where a render texture keeps its version, on its canvas: the WebGL texture cache reads it from there. @internal */
export const VERSION: unique symbol = Symbol.for("@noxfly/canvas:version") as never;

/** An image, or a {@link RenderTexture}: what `image()`, `pattern()`, sprite sheets and 9-slices take. */
export type ImageSource = CanvasImageSource | RenderTexture;

/** The picture to draw, whether an image or a render texture was given. */
export function imageOf(source: ImageSource): CanvasImageSource {
    const texture = source as Partial<RenderTexture>;
    return typeof texture.invalidate === "function" && texture.canvas ? texture.canvas : (source as CanvasImageSource);
}

/** The version of a canvas made by a {@link RenderTexture}, `undefined` for any other source. @internal */
export function versionOf(source: object): number | undefined {
    const version = (source as Record<symbol, unknown>)[VERSION];
    return typeof version === "number" ? version : undefined;
}

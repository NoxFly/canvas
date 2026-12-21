/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

export type { FilterData } from "../world/filter-data";
/**
 * `@noxfly/canvas/filters`: filters of a drawing, of a group (`g.layer()`) or of the whole screen, on Canvas2D and on
 * WebGL2. The color filters cost no layer: `g.push().filter(grayscale()).image(photo, 0, 0).pop()`. The others read
 * their neighbours (`blur`, `dropShadow`, `glow`, `outline`, `pixelate`): what they filter is drawn into a layer.
 */
export type { AsFilterOptions } from "./as-filter";
export { asFilter } from "./as-filter";
export type { BlurUniforms } from "./blur";
export { blur } from "./blur";
export type { AmountUniforms, AngleUniforms, ColorFilter, Filter, MatrixUniforms, TintUniforms } from "./color";
export { brightness, colorMatrix, contrast, grayscale, hueRotate, invert, saturate, sepia, tint } from "./color";
export type { DropShadowOptions, DropShadowUniforms, GlowOptions, GlowUniforms } from "./drop-shadow";
export { dropShadow, glow } from "./drop-shadow";
export type { OutlineOptions, OutlineUniforms } from "./outline";
export { outline } from "./outline";
export type { PixelateUniforms } from "./pixelate";
export { pixelate } from "./pixelate";
export { filterFromJSON, registerFilters } from "./registry";

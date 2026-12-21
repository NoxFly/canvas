/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/filters`: filters of the colors of a drawing, for `g.filter()`, on Canvas2D and on WebGL2.
 * `g.push().filter(grayscale()).image(photo, 0, 0).pop()`.
 */
export type { AmountUniforms, AngleUniforms, ColorFilter, MatrixUniforms, TintUniforms } from "./color";
export { brightness, colorMatrix, contrast, grayscale, hueRotate, invert, saturate, sepia, tint } from "./color";

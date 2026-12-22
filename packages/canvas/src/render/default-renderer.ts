/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { canvas2d } from "./canvas2d-renderer";
import type { RendererFactory } from "./renderer";

let factory: RendererFactory | null = null;

/**
 * Sets the renderer of every sketch created afterwards without a `renderer` option: the way to run
 * a whole page, global mode included, on WebGL2: `setDefaultRenderer(webgl())`. `null` goes back to `canvas2d()`.
 */
export function setDefaultRenderer(renderer: RendererFactory | null): void {
    factory = renderer;
}

/** The factory `setDefaultRenderer()` set, or `canvas2d()`. @internal */
export function defaultRenderer(): RendererFactory {
    return factory ?? canvas2d();
}

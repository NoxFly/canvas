/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Graphics } from "../render/graphics";

/** World units per pixel on the screen in the current space of `g`: lines keep their width at any zoom. */
export function pixelSize(g: Graphics): number {
    const [a, b, c, d] = g.renderer.getTransform();
    const scale = Math.sqrt(Math.abs(a * d - b * c));

    if (scale === 0) {
        return 1;
    }

    return g.pixelRatio / scale;
}

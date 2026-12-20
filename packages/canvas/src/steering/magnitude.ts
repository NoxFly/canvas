/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** The length of (x, y). `Math.hypot` guards against overflow, and is several times slower for it. */
export function magnitude(x: number, y: number): number {
    return Math.sqrt(x * x + y * y);
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Loads an image; await it in an async `setup` before drawing it:
 * ```
 * async setup() { sprite = await loadImage('./sprite.png'); }
 * ```
 * `crossOrigin` (`'anonymous'`) is needed to read the pixels of an image from another origin.
 */
export function loadImage(src: string, crossOrigin?: "anonymous" | "use-credentials"): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();

        if (crossOrigin) {
            image.crossOrigin = crossOrigin;
        }

        image.onload = (): void => resolve(image);
        image.onerror = (): void => reject(new Error(`loadImage: cannot load "${src}"`));
        image.src = src;
    });
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** Without `Image` (in a worker): the file is fetched and decoded into an `ImageBitmap`. */
async function loadBitmap(src: string, crossOrigin?: "anonymous" | "use-credentials"): Promise<ImageBitmap> {
    const init: RequestInit = crossOrigin === "use-credentials" ? { credentials: "include" } : {};
    const response = await fetch(src, init);

    if (!response.ok) {
        throw new Error(`loadImage: cannot load "${src}" (${response.status})`);
    }

    const blob = await response.blob();
    return createImageBitmap(blob);
}

/**
 * Loads an image; await it in an async `setup` before drawing it:
 * ```
 * async setup() { sprite = await loadImage("./sprite.png"); }
 * ```
 * `crossOrigin` (`'anonymous'`) is needed to read the pixels of an image from another origin.
 * The image is decoded before the promise resolves, so its first drawing does not stall on it.
 * In a worker, where there is no `Image`, it is an `ImageBitmap`.
 */
export async function loadImage(
    src: string,
    crossOrigin?: "anonymous" | "use-credentials",
): Promise<HTMLImageElement | ImageBitmap> {
    if (typeof Image === "undefined") {
        return loadBitmap(src, crossOrigin);
    }

    const image = new Image();

    if (crossOrigin) {
        image.crossOrigin = crossOrigin;
    }

    await new Promise<void>((resolve, reject) => {
        image.onload = (): void => resolve();
        image.onerror = (): void => reject(new Error(`loadImage: cannot load "${src}"`));
        image.src = src;
    });

    // the image is loaded and can be drawn: a picture the browser fails to decode ahead is decoded when drawn
    await image.decode().catch(() => undefined);
    return image;
}

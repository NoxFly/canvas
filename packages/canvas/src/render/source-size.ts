/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

interface SizedSource {
    width: number | { baseVal: { value: number } };
    height: number | { baseVal: { value: number } };
}

/** The size of an image in its own pixels: `[width, height]`, `[0, 0]` while a picture is loading. */
export function sourceSize(image: CanvasImageSource): [number, number] {
    if ("naturalWidth" in image) {
        return [image.naturalWidth, image.naturalHeight];
    }

    if ("videoWidth" in image) {
        return [image.videoWidth, image.videoHeight];
    }

    if ("displayWidth" in image) {
        return [image.displayWidth, image.displayHeight];
    }

    const { width, height } = image as SizedSource;
    const sourceWidth = typeof width === "number" ? width : width.baseVal.value;
    const sourceHeight = typeof height === "number" ? height : height.baseVal.value;
    return [sourceWidth, sourceHeight];
}

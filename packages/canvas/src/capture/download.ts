/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** Types of the texts given to `download()`, by extension. */
const TEXT_TYPES: Readonly<Record<string, string>> = {
    svg: "image/svg+xml",
    json: "application/json",
};

/** The extension of a file name, in lower case, without the dot; `""` without one. */
export function extensionOf(filename: string): string {
    const name = filename.slice(filename.lastIndexOf("/") + 1);
    const dot = name.lastIndexOf(".");
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** `filename`, with `.extension` added when it has none. */
export function withExtension(filename: string, extension: string): string {
    return extensionOf(filename) === "" ? `${filename}.${extension}` : filename;
}

/**
 * Saves `data` as a file in the downloads of the browser: a `Blob` (an image, a video), or a text (an SVG
 * document, JSON). Only on a page, not in a worker.
 * ```
 * download(await cap.png(), "poster.png");
 * ```
 */
export function download(data: Blob | string, filename: string): void {
    if (typeof document === "undefined") {
        throw new Error("download: there is no page to download from (in a worker?)");
    }

    const type = TEXT_TYPES[extensionOf(filename)] ?? "text/plain";
    const blob = typeof data === "string" ? new Blob([data], { type }) : data;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.style.display = "none";
    document.body.append(link);
    link.click();
    link.remove();

    // the browser reads the file from the URL after the click: let it go a little later
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

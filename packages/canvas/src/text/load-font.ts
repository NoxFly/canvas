/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { LoaderContext } from "../assets/types";
import { loadImage } from "../render/load-image";
import { BitmapFont, type BitmapFontOptions } from "./bitmap-font";
import { parseBmfont } from "./parse-bmfont";

/** Settings of {@link loadFont}. */
export interface LoadFontOptions extends BitmapFontOptions {
    /** To read the pages from another origin. */
    crossOrigin?: "anonymous" | "use-credentials";
}

/** The text of a file; a missing one (404, 500…) is an error, which `fetch` alone does not make it. */
async function fetchText(url: string): Promise<string> {
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error(`loadFont: cannot load "${url}" (${response.status})`);
    }

    return response.text();
}

/** `file` next to `url`, unless it is absolute. */
function besides(url: string, file: string): string {
    if (/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(file)) {
        return file;
    }

    const path = url.split(/[?#]/)[0] ?? url;
    return path.slice(0, path.lastIndexOf("/") + 1) + file;
}

/** The font of a file whose pages `page` loads. */
async function fontOf(
    text: string,
    page: (file: string) => Promise<CanvasImageSource>,
    options: BitmapFontOptions,
): Promise<BitmapFont> {
    const data = parseBmfont(text);
    const pages = await Promise.all(data.pages.map(page));
    return new BitmapFont(data, pages, options);
}

/**
 * Loads a bitmap font: a BMFont file (text or XML `.fnt`, or JSON) and its pages, relative to it.
 *
 * ```js
 * const pixel = await loadFont("fonts/pixel.fnt");
 * const title = textBlock("Level 1", { font: pixel, size: 32 });
 * ```
 */
export async function loadFont(url: string, options: LoadFontOptions = {}): Promise<BitmapFont> {
    const text = await fetchText(url);
    const { crossOrigin, ...settings } = options;
    return fontOf(
        text,
        (file: string): Promise<CanvasImageSource> => loadImage(besides(url, file), crossOrigin),
        settings,
    );
}

/**
 * The loader of bitmap fonts for `loadAssets()`, which the import does not register (no side effect): the pages go
 * through the cache and the progress of the manifest.
 *
 * ```js
 * registerLoader("bitmapFont", ["fnt"], fontLoader);
 * const { pixel } = await loadAssets({ pixel: "fonts/pixel.fnt" });
 * ```
 */
export async function fontLoader(context: LoaderContext): Promise<BitmapFont> {
    const text = await fetchText(context.url);
    const crossOrigin = context.spec.crossOrigin;
    const settings = crossOrigin ? { crossOrigin } : {};
    return fontOf(text, (file: string): Promise<CanvasImageSource> => context.load("image", file, settings), {});
}

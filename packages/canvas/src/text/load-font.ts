/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { LoaderContext } from "../assets/types";
import { loadImage } from "../render/load-image";
import { BitmapFont, type BitmapFontData, type BitmapFontOptions } from "./bitmap-font";
import { parseBmfont } from "./parse-bmfont";
import { isMsdfAtlas, parseMsdfAtlas } from "./parse-msdf";

/** Settings of {@link loadFont}. */
export interface LoadFontOptions extends BitmapFontOptions {
    /** To read the pages from another origin. */
    crossOrigin?: "anonymous" | "use-credentials";
    /** The atlas picture of a JSON file of msdf-atlas-gen, which does not name it. Default: its name in `.png`. */
    page?: string;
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

/** The file of the atlas of a JSON file of msdf-atlas-gen at `url`: `page`, or the same name in `.png`. */
function atlasOf(url: string, page: string | undefined): string {
    if (page !== undefined) {
        return page;
    }

    const path = url.split(/[?#]/)[0] ?? url;
    const name = path.slice(path.lastIndexOf("/") + 1);
    const dot = name.lastIndexOf(".");
    return `${dot > 0 ? name.slice(0, dot) : name}.png`;
}

/** What a font file says: BMFont (text, XML, JSON) or msdf-atlas-gen, its atlas named after `url`. */
function dataOf(text: string, url: string, page: string | undefined): BitmapFontData {
    const trimmed = text.trimStart();

    if (trimmed.startsWith("{")) {
        const json = JSON.parse(trimmed) as Readonly<Record<string, unknown>>;

        if (isMsdfAtlas(json)) {
            return { ...parseMsdfAtlas(json), pages: [atlasOf(url, page)] };
        }

        return parseBmfont(json);
    }

    return parseBmfont(trimmed);
}

/** The font of a file whose pages `page` loads. */
async function fontOf(
    data: BitmapFontData,
    page: (file: string) => Promise<CanvasImageSource>,
    options: BitmapFontOptions,
): Promise<BitmapFont> {
    const pages = await Promise.all(data.pages.map(page));
    return new BitmapFont(data, pages, options);
}

/**
 * Loads a bitmap font: a BMFont file (text or XML `.fnt`, or JSON, with its `distanceField`) and its pages, or the
 * JSON file of msdf-atlas-gen and its atlas (`page`, by default the same name in `.png`), relative to it.
 *
 * ```js
 * const pixel = await loadFont("fonts/pixel.fnt");
 * const mono = await loadFont("fonts/dm-mono-msdf.json");   // and fonts/dm-mono-msdf.png
 * const title = textBlock("Level 1", { font: mono, size: 64, outline: { color: "#000", width: 3 } });
 * ```
 */
export async function loadFont(url: string, options: LoadFontOptions = {}): Promise<BitmapFont> {
    const text = await fetchText(url);
    const { crossOrigin, page, ...settings } = options;
    return fontOf(
        dataOf(text, url, page),
        (file: string): Promise<CanvasImageSource> => loadImage(besides(url, file), crossOrigin),
        settings,
    );
}

/**
 * The loader of bitmap fonts for `loadAssets()`, which the import does not register (no side effect): the pages go
 * through the cache and the progress of the manifest. A JSON file of msdf-atlas-gen takes the atlas of its name.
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
    return fontOf(
        dataOf(text, context.url, undefined),
        (file: string): Promise<CanvasImageSource> => context.load("image", file, settings),
        {},
    );
}

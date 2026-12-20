/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { loadAtlasAsset, loadFontAsset, loadGlslAsset, loadImageAsset, loadJsonAsset, loadTextAsset } from "./loaders";
import type { AssetLoader } from "./types";

/** The loader of each kind. */
const loaders = new Map<string, AssetLoader>([
    ["image", loadImageAsset],
    ["json", loadJsonAsset],
    ["text", loadTextAsset],
    ["glsl", loadGlslAsset],
    ["font", loadFontAsset],
    ["atlas", loadAtlasAsset],
]);

const kinds = new Map<string, string>([
    ...["png", "jpg", "jpeg", "webp", "gif", "avif", "svg"].map(extension => [extension, "image"] as const),
    ["json", "json"],
    ["txt", "text"],
    ...["glsl", "frag", "vert"].map(extension => [extension, "glsl"] as const),
    ...["woff", "woff2", "ttf", "otf"].map(extension => [extension, "font"] as const),
]);

/**
 * Teaches `loadAssets` a kind of file: the loader gets the address and loads what it finds there, other files
 * included (`context.load()`). `extensions` are the ones that give the kind without a `type` (no dot, lowercase).
 * Add the kind to `AssetKinds` (and the extensions to `AssetExtensions`) for the types of the result.
 */
export function registerLoader(kind: string, extensions: readonly string[], loader: AssetLoader): void {
    loaders.set(kind, loader);

    for (const extension of extensions) {
        kinds.set(extension.toLowerCase(), kind);
    }
}

export function loaderOf(kind: string): AssetLoader | undefined {
    return loaders.get(kind);
}

/** The kind an address loads as, from its extension; `undefined` when it is not known. */
export function kindOfUrl(url: string): string | undefined {
    const file = url.split(/[?#]/)[0] ?? url;
    const dot = file.lastIndexOf(".");
    return dot < 0 ? undefined : kinds.get(file.slice(dot + 1).toLowerCase());
}

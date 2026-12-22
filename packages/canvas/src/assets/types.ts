/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { NormalsSource } from "../render/normal-map";
import type { SpriteSheet } from "../render/sprite";

/**
 * What each kind of asset loads to. Other entries (`@noxfly/canvas/tilemap` adds its own) extend it by
 * declaration merging.
 */
export interface AssetKinds {
    /** An `ImageBitmap` in a worker, where there is no `Image`. */
    image: HTMLImageElement | ImageBitmap;
    // biome-ignore lint/suspicious/noExplicitAny: a `.json` file is an atlas or any data, known only when read
    json: any;
    text: string;
    /**
     * A shader written in a file of its own, its `#include "./other.glsl"` lines replaced by those files (relative
     * to the file that includes them, each file once) and the lines of each file marked, so that an error of the
     * compiler names the file and the line. `#include <fbm>` lines are left to `resolveIncludes()` of
     * `@noxfly/canvas/shaders`.
     */
    glsl: string;
    font: FontFace;
    atlas: SpriteSheet;
}

/** The kind each file extension loads as, when the entry gives no `type`. */
export interface AssetExtensions {
    png: "image";
    jpg: "image";
    jpeg: "image";
    webp: "image";
    gif: "image";
    avif: "image";
    svg: "image";
    json: "json";
    txt: "text";
    glsl: "glsl";
    frag: "glsl";
    vert: "glsl";
    woff: "font";
    woff2: "font";
    ttf: "font";
    otf: "font";
}

export type AssetKind = keyof AssetKinds;

/** The settings an entry can give besides its `url`, by kind. */
export interface AssetOptions {
    /** `image`: needed to read the pixels of a picture from another origin. */
    crossOrigin?: "anonymous" | "use-credentials";
    /** `font`: the family to use in `textFont()`. Default: the file name. */
    family?: string;
    /** `atlas`: the picture, relative to the JSON file. Default: the `meta.image` of the file. */
    image?: string;
    /**
     * `image`, `atlas`: its normal map, for the lights of `lighting()` (see `normalMap()` of
     * `@noxfly/canvas/webgl`), declared once both are loaded. A file, relative to the entry's file and loaded
     * with it, or a function that makes it from the picture: `image => normalFromAlphaAsync(image, { bevel: 3 })`.
     */
    normals?: NormalsSource;
}

/** An entry of a manifest, written out: `"hero.png"` is `{ url: "hero.png" }`. */
export interface AssetSpec extends AssetOptions {
    url: string;
    /** Forces the kind, which the extension gives otherwise. */
    type?: AssetKind;
}

export type AssetEntry = string | AssetSpec;

/** What to load, by name: `{ hero: "hero.json", tiles: "tiles.png" }`. */
export type AssetManifest = Readonly<Record<string, AssetEntry>>;

type KindOfUrl<U extends string> = U extends `${string}.${infer Rest}`
    ? Rest extends keyof AssetExtensions
        ? AssetExtensions[Rest]
        : KindOfUrl<Rest>
    : never;

type KindOfEntry<E> = E extends string
    ? KindOfUrl<Lowercase<E>>
    : E extends { type: infer T extends AssetKind }
      ? T
      : E extends { url: infer U extends string }
        ? KindOfUrl<Lowercase<U>>
        : never;

/** What an entry loads to: its kind's type, `unknown` when the kind cannot be told from the address. */
export type AssetOf<E> = [KindOfEntry<E>] extends [never] ? unknown : AssetKinds[Extract<KindOfEntry<E>, AssetKind>];

/** The result of a manifest: the same names, each with what it loaded. */
export type LoadedAssets<M extends AssetManifest> = { -readonly [K in keyof M]: AssetOf<M[K]> };

/** What a loader gets to work with. */
export interface LoaderContext {
    /** The address, with the `baseUrl` applied. */
    readonly url: string;
    readonly spec: AssetSpec;
    /**
     * Loads another file through the same cache: the picture of an atlas, the tilesets of a map. `url` is
     * relative to the file being loaded.
     */
    load<K extends AssetKind>(kind: K, url: string, options?: AssetOptions): Promise<AssetKinds[K]>;
    /**
     * Loads an entry of a manifest through the same cache, its kind given by its `type` or its extension: the files a
     * scene file lists (`sceneLoader`). Its `url` is relative to the file being loaded.
     */
    loadEntry(entry: AssetEntry): Promise<unknown>;
}

/** Loads one kind of file. */
export type AssetLoader = (context: LoaderContext) => Promise<unknown>;

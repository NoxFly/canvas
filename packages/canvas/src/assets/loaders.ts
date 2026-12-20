/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { fontSet } from "../render/canvas-factory";
import { INCLUDE, lineMark } from "../render/glsl-lines";
import { loadImage } from "../render/load-image";
import { type AtlasData, SpriteSheet } from "../render/sprite";
import type { LoaderContext } from "./types";
import { normalizeUrl, siblingUrl } from "./url";

/** Fetches a file; a missing one (404, 500…) is an error, which `fetch` alone does not make it. */
async function fetchOk(url: string): Promise<Response> {
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`.trim());
    }

    return response;
}

/** The name of a file without its folder and extension. */
function baseName(url: string): string {
    const file = url.split(/[?#]/)[0] ?? url;
    const name = file.slice(file.lastIndexOf("/") + 1);
    const dot = name.lastIndexOf(".");
    return dot > 0 ? name.slice(0, dot) : name;
}

/** Whether a JSON file is a sprite atlas: frames, and a picture to cut them from. */
function isAtlas(data: unknown, context: LoaderContext): data is AtlasData {
    if (typeof data !== "object" || data === null || !("frames" in data)) {
        return false;
    }

    const { frames, meta } = data as { frames: unknown; meta?: { image?: unknown } };
    const hasFrames = typeof frames === "object" && frames !== null;
    const hasImage = typeof context.spec.image === "string" || typeof meta?.image === "string";
    return hasFrames && hasImage;
}

async function atlasFrom(context: LoaderContext, data: AtlasData): Promise<SpriteSheet> {
    const file = context.spec.image ?? (data.meta?.image as string);
    const image = await context.load("image", file, {
        ...(context.spec.crossOrigin ? { crossOrigin: context.spec.crossOrigin } : {}),
    });
    return SpriteSheet.atlas(image, data);
}

export function loadImageAsset(context: LoaderContext): Promise<HTMLImageElement | ImageBitmap> {
    return loadImage(context.url, context.spec.crossOrigin);
}

export async function loadTextAsset(context: LoaderContext): Promise<string> {
    const response = await fetchOk(context.url);
    return response.text();
}

/** A JSON file; an atlas (Aseprite, TexturePacker) becomes a `SpriteSheet` unless the entry says `type: "json"`. */
/**
 * A GLSL file with the files it includes (`#include "./common.glsl"`) put in its place, each once: `chain` is the
 * files being read, from the first, to find the cycles; `included` the files already put in.
 */
async function readGlsl(url: string, chain: readonly string[], included: Set<string>): Promise<string> {
    const response = await fetchOk(url);
    const text = await response.text();
    const lines = text.split("\n");
    const out = [lineMark(1, url)];
    const path = [...chain, url];

    for (const [index, line] of lines.entries()) {
        const file = INCLUDE.exec(line)?.groups?.file;

        if (file === undefined) {
            out.push(line);
            continue;
        }

        const target = normalizeUrl(siblingUrl(url, file));

        if (path.includes(target)) {
            throw new Error(`#include cycle: ${[...path, target].join(" → ")}`);
        }

        if (!included.has(target)) {
            included.add(target);
            out.push(await readGlsl(target, path, included));
        }

        // back in this file, after the line of the include
        out.push(lineMark(index + 2, url));
    }

    return out.join("\n");
}

/** A shader in a file of its own, with the files it includes: see `AssetKinds.glsl`. */
export function loadGlslAsset(context: LoaderContext): Promise<string> {
    const url = normalizeUrl(context.url);
    return readGlsl(url, [], new Set([url]));
}

export async function loadJsonAsset(context: LoaderContext): Promise<unknown> {
    const response = await fetchOk(context.url);
    const data: unknown = await response.json();

    if (context.spec.type === undefined && isAtlas(data, context)) {
        return atlasFrom(context, data);
    }

    return data;
}

export async function loadAtlasAsset(context: LoaderContext): Promise<SpriteSheet> {
    const response = await fetchOk(context.url);
    const data = (await response.json()) as AtlasData;

    if (typeof context.spec.image !== "string" && typeof data.meta?.image !== "string") {
        throw new Error("the atlas names no picture (meta.image): give one with the `image` option");
    }

    return atlasFrom(context, data);
}

export async function loadFontAsset(context: LoaderContext): Promise<FontFace> {
    const family = context.spec.family ?? baseName(context.url);
    const face = new FontFace(family, `url(${JSON.stringify(context.url)})`);
    await face.load();
    fontSet()?.add(face);
    return face;
}

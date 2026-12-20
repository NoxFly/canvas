/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { versionOf } from "../render/image-source";
import type { NormalMapFormat } from "../render/normal-map";
import { warnOnce } from "../render/paint";
import { sourceSize } from "./paints";
import { SCRATCH_UNIT } from "./shaders";

/** A texture made from an image, with what is needed to know when it must change. @internal */
export interface TextureEntry {
    readonly texture: WebGLTexture;
    linear: boolean;
    /** Frame of the last upload: a canvas or a video is sent again once per frame. */
    frame: number;
    readonly dynamic: boolean;
    /** Version of a render texture at its last upload: it is sent again when it changes, and only then. */
    version: number | undefined;
    /** Size of the image in texels, at its last upload. */
    width: number;
    height: number;
    /** Sent as it is: not multiplied by its alpha, without a color space conversion (a normal map). */
    readonly raw?: boolean;
    /** The normal map of the image, looked up once per frame by the renderer: a sprite drawn again reuses it. */
    normal?: NormalLookup;
}

/** The normal map an image had at a frame. @internal */
export interface NormalLookup {
    frame: number;
    entry: TextureEntry | null;
    format: NormalMapFormat;
}

function isDynamic(source: CanvasImageSource): boolean {
    const isCanvas = typeof HTMLCanvasElement !== "undefined" && source instanceof HTMLCanvasElement;
    const isVideo = typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement;
    const isOffscreen = typeof OffscreenCanvas !== "undefined" && source instanceof OffscreenCanvas;
    return isCanvas || isVideo || isOffscreen;
}

/** Whether the image has pixels to send yet (a picture still loading, a video without a frame). */
function isReady(source: CanvasImageSource): boolean {
    if (typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement) {
        return source.complete && source.naturalWidth > 0;
    }

    if (typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement) {
        return source.readyState >= 2;
    }

    const sized = source as { width?: unknown; height?: unknown };
    return typeof sized.width !== "number" || (sized.width > 0 && (sized.height as number) > 0);
}

/**
 * The textures of the images a sketch draws: one per image, created on first use. A picture is sent
 * once; a canvas or a video, once per frame it is drawn in. The colors are multiplied by their alpha; the
 * normal maps are kept apart, as they are (`raw`): an image used as both is sent twice. @internal
 */
export class TextureCache {
    readonly #gl: WebGL2RenderingContext;
    #entries = new WeakMap<object, TextureEntry>();
    #rawEntries = new WeakMap<object, TextureEntry>();

    public constructor(gl: WebGL2RenderingContext) {
        this.#gl = gl;
    }

    /**
     * The texture of `source`, up to date for `frame`; `null` when it cannot be used yet. `raw`: its pixels as they
     * are, for a normal map.
     */
    public acquire(source: CanvasImageSource, frame: number, linear: boolean, raw = false): TextureEntry | null {
        if (!isReady(source)) {
            return null;
        }

        const gl = this.#gl;
        const entries = raw ? this.#rawEntries : this.#entries;
        let entry = entries.get(source);

        if (!entry) {
            const texture = gl.createTexture();

            if (!texture) {
                return null;
            }

            const dynamic = isDynamic(source);
            entry = { texture, linear, frame: -1, dynamic, version: undefined, width: 0, height: 0, raw };
            entries.set(source, entry);
        }

        const version = versionOf(source);
        // a render texture says itself when it changed: the others are sent again once per frame
        const stale = version === undefined ? entry.dynamic && entry.frame !== frame : entry.version !== version;

        if (entry.frame < 0 || stale) {
            if (!this.#upload(entry, source)) {
                return null;
            }

            entry.frame = frame;
            entry.version = version;
        }

        return entry;
    }

    /** Sets how the texture is sampled; the batch must have been sent first. */
    public setFilter(entry: TextureEntry, linear: boolean): void {
        this.#bind(entry.texture);
        this.#parameters(linear);
        entry.linear = linear;
    }

    /** A texture of raw pixels, for `updatePixels`: the caller deletes it. */
    public fromPixels(pixels: ImageData): WebGLTexture | null {
        const gl = this.#gl;
        const texture = gl.createTexture();

        if (!texture) {
            return null;
        }

        this.#bind(texture);
        this.#parameters(false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return texture;
    }

    /** Forgets every texture: they died with the context. */
    public reset(): void {
        this.#entries = new WeakMap();
        this.#rawEntries = new WeakMap();
    }

    #upload(entry: TextureEntry, source: CanvasImageSource): boolean {
        const gl = this.#gl;
        this.#bind(entry.texture);

        if (entry.frame < 0) {
            this.#parameters(entry.linear);
        }

        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !entry.raw);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

        if (entry.raw) {
            // a normal is a direction, not a color: the browser must not convert it
            gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        }

        try {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
            const size = sourceSize(source);
            entry.width = size.width;
            entry.height = size.height;
            return true;
        } catch (error) {
            // a picture from another origin without CORS headers taints the canvas
            warnOnce("webgl-texture", `WebGL: an image cannot be used as a texture (${String(error)}); it is skipped.`);
            return false;
        } finally {
            if (entry.raw) {
                gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
            }
        }
    }

    /** Binds on a unit of its own, so that the units of the batch being built keep their textures. */
    #bind(texture: WebGLTexture): void {
        const gl = this.#gl;
        gl.activeTexture(gl.TEXTURE0 + SCRATCH_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, texture);
    }

    #parameters(linear: boolean): void {
        const gl = this.#gl;
        const filter = linear ? gl.LINEAR : gl.NEAREST;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The normal maps declared on images: which way each pixel of an image faces, for the lights of `lighting()`.
 * Only the WebGL renderer reads it; the core never imports this module.
 */
import { type ImageSource, imageOf } from "./image-source";
import { warnOnce } from "./paint";

/** How the green channel of a normal map is read: up the picture (OpenGL, the default) or down it (DirectX, Unreal). */
export type NormalMapFormat = "opengl" | "directx";

export interface NormalMapOptions {
    /** Default `"opengl"`: green points up the picture. `"directx"` turns it over in the shader, without a copy. */
    format?: NormalMapFormat;
}

/** A normal map declared on an image: see {@link normalMap}. */
export interface NormalMapEntry {
    readonly normals: CanvasImageSource;
    readonly format: NormalMapFormat;
}

/** The size of a cell of a grid, in pixels: the tiles of a tileset. */
export interface NormalCell {
    width: number;
    height: number;
}

/**
 * A normal map to load with a picture: the address of its file, or a function that makes it from the picture once
 * it is loaded, such as `normalFromAlpha` / `normalFromAlphaAsync` of `@noxfly/canvas/webgl`. A tileset gives the
 * function the size of its tiles.
 * ```
 * { url: "hero.json", normals: "hero_n.png" }
 * { url: "hero.json", normals: image => normalFromAlphaAsync(image, { bevel: 3 }) }
 * ```
 */
export type NormalsSource =
    string | ((image: ImageSource, cell?: NormalCell) => ImageSource | PromiseLike<ImageSource>);

/**
 * A target whose picture is a copy laid out its own way (a tileset with `extrude`): it lays the normal map out the
 * same way before it is declared. @internal
 */
export const NORMALS_LAYOUT: unique symbol = Symbol("normals layout");

/** A target that lays the normal map out as its own picture. */
interface LaidOut {
    [NORMALS_LAYOUT](normals: ImageSource): ImageSource;
}

/** A sprite sheet, or anything that draws one picture cut in frames. */
interface FramedSource {
    readonly image: CanvasImageSource;
    readonly count?: number;
    frame?(index: number): { readonly rotated?: boolean };
}

/** What a normal map is declared on: an image, a render texture, a `SpriteSheet`, a `NineSlice` or a `Tileset`. */
export type NormalMapTarget = ImageSource | FramedSource | { readonly sheet: FramedSource };

const registry = new WeakMap<object, NormalMapEntry>();
let declared = 0;
/** Shader paints with a `normal()` met by a renderer: they need the G-buffer too. */
let painted = 0;

/** The sheet of a tileset, the sheet or the 9-slice itself, or `null` for an image. */
function framedOf(target: NormalMapTarget): FramedSource | null {
    if ("sheet" in target && typeof target.sheet === "object") {
        return target.sheet;
    }

    if ("image" in target && typeof target.image === "object" && !("invalidate" in target)) {
        return target as FramedSource;
    }

    return null;
}

/** Warns once when a frame of the sheet is stored turned: its normals would be a quarter turn off. */
function checkRotated(sheet: FramedSource): void {
    const count = sheet.count ?? 0;

    for (let i = 0; i < count && sheet.frame; i++) {
        if (sheet.frame(i).rotated === true) {
            warnOnce(
                "normal-map-rotated",
                "normalMap(): a frame of this atlas is stored rotated, its relief would be a quarter turn off: export the atlas without rotation.",
            );
            return;
        }
    }
}

/**
 * Declares the normal map of an image: a picture of the same layout (and the same proportions, at any resolution)
 * whose colors say which way each pixel faces, in tangent space. Everything that draws the image then shows its
 * relief under the lights of `lighting()` that have a `height`: `g.image`, `g.sprite`, the frames of an atlas, a
 * 9-slice, the tiles of a tileset, the `Sprite` of a world, `g.mesh`. With the WebGL renderer only; `null` removes it.
 * A tileset made with `extrude` extrudes its normal map the same way: declare it on the tileset, not on its sheet.
 * ```
 * normalMap(hero, await loadImage("hero_n.png"));
 * normalMap(stone, stoneNormals, { format: "directx" });
 * ```
 */
export function normalMap(target: NormalMapTarget, normals: ImageSource | null, options: NormalMapOptions = {}): void {
    const framed = framedOf(target);
    const image = framed ? framed.image : imageOf(target as ImageSource);
    const had = registry.has(image);

    if (normals === null) {
        if (had) {
            registry.delete(image);
            declared--;
        }

        return;
    }

    if (framed) {
        checkRotated(framed);
    }

    const layout = (target as Partial<LaidOut>)[NORMALS_LAYOUT];
    const laidOut = layout ? layout.call(target, normals) : normals;
    registry.set(image, { normals: imageOf(laidOut), format: options.format ?? "opengl" });

    if (!had) {
        declared++;
    }
}

/** The normal map declared on `image` (the picture itself, as the renderer is given it), or `null`. */
export function normalMapOf(image: ImageSource): NormalMapEntry | null {
    return registry.get(imageOf(image)) ?? null;
}

/**
 * How many images have a normal map, plus the shader paints with a `normal()` drawn so far: the lighting needs none
 * of its G-buffer while there is none. @internal
 */
export function normalMapCount(): number {
    return declared + painted;
}

/** Notes a shader paint whose code has a `normal()`, the first time a renderer builds its programs. @internal */
export function notePaintNormal(): void {
    painted++;
}

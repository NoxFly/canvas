/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { BitmapFontData, BitmapGlyph, BitmapKerning, FontField } from "./bitmap-font";

type Json = Readonly<Record<string, unknown>>;

/** Left, bottom, right, top: in ems for the plane, in texels for the atlas, Y up or down as `yOrigin` says. */
interface Bounds {
    readonly left: number;
    readonly bottom: number;
    readonly right: number;
    readonly top: number;
}

const FIELD_TYPES: readonly string[] = ["sdf", "psdf", "msdf", "mtsdf"];

function numberOf(value: unknown, fallback = 0): number {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

function boundsOf(value: unknown): Bounds | null {
    if (typeof value !== "object" || value === null) {
        return null;
    }

    const bounds = value as Json;
    return {
        left: numberOf(bounds.left),
        bottom: numberOf(bounds.bottom),
        right: numberOf(bounds.right),
        top: numberOf(bounds.top),
    };
}

/** Whether `data` is the JSON of msdf-atlas-gen: it has an `atlas` and glyphs (its own, or those of its variants). */
export function isMsdfAtlas(data: unknown): boolean {
    const json = data as Json | null;
    return typeof json === "object" && json !== null && typeof json.atlas === "object" && json.atlas !== null;
}

/**
 * Reads the JSON file of msdf-atlas-gen (`-json`): its atlas (`type`, `distanceRange`, `size`, `yOrigin` up or down),
 * metrics, glyphs and kerning, as a BMFont would say them, in the texels of the atlas. A file of several fonts
 * (`variants`) gives its first. The atlas picture is not named in it: `loadFont()` takes the file of the same name in
 * `.png`. A mask (`hardmask`, `softmask`) is a picture, the other types a distance field.
 *
 * ```js
 * const data = parseMsdfAtlas(await (await fetch("fonts/dm-mono-msdf.json")).json());
 * const font = new BitmapFont(data, [await loadImage("fonts/dm-mono-msdf.png")]);
 * ```
 */
export function parseMsdfAtlas(source: string | Json): BitmapFontData {
    const data = (typeof source === "string" ? JSON.parse(source) : source) as Json;

    if (!isMsdfAtlas(data)) {
        throw new SyntaxError("parseMsdfAtlas: not a JSON file of msdf-atlas-gen (no atlas)");
    }

    const atlas = data.atlas as Json;
    const variants = Array.isArray(data.variants) ? (data.variants as Json[]) : [];
    const font = variants[0] ?? data;
    const metrics = (font.metrics ?? {}) as Json;
    const size = numberOf(atlas.size);
    const height = numberOf(atlas.height);
    const fromTop = atlas.yOrigin === "top";
    // the metrics are in ems (of emSize units): the texels of the atlas are size per em
    const scale = size / numberOf(metrics.emSize, 1);
    const up = fromTop ? -1 : 1;
    const ascender = numberOf(metrics.ascender) * up * scale;
    const descender = numberOf(metrics.descender) * up * scale;
    const lineHeight = numberOf(metrics.lineHeight) * scale || ascender - descender;
    const base = ascender;
    const glyphs = Array.isArray(font.glyphs) ? (font.glyphs as Json[]) : [];
    const chars: BitmapGlyph[] = glyphs.map((glyph: Json): BitmapGlyph => {
        const plane = boundsOf(glyph.planeBounds);
        const box = boundsOf(glyph.atlasBounds);
        const id = numberOf(glyph.unicode);
        const xadvance = numberOf(glyph.advance) * scale;

        if (!plane || !box) {
            return { id, x: 0, y: 0, width: 0, height: 0, xoffset: 0, yoffset: 0, xadvance, page: 0 };
        }

        // the top of the glyph: the highest of its plane bounds above the baseline, the lowest row in the atlas
        const top = Math.max(plane.top * up, plane.bottom * up) * scale;
        const atlasTop = fromTop ? Math.min(box.top, box.bottom) : height - Math.max(box.top, box.bottom);
        return {
            id,
            x: box.left,
            y: atlasTop,
            width: box.right - box.left,
            height: Math.abs(box.top - box.bottom),
            xoffset: plane.left * scale,
            yoffset: base - top,
            xadvance,
            page: 0,
        };
    });
    const kerning = Array.isArray(font.kerning) ? (font.kerning as Json[]) : [];
    const kernings = kerning.map(
        (pair: Json): BitmapKerning => ({
            first: numberOf(pair.unicode1),
            second: numberOf(pair.unicode2),
            amount: numberOf(pair.advance) * scale,
        }),
    );
    const type = String(atlas.type ?? "");
    const range = numberOf(atlas.distanceRange);
    const field: FontField | null =
        FIELD_TYPES.includes(type) && range > 0 ? { type: type as FontField["type"], range } : null;

    return {
        face: String(font.name ?? data.name ?? ""),
        size,
        lineHeight,
        base,
        smooth: true,
        pages: [],
        chars,
        kernings,
        field,
    };
}

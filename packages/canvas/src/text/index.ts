/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/text`: blocks of text that lay themselves out (`textBlock`: wrapping, alignments, ellipsis,
 * background and padding), styled by a light markup (`[b]`, `[color=#f80]`…) or by segments, and templates whose
 * `{{slots}}` are filled when they are shown (`textTemplate`); in CSS fonts, bitmap fonts (`loadFont`) or fonts of
 * distance fields sharp at any zoom (MSDF of msdf-atlas-gen, SDF made by `BitmapFont.from`), with an outline and a
 * shadow, and sprites in the lines (`[icon=coin]`). Drawn by `g.text(block, x, y)`. Without side effects.
 */
export type {
    BitmapFontData,
    BitmapFontOptions,
    BitmapGlyph,
    BitmapKerning,
    FontField,
    GlyphVisitor,
} from "./bitmap-font";
export { BitmapFont } from "./bitmap-font";
export type { LoadFontOptions } from "./load-font";
export { fontLoader, loadFont } from "./load-font";
export type { TextSegment } from "./markup";
export { parseMarkup } from "./markup";
export { parseBmfont } from "./parse-bmfont";
export { parseMsdfAtlas } from "./parse-msdf";
export type { FieldFontOptions } from "./sdf-generator";
export type { TemplatePart, TemplateSlot, TemplateValues, TextFormat } from "./template";
export { registerTextFormat, TextTemplate, textTemplate } from "./template";
export type {
    FontChoice,
    FontVariants,
    IconRef,
    TextBlockMeasure,
    TextBlockOptions,
    TextContent,
    TextShadow,
    TextValues,
} from "./text-block";
export { TextBlock, textBlock } from "./text-block";

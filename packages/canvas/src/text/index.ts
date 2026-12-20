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
 * `{{slots}}` are filled when they are shown (`textTemplate`). Drawn by `g.text(block, x, y)`. Without side effects.
 */
export type { TextSegment } from "./markup";
export { parseMarkup } from "./markup";
export type { TemplatePart, TemplateSlot, TemplateValues, TextFormat } from "./template";
export { registerTextFormat, TextTemplate, textTemplate } from "./template";
export type {
    FontChoice,
    FontVariants,
    TextBlockMeasure,
    TextBlockOptions,
    TextContent,
    TextValues,
} from "./text-block";
export { TextBlock, textBlock } from "./text-block";

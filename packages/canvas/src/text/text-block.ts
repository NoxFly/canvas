/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Rect } from "../core/geometry/rect";
import type { Graphics, TextDrawable } from "../render/graphics";
import { type Paint, type PaintValue, paintArgs, paintOf } from "../render/paint";
import type { Renderer } from "../render/renderer";
import {
    type Layout,
    type LayoutOptions,
    type LayoutStyle,
    layoutText,
    type StyledText,
    type Token,
    tokenize,
} from "./layout";
import { parseMarkup, type TextSegment } from "./markup";
import { fontGeneration, fontHeights, measureWidth } from "./measure";
import { fillParts, type TemplatePart, type TemplateValues, type TextTemplate } from "./template";

/** CSS families for each variant of a font; a missing one is drawn from `regular`, made bold or slanted. */
export interface FontVariants {
    regular: string;
    bold?: string;
    italic?: string;
    boldItalic?: string;
}

/** A CSS family (`"Georgia, serif"`), or one for each variant. */
export type FontChoice = string | FontVariants;

/** What a text block is made from: a marked-up string, segments, or a template filled with `values`. */
export type TextContent = string | readonly TextSegment[] | TextTemplate;

/** The values of a template, or a function read each time the block is drawn. */
export type TextValues = TemplateValues | (() => TemplateValues);

/** How a {@link TextBlock} lays out and draws its text. */
export interface TextBlockOptions {
    /** CSS family, or one per variant. Default `"sans-serif"`. */
    font?: FontChoice;
    /** Fonts by name, for `[font=name]`. */
    fonts?: Readonly<Record<string, FontChoice>>;
    /** Pixels of the current transform, as `textSize()`. Default 16. */
    size?: number;
    /** Color of the text without `[color]`; default: the fill of `g`. */
    color?: Paint | null;
    /** Most width of a line: the text wraps, and the block is that wide. Default: one line per `\n`. */
    width?: number | null;
    /** Height of the text: the lines that do not fit are left out, `verticalAlign` places the others. */
    height?: number | null;
    /** Default `"left"`. */
    align?: "left" | "center" | "right" | "justify";
    /** Default `"top"`; `"baseline"`: (x, y) is on the baseline of the first line. */
    verticalAlign?: "top" | "middle" | "bottom" | "baseline";
    /** The point of the block on (x, y), from `[0, 0]` (top-left) to `[1, 1]`; default: from the alignments. */
    anchor?: readonly [number, number] | null;
    /** Times the size; default 1.2. */
    lineHeight?: number;
    /** Pixels added after each character. */
    letterSpacing?: number;
    /** Around the text, as in CSS: 1, 2 or 4 values. */
    padding?: number | readonly number[];
    /** Paints the box of the block, padding included. */
    background?: PaintValue | null;
    /** Corners of the background. */
    radius?: number;
    /** Lines kept; the last one ends with the ellipsis. */
    maxLines?: number;
    /** What happens to the lines past `maxLines` or `height`: `"ellipsis"` (default), `"clip"` or `"visible"`. */
    overflow?: "ellipsis" | "clip" | "visible";
    /** Default `"…"`. */
    ellipsis?: string;
    /** A word wider than a line is cut between two characters (default); `"hyphen"` adds a `-`. */
    breakWords?: boolean | "hyphen";
    /** `false`: the brackets are text. Default `true`. */
    markup?: boolean;
    /** Outline of the glyphs, drawn under them, `width` pixels out. */
    outline?: { color: Paint; width: number } | null;
    /** The values of a template. */
    values?: TextValues | null;
    /** Locale of the numbers of a template (`"fr-FR"`); default: the browser's. */
    locale?: string;
}

/** The size of a block, padding included. */
export interface TextBlockMeasure {
    width: number;
    height: number;
    lines: number;
    truncated: boolean;
}

interface BlockStyle extends LayoutStyle {
    readonly family: string;
    readonly weight: string;
    readonly color: Paint | null;
    readonly underline: boolean;
    readonly strike: boolean;
}

interface Box {
    left: number;
    top: number;
    width: number;
    height: number;
    textX: number;
    textY: number;
}

/** The options that change what is measured: the words are measured again. */
const SHAPING: readonly string[] = ["font", "fonts", "size", "color", "letterSpacing", "markup", "locale"];
/** The options that change the lines. */
const BREAKING: readonly string[] = [
    "width",
    "height",
    "maxLines",
    "lineHeight",
    "align",
    "overflow",
    "ellipsis",
    "breakWords",
];

/** The family and the CSS style that draw `choice` in bold or italic. */
function variantOf(choice: FontChoice, bold: boolean, italic: boolean): { family: string; weight: string } {
    if (typeof choice !== "string") {
        let variant = choice.regular;

        if (bold && italic) {
            variant = choice.boldItalic ?? "";
        } else if (bold) {
            variant = choice.bold ?? "";
        } else if (italic) {
            variant = choice.italic ?? "";
        }

        if (variant !== "") {
            return { family: variant, weight: "normal" };
        }

        choice = choice.regular;
    }

    const words: string[] = [];

    if (italic) {
        words.push("italic");
    }

    if (bold) {
        words.push("bold");
    }

    return { family: choice, weight: words.length > 0 ? words.join(" ") : "normal" };
}

/** The four sides of a CSS-like padding: top, right, bottom, left. */
function sidesOf(padding: number | readonly number[]): [number, number, number, number] {
    if (typeof padding === "number") {
        return [padding, padding, padding, padding];
    }

    const top = padding[0] ?? 0;
    const right = padding[1] ?? top;
    const bottom = padding[2] ?? top;
    const left = padding[3] ?? right;
    return [top, right, bottom, left];
}

/** The parts of content without slots. */
function partsOf(content: string | readonly TextSegment[], markup: boolean): TemplatePart[] {
    let segments: readonly TextSegment[];

    if (typeof content !== "string") {
        segments = content;
    } else if (markup) {
        segments = parseMarkup(content);
    } else {
        segments = [{ text: content }];
    }

    return segments.map((segment: TextSegment): TemplatePart => ({ segment, slot: null }));
}

/** Rounds a position to whole device pixels, on each axis. */
interface Snap {
    x(value: number): number;
    y(value: number): number;
}

/** No rounding: under a rotation or a skew, there are no whole pixels to land on. */
const NO_SNAP: Snap = { x: (value: number): number => value, y: (value: number): number => value };

/**
 * Puts the runs on whole device pixels when the transform keeps the axes: the glyphs are sharp, and they land where
 * the WebGL atlas puts them (it rounds a text the same way).
 */
function snapper(renderer: Renderer): Snap {
    const [a, b, c, d, e, f] = renderer.getTransform();

    if (b !== 0 || c !== 0 || a === 0 || d === 0) {
        return NO_SNAP;
    }

    return {
        x: (value: number): number => (Math.round(value * a + e) - e) / a,
        y: (value: number): number => (Math.round(value * d + f) - f) / d,
    };
}

function finite(value: number | null | undefined): number {
    return value === null || value === undefined ? Infinity : value;
}

/**
 * A block of text that lays itself out: lines wrapped to a width, aligned, cut with an ellipsis, styled by segment
 * with a light markup (`[b]`, `[color=#f80]`…), on a background with padding. Draw it with `g.text(block, x, y)`, in
 * the world, a billboard or the HUD: (x, y) is its anchor. The layout is made once, and again only when the text,
 * the options or a value of its template change: drawing it measures nothing.
 */
export class TextBlock implements TextDrawable {
    #options: TextBlockOptions;
    #source: string | null = null;
    #template: TextTemplate | null = null;
    #parts: TemplatePart[] = [];
    #values: TextValues | null;
    #written: string[] = [];
    #styles: BlockStyle[] = [];
    #tokens: Token[] | null = null;
    #layout: Layout | null = null;
    #generation = -1;

    public constructor(content: TextContent, options: TextBlockOptions = {}) {
        this.#options = { ...options };
        this.#values = options.values ?? null;
        this.#setContent(content);
    }

    /** The marked-up string, the source of the template, or the text of the segments. */
    public get text(): string {
        if (this.#source !== null) {
            return this.#source;
        }

        return this.#parts.map((part: TemplatePart): string => part.segment.text).join("");
    }

    public set text(text: string) {
        this.#setContent(text);
    }

    /** The segments shown, with the values of the template written in. */
    public get segments(): readonly TextSegment[] {
        this.#refresh();
        return fillParts(this.#parts, this.#written);
    }

    public set segments(segments: readonly TextSegment[]) {
        this.#setContent(segments);
    }

    /** The template it shows, if it was made from one. */
    public get template(): TextTemplate | null {
        return this.#template;
    }

    public set template(template: TextTemplate) {
        this.#setContent(template);
    }

    /** The values of its template: an object, or a function read each time it is drawn. */
    public get values(): TextValues | null {
        return this.#values;
    }

    public set values(values: TextValues | null) {
        this.#values = values;
    }

    /** Most width of a line: changing it breaks the lines again without measuring the words again. */
    public get width(): number | null {
        return this.#options.width ?? null;
    }

    public set width(width: number | null) {
        this.set({ width });
    }

    /** Its options, as given. */
    public get options(): Readonly<TextBlockOptions> {
        return this.#options;
    }

    /** Changes some options: the next drawing lays out again only what they change. */
    public set(options: TextBlockOptions): this {
        const changed = Object.keys(options).filter(
            (key: string): boolean =>
                options[key as keyof TextBlockOptions] !== this.#options[key as keyof TextBlockOptions],
        );
        this.#options = { ...this.#options, ...options };

        if ("values" in options) {
            this.#values = options.values ?? null;
        }

        if (changed.includes("markup") && this.#source !== null && this.#template === null) {
            this.#parts = partsOf(this.#source, this.#options.markup ?? true);
        }

        if (changed.some((key: string): boolean => SHAPING.includes(key))) {
            this.#tokens = null;
        }

        if (changed.some((key: string): boolean => BREAKING.includes(key))) {
            this.#layout = null;
        }

        return this;
    }

    /** Its size, padding included, and its lines. */
    public measure(): TextBlockMeasure {
        const layout = this.#refresh();
        const box = this.#box(layout);
        return { width: box.width, height: box.height, lines: layout.lines.length, truncated: layout.truncated };
    }

    /** The rectangle of the block (padding included) when it is drawn at (x, y): culling, picking, a frame. */
    public boundsAt(x: number, y: number, yUp = true): Rect {
        const box = this.#box(this.#refresh());
        const top = yUp ? y - box.top - box.height : y + box.top;
        return new Rect(x + box.left, top, box.width, box.height);
    }

    /** Draws it with its anchor on (x, y): `g.text(block, x, y)` calls it. */
    public draw(g: Graphics, x: number, y: number): void {
        const layout = this.#refresh();
        const box = this.#box(layout);
        const renderer = g.renderer;
        const options = this.#options;
        renderer.save();
        renderer.translate(x, y);

        // the lines go down the screen: in a Y-up space, the block is turned over once, around its anchor
        if (g.yUp) {
            renderer.scale(1, -1);
        }

        renderer.setStroke(null);

        if (options.background !== undefined && options.background !== null) {
            const paint = paintOf(...paintArgs(options.background));
            renderer.save();
            renderer.setFill(paint);
            renderer.rect(box.left, box.top, box.width, box.height, options.radius);
            renderer.restore();
        }

        renderer.setTextAlign("left", "alphabetic");
        const snap = snapper(renderer);

        if (options.outline) {
            renderer.save();
            renderer.setStroke(options.outline.color);
            renderer.setLineWidth(options.outline.width * 2);
            renderer.setLineJoin("round");
            this.#drawRuns(renderer, layout, box, snap, true);
            renderer.restore();
        }

        this.#drawRuns(renderer, layout, box, snap, false);
        renderer.restore();
    }

    #drawRuns(renderer: Renderer, layout: Layout, box: Box, snap: Snap, outline: boolean): void {
        let current = -1;
        // each font setter of a 2D context parses the whole font again: only what changes is set
        let weight = "";
        let family = "";
        let size = -1;

        for (const line of layout.lines) {
            const baseline = snap.y(box.textY + line.baseline);

            for (const run of line.runs) {
                const style = this.#styles[run.style] as BlockStyle;
                const x = snap.x(box.textX + run.x);

                if (run.style !== current) {
                    current = run.style;

                    if (style.weight !== weight) {
                        weight = style.weight;
                        renderer.setFontStyle(weight);
                    }

                    if (style.family !== family) {
                        family = style.family;
                        renderer.setFontFamily(family);
                    }

                    if (style.size !== size) {
                        size = style.size;
                        renderer.setFontSize(size);
                    }
                }

                if (outline) {
                    renderer.strokeText(run.text, x, baseline, false);
                    continue;
                }

                const colored = style.color !== null;

                if (colored) {
                    renderer.save();
                    renderer.setFill(style.color);
                }

                renderer.text(run.text, x, baseline, false);
                const thickness = Math.max(1, style.size / 14);

                if (style.underline) {
                    renderer.rect(x, baseline + style.size * 0.1, run.width, thickness);
                }

                if (style.strike) {
                    const middle = baseline - style.ascent * 0.32 - thickness / 2;
                    renderer.rect(x, middle, run.width, thickness);
                }

                if (colored) {
                    renderer.restore();
                }
            }
        }
    }

    #setContent(content: TextContent): void {
        const markup = this.#options.markup ?? true;

        if (typeof content === "string") {
            this.#source = content;
            this.#template = null;
            this.#parts = partsOf(content, markup);
        } else if ("parts" in content) {
            this.#source = content.source;
            this.#template = content;
            this.#parts = [...content.parts];
        } else {
            this.#source = null;
            this.#template = null;
            this.#parts = partsOf(content, markup);
        }

        this.#written = [];
        this.#tokens = null;
    }

    /** The layout, made again for what changed since the last one. */
    #refresh(): Layout {
        const generation = fontGeneration();

        if (generation !== this.#generation) {
            this.#generation = generation;
            this.#tokens = null;
        }

        const template = this.#template;

        if (template && template.slots.length > 0) {
            const source = this.#values;
            const values = typeof source === "function" ? source() : (source ?? {});

            if (template.write(values, this.#options.locale, this.#written)) {
                this.#tokens = null;
            }
        }

        if (!this.#tokens) {
            this.#tokens = this.#tokenize();
            this.#layout = null;
        }

        if (!this.#layout) {
            const options = this.#options;
            const settings: LayoutOptions = {
                width: finite(options.width),
                height: finite(options.height),
                maxLines: options.maxLines ?? Infinity,
                lineHeight: options.lineHeight ?? 1.2,
                align: options.align ?? "left",
                overflow: options.overflow ?? "ellipsis",
                ellipsis: options.ellipsis ?? "…",
                breakWords: options.breakWords ?? true,
            };
            this.#layout = layoutText(this.#tokens, this.#styles, measureWidth, settings);
        }

        return this.#layout;
    }

    #tokenize(): Token[] {
        const options = this.#options;
        const size = options.size ?? 16;
        this.#styles = [];
        // style 0 is the block's own: the style of an empty line
        this.#styleOf({ text: "" }, size);
        const runs: StyledText[] = [];

        for (const segment of fillParts(this.#parts, this.#written)) {
            if (segment.text !== "") {
                runs.push({ text: segment.text, style: this.#styleOf(segment, size) });
            }
        }

        return tokenize(runs, this.#styles, measureWidth, options.letterSpacing ?? 0);
    }

    /** The index of the style of `segment`, added when it is new. */
    #styleOf(segment: TextSegment, base: number): number {
        const options = this.#options;
        const bold = segment.bold ?? false;
        const italic = segment.italic ?? false;
        const choice =
            segment.font === undefined
                ? (options.font ?? "sans-serif")
                : (options.fonts?.[segment.font] ?? segment.font);
        const { family, weight } = variantOf(choice, bold, italic);
        let size = base;

        if (typeof segment.size === "number") {
            size = segment.size;
        } else if (typeof segment.size === "string") {
            size = (base * Number.parseFloat(segment.size)) / 100;
        }

        const color = segment.color ?? options.color ?? null;
        const underline = segment.underline ?? false;
        const strike = segment.strike ?? false;
        const index = this.#styles.findIndex(
            (style: BlockStyle): boolean =>
                style.family === family
                && style.weight === weight
                && style.size === size
                && style.color === color
                && style.underline === underline
                && style.strike === strike,
        );

        if (index >= 0) {
            return index;
        }

        const font = `${weight} ${size}px ${family}`;
        const { ascent, descent } = fontHeights(font, size);
        this.#styles.push({ font, size, ascent, descent, family, weight, color, underline, strike });
        return this.#styles.length - 1;
    }

    /** Where the box and the text are, from the anchor, Y down. */
    #box(layout: Layout): Box {
        const options = this.#options;
        const [top, right, bottom, left] = sidesOf(options.padding ?? 0);
        const textWidth = Number.isFinite(finite(options.width)) ? finite(options.width) : layout.width;
        const textHeight = Number.isFinite(finite(options.height)) ? finite(options.height) : layout.height;
        const width = left + textWidth + right;
        const height = top + textHeight + bottom;
        const vertical = options.verticalAlign ?? "top";
        const align = options.align ?? "left";
        let along = 0;

        if (vertical === "middle") {
            along = 0.5;
        } else if (vertical === "bottom") {
            along = 1;
        }

        // the lines inside a box taller than them
        const inner = (textHeight - layout.height) * along;
        let anchorX = 0;

        if (align === "center") {
            anchorX = 0.5;
        } else if (align === "right") {
            anchorX = 1;
        }

        const anchor = options.anchor ?? null;
        // 0 - …: a box from the anchor is at 0, not -0
        const boxLeft = 0 - (anchor ? anchor[0] : anchorX) * width;
        let boxTop = 0 - along * height;

        if (anchor) {
            boxTop = 0 - anchor[1] * height;
        } else if (vertical === "baseline") {
            const first = layout.lines[0]?.baseline ?? 0;
            boxTop = -(top + inner + first);
        }

        return { left: boxLeft, top: boxTop, width, height, textX: boxLeft + left, textY: boxTop + top + inner };
    }
}

/** A {@link TextBlock}: `g.text(textBlock("Press [b]Space[/b]", { width: 200 }), x, y)`. */
export function textBlock(content: TextContent, options: TextBlockOptions = {}): TextBlock {
    return new TextBlock(content, options);
}

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";
import { Rect } from "../core/geometry/rect";
import type { Graphics, TextDrawable } from "../render/graphics";
import { type Paint, type PaintValue, paintArgs, paintOf, warnOnce } from "../render/paint";
import type { Renderer } from "../render/renderer";
import { type FrameRef, SpriteSheet } from "../render/sprite";
import { BitmapFont } from "./bitmap-font";
import { type BitmapLook, boldAdvance, drawBitmapRun, drawIcons, type IconLook, type Snap, snapper } from "./draw";
import { effectNamed, type TextEffect, type TextEffectParams, type TextEffectRef, TextGlyph } from "./effects";
import {
    graphemes,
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
import { fillParts, type TemplatePart, type TemplateValues, TextTemplate } from "./template";

/** A font for each variant (CSS families or bitmap fonts); a missing one is drawn from `regular`, made bold or slanted. */
export interface FontVariants {
    regular: string | BitmapFont;
    bold?: string | BitmapFont;
    italic?: string | BitmapFont;
    boldItalic?: string | BitmapFont;
}

/** A CSS family (`"Georgia, serif"`), a {@link BitmapFont}, or one for each variant. */
export type FontChoice = string | BitmapFont | FontVariants;

/** A frame of a sprite sheet, shown by `[icon=name]`. */
export interface IconRef {
    sheet: SpriteSheet;
    frame: FrameRef;
}

/** What a text block is made from: a marked-up string, segments, a template filled with `values`, or its JSON. */
export type TextContent = string | readonly TextSegment[] | TextTemplate | TextBlockData;

/**
 * A text block as plain data (`block.toJSON()`): its segments, or the source of its template, and its options; the
 * fonts by name (the key in `fonts`, else the name of a bitmap font), what is not data left out. Read back by
 * `textBlock(data, { fonts, icons })`: the options given there are added to the ones of the data.
 */
export interface TextBlockData {
    segments?: TextSegment[];
    /** The source of its template. */
    template?: string;
    options: TextBlockOptions;
}

/** The values of a template, or a function read each time the block is drawn. */
export type TextValues = TemplateValues | (() => TemplateValues);

/** How a {@link TextBlock} lays out and draws its text. */
export interface TextBlockOptions {
    /** CSS family, bitmap font, or one per variant. Default `"sans-serif"`. */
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
    /** Times the size; default 1.2, or the line height of a bitmap font. */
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
    /**
     * Outline of the glyphs, drawn under them, `width` pixels out. A font of a distance field moves the edges of its
     * glyphs out: at most half the range of its field.
     */
    outline?: { color: Paint; width: number } | null;
    /**
     * Shadow of the text (its outline included), as `g.shadow()` takes it: blur and offsets in CSS pixels on the
     * screen, `offsetY` up in a Y-up space. The blur of a font of a distance field stops at the range of its field.
     */
    shadow?: TextShadow | null;
    /** The values of a template. */
    values?: TextValues | null;
    /** Locale of the numbers of a template (`"fr-FR"`); default: the browser's. */
    locale?: string;
    /** The sprites of `[icon=name]`: the frames of a sheet by name, or a frame of a sheet for each name. */
    icons?: SpriteSheet | Readonly<Record<string, IconRef>>;
    /**
     * A typewriter: characters shown per second, by `block.update(dt)`, from none (`skip()` shows them all,
     * `restart()` starts again). Default: all of them, at once.
     */
    reveal?: number | null;
    /** Called for each character the reveal shows (a sound per letter); not by `skip()`. */
    onReveal?: ((char: string, index: number) => void) | null;
}

/** The shadow of a text block. */
export interface TextShadow {
    color: Color | string;
    blur?: number;
    offsetX?: number;
    offsetY?: number;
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
    /** Drawn from the pages of a bitmap font; `family` is then its fallback. */
    readonly bitmap: BitmapLook | null;
    /** A sprite for each character of the run. */
    readonly icon: IconLook | null;
    /** Its effects by character, and the text that tells them apart from the effects of another style. */
    readonly effects: readonly TextEffectRef[] | null;
    readonly effectsKey: string;
}

/** A run of the layout, with its characters counted from the start of the block. */
interface IndexedRun {
    /** The index of its first character, and the one after its last. */
    readonly start: number;
    readonly end: number;
    /** Of a run with effects: where each character starts from the left of the run, and how wide it is. */
    readonly lefts: Float64Array | null;
    readonly widths: Float64Array | null;
}

/** The characters of a layout, in the order they are read. */
interface LayoutIndex {
    readonly layout: Layout;
    readonly chars: readonly string[];
    readonly runs: readonly IndexedRun[];
}

/** The font of a variant: a CSS family and the words that make it bold or italic, or a bitmap font. */
interface Variant {
    readonly family: string;
    readonly weight: string;
    readonly bitmap: BitmapFont | null;
    /** The bitmap font has no such variant: it is made by drawing twice, or by slanting. */
    readonly bold: boolean;
    readonly italic: boolean;
}

const NO_PARAMS: TextEffectParams = {};

/** What `[icon]` writes in the text: one character per sprite. */
const OBJECT = "\ufffc";

interface Box {
    left: number;
    top: number;
    width: number;
    height: number;
    textX: number;
    textY: number;
}

/** The options that change what is measured: the words are measured again. */
const SHAPING: readonly string[] = ["font", "fonts", "size", "color", "letterSpacing", "markup", "locale", "icons"];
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

/** The font that draws `choice` in bold or italic: its own variant, else the regular one made bold or slanted. */
function variantOf(choice: FontChoice, bold: boolean, italic: boolean): Variant {
    let font: string | BitmapFont;
    let made = true;

    if (typeof choice === "string" || choice instanceof BitmapFont) {
        font = choice;
    } else {
        let variant = choice.regular;

        if (bold && italic) {
            variant = choice.boldItalic ?? "";
        } else if (bold) {
            variant = choice.bold ?? "";
        } else if (italic) {
            variant = choice.italic ?? "";
        }

        made = variant === "";
        font = made ? choice.regular : variant;
    }

    const words: string[] = [];

    if (italic && made) {
        words.push("italic");
    }

    if (bold && made) {
        words.push("bold");
    }

    const weight = words.length > 0 ? words.join(" ") : "normal";

    if (font instanceof BitmapFont) {
        return { family: font.fallback, weight, bitmap: font, bold: bold && made, italic: italic && made };
    }

    return { family: font, weight, bitmap: null, bold: false, italic: false };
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

/** The frame `name` of `icons`, or null with a warning. */
function iconOf(icons: TextBlockOptions["icons"], name: string): IconRef | null {
    let icon: IconRef | null = null;

    if (icons instanceof SpriteSheet) {
        icon = icons.has(name) ? { sheet: icons, frame: name } : null;
    } else if (icons && Object.hasOwn(icons, name)) {
        icon = icons[name] ?? null;
    }

    if (!icon) {
        warnOnce(
            `text-icon-${name}`,
            `text: no icon "${name}" in the icons of the block: [icon=${name}] is shown as is.`,
        );
    }

    return icon;
}

/**
 * A run in a CSS font, filled or outlined; with `spacing`, character by character, each `spacing` pixels after the
 * one before, as the layout measured it.
 */
function drawCss(
    renderer: Renderer,
    text: string,
    font: string,
    x: number,
    baseline: number,
    spacing: number,
    outline: boolean,
    snap: Snap,
): void {
    if (spacing === 0) {
        if (outline) {
            renderer.strokeText(text, x, baseline, false);
        } else {
            renderer.text(text, x, baseline, false);
        }

        return;
    }

    let pen = x;

    for (const character of graphemes(text)) {
        const at = snap.x(pen);

        if (outline) {
            renderer.strokeText(character, at, baseline, false);
        } else {
            renderer.text(character, at, baseline, false);
        }

        pen += measureWidth(character, font) + spacing;
    }
}

function finite(value: number | null | undefined): number {
    return value === null || value === undefined ? Infinity : value;
}

/**
 * One character moved by its effects: `left` and `width` its place on the line, from (x, baseline); it turns and
 * grows around its middle, half its ascent above the baseline. `outline`: the width of the outline of this pass.
 */
function drawGlyph(
    renderer: Renderer,
    style: BlockStyle,
    glyph: TextGlyph,
    x: number,
    baseline: number,
    width: number,
    outline: number | null,
): void {
    if (glyph.alpha <= 0 || glyph.scale === 0 || (outline !== null && style.icon)) {
        return;
    }

    const half = width / 2;
    const lift = style.ascent / 2;
    renderer.save();
    renderer.translate(x + half + glyph.x, baseline - lift + glyph.y);

    if (glyph.rotation !== 0) {
        renderer.rotate(glyph.rotation);
    }

    if (glyph.scale !== 1) {
        renderer.scale(glyph.scale, glyph.scale);
    }

    if (glyph.alpha < 1) {
        renderer.setAlpha(renderer.alpha * glyph.alpha);
    }

    if (outline === null && glyph.color !== null && glyph.color !== style.color) {
        renderer.setFill(glyph.color);
    }

    // whole pixels when the glyph is neither turned nor slanted: a pixel font waves by whole pixels
    const snap = snapper(renderer);
    const left = snap.x(-half);
    const line = snap.y(lift);

    if (style.icon) {
        drawIcons(renderer, style.icon, 1, left, line, 0, snap);
    } else if (style.bitmap) {
        drawBitmapRun(renderer, style.bitmap, glyph.char, left, line, 0, outline, snap);
    } else if (outline === null) {
        renderer.text(glyph.char, left, line, false);
    } else {
        renderer.strokeText(glyph.char, left, line, false);
    }

    renderer.restore();
}

/** Whether `value` is an object of no class: written key by key. */
function isPlainObject(value: object): boolean {
    const proto = Object.getPrototypeOf(value) as unknown;
    return proto === Object.prototype || proto === null;
}

/**
 * An option as plain JSON: a bitmap font by its key in `fonts` (else its name), a color in CSS, what is not data
 * (a sprite sheet, a gradient, a function) left out with a warning.
 */
function plainOf(value: unknown, key: string, fonts: TextBlockOptions["fonts"]): unknown {
    if (value === null || typeof value === "string" || typeof value === "boolean") {
        return value;
    }

    if (typeof value === "number") {
        return Number.isFinite(value) ? value : null;
    }

    if (value instanceof BitmapFont) {
        const named = fonts ? Object.keys(fonts).find((name: string): boolean => fonts[name] === value) : undefined;
        return named ?? value.name;
    }

    if (value instanceof Color) {
        return value.toString();
    }

    if (Array.isArray(value)) {
        return value.map((item: unknown): unknown => plainOf(item, key, fonts) ?? null);
    }

    if (typeof value === "object" && isPlainObject(value)) {
        const out: Record<string, unknown> = {};

        for (const [name, item] of Object.entries(value)) {
            const written = plainOf(item, key, fonts);

            if (written !== undefined) {
                out[name] = written;
            }
        }

        return out;
    }

    warnOnce(
        `text-json-${key}`,
        `text: toJSON() leaves out the option "${key}" (not plain data): give it again to textBlock(data, options).`,
    );
    return undefined;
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
    /** Seconds counted by `update(dt)` since the start. */
    #time = 0;
    /** Characters shown by the reveal, with the part of the next one; `Infinity`: all of them. */
    #revealed = Infinity;
    /** When each character was shown, by its index: 0 when not written. */
    #shownAt: number[] = [];
    /** A style has effects: its characters are drawn one by one. */
    #animated = false;
    #index: LayoutIndex | null = null;
    /** The characters moved by effects at the last drawing, in the order they are drawn. */
    #glyphs: TextGlyph[] = [];

    /** Measures with the CSS font of a style, or its bitmap font or icon (their key starts with U+0000). */
    readonly #measure = (text: string, font: string): number => {
        if (font.charCodeAt(0) !== 0) {
            return measureWidth(text, font);
        }

        const style = this.#styles[Number(font.slice(1))] as BlockStyle;
        const icon = style.icon;

        if (icon) {
            return [...text].length * icon.width;
        }

        const bitmap = style.bitmap as BitmapLook;
        const extra = bitmap.bold ? boldAdvance(bitmap.font) : 0;
        return bitmap.font.walk(text, bitmap.size, extra, 0, bitmap.fallback, null);
    };

    public constructor(content: TextContent, options: TextBlockOptions = {}) {
        let given = content;
        let settings = options;

        // the JSON of a block: its options, then the ones given (the fonts and the icons, which it holds by name)
        if (typeof content === "object" && !Array.isArray(content) && !(content instanceof TextTemplate)) {
            const data = content as TextBlockData;
            const fonts = { ...data.options.fonts, ...options.fonts };
            settings = { ...data.options, ...options, fonts };
            given =
                data.template === undefined
                    ? (data.segments ?? [])
                    : new TextTemplate(data.template, settings.markup ?? true);
        }

        this.#options = { ...settings };
        this.#values = settings.values ?? null;
        this.#revealed = (settings.reveal ?? 0) > 0 ? 0 : Infinity;
        this.#setContent(given as string | readonly TextSegment[] | TextTemplate);
    }

    /** The marked-up string, the source of the template, or the text of the segments. */
    public get text(): string {
        if (this.#source !== null) {
            return this.#source;
        }

        return this.#parts.map((part: TemplatePart): string => part.segment.text ?? "").join("");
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

        // a reveal that starts runs from no character; another speed goes on from where it is
        if (changed.includes("reveal")) {
            const speed = options.reveal ?? 0;

            if (speed <= 0) {
                this.#revealed = Infinity;
            } else if (!Number.isFinite(this.#revealed)) {
                this.#revealed = 0;
            }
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

    /** Seconds counted by `update(dt)`: the time of its effects. */
    public get time(): number {
        return this.#time;
    }

    /** Its characters as laid out (graphemes: an emoji is one; the ellipsis of a cut text counts). */
    public get glyphCount(): number {
        return this.#indexOf(this.#refresh()).chars.length;
    }

    /** The characters shown: they grow with the reveal; a tween can move them too. */
    public get visibleCount(): number {
        const revealed = this.#revealed;

        if (!Number.isFinite(revealed)) {
            return this.glyphCount;
        }

        return Math.min(this.glyphCount, Math.floor(revealed));
    }

    public set visibleCount(count: number) {
        const before = this.visibleCount;
        this.#revealed = Math.max(0, count);
        this.#shown(before, this.visibleCount, false);
    }

    /** The reveal has characters left to show. */
    public get revealing(): boolean {
        return (
            (this.#options.reveal ?? 0) > 0 && Number.isFinite(this.#revealed) && this.visibleCount < this.glyphCount
        );
    }

    /** Moves the time of its effects and its reveal on by `dt` seconds: call it in `update(dt)`. */
    public update(dt: number): this {
        this.#time += dt;
        const speed = this.#options.reveal ?? 0;

        if (speed > 0 && Number.isFinite(this.#revealed)) {
            const total = this.glyphCount;

            if (this.#revealed < total) {
                const before = Math.floor(this.#revealed);
                this.#revealed = Math.min(total, this.#revealed + dt * speed);
                this.#shown(before, Math.floor(this.#revealed), true);
            }
        }

        return this;
    }

    /** Shows the characters the reveal has not shown yet, at once (without `onReveal`). */
    public skip(): this {
        const before = this.visibleCount;
        this.#revealed = Infinity;
        this.#shown(before, this.glyphCount, false);
        return this;
    }

    /** Starts again: the time of the effects from 0, and the reveal from no character. */
    public restart(): this {
        this.#time = 0;
        this.#shownAt.length = 0;
        this.#revealed = (this.#options.reveal ?? 0) > 0 ? 0 : Infinity;
        return this;
    }

    /**
     * The block as plain data, for `JSON.stringify`: its segments (or the source of its template) and its options,
     * the fonts by name. `textBlock(data, { fonts, icons })` reads it back.
     */
    public toJSON(): TextBlockData {
        const data = this.#data();
        const fonts = this.#options.fonts;
        const options: Record<string, unknown> = {};

        for (const [key, value] of Object.entries(data.options)) {
            const written = plainOf(value, key, fonts);

            if (written !== undefined) {
                options[key] = written;
            }
        }

        return { ...data, options: options as TextBlockOptions };
    }

    /** Its content and its options as they are, objects included: what the codec of a save writes. @internal */
    public data(): TextBlockData {
        return this.#data();
    }

    /** Draws it with its anchor on (x, y): `g.text(block, x, y)` calls it. */
    public draw(g: Graphics, x: number, y: number): void {
        const layout = this.#refresh();
        const box = this.#box(layout);
        const index = this.#animated || Number.isFinite(this.#revealed) ? this.#indexOf(layout) : null;
        const visible = index ? this.visibleCount : Infinity;

        if (index && this.#animated) {
            this.#moveGlyphs(index, visible);
        }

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
        const shadow = options.shadow ?? null;
        const outline = options.outline ?? null;

        // the shadow is cast by the first pass only: the outline, which is under the fill, or the fill
        if (outline) {
            renderer.save();
            this.#shadow(g, shadow);
            renderer.setStroke(outline.color);
            renderer.setFill(outline.color);
            renderer.setLineWidth(outline.width * 2);
            renderer.setLineJoin("round");
            this.#drawRuns(renderer, layout, box, snap, outline.width, index, visible);
            renderer.restore();
        }

        if (shadow) {
            renderer.save();

            if (outline) {
                renderer.clearShadow();
            } else {
                this.#shadow(g, shadow);
            }
        }

        this.#drawRuns(renderer, layout, box, snap, null, index, visible);

        if (shadow) {
            renderer.restore();
        }

        renderer.restore();
    }

    /** Casts the shadow of the block, when it has one: the shadow of `g` stays otherwise. */
    #shadow(g: Graphics, shadow: TextShadow | null): void {
        if (shadow) {
            g.shadow(shadow.color, shadow.blur ?? 0, shadow.offsetX ?? 0, shadow.offsetY ?? 0);
        }
    }

    /**
     * The runs of the lines: filled, or outlined `outline` pixels wide. With an `index`, the characters past
     * `visible` are left out and the runs with effects are drawn character by character.
     */
    #drawRuns(
        renderer: Renderer,
        layout: Layout,
        box: Box,
        snap: Snap,
        outline: number | null,
        index: LayoutIndex | null,
        visible: number,
    ): void {
        const options = this.#options;
        const spacing = options.letterSpacing ?? 0;
        let current = -1;
        // each font setter of a 2D context parses the whole font again: only what changes is set
        let weight = "";
        let family = "";
        let size = -1;
        let k = -1;
        let moved = 0;

        for (const line of layout.lines) {
            const baseline = snap.y(box.textY + line.baseline);

            for (const run of line.runs) {
                k++;
                const style = this.#styles[run.style] as BlockStyle;
                const x = snap.x(box.textX + run.x);
                const indexed = index ? (index.runs[k] as IndexedRun) : null;
                let text = run.text;
                let width = run.width;
                let shown = Infinity;

                if (indexed) {
                    // the reveal goes in reading order: nothing is shown after the first run it has not reached
                    if (indexed.start >= visible) {
                        return;
                    }

                    shown = Math.min(indexed.end, visible) - indexed.start;

                    if (indexed.start + shown < indexed.end && !indexed.lefts) {
                        text = (index as LayoutIndex).chars.slice(indexed.start, indexed.start + shown).join("");
                        width = style.underline || style.strike ? this.#measure(text, style.font) + spacing * shown : 0;
                    }
                }

                if (style.icon && !indexed?.lefts) {
                    if (outline === null) {
                        const count = Math.min(shown, [...run.text].length);
                        drawIcons(renderer, style.icon, count, x, baseline, spacing, snap);
                    }

                    continue;
                }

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

                const colored = outline === null && style.color !== null;

                if (colored) {
                    renderer.save();
                    renderer.setFill(style.color);
                }

                if (indexed?.lefts) {
                    const lefts = indexed.lefts;
                    const widths = indexed.widths as Float64Array;

                    for (let j = 0; j < shown; j++) {
                        const glyph = this.#glyphs[moved++] as TextGlyph;
                        const left = x + (lefts[j] as number);
                        drawGlyph(renderer, style, glyph, left, baseline, widths[j] as number, outline);
                    }

                    width = shown < indexed.end - indexed.start ? (lefts[shown] as number) : width;
                } else if (style.bitmap) {
                    drawBitmapRun(renderer, style.bitmap, text, x, baseline, spacing, outline, snap);
                } else {
                    drawCss(renderer, text, style.font, x, baseline, spacing, outline !== null, snap);
                }

                if (outline === null && !style.icon) {
                    const thickness = Math.max(1, style.size / 14);

                    if (style.underline) {
                        renderer.rect(x, baseline + style.size * 0.1, width, thickness);
                    }

                    if (style.strike) {
                        const middle = baseline - style.ascent * 0.32 - thickness / 2;
                        renderer.rect(x, middle, width, thickness);
                    }
                }

                if (colored) {
                    renderer.restore();
                }
            }
        }
    }

    /** The characters of the runs with effects, as their effects move them now. */
    #moveGlyphs(index: LayoutIndex, visible: number): void {
        const glyphs = this.#glyphs;
        const time = this.#time;
        const shownAt = this.#shownAt;
        let count = 0;
        let k = 0;

        for (const line of index.layout.lines) {
            for (const run of line.runs) {
                const indexed = index.runs[k++] as IndexedRun;
                const style = this.#styles[run.style] as BlockStyle;

                if (!indexed.lefts || !style.effects) {
                    continue;
                }

                const effects: TextEffect[] = [];
                const params: TextEffectParams[] = [];

                for (const ref of style.effects) {
                    const effect = effectNamed(ref.name);

                    if (effect) {
                        effects.push(effect);
                        params.push(ref.params ?? NO_PARAMS);
                    }
                }

                const end = Math.min(indexed.end, visible);

                for (let i = indexed.start; i < end; i++) {
                    const glyph = glyphs[count] ?? new TextGlyph();

                    if (count === glyphs.length) {
                        glyphs.push(glyph);
                    }

                    count++;
                    glyph.index = i;
                    glyph.char = index.chars[i] as string;
                    glyph.size = style.size;
                    glyph.age = time - (shownAt[i] ?? 0);
                    glyph.x = 0;
                    glyph.y = 0;
                    glyph.scale = 1;
                    glyph.rotation = 0;
                    glyph.alpha = 1;
                    glyph.color = style.color;

                    for (let e = 0; e < effects.length; e++) {
                        (effects[e] as TextEffect)(glyph, time, params[e] ?? NO_PARAMS);
                    }
                }
            }
        }
    }

    /** Marks the characters from `from` to `to` as shown now; `notify`: tells `onReveal`. */
    #shown(from: number, to: number, notify: boolean): void {
        if (to <= from) {
            return;
        }

        const chars = this.#indexOf(this.#refresh()).chars;
        const onReveal = notify ? (this.#options.onReveal ?? null) : null;

        for (let i = from; i < to; i++) {
            this.#shownAt[i] = this.#time;
            onReveal?.(chars[i] as string, i);
        }
    }

    /** The characters of a layout in reading order, and where each run of effects puts its own: made once per layout. */
    #indexOf(layout: Layout): LayoutIndex {
        if (this.#index?.layout === layout) {
            return this.#index;
        }

        const chars: string[] = [];
        const runs: IndexedRun[] = [];
        const spacing = this.#options.letterSpacing ?? 0;

        for (const line of layout.lines) {
            for (const run of line.runs) {
                const start = chars.length;
                const style = this.#styles[run.style] as BlockStyle;
                const characters = graphemes(run.text);
                let lefts: Float64Array | null = null;
                let widths: Float64Array | null = null;

                if (style.effects) {
                    // the characters of a run are measured one by one: the kerning inside it is left out
                    lefts = new Float64Array(characters.length + 1);
                    widths = new Float64Array(characters.length);
                    let pen = 0;

                    characters.forEach((character: string, at: number): void => {
                        const advance = this.#measure(character, style.font);
                        (lefts as Float64Array)[at] = pen;
                        (widths as Float64Array)[at] = advance;
                        pen += advance + spacing;
                    });

                    lefts[characters.length] = pen;
                }

                chars.push(...characters);
                runs.push({ start, end: chars.length, lefts, widths });
            }
        }

        this.#index = { layout, chars, runs };
        return this.#index;
    }

    /** Its content and options as they are. */
    #data(): TextBlockData {
        const options: TextBlockOptions = { ...this.#options };
        const values = this.#values;

        if (values !== null && typeof values !== "function") {
            options.values = values;
        } else {
            delete options.values;
        }

        if (this.#template) {
            return { template: this.#template.source, options };
        }

        return { segments: this.#parts.map((part: TemplatePart): TextSegment => part.segment), options };
    }

    #setContent(content: string | readonly TextSegment[] | TextTemplate): void {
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

        // a new text is revealed from its start
        if ((this.#options.reveal ?? 0) > 0) {
            this.#revealed = 0;
            this.#shownAt.length = 0;
        }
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
                lineHeight: options.lineHeight ?? null,
                align: options.align ?? "left",
                overflow: options.overflow ?? "ellipsis",
                ellipsis: options.ellipsis ?? "…",
                breakWords: options.breakWords ?? true,
            };
            this.#layout = layoutText(this.#tokens, this.#styles, this.#measure, settings);
        }

        return this.#layout;
    }

    #tokenize(): Token[] {
        const options = this.#options;
        const size = options.size ?? 16;
        this.#styles = [];
        // style 0 is the block's own: the style of an empty line
        this.#styleOf({ text: "" }, size, null);
        const runs: StyledText[] = [];

        for (const segment of fillParts(this.#parts, this.#written)) {
            const name = segment.icon;

            if (name === undefined) {
                const text = segment.text ?? "";

                if (text !== "") {
                    runs.push({ text, style: this.#styleOf(segment, size, null) });
                }

                continue;
            }

            const icon = iconOf(options.icons, name);

            if (icon) {
                runs.push({ text: OBJECT, style: this.#styleOf(segment, size, icon) });
            } else {
                runs.push({ text: `[icon=${name}]`, style: this.#styleOf(segment, size, null) });
            }
        }

        this.#animated = this.#styles.some((style: BlockStyle): boolean => style.effects !== null);
        return tokenize(runs, this.#styles, this.#measure, options.letterSpacing ?? 0);
    }

    /** The index of the style of `segment` (an `icon` in its size), added when it is new. */
    #styleOf(segment: TextSegment, base: number, icon: IconRef | null): number {
        const options = this.#options;
        const bold = segment.bold ?? false;
        const italic = segment.italic ?? false;
        const named = segment.font ?? options.font ?? "sans-serif";
        // a name of `fonts` (also the `font` of the block, as its JSON writes it), else a CSS family
        const choice = typeof named === "string" ? (options.fonts?.[named] ?? named) : named;
        const variant = variantOf(choice, bold, italic);
        const { family, weight, bitmap } = variant;
        let size = base;

        if (typeof segment.size === "number") {
            size = segment.size;
        } else if (typeof segment.size === "string") {
            size = (base * Number.parseFloat(segment.size)) / 100;
        }

        const color = segment.color ?? options.color ?? null;
        const underline = segment.underline ?? false;
        const strike = segment.strike ?? false;
        const frame = icon ? icon.sheet.frame(icon.frame) : null;
        const effects = segment.effects && segment.effects.length > 0 ? segment.effects : null;
        const effectsKey = effects ? JSON.stringify(effects) : "";
        const index = this.#styles.findIndex(
            (style: BlockStyle): boolean =>
                style.family === family
                && style.weight === weight
                && style.size === size
                && style.color === color
                && style.underline === underline
                && style.strike === strike
                && (style.bitmap?.font ?? null) === bitmap
                && (style.icon?.frame ?? null) === frame
                && style.effectsKey === effectsKey,
        );

        if (index >= 0) {
            return index;
        }

        const css = `${weight} ${size}px ${family}`;
        const key = `\u0000${this.#styles.length}`;
        let look: BitmapLook | null = null;
        let font = css;
        let { ascent, descent } = fontHeights(css, size);
        let lineHeight = 1.2;

        if (bitmap) {
            const scale = size / bitmap.size;
            look = { font: bitmap, size, fallback: css, bold: variant.bold, italic: variant.italic };
            font = key;
            ascent = bitmap.base * scale;
            descent = (bitmap.lineHeight - bitmap.base) * scale;
            lineHeight = bitmap.lineHeight / bitmap.size;
        }

        let iconLook: IconLook | null = null;

        if (icon && frame) {
            const width = frame.sourceWidth ?? frame.width;
            const height = frame.sourceHeight ?? frame.height;
            const smoothing = bitmap ? bitmap.smoothing : null;
            iconLook = { image: icon.sheet.image, frame, width: (size * width) / height, height: size, smoothing };
            font = key;
            ascent = Math.max(ascent, size);
        }

        this.#styles.push({
            font,
            size,
            ascent,
            descent,
            lineHeight,
            family,
            weight,
            color,
            underline,
            strike,
            bitmap: look,
            icon: iconLook,
            effects,
            effectsKey,
        });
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

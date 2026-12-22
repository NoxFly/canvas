/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { warnOnce } from "../render/paint";
import { parseMarkup, type TextSegment } from "./markup";

/** The values of a template, by the names of its `{{slots}}`; a dotted name (`{{hero.name}}`) reads inside. */
export type TemplateValues = Readonly<Record<string, unknown>>;

/** Writes a value of a `{{name:format}}` slot, for the locale of the block (`undefined`: the browser's). */
export type TextFormat = (value: unknown, locale: string | undefined) => string;

/** A `{{name}}` or `{{name:format}}` of a template: it takes the style of the text around it. */
export interface TemplateSlot {
    readonly name: string;
    readonly format: string | null;
}

/** A piece of a template: fixed text, or a slot, in the style of the markup around it. */
export interface TemplatePart {
    readonly segment: TextSegment;
    readonly slot: TemplateSlot | null;
}

const SLOT = /\{\{\s*([A-Za-z_$][\w$]*(?:\.[\w$]+)*)\s*(?::\s*([A-Za-z_$][\w$-]*)\s*)?\}\}/g;
const formats = new Map<string, TextFormat>();
const numbers = new Map<string, Intl.NumberFormat>();

/** A number format for `locale`, made once. */
function numberFormat(locale: string | undefined, kind: string): Intl.NumberFormat {
    const key = `${locale}|${kind}`;
    let format = numbers.get(key);

    if (!format) {
        const options: Intl.NumberFormatOptions = {};

        if (kind === "int") {
            options.maximumFractionDigits = 0;
        } else if (kind === "percent") {
            options.style = "percent";
        }

        format = new Intl.NumberFormat(locale, options);
        numbers.set(key, format);
    }

    return format;
}

/** `value` written with `format`, for `locale`. */
function formatValue(value: unknown, format: string | null, locale: string | undefined): string {
    if (format === null) {
        return String(value);
    }

    const custom = formats.get(format);

    if (custom) {
        return custom(value, locale);
    }

    if (format !== "int" && format !== "number" && format !== "percent") {
        warnOnce(`text-format-${format}`, `text: unknown format "${format}", see registerTextFormat().`);
        return String(value);
    }

    const amount = Number(value);
    return Number.isFinite(amount) ? numberFormat(locale, format).format(amount) : String(value);
}

/** The segments of `parts`, each slot filled with the next written value. @internal */
export function fillParts(parts: readonly TemplatePart[], written: readonly string[]): TextSegment[] {
    const segments: TextSegment[] = [];
    let slot = 0;

    for (const part of parts) {
        if (part.slot === null) {
            segments.push(part.segment);
            continue;
        }

        const text = written[slot] ?? "";
        slot++;
        // the value takes the style of the markup around its slot
        segments.push({ ...part.segment, text });
    }

    return segments;
}

/** The value at a dotted `name` of `values`. */
function valueAt(values: TemplateValues, name: string): unknown {
    if (!name.includes(".")) {
        return values[name];
    }

    let value: unknown = values;

    for (const key of name.split(".")) {
        value = value === null || value === undefined ? undefined : (value as Record<string, unknown>)[key];
    }

    return value;
}

/**
 * A text made once, with `{{name}}` slots filled when it is shown: the description of a spell in a file of texts
 * by locale, shown with the numbers of each player. See {@link textTemplate}.
 */
export class TextTemplate {
    /** The text it was made from. */
    public readonly source: string;
    public readonly parts: readonly TemplatePart[];
    public readonly slots: readonly TemplateSlot[];

    public constructor(source: string, markup = true) {
        const segments = markup ? parseMarkup(source) : [{ text: source }];
        const parts: TemplatePart[] = [];
        const slots: TemplateSlot[] = [];

        for (const segment of segments) {
            const text = segment.text ?? "";
            let from = 0;

            if (segment.icon !== undefined) {
                parts.push({ segment, slot: null });
                continue;
            }

            for (const match of text.matchAll(SLOT)) {
                const at = match.index;

                if (at > from) {
                    parts.push({ segment: { ...segment, text: text.slice(from, at) }, slot: null });
                }

                const slot: TemplateSlot = { name: match[1] as string, format: match[2] ?? null };
                parts.push({ segment: { ...segment, text: "" }, slot });
                slots.push(slot);
                from = at + match[0].length;
            }

            if (from < text.length) {
                const rest = from === 0 ? segment : { ...segment, text: text.slice(from) };
                parts.push({ segment: rest, slot: null });
            }
        }

        this.source = source;
        this.parts = parts;
        this.slots = slots;
    }

    /**
     * Writes the value of each slot into `out` (one string per slot, in order) and tells whether one changed. A value
     * that is missing leaves its slot as written, `{{name}}`, with a single warning.
     */
    public write(values: TemplateValues, locale: string | undefined, out: string[]): boolean {
        let changed = out.length !== this.slots.length;
        out.length = this.slots.length;

        this.slots.forEach((slot: TemplateSlot, index: number): void => {
            const value = valueAt(values, slot.name);
            let text: string;

            if (value === undefined) {
                warnOnce(`text-value-${slot.name}`, `text: no value for {{${slot.name}}}: it is shown as is.`);
                text = `{{${slot.name}}}`;
            } else {
                text = formatValue(value, slot.format, locale);
            }

            if (out[index] !== text) {
                out[index] = text;
                changed = true;
            }
        });

        return changed;
    }

    /** The segments of the text with these written values: a value is plain text, its own markup is not read. */
    public segments(written: readonly string[]): TextSegment[] {
        return fillParts(this.parts, written);
    }
}

/**
 * Makes a text with `{{name}}` slots once, for all the blocks that show it: `new TextBlock(template, { values })`.
 * The markup of the template applies to the values it wraps (`[color=#f55]{{dmg}}[/color]`), but a value is plain
 * text: a `[color]` in a player's name is written as it is. `{{gold:number}}`, `{{ratio:percent}}` and `{{dmg:int}}`
 * write a number for the locale of the block; {@link registerTextFormat} adds formats. Single braces stay text.
 */
export function textTemplate(source: string, options: { markup?: boolean } = {}): TextTemplate {
    return new TextTemplate(source, options.markup ?? true);
}

/** Adds a format for the slots of the templates, `{{name:format}}`; it replaces a built-in one of the same name. */
export function registerTextFormat(name: string, format: TextFormat): void {
    formats.set(name, format);
}

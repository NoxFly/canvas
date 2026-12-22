/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Line breaking and alignment of styled text, with the measures injected: no canvas here, so the tests give a
 * measure of their own. @internal
 */

/** A style as the layout sees it. */
export interface LayoutStyle {
    /** The CSS font, as `context.font` takes it: what the measures are made with. */
    readonly font: string;
    readonly size: number;
    /** How far the font goes above and below its baseline. */
    readonly ascent: number;
    readonly descent: number;
    /** Line height of the font, times its size, when the layout gives none: 1.2 by default. */
    readonly lineHeight?: number;
}

/** Width of `text` in the CSS `font`. */
export type MeasureText = (text: string, font: string) => number;

/** A run of text in one style, before the layout. */
export interface StyledText {
    readonly text: string;
    /** Index in the styles. */
    readonly style: number;
}

export const WORD = 0;
export const SPACE = 1;
export const NEWLINE = 2;

/** A piece of text between two places where a line may end, measured. */
export interface Token {
    readonly kind: typeof WORD | typeof SPACE | typeof NEWLINE;
    readonly text: string;
    readonly style: number;
    readonly width: number;
    /** A line may end after it: a hyphen, a soft hyphen, U+200B, an ideograph; else it is glued to the next word. */
    readonly breakAfter: boolean;
    /** It ended with a soft hyphen: a `-` is shown if the line ends there. */
    readonly soft: boolean;
}

/** What `layoutText` needs besides the tokens. */
export interface LayoutOptions {
    /** Most width of a line; `Infinity`: no wrapping. */
    readonly width: number;
    /** Most height of the lines; `Infinity`: no limit. */
    readonly height: number;
    readonly maxLines: number;
    /** Line height, times the size of the font; `null`: the one of each font. */
    readonly lineHeight: number | null;
    readonly align: "left" | "center" | "right" | "justify";
    readonly overflow: "ellipsis" | "clip" | "visible";
    readonly ellipsis: string;
    /** Cuts a word wider than a line between two characters; `"hyphen"` adds a `-` there. */
    readonly breakWords: boolean | "hyphen";
}

/** A run of text in one style on a line, placed. */
export interface LaidRun {
    readonly text: string;
    readonly style: number;
    /** From the left of the text. */
    readonly x: number;
    readonly width: number;
}

/** A line, placed: its top and baseline from the top of the text. */
export interface LaidLine {
    readonly runs: readonly LaidRun[];
    readonly width: number;
    readonly top: number;
    readonly height: number;
    readonly baseline: number;
}

/** The lines of a text, and its size without padding. */
export interface Layout {
    readonly lines: readonly LaidLine[];
    readonly width: number;
    readonly height: number;
    /** Lines were left out (`maxLines`, `height`). */
    readonly truncated: boolean;
}

interface Piece {
    text: string;
    style: number;
    width: number;
    space: boolean;
    soft: boolean;
}

interface Line {
    pieces: Piece[];
    width: number;
    /** The style of an empty line. */
    style: number;
    /** It ends where the text goes on by itself (justified), not at a `\n` or at the end. */
    wrapped: boolean;
}

const ASCII = /^[\x20-\x7e]*$/;
const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
let segmenter: Intl.Segmenter | null = null;

/** The characters as a reader counts them: an emoji with its modifiers, a letter with its accents, is one. */
export function graphemes(text: string): string[] {
    if (ASCII.test(text)) {
        return text.split("");
    }

    segmenter ??= new Intl.Segmenter();
    return Array.from(segmenter.segment(text), (part: Intl.SegmentData): string => part.segment);
}

/**
 * The tokens of styled text, measured: words, spaces and line breaks. `letterSpacing` adds that much after each
 * character (each one is then a token of its own).
 */
export function tokenize(
    runs: readonly StyledText[],
    styles: readonly LayoutStyle[],
    measure: MeasureText,
    letterSpacing = 0,
): Token[] {
    const tokens: Token[] = [];

    const push = (kind: Token["kind"], text: string, style: number, breakAfter: boolean, soft: boolean): void => {
        const font = (styles[style] as LayoutStyle).font;

        if (letterSpacing === 0 || kind === NEWLINE) {
            const width = kind === NEWLINE ? 0 : measure(text, font);
            tokens.push({ kind, text, style, width, breakAfter, soft });
            return;
        }

        const characters = graphemes(text);

        characters.forEach((character: string, index: number): void => {
            const last = index === characters.length - 1;
            const width = measure(character, font) + letterSpacing;
            tokens.push({ kind, text: character, style, width, breakAfter: last && breakAfter, soft: last && soft });
        });
    };

    for (const { text, style } of runs) {
        let word = "";
        let spaces = "";

        const endWord = (breakAfter: boolean, soft = false): void => {
            if (word !== "") {
                push(WORD, word, style, breakAfter, soft);
                word = "";
            }
        };

        const endSpaces = (): void => {
            if (spaces !== "") {
                push(SPACE, spaces, style, true, false);
                spaces = "";
            }
        };

        for (const char of text) {
            if (char === " " || char === "\t") {
                endWord(true);
                spaces += char;
                continue;
            }

            endSpaces();

            if (char === "\n") {
                endWord(true);
                push(NEWLINE, "", style, true, false);
            } else if (char === "\u00ad" || char === "\u200b") {
                endWord(true, char === "\u00ad");
            } else if (CJK.test(char)) {
                endWord(true);
                word = char;
                endWord(true);
            } else {
                word += char;

                // a line may end after the hyphen of a word, not after a lone minus sign
                if (char === "-" && word.length > 1) {
                    endWord(true);
                }
            }
        }

        endWord(false);
        endSpaces();
    }

    return tokens;
}

function newLine(style: number): Line {
    return { pieces: [], width: 0, style, wrapped: false };
}

function add(line: Line, text: string, style: number, width: number, space: boolean, soft = false): void {
    line.pieces.push({ text, style, width, space, soft });
    line.width += width;
}

/** Takes the spaces off the end of a line. */
function trimEnd(line: Line): void {
    let last = line.pieces.at(-1);

    while (last?.space) {
        line.pieces.pop();
        line.width -= last.width;
        last = line.pieces.at(-1);
    }
}

/** Breaks the tokens into lines of at most `width`. */
function breakLines(
    tokens: readonly Token[],
    styles: readonly LayoutStyle[],
    measure: MeasureText,
    options: LayoutOptions,
): Line[] {
    const max = options.width + 1e-6;
    const lines: Line[] = [];
    let line = newLine(0);
    let wrapped = false;
    let spaces: Token[] = [];
    let i = 0;

    const hyphen = (style: number): number => measure("-", (styles[style] as LayoutStyle).font);

    const wrap = (): void => {
        const last = line.pieces.at(-1);

        if (last?.soft) {
            const width = hyphen(last.style);
            add(line, "-", last.style, width, false);
        }

        line.wrapped = true;
        lines.push(line);
        line = newLine(last?.style ?? line.style);
        wrapped = true;
        spaces = [];
    };

    while (i < tokens.length) {
        const token = tokens[i] as Token;

        if (token.kind === NEWLINE) {
            if (line.pieces.length === 0) {
                line.style = token.style;
            }

            lines.push(line);
            line = newLine(token.style);
            wrapped = false;
            spaces = [];
            i++;
            continue;
        }

        if (token.kind === SPACE) {
            spaces.push(token);
            i++;
            continue;
        }

        // a unit: the words glued together, up to the next place a line may end
        let end = i;
        let width = 0;

        while (end < tokens.length && (tokens[end] as Token).kind === WORD) {
            const word = tokens[end] as Token;
            width += word.width;
            end++;

            if (word.breakAfter) {
                break;
            }
        }

        const last = tokens[end - 1] as Token;
        const extra = last.soft ? hyphen(last.style) : 0;
        // the spaces that would end a line wrapped by itself are dropped, not those that start a paragraph
        const keepSpaces = line.pieces.length > 0 || !wrapped;
        let gap = 0;

        if (keepSpaces) {
            for (const space of spaces) {
                gap += space.width;
            }
        }

        const fits = line.width + gap + width + extra <= max;

        if (!fits && line.pieces.length > 0 && !line.pieces.every((piece: Piece): boolean => piece.space)) {
            wrap();
            continue;
        }

        if (keepSpaces) {
            for (const space of spaces) {
                add(line, space.text, space.style, space.width, true);
            }
        }

        spaces = [];

        if (fits || options.breakWords === false) {
            for (let k = i; k < end; k++) {
                const word = tokens[k] as Token;
                add(line, word.text, word.style, word.width, false, word.soft);
            }
        } else {
            // alone and wider than a line: cut between two characters
            for (let k = i; k < end; k++) {
                const word = tokens[k] as Token;
                const font = (styles[word.style] as LayoutStyle).font;
                const dash = options.breakWords === "hyphen" ? hyphen(word.style) : 0;
                const characters = graphemes(word.text);
                const single = characters.length === 1;

                for (const character of characters) {
                    const characterWidth = single ? word.width : measure(character, font);
                    const crowded = line.width + characterWidth + dash > max;

                    if (crowded && line.pieces.some((piece: Piece): boolean => !piece.space)) {
                        if (dash > 0) {
                            add(line, "-", word.style, dash, false);
                        }

                        wrap();
                    }

                    add(line, character, word.style, characterWidth, false);
                }

                const tail = line.pieces.at(-1);

                if (tail) {
                    tail.soft = word.soft;
                }
            }
        }

        i = end;
    }

    lines.push(line);
    return lines;
}

/** Shortens `line` and ends it with the ellipsis, all within `max`. */
function ellipsize(
    line: Line,
    styles: readonly LayoutStyle[],
    measure: MeasureText,
    ellipsis: string,
    max: number,
): void {
    const last = line.pieces.at(-1);

    // the hyphen shown where a word was cut goes away
    if (last && !last.space && last.text === "-" && line.wrapped) {
        line.pieces.pop();
        line.width -= last.width;
    }

    trimEnd(line);
    const style = line.pieces.at(-1)?.style ?? line.style;
    const font = (styles[style] as LayoutStyle).font;
    const width = measure(ellipsis, font);

    while (line.width + width > max && line.pieces.length > 0) {
        const piece = line.pieces.at(-1) as Piece;
        const characters = graphemes(piece.text);
        characters.pop();
        line.width -= piece.width;

        if (characters.length === 0) {
            line.pieces.pop();
        } else {
            piece.text = characters.join("");
            piece.width = measure(piece.text, (styles[piece.style] as LayoutStyle).font);
            line.width += piece.width;
        }

        trimEnd(line);
    }

    add(line, ellipsis, style, width, false);
}

/** How high a line is, and where its baseline is from its top: each style is centered in its line height. */
function heightOf(
    line: Line,
    styles: readonly LayoutStyle[],
    lineHeight: number | null,
): { above: number; below: number } {
    let above = 0;
    let below = 0;

    const take = (index: number): void => {
        const style = styles[index] as LayoutStyle;
        const height = (lineHeight ?? style.lineHeight ?? 1.2) * style.size;
        const top = (height - style.ascent - style.descent) / 2 + style.ascent;
        above = Math.max(above, top);
        below = Math.max(below, height - top);
    };

    if (line.pieces.length === 0) {
        take(line.style);
    }

    for (const piece of line.pieces) {
        take(piece.style);
    }

    return { above, below };
}

/** Places the pieces of a line in runs: one draw per run. */
function runsOf(line: Line, offset: number, gapExtra: number): LaidRun[] {
    const runs: LaidRun[] = [];
    let x = offset;
    let text = "";
    let style = -1;
    let start = x;

    const close = (): void => {
        if (text !== "") {
            runs.push({ text, style, x: start, width: x - start });
        }
    };

    for (const piece of line.pieces) {
        const width = piece.space ? piece.width + gapExtra : piece.width;
        // a justified space parts two runs, so that the words land where they belong
        const apart = piece.style !== style || (gapExtra !== 0 && piece.space);

        if (apart) {
            close();
            text = "";
            style = piece.style;
            start = x;
        }

        if (gapExtra !== 0 && piece.space) {
            // the runs on each side of a justified space start afresh
            x += width;
            start = x;
            style = -1;
            continue;
        }

        text += piece.text;
        x += width;
    }

    close();
    return runs;
}

/**
 * Lays out the tokens: lines of at most `width`, cut to `maxLines` and `height` (with an ellipsis), aligned. The
 * width of the layout is `width` when it is finite, else the widest line.
 */
export function layoutText(
    tokens: readonly Token[],
    styles: readonly LayoutStyle[],
    measure: MeasureText,
    options: LayoutOptions,
): Layout {
    const lines = breakLines(tokens, styles, measure, options);
    let kept = lines.length;

    if (options.overflow !== "visible") {
        kept = Math.min(kept, Math.max(1, options.maxLines));
        let height = 0;

        for (let i = 0; i < kept; i++) {
            const { above, below } = heightOf(lines[i] as Line, styles, options.lineHeight);
            height += above + below;

            if (height > options.height + 1e-6 && i > 0) {
                kept = i;
                break;
            }
        }
    }

    const truncated = kept < lines.length;
    lines.length = kept;

    if (truncated && options.overflow === "ellipsis") {
        ellipsize(lines[kept - 1] as Line, styles, measure, options.ellipsis, options.width);
    }

    let widest = 0;

    for (const line of lines) {
        trimEnd(line);
        widest = Math.max(widest, line.width);
    }

    const width = Number.isFinite(options.width) ? options.width : widest;
    const laid: LaidLine[] = [];
    let top = 0;

    lines.forEach((line: Line, index: number): void => {
        const { above, below } = heightOf(line, styles, options.lineHeight);
        const free = Math.max(0, width - line.width);
        const gaps = line.pieces.filter((piece: Piece): boolean => piece.space).length;
        const justified = options.align === "justify" && line.wrapped && gaps > 0 && index < lines.length - 1;
        const gapExtra = justified ? free / gaps : 0;
        let offset = 0;

        if (options.align === "center") {
            offset = free / 2;
        } else if (options.align === "right") {
            offset = free;
        }

        const lineWidth = justified ? width : line.width;
        const runs = runsOf(line, offset, gapExtra);
        laid.push({ runs, width: lineWidth, top, height: above + below, baseline: top + above });
        top += above + below;
    });

    return { lines: laid, width, height: top, truncated };
}

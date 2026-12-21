/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";
import type { Paint } from "../render/paint";
import { isBuiltInEffect, type TextEffectParams, type TextEffectRef } from "./effects";

/**
 * A piece of text in one style: the data form of the markup, the one to save. `textBlock()` takes an array of them
 * as well as a marked-up string.
 */
export interface TextSegment {
    /** Absent in an icon. */
    text?: string;
    /** A sprite in the line, by its name in the `icons` of the block: `{ icon: "coin" }`, `[icon=coin]`. */
    icon?: string;
    /** What `fill()` takes; default: the color of the block, else the fill of `g`. */
    color?: Paint;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    /** Struck through. */
    strike?: boolean;
    /** Pixels, or a share of the size of the block: `"150%"`. */
    size?: number | string;
    /** A key of the `fonts` of the block, else a CSS family. */
    font?: string;
    /** Effects by character, applied in this order: `[wave]`, `[fx=name a=1]`. */
    effects?: readonly TextEffectRef[];
}

interface Tag {
    readonly name: string;
    readonly value: string;
    readonly close: boolean;
    readonly raw: string;
    /** The settings of an effect: `[wave a=4]`, `[fx=pulse a=1]`. */
    readonly params: TextEffectParams | null;
}

type Token = string | Tag;

/** `[name]`, `[name=value]`, `[/name]`, or the settings of an effect after a space: `[wave a=4 f=2]`. */
const TAG = /\[(\/?)([a-z]+)(?:=([^[\]]*)|[ \t]+([^[\]]*))?\]/y;
const PARAM = /^([a-z]+)=(\S+)$/;
const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)$/;
const SIZE = /^\d+(?:\.\d+)?%?$/;
const NAMES: ReadonlySet<string> = new Set([
    "b",
    "i",
    "u",
    "s",
    "color",
    "size",
    "font",
    "wave",
    "shake",
    "rainbow",
    "fade",
    "fx",
]);
/** Tags that stand alone: no closing tag. */
const ALONE = "icon";

/** The settings `a=4 f=2` of an effect, or `null` when one is not `key=value`. */
function paramsOf(source: string): TextEffectParams | null {
    const params: Record<string, number | string> = {};

    for (const word of source.trim().split(/\s+/)) {
        if (word === "") {
            continue;
        }

        const match = PARAM.exec(word);

        if (!match) {
            return null;
        }

        const value = match[2] as string;
        params[match[1] as string] = NUMBER.test(value) ? Number.parseFloat(value) : value;
    }

    return params;
}

/** Whether `[name=value]` opens a known tag with a value it takes. */
function isValid(name: string, value: string | undefined): boolean {
    if (isBuiltInEffect(name)) {
        return value === undefined;
    }

    switch (name) {
        case "b":
        case "i":
        case "u":
        case "s":
            return value === undefined;
        case "color":
            return value !== undefined && Color.tryParse(value.trim()) !== null;
        case "size":
            return value !== undefined && SIZE.test(value.trim()) && Number.parseFloat(value) > 0;
        case "font":
        case "icon":
            return value !== undefined && value.trim() !== "";
        case "fx":
            return value !== undefined && /^[\w-]+$/.test(value.trim().split(/\s+/)[0] ?? "");
        default:
            return false;
    }
}

/** The text and the tags of `source`; `[[` is a `[`, an unknown tag stays text. */
function tokenize(source: string): Token[] {
    const tokens: Token[] = [];
    let text = "";
    let i = 0;

    while (i < source.length) {
        const char = source[i] as string;

        if (char !== "[") {
            text += char;
            i++;
            continue;
        }

        if (source[i + 1] === "[") {
            text += "[";
            i += 2;
            continue;
        }

        TAG.lastIndex = i;
        const match = TAG.exec(source);
        const close = match?.[1] === "/";
        const name = match?.[2] ?? "";
        const settings = match?.[4];
        let value = match?.[3];
        let params: TextEffectParams | null = null;

        // the settings of an effect: after its name, or after the name of `[fx=name]`
        if (name === "fx" && value !== undefined) {
            const words = value.trim();
            const space = words.search(/\s/);
            params = paramsOf(space < 0 ? "" : words.slice(space));
            value = space < 0 ? words : words.slice(0, space);
        } else if (settings !== undefined) {
            params = isBuiltInEffect(name) ? paramsOf(settings) : null;
        } else if (isBuiltInEffect(name)) {
            params = {};
        }

        const closes = close && value === undefined && settings === undefined && NAMES.has(name);
        const effect = isBuiltInEffect(name) || name === "fx";
        const opens = effect ? params !== null : settings === undefined;
        const known = closes || (!close && opens && isValid(name, value));

        if (!match || !known) {
            text += char;
            i++;
            continue;
        }

        if (text !== "") {
            tokens.push(text);
            text = "";
        }

        tokens.push({ name, value: value?.trim() ?? "", close, raw: match[0], params });
        i += match[0].length;
    }

    if (text !== "") {
        tokens.push(text);
    }

    return tokens;
}

/** Marks the tags that open and close in pairs, well nested; the others are written as text. */
function pairs(tokens: readonly Token[]): boolean[] {
    const paired = tokens.map((): boolean => false);
    const open: number[] = [];

    tokens.forEach((token: Token, index: number): void => {
        if (typeof token === "string") {
            return;
        }

        if (token.name === ALONE) {
            paired[index] = true;
            return;
        }

        if (!token.close) {
            open.push(index);
            return;
        }

        for (let depth = open.length - 1; depth >= 0; depth--) {
            const start = open[depth] as number;

            if ((tokens[start] as Tag).name === token.name) {
                // the tags opened inside and not closed stay text
                open.length = depth;
                paired[start] = true;
                paired[index] = true;
                return;
            }
        }
    });

    return paired;
}

/** The size of text inside the tags `open`: pixels, or a share of the size of the block. */
function sizeOf(open: readonly Tag[]): number | string | undefined {
    let size: number | undefined;
    let share: number | undefined;

    for (const tag of open) {
        if (tag.name !== "size") {
            continue;
        }

        const amount = Number.parseFloat(tag.value);

        if (tag.value.endsWith("%")) {
            share = ((share ?? 1) * amount) / 100;
        } else {
            size = amount;
            share = undefined;
        }
    }

    if (size !== undefined) {
        return size * (share ?? 1);
    }

    return share === undefined ? undefined : `${share * 100}%`;
}

/** The segment of `text` inside the tags `open`. */
function segmentOf(text: string | null, open: readonly Tag[]): TextSegment {
    const segment: TextSegment = text === null ? {} : { text };
    const size = sizeOf(open);
    const effects: TextEffectRef[] = [];

    for (const tag of open) {
        if (tag.name === "b") {
            segment.bold = true;
        } else if (tag.name === "i") {
            segment.italic = true;
        } else if (tag.name === "u") {
            segment.underline = true;
        } else if (tag.name === "s") {
            segment.strike = true;
        } else if (tag.name === "color") {
            segment.color = tag.value;
        } else if (tag.name === "font") {
            segment.font = tag.value;
        } else if (tag.params) {
            const name = tag.name === "fx" ? tag.value : tag.name;
            const params = tag.params;
            effects.push(Object.keys(params).length > 0 ? { name, params } : { name });
        }
    }

    if (effects.length > 0) {
        segment.effects = effects;
    }

    if (size !== undefined) {
        segment.size = size;
    }

    return segment;
}

/**
 * The segments of a marked-up string: `[b]`, `[i]`, `[u]`, `[s]`, `[color=#f80]`, `[size=24]` or `[size=150%]`,
 * `[font=name]`, the effects `[wave]`, `[shake]`, `[rainbow]`, `[fade]` and `[fx=name]` with their settings
 * (`[wave a=4 f=2]`), closed by `[/name]`, nested; `[icon=coin]` stands alone. `[[` writes a `[`. A tag that is
 * unknown, has a wrong value, or is not closed in order stays text: `"[Space] to jump"` reads as it is written.
 */
export function parseMarkup(source: string): TextSegment[] {
    const tokens = tokenize(source);
    const paired = pairs(tokens);
    const segments: TextSegment[] = [];
    const open: Tag[] = [];
    let text = "";

    const flush = (): void => {
        if (text !== "") {
            segments.push(segmentOf(text, open));
            text = "";
        }
    };

    tokens.forEach((token: Token, index: number): void => {
        if (typeof token === "string") {
            text += token;
            return;
        }

        if (!paired[index]) {
            text += token.raw;
            return;
        }

        flush();

        if (token.name === ALONE) {
            const icon = segmentOf(null, open);
            icon.icon = token.value;
            segments.push(icon);
        } else if (token.close) {
            open.pop();
        } else {
            open.push(token);
        }
    });

    flush();
    return segments;
}

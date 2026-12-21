/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { BitmapFontData, BitmapGlyph, BitmapKerning, FontField } from "./bitmap-font";

type Attributes = Record<string, string>;

/**
 * A line of the text format (`char id=65 x=0 …`) or an element of the XML one (`<char id="65" x="0" …/>`): both
 * are a name and `key=value` pairs, read by the same expressions.
 */
const ELEMENT = /(?:^|<)[ \t]*(?<name>info|common|page|char|kerning)[ \t]+(?<attributes>[^\n>]*)/gm;
const ATTRIBUTE = /(?<key>\w+)=(?:"(?<quoted>[^"]*)"|(?<bare>[^\s"]+))/g;
const ENTITY = /&(?:(?<name>quot|amp|lt|gt|apos)|#(?<code>\d+));/g;
const ENTITIES: Readonly<Record<string, string>> = { quot: '"', amp: "&", lt: "<", gt: ">", apos: "'" };

/** The characters an XML value escapes. */
function decodeEntities(value: string): string {
    if (!value.includes("&")) {
        return value;
    }

    return value.replace(ENTITY, (whole: string, ...args: unknown[]): string => {
        const groups = args.at(-1) as { name?: string; code?: string };

        if (groups.name !== undefined) {
            return ENTITIES[groups.name] ?? whole;
        }

        return String.fromCodePoint(Number(groups.code));
    });
}

function attributesOf(text: string): Attributes {
    const attributes: Attributes = {};

    for (const match of text.matchAll(ATTRIBUTE)) {
        const groups = match.groups as { key: string; quoted?: string; bare?: string };
        attributes[groups.key] = groups.quoted === undefined ? (groups.bare ?? "") : decodeEntities(groups.quoted);
    }

    return attributes;
}

function numberOf(attributes: Attributes | Readonly<Record<string, unknown>> | undefined, key: string): number {
    const value = Number(attributes?.[key] ?? 0);
    return Number.isFinite(value) ? value : 0;
}

function glyphOf(attributes: Attributes | Readonly<Record<string, unknown>>): BitmapGlyph {
    return {
        id: numberOf(attributes, "id"),
        x: numberOf(attributes, "x"),
        y: numberOf(attributes, "y"),
        width: numberOf(attributes, "width"),
        height: numberOf(attributes, "height"),
        xoffset: numberOf(attributes, "xoffset"),
        yoffset: numberOf(attributes, "yoffset"),
        xadvance: numberOf(attributes, "xadvance"),
        page: numberOf(attributes, "page"),
    };
}

function kerningOf(attributes: Attributes | Readonly<Record<string, unknown>>): BitmapKerning {
    return {
        first: numberOf(attributes, "first"),
        second: numberOf(attributes, "second"),
        amount: numberOf(attributes, "amount"),
    };
}

/** The text and XML formats: the same names and keys. */
function parseElements(source: string): BitmapFontData {
    let info: Attributes = {};
    let common: Attributes | null = null;
    const pages: string[] = [];
    const chars: BitmapGlyph[] = [];
    const kernings: BitmapKerning[] = [];

    for (const match of source.matchAll(ELEMENT)) {
        const groups = match.groups as { name: string; attributes: string };
        const attributes = attributesOf(groups.attributes);

        switch (groups.name) {
            case "info":
                info = attributes;
                break;
            case "common":
                common = attributes;
                break;
            case "page":
                pages[numberOf(attributes, "id")] = attributes.file ?? "";
                break;
            case "char":
                chars.push(glyphOf(attributes));
                break;
            default:
                kernings.push(kerningOf(attributes));
        }
    }

    if (!common) {
        throw new SyntaxError("parseBmfont: not a BMFont file (no common line)");
    }

    return dataOf(info, common, pages, chars, kernings);
}

function dataOf(
    info: Attributes | Readonly<Record<string, unknown>>,
    common: Attributes | Readonly<Record<string, unknown>>,
    pages: readonly string[],
    chars: readonly BitmapGlyph[],
    kernings: readonly BitmapKerning[],
    field: FontField | null = null,
): BitmapFontData {
    const lineHeight = numberOf(common, "lineHeight");
    // a negative size means "matching the height of the characters"
    const size = Math.abs(numberOf(info, "size")) || lineHeight;
    const smooth = info.smooth === undefined ? true : numberOf(info, "smooth") !== 0;

    return {
        face: String(info.face ?? ""),
        size,
        lineHeight,
        base: numberOf(common, "base"),
        smooth,
        pages: [...pages],
        chars,
        kernings,
        field,
    };
}

const FIELD_TYPES: readonly string[] = ["sdf", "psdf", "msdf", "mtsdf"];

/** `distanceField` of msdf-bmfont: `{ fieldType: "msdf", distanceRange: 4 }`; null without one. */
function fieldOf(value: unknown): FontField | null {
    const field = value as { fieldType?: unknown; distanceRange?: unknown } | null | undefined;
    const type = String(field?.fieldType ?? "");
    const range = Number(field?.distanceRange);

    if (!FIELD_TYPES.includes(type) || !(range > 0)) {
        return null;
    }

    return { type: type as FontField["type"], range };
}

/** The JSON format (`msdf-bmfont-xml`, `bmfont2json`): the same fields in objects and arrays. */
function parseJson(data: Readonly<Record<string, unknown>>): BitmapFontData {
    const common = data.common as Readonly<Record<string, unknown>> | undefined;

    if (!common || !Array.isArray(data.chars)) {
        throw new SyntaxError("parseBmfont: not a BMFont JSON file (no common or chars)");
    }

    const info = (data.info ?? {}) as Readonly<Record<string, unknown>>;
    const pages = Array.isArray(data.pages) ? data.pages.map(String) : [];
    const chars = (data.chars as Readonly<Record<string, unknown>>[]).map(glyphOf);
    const kernings = Array.isArray(data.kernings)
        ? (data.kernings as Readonly<Record<string, unknown>>[]).map(kerningOf)
        : [];
    return dataOf(info, common, pages, chars, kernings, fieldOf(data.distanceField));
}

/**
 * Reads a BMFont file: the text format (`.fnt` of AngelCode BMFont, Hiero), the XML one, or the JSON one (a string
 * or the object already parsed), with its `distanceField` (msdf-bmfont: the pages are SDF or MSDF). The pages are
 * file names, relative to the font file: load them and give them to `new BitmapFont(data, pages)`, or let
 * `loadFont()` do it all. The binary format is not read.
 */
export function parseBmfont(source: string | Readonly<Record<string, unknown>>): BitmapFontData {
    if (typeof source !== "string") {
        return parseJson(source);
    }

    const text = source.trimStart();

    if (text.startsWith("{")) {
        return parseJson(JSON.parse(text) as Readonly<Record<string, unknown>>);
    }

    return parseElements(text);
}

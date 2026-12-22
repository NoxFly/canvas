/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** A run of characters of one color. */
export interface Token {
    text: string;
    color: string;
}

/** The home page code colors, on its dark code blocks. */
const PALETTE = {
    keyword: "#C8B8F5",
    string: "#F3C64A",
    call: "#7FA0FF",
    number: "#F7866F",
    comment: "#8F887A",
    text: "#F3EFE6",
};

// comment | string | keyword | number | name followed by "(" | any other character
const TOKEN_PATTERN =
    /(\/\/.*$)|("(?:[^"\\]|\\.)*")|\b(import|from|const|let|window|function|return|for|of)\b|\b(\d+(?:\.\d+)?)\b|([A-Za-z_$][\w$]*)(?=\s*\()|([\s\S])/g;

function colorOf(match: RegExpExecArray): string {
    if (match[1]) {
        return PALETTE.comment;
    }

    if (match[2]) {
        return PALETTE.string;
    }

    if (match[3]) {
        return PALETTE.keyword;
    }

    if (match[4]) {
        return PALETTE.number;
    }

    if (match[5]) {
        return PALETTE.call;
    }

    return PALETTE.text;
}

function highlightLine(line: string): Token[] {
    const tokens: Token[] = [];

    for (const match of line.matchAll(TOKEN_PATTERN)) {
        const color = colorOf(match);
        const last = tokens.at(-1);
        // keywords and calls stay separate tokens; anything else merges with a neighbour of its color
        const merges = last !== undefined && last.color === color && !match[3] && !match[5];

        if (merges) {
            last.text += match[0];
        } else {
            tokens.push({ text: match[0], color });
        }
    }

    return tokens;
}

/** Splits JavaScript source into lines of colored tokens: a small highlighter for short snippets. */
export function highlight(source: string): Token[][] {
    return source.split("\n").map(highlightLine);
}

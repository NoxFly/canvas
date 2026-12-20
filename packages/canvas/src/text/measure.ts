/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { fontSet, measureContext } from "../render/canvas-factory";

/** Most widths kept: the words of a few screens of text. */
const WORD_LIMIT = 4096;

/** Width by font and word, oldest first: a word used again moves to the end. */
const widths = new Map<string, number>();
const heights = new Map<string, { ascent: number; descent: number }>();
const ready = new Set<string>();
const asked = new Set<string>();
let generation = 0;
let listening = false;

/** Counts the fonts loaded since the start: a block laid out with an older count measures again. */
export function fontGeneration(): number {
    return generation;
}

/**
 * Whether `font` can be measured for good: a font of the page that is not loaded yet is measured with a fallback
 * font, so its widths are not kept; it is asked for, and the blocks lay themselves out again when it comes.
 */
export function isFontReady(font: string): boolean {
    if (ready.has(font)) {
        return true;
    }

    const set = fontSet();

    if (!set) {
        return true;
    }

    if (!listening) {
        listening = true;

        set.addEventListener("loadingdone", (): void => {
            generation++;
        });
    }

    let loaded = true;

    try {
        loaded = set.check(font);
    } catch {
        // a font the browser cannot read is measured as it draws it
    }

    if (loaded) {
        ready.add(font);
    } else if (!asked.has(font)) {
        asked.add(font);

        set.load(font).catch((): void => {});
    }

    return loaded;
}

/** Width of `text` drawn with the CSS `font`, in its pixels. */
export function measureWidth(text: string, font: string): number {
    const key = `${font}\u0000${text}`;
    const known = widths.get(key);

    if (known !== undefined) {
        widths.delete(key);
        widths.set(key, known);
        return known;
    }

    const context = measureContext();
    context.font = font;
    const width = context.measureText(text).width;

    if (isFontReady(font)) {
        if (widths.size >= WORD_LIMIT) {
            const oldest = widths.keys().next().value as string;
            widths.delete(oldest);
        }

        widths.set(key, width);
    }

    return width;
}

/** How far the CSS `font` of `size` pixels goes above and below its baseline, whatever the text. */
export function fontHeights(font: string, size: number): { ascent: number; descent: number } {
    const known = heights.get(font);

    if (known) {
        return known;
    }

    const context = measureContext();
    context.font = font;
    context.textBaseline = "alphabetic";
    const metrics = context.measureText("M");
    const measured = {
        ascent: metrics.fontBoundingBoxAscent ?? size * 0.8,
        descent: metrics.fontBoundingBoxDescent ?? size * 0.2,
    };

    if (isFontReady(font)) {
        heights.set(font, measured);
    }

    return measured;
}

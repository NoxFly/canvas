/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { textBlock } from "../../src/text/index";
import { fakeCtx } from "../helpers/env";

/** A font set where "Fancy" loads when the test says so. */
function fakeFonts(): { loaded: boolean; done: () => void; load: ReturnType<typeof vi.fn> } {
    const listeners: (() => void)[] = [];
    const state = {
        loaded: false,
        done: (): void => {
            state.loaded = true;

            for (const listener of listeners) {
                listener();
            }
        },
        load: vi.fn((): Promise<FontFace[]> => Promise.resolve([])),
    };
    const set = {
        check: (font: string): boolean => state.loaded || !font.includes("Fancy"),
        load: state.load,
        addEventListener: (type: string, listener: () => void): void => {
            if (type === "loadingdone") {
                listeners.push(listener);
            }
        },
    };
    Object.defineProperty(document, "fonts", { value: set, configurable: true });
    return state;
}

describe("text measures", () => {
    it("keeps no width of a font that is not loaded, asks for it, and lays out again once it is", () => {
        const fonts = fakeFonts();
        const context = fakeCtx as unknown as { font: string; measureText: (text: string) => { width: number } };
        // the fallback font is narrower than the font that comes later
        context.measureText = (text: string): { width: number } => ({ width: text.length * (fonts.loaded ? 10 : 5) });

        const block = textBlock("abcd", { font: "Fancy", size: 10 });
        expect(block.measure().width).toBe(20);
        expect(fonts.load).toHaveBeenCalledWith("normal 10px Fancy");
        expect(fonts.load).toHaveBeenCalledTimes(1);

        fonts.done();
        expect(block.measure().width).toBe(40);

        const plain = textBlock("ab", { font: "serif", size: 10 });
        expect(plain.measure().width).toBe(20);
    });
});

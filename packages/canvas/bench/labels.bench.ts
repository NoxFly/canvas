/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { spawnText, textBlock } from "@noxfly/canvas/text";
import { createWorld } from "@noxfly/canvas/world";
import { test } from "vitest";
import { measure } from "./measure";

/** No canvas in node: a context of measures only, a fixed width per character, enough to lay the text out. */
class MeasureCanvas {
    public getContext(): { font: string; textBaseline: string; measureText: (text: string) => object } {
        return {
            font: "",
            textBaseline: "alphabetic",
            measureText: (text: string): object => ({
                width: text.length * 8,
                fontBoundingBoxAscent: 12,
                fontBoundingBoxDescent: 4,
            }),
        };
    }
}

(globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas ??= MeasureCanvas;

/** One step of a World of 1 000 labels with an effect and a reveal: the system moves them and fits their boxes. */
test("labels-1000", async ({ bench }) => {
    const world = createWorld();

    for (let i = 0; i < 1000; i++) {
        const block = textBlock(`[wave]Label ${i}[/wave] [b]${i * 7}[/b]`, { size: 16, reveal: 20 });
        spawnText(world, block, { x: (i % 40) * 60, y: Math.floor(i / 40) * 30 });
    }

    await measure(bench, "labels-1000", () => {
        world.step(1 / 60);
    });
});

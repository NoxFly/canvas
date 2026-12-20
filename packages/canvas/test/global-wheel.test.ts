/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterAll, expect, it } from "vitest";
import type { Sketch } from "../src/index";
import "./helpers/env";

// the first import of the whole library is transformed on the fly: slow while the other test files run
const IMPORT_TIMEOUT = 20_000;

const g = globalThis as unknown as Record<string, unknown> & { sketch: Sketch | null };

afterAll(() => {
    g.sketch?.destroy();
    delete g.draw;
    delete g.wheel;
});

it(
    "leaves the page scroll alone without a wheel hook at the end of setup",
    async () => {
        g.draw = (): void => {};
        await import("../src/global");
        await new Promise(resolve => setTimeout(resolve));
        await g.sketch?.ready;
        const canvas = g.sketch?.canvas as HTMLCanvasElement;
        const before = new WheelEvent("wheel", { deltaY: 3, cancelable: true });
        canvas.dispatchEvent(before);
        expect(before.defaultPrevented).toBe(false);

        // too late: the scroll stays free
        let wheels = 0;
        g.wheel = (): void => {
            wheels++;
        };
        const after = new WheelEvent("wheel", { deltaY: 3, cancelable: true });
        canvas.dispatchEvent(after);
        expect([after.defaultPrevented, wheels]).toEqual([false, 0]);
    },
    IMPORT_TIMEOUT,
);

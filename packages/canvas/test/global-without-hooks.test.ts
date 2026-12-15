/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { expect, it } from "vitest";

it("creates no sketch without page hooks, and says so when drawing", async () => {
    await import("../src/global");
    await new Promise(resolve => setTimeout(resolve));
    const g = globalThis as unknown as Record<string, unknown> & { fill: (color: string) => unknown };
    expect(g.sketch).toBeNull();
    expect(g.width).toBe(0);
    expect(() => g.fill("red")).toThrow("no global sketch yet");
    expect(typeof g.Vec2).toBe("function");
});

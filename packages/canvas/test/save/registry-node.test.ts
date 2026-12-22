/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { expect, it } from "vitest";

it("loads the registry and the codec of one value without a DOM (a worker has its own copy)", async () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined");
    const registry = await import("../../src/world/registry");
    const codec = await import("../../src/world/ref-codec");
    registry.registerRef("node-test/value", { speed: 2 });
    const context = codec.encodeContext();

    expect(codec.encodeRef(registry.refNamed("node-test/value"), context)).toEqual({ $ref: "node-test/value" });
    expect(codec.encodeRef(new Float32Array([0.5]), context)).toEqual({ $type: "Float32Array", value: [0.5] });
});

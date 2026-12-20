/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { Color } from "../../src/core/color/color";
import { Vec2 } from "../../src/core/geometry/vec2";
import { Shader } from "../../src/render/shader";
import { SpriteAnimation } from "../../src/render/sprite";
import { dissolve, fire, noiseField, registerShaders, stripes } from "../../src/shaders/index";
import { createWorld } from "../../src/world/index";
import { decodeContext, decodeRef, encodeContext, encodeRef } from "../../src/world/ref-codec";
import { codecNamed, codecOf, refNamed, registerCodec, registerRef } from "../../src/world/registry";

class Box {
    public constructor(public readonly size: number) {}
}

describe("encodeRef and decodeRef of one value", () => {
    it("keeps plain data, doubling the keys that start with $", () => {
        const value = { a: [1, "x", null, true], $b: { c: 2 }, skip: undefined };
        const encoded = encodeRef(value, encodeContext());

        expect(encoded).toEqual({ a: [1, "x", null, true], $$b: { c: 2 } });
        expect(decodeRef(encoded, decodeContext())).toEqual({ a: [1, "x", null, true], $b: { c: 2 } });
    });

    it("encodes the core types by their codecs", () => {
        const context = encodeContext();
        const red = encodeRef(new Color(1, 0, 0), context);
        const soft = encodeRef(new Color(0.1, 0.2, 0.3, 0.4), context);

        expect(red).toEqual({ $type: "Color", value: "#ff0000" });
        expect(soft).toEqual({ $type: "Color", value: [0.1, 0.2, 0.3, 0.4] });
        expect(decodeRef(soft, decodeContext())).toEqual(new Color(0.1, 0.2, 0.3, 0.4));
        expect(decodeRef(encodeRef(new Vec2(1, 2), context), decodeContext())).toEqual(new Vec2(1, 2));
        const walk = new SpriteAnimation(["a", "b"], { fps: 6, pingPong: true });
        const copy = decodeRef(encodeRef(walk, context), decodeContext()) as SpriteAnimation;
        expect([copy.frames, copy.fps, copy.loop, copy.pingPong]).toEqual([["a", "b"], 6, true, true]);
        expect(context.warnings).toEqual([]);
    });

    it("keeps typed arrays as arrays in JSON, and as copies to transfer in transfer mode", () => {
        const points = new Float64Array([1, 2, 3]);
        const json = encodeRef(points, encodeContext());
        const transfer = encodeContext({ target: "transfer" });
        const node = encodeRef(points, transfer) as { value: Float64Array };

        expect(json).toEqual({ $type: "Float64Array", value: [1, 2, 3] });
        expect(node.value).not.toBe(points);
        expect(transfer.transfers).toEqual([node.value.buffer]);
        const back = decodeRef(structuredClone(node), decodeContext({ target: "transfer" }));
        expect(back).toEqual(points);
    });

    it("writes named values by name, entities by slot without a file, and reports the rest", () => {
        const world = createWorld();
        const hero = world.spawn({});

        const jump = (): void => {};

        registerRef("ref-test/jump", jump);
        const context = encodeContext({ world });

        expect(encodeRef(jump, context)).toEqual({ $ref: "ref-test/jump" });
        expect(encodeRef(hero, context)).toEqual({ $entity: hero.index });
        expect(encodeRef(new Box(3), context)).toBeUndefined();
        expect(context.warnings[0]?.message).toContain("a Box has no codec");
        expect(decodeRef({ $entity: hero.index }, decodeContext({ world }))).toBe(hero);
        expect(decodeRef({ $ref: "ref-test/jump" }, decodeContext())).toBe(jump);
    });

    it("finds a codec by constructor first, then by test; a name given again replaces it", () => {
        registerCodec<Box, number>({
            name: "ref-test/box",
            test: (value: unknown): value is Box => value instanceof Box,
            encode: (box: Box): number => box.size,
            decode: (size: number): Box => new Box(size),
        });
        expect(codecOf(new Box(1))?.name).toBe("ref-test/box");
        registerCodec<Box, number>({
            name: "ref-test/box",
            type: Box,
            encode: (box: Box): number => box.size * 10,
            decode: (size: number): Box => new Box(size / 10),
        });

        expect(encodeRef(new Box(2), encodeContext())).toEqual({ $type: "ref-test/box", value: 20 });
        expect(codecNamed("ref-test/box")?.type).toBe(Box);
    });
});

describe("the paints of @noxfly/canvas/shaders", () => {
    it("are written by preset and uniforms, and made again by their factory", () => {
        const paint = stripes({ width: 6 });
        paint.uniforms.uSpeed = 3;
        const encoded = encodeRef(paint, encodeContext()) as { value: Record<string, unknown> };
        const back = decodeRef(JSON.parse(JSON.stringify(encoded)), decodeContext()) as Shader;

        expect(encoded.value.preset).toBe("shaders/stripes");
        expect(encoded.value.fragment).toBeUndefined();
        expect(back).toBeInstanceOf(Shader);
        expect(back.name).toBe("shaders/stripes");
        expect(back.fragment).toBe(paint.fragment);
        expect(back.uniforms).toEqual({ ...paint.uniforms });
    });

    it("keep their fragment when made with options fixed in the GLSL", () => {
        const paint = noiseField({ kind: "warp" });
        const encoded = encodeRef(paint, encodeContext()) as { value: Record<string, unknown> };
        const back = decodeRef(encoded, decodeContext()) as Shader;

        expect(encoded.value.fragment).toBe(paint.fragment);
        expect(back.fragment).toBe(paint.fragment);
    });

    it("are enrolled at the first call of their factory only", async () => {
        vi.resetModules();
        const registry = await import("../../src/world/registry");
        const library = await import("../../src/shaders/index");

        expect(registry.refNamed("shaders/dots")).toBeUndefined();
        library.dots();
        expect(registry.refNamed("shaders/dots")).toBe(library.dots);
        library.registerShaders(library.checker);
        expect(registry.refNamed("shaders/checker")).toBe(library.checker);
    });

    it("include the materials, dissolve too: its image is an asset, its preset is made again without it", () => {
        const image = { width: 4, height: 4 };
        const paint = dissolve({ image: image as unknown as CanvasImageSource, progress: 0.4 });
        const assets = { hero: image };
        const encoded = encodeRef(paint, encodeContext({ assets })) as { value: Record<string, unknown> };
        const back = decodeRef(JSON.parse(JSON.stringify(encoded)), decodeContext({ assets })) as Shader;

        registerShaders(fire, dissolve);
        expect(refNamed("shaders/fire")).toBe(fire);
        expect(encoded.value.preset).toBe("shaders/dissolve");
        expect(encoded.value.fragment).toBeUndefined();
        expect(back.fragment).toBe(paint.fragment);
        expect(back.uniforms.uImage).toBe(image);
        expect(back.uniforms.uProgress).toBeCloseTo(0.4);
    });

    it("fall back to their color, with a warning, when the preset is not registered", () => {
        const context = decodeContext();
        const back = decodeRef(
            { $type: "Shader", value: { preset: "shaders/unknown", uniforms: {}, fallback: "#123456" } },
            context,
        );

        expect(back).toBe("#123456");
        expect(context.warnings[0]?.message).toContain("registerShaders");
        expect(refNamed("shaders/unknown")).toBeUndefined();
    });
});

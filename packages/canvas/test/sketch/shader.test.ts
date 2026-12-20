/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { paintOf } from "../../src/render/paint";
import { Shader, shader } from "../../src/render/shader";

const FRAGMENT = "vec4 paint(vec2 uv, vec2 world) { return vec4(uv, 0.0, 1.0); }";

describe("shader()", () => {
    it("makes a paint with its uniforms and a default fallback", () => {
        const s = shader({ fragment: FRAGMENT, uniforms: { uSpeed: 2, uTint: [1, 0.5, 0] } });
        expect(s).toBeInstanceOf(Shader);
        expect(s.uniforms).toEqual({ uSpeed: 2, uTint: [1, 0.5, 0] });
        expect(s.fallback).toBe("rgba(128, 128, 128, 0.5)");
        expect(paintOf(s)).toBe(s);
    });

    it("keeps its own copy of the uniforms, which can then change", () => {
        const given = { uSpeed: 2 };
        const s = shader({ fragment: FRAGMENT, uniforms: given, fallback: "#123456" });
        s.uniforms.uSpeed = 5;
        expect(given.uSpeed).toBe(2);
        expect(s.fallback).toBe("#123456");
    });

    it('has a name, "shader" by default', () => {
        expect(shader({ fragment: FRAGMENT }).name).toBe("shader");
        expect(shader({ fragment: FRAGMENT, name: "water" }).name).toBe("water");
    });

    it("types its uniforms from the ones it was given", () => {
        const s = shader({ fragment: FRAGMENT, uniforms: { uSpeed: 2, uTint: [1, 0.5, 0] } });
        s.uniforms.uSpeed = 3;
        // @ts-expect-error: a misspelled uniform does not compile
        s.uniforms.uSped = 3;
        const paint: Shader = s;
        expect(paint.uniforms.uSpeed).toBe(3);
    });

    it("refuses a fragment without paint(vec2, vec2)", () => {
        expect(() => shader({ fragment: "void main() {}" })).toThrow("vec4 paint(vec2 uv, vec2 world)");
    });

    it("refuses the reserved names, the bad names and the vectors of a wrong size", () => {
        expect(() => shader({ fragment: FRAGMENT, uniforms: { uTime: 1 } })).toThrow('"uTime"');
        expect(() => shader({ fragment: FRAGMENT, uniforms: { gl_x: 1 } })).toThrow('"gl_x"');
        expect(() => shader({ fragment: FRAGMENT, uniforms: { "a-b": 1 } })).toThrow('"a-b"');
        expect(() => shader({ fragment: FRAGMENT, uniforms: { v: [1] } })).toThrow("2, 3 or 4");
        expect(() => shader({ fragment: FRAGMENT, uniforms: { v: [1, 2, 3, 4, 5] } })).toThrow("2, 3 or 4");
    });
});

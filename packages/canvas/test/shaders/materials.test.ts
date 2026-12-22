/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Color } from "../../src/core/color/color";
import { paintOf } from "../../src/render/paint";
import { Shader } from "../../src/render/shader";
import * as library from "../../src/shaders/index";
import {
    aurora,
    dissolve,
    fire,
    foil,
    hexShield,
    lava,
    nebula,
    planet,
    plasma,
    portal,
    water,
} from "../../src/shaders/materials";
import { layoutOf } from "../../src/webgl/custom-shader";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { createFakeGl } from "../webgl/fake-gl";
import "../helpers/env";

/** An image for `dissolve`: a canvas of the page. */
function picture(): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = 8;
    canvas.height = 8;
    return canvas;
}

/** Each entry, its fallback and the GLSL types of its uniforms, in order. */
const ENTRIES: readonly (readonly [string, () => Shader, string, Record<string, string>])[] = [
    ["fire", fire, "#ff7a1c", { uColorA: "vec3", uColorB: "vec3", uColorC: "vec3", uTurbulence: "float" }],
    ["lava", lava, "#c0360a", { uCrust: "vec3", uMagma: "vec3", uScale: "float" }],
    ["water", water, "#2f7fd0", { uShallow: "vec3", uDeep: "vec3", uFoam: "vec3", uWaves: "float" }],
    ["plasma", plasma, "#5b7cff", { uColorA: "vec3", uColorB: "vec3" }],
    ["portal", portal, "#2f9bff", { uColor: "vec3", uRim: "vec3", uArms: "float" }],
    ["aurora", aurora, "rgba(26, 255, 140, 0.2)", { uColorA: "vec3", uColorB: "vec3", uIntensity: "float" }],
    [
        "nebula",
        nebula,
        "#1a0a3a",
        { uColorA: "vec3", uColorB: "vec3", uColorC: "vec3", uScale: "float", uStars: "float" },
    ],
    [
        "planet",
        planet,
        "#c9783a",
        {
            uColorA: "vec3",
            uColorB: "vec3",
            uColorC: "vec3",
            uBands: "float",
            uLight: "vec3",
            uAtmosphere: "vec3",
        },
    ],
    ["foil", foil, "#c8d0ff", { uTilt: "vec2", uIntensity: "float", uScale: "float" }],
    [
        "dissolve",
        (): Shader => dissolve({ image: picture() }),
        "rgba(0, 0, 0, 0)",
        {
            uImage: "sampler2D",
            uProgress: "float",
            uEdge: "vec3",
            uEdgeWidth: "float",
            uScale: "float",
            uSeed: "float",
        },
    ],
    [
        "hexShield",
        hexShield,
        "rgba(76, 201, 255, 0.3)",
        { uColor: "vec3", uCells: "float", uHit: "vec2", uHitAge: "float", uIntensity: "float" },
    ],
];

/** The animated entries: they take a speed and a seed. */
const ANIMATED = new Set(["fire", "lava", "water", "plasma", "portal", "aurora", "nebula", "planet"]);

/** The components of a color, from 0 to 1, rounded. */
function rgbaOf(color: Color | string): number[] {
    const parsed = typeof color === "string" ? Color.parse(color) : color;
    return [parsed.r, parsed.g, parsed.b, parsed.a].map((value: number): number => Math.round(value * 1000) / 1000);
}

describe("the materials of /shaders", () => {
    it.each(ENTRIES)(
        "%s() is a named Shader paint, with paint(), its uniforms and its fallback",
        (name: string, factory: () => Shader, fallback: string, types: Record<string, string>) => {
            const paint = factory();
            expect(paint).toBeInstanceOf(Shader);
            expect(paint.name).toBe(`shaders/${name}`);
            expect(paint.fragment).toMatch(/vec4 paint\(vec2 uv, vec2 world\)/);
            expect(paintOf(paint)).toBe(paint);
            expect(rgbaOf(paint.fallback)).toEqual(rgbaOf(fallback));
            const motion = ANIMATED.has(name) ? { uSpeed: "float", uSeed: "float" } : {};
            const expected = { ...types, ...motion };
            const declared = Object.fromEntries(
                layoutOf(paint.uniforms).layout.map((entry: { name: string; type: string }): [string, string] => [
                    entry.name,
                    entry.type,
                ]),
            );
            expect(declared).toEqual(expected);

            // every uniform is read by the code (the scale of lava, by the flat one)
            const code = name === "lava" ? lava({ sphere: false }).fragment : paint.fragment;

            for (const uniform of Object.keys(expected)) {
                expect(code).toContain(uniform);
            }
        },
    );

    it("exports every material from the barrel", () => {
        for (const [name] of ENTRIES) {
            expect(name in library).toBe(true);
        }
    });

    it("makes a new instance at each call, with its own uniforms and the same code", () => {
        const a = fire();
        const b = fire({ seed: 2 });
        a.uniforms.uSpeed = 3;
        expect(b.uniforms.uSpeed).toBe(1);
        expect(b.uniforms.uSeed).toBe(2);
        expect(a.fragment).toBe(b.fragment);
    });

    it("turns the options into uniforms, the colors into [r, g, b] from 0 to 1", () => {
        expect(fire({ colors: ["#ff0000", "#00ff00", new Color(0, 0, 1)], turbulence: 2, speed: 0 }).uniforms).toEqual({
            uColorA: [1, 0, 0],
            uColorB: [0, 1, 0],
            uColorC: [0, 0, 1],
            uTurbulence: 2,
            uSpeed: 0,
            uSeed: 0,
        });
        expect(water({ shallow: "white", deep: [0, 0, 0.5], foam: "#000", waves: 0 }).uniforms).toMatchObject({
            uShallow: [1, 1, 1],
            uDeep: [0, 0, 0.5],
            uFoam: [0, 0, 0],
            uWaves: 0,
        });
        expect(lava({ crust: "#000000", magma: "#ffffff", scale: 80 }).uniforms).toMatchObject({
            uCrust: [0, 0, 0],
            uMagma: [1, 1, 1],
            uScale: 80,
        });
        expect(portal({ arms: 5 }).uniforms.uArms).toBe(5);
        expect(aurora({ intensity: 2 }).uniforms.uIntensity).toBe(2);
        expect(nebula({ stars: 0, scale: 120 }).uniforms).toMatchObject({ uStars: 0, uScale: 120 });
        expect(planet({ bands: 7, light: [1, 0, 0], atmosphere: "#ff0000" }).uniforms).toMatchObject({
            uBands: 7,
            uLight: [1, 0, 0],
            uAtmosphere: [1, 0, 0],
        });
        expect(foil({ tilt: [0.5, -0.5], intensity: 0.5, scale: 3 }).uniforms).toEqual({
            uTilt: [0.5, -0.5],
            uIntensity: 0.5,
            uScale: 3,
        });
    });

    it("copies the arrays it is given: changing the uniform does not change the options", () => {
        const light: [number, number, number] = [1, 0, 0];
        const world = planet({ light });
        world.uniforms.uLight[0] = 0;
        expect(light[0]).toBe(1);
    });

    it("types the uniforms: a misspelled name does not compile", () => {
        const flame = fire();
        flame.uniforms.uTurbulence = 2;
        // @ts-expect-error: no such uniform
        flame.uniforms.uTurbulance = 2;
        expect(flame.uniforms.uTurbulence).toBe(2);
    });

    it("writes the structural options in the code: another one is another program", () => {
        expect(lava().fragment).toContain("sphereNormal(uv)");
        expect(lava({ sphere: false }).fragment).not.toContain("NOX_SPHERE");
        expect(lava({ sphere: false }).fragment).toContain("world / uScale");
        expect(plasma().fragment).toContain("sphereNormal(uv)");
        expect(plasma({ style: "classic" }).fragment).not.toContain("NOX_FBM");
        expect(nebula().fragment).toContain("world / uScale");
        expect(nebula({ space: "uv" }).fragment).toContain("uv / uScale");
        expect(nebula({ space: "uv" }).uniforms.uScale).toBe(0.3);
    });

    it("gives the classic plasma colors of its own", () => {
        expect(rgbaOf(new Color(...(plasma().uniforms.uColorA as [number, number, number])))).not.toEqual(
            rgbaOf(new Color(...(plasma({ style: "classic" }).uniforms.uColorA as [number, number, number]))),
        );
    });

    it("picks the fallback of each entry, which an option replaces", () => {
        expect(rgbaOf(aurora({ colors: ["#ff0000", "#0000ff"] }).fallback)).toEqual([1, 0, 0, 0.2]);
        expect(rgbaOf(hexShield({ color: "#ffffff" }).fallback)).toEqual([1, 1, 1, 0.3]);
        expect(fire({ fallback: "#123456" }).fallback).toBe("#123456");
        expect(dissolve({ image: picture(), fallback: "red" }).fallback).toBe("red");
    });

    it("hexShield takes the place and the age of an impact", () => {
        const shield = hexShield({ hit: [0.2, 0.8], hitAge: 0 });
        expect(shield.uniforms.uHit).toEqual([0.2, 0.8]);
        expect(shield.uniforms.uHitAge).toBe(0);
        // no impact by default: long past
        expect(hexShield().uniforms.uHitAge).toBeGreaterThan(5);
        expect(hexShield().uniforms.uHit).toEqual([0.5, 0.5]);
        expect(shield.fragment).toContain("distance(uv, uHit)");
    });

    it("dissolve reads its image as a sampler2D, rows from the top", () => {
        const image = picture();
        const burn = dissolve({ image, progress: 0.4, edge: "#00ff00", edgeWidth: 0.1, scale: 6 });
        expect(burn.uniforms.uImage).toBe(image);
        expect(burn.uniforms).toMatchObject({ uProgress: 0.4, uEdge: [0, 1, 0], uEdgeWidth: 0.1, uScale: 6 });
        expect(layoutOf(burn.uniforms).declarations).toContain("uniform sampler2D uImage;");
        expect(burn.fragment).toContain("texture(uImage, vec2(uv.x, 1.0 - uv.y))");
    });

    it("refuses a color it cannot read", () => {
        expect(() => fire({ colors: ["nope", "red", "blue"] })).toThrow("nope");
    });
});

describe("the materials in the WebGL renderer", () => {
    function rendererOf(): { fake: ReturnType<typeof createFakeGl>; renderer: WebglRenderer } {
        const fake = createFakeGl();
        const canvas = document.createElement("canvas");
        canvas.width = 200;
        canvas.height = 100;
        return { fake, renderer: new WebglRenderer(canvas, fake.gl) };
    }

    it("compiles the programs of five fires once", () => {
        const { fake, renderer } = rendererOf();
        const before = fake.named("createProgram").length;
        renderer.setStroke(null);

        for (let i = 0; i < 5; i++) {
            renderer.setFill(fire({ seed: i }));
            renderer.rect(i * 10, 0, 8, 16);
        }

        renderer.endFrame();
        expect(fake.named("createProgram")).toHaveLength(before + 2);
    });

    it("binds the image of dissolve as a texture", () => {
        const { fake, renderer } = rendererOf();
        renderer.setStroke(null);
        renderer.setFill(dissolve({ image: picture(), progress: 0.5 }));
        renderer.rect(0, 0, 50, 50);
        renderer.endFrame();
        expect(fake.named("texImage2D").length).toBeGreaterThan(0);
    });
});
